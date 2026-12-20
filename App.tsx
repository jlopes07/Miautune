import { useEffect, useRef, useState } from 'react';
import { Animated, FlatList, Image, Linking, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useFonts, Baloo2_800ExtraBold } from '@expo-google-fonts/baloo-2';
import { Nunito_400Regular, Nunito_600SemiBold, Nunito_700Bold } from '@expo-google-fonts/nunito';
import Slider from '@react-native-community/slider';
import {
  AudioPlaylistLoopMode,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioPlaylist,
  useAudioPlaylistStatus,
} from 'expo-audio';
import { FolderBrowser } from './src/components/FolderBrowser';
import { loadTracks, saveTracks, Track } from './src/storage';
import { colors, font, iconSize, radius, spacing } from './src/theme';

const NEXT_LOOP: Record<AudioPlaylistLoopMode, AudioPlaylistLoopMode> = {
  none: 'all',
  all: 'single',
  single: 'none',
};

const LOOP_LABEL: Record<AudioPlaylistLoopMode, string> = {
  none: 'Desligado',
  all: 'Todas',
  single: 'Uma',
};

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function nameFromUri(uri: string): string {
  return decodeURIComponent(uri.split('/').pop() ?? 'Áudio');
}

export default function App() {
  const [fontsLoaded] = useFonts({
    Baloo2_800ExtraBold,
    Nunito_400Regular,
    Nunito_600SemiBold,
    Nunito_700Bold,
  });
  const [tracks, setTracks] = useState<Track[]>(loadTracks);
  const [repeat, setRepeat] = useState<AudioPlaylistLoopMode>('none');
  const [shuffle, setShuffle] = useState(false);
  const [browserOpen, setBrowserOpen] = useState(false);
  const [seeking, setSeeking] = useState<number | null>(null);
  const [externalTrack, setExternalTrack] = useState<Track | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);

  // Só as fontes salvas na abertura: mudar `sources` recriaria a playlist. Depois, usamos add/remove.
  const [initialSources] = useState(() => tracks.map((t) => ({ uri: t.uri })));
  const playlist = useAudioPlaylist({ sources: initialSources });
  const status = useAudioPlaylistStatus(playlist);

  const externalPlayer = useAudioPlayer(null);
  const externalStatus = useAudioPlayerStatus(externalPlayer);

  // Shuffle: índices já tocados no ciclo atual e o índice que nós mesmos pedimos.
  const played = useRef(new Set<number>());
  const expected = useRef(0);

  const playlistTrack = tracks[status.currentIndex];
  const current = externalTrack ?? playlistTrack;
  const activePlayer = externalTrack ? externalPlayer : playlist;
  const activeStatus = externalTrack ? externalStatus : status;
  const statusError = (activeStatus as { error?: { message?: string; code?: number } }).error;
  const displayError =
    error ?? (statusError ? `${statusError.message ?? 'Erro de áudio'} (${statusError.code ?? '?'})` : null);

  function showError(e: unknown) {
    setError(e instanceof Error ? e.message : String(e));
  }

  // Segundo plano + controles na notificação / tela de bloqueio.
  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    }).catch(showError);
  }, []);

  useEffect(() => {
    if (externalTrack && externalStatus.playing) {
      externalPlayer.updateLockScreenMetadata({ title: externalTrack.name, artist: 'Miautune' });
    } else if (playlistTrack && status.playing) {
      playlist.updateLockScreenMetadata({ title: playlistTrack.name, artist: 'Miautune' });
    }
  }, [externalTrack, playlistTrack?.uri, externalStatus.playing, status.playing]);

  // Persistência.
  useEffect(() => saveTracks(tracks), [tracks]);

  // Com shuffle, o nativo sempre avança (loop 'all') e nós redirecionamos para um índice sorteado.
  useEffect(() => {
    playlist.loop = shuffle && repeat !== 'single' ? 'all' : repeat;
    externalPlayer.loop = repeat !== 'none';
  }, [shuffle, repeat]);

  useEffect(() => {
    const idx = status.currentIndex;
    if (!shuffle || idx === expected.current) {
      expected.current = idx;
      played.current.add(idx);
      return;
    }
    goToRandom();
  }, [status.currentIndex]);

  // Abrir arquivo de áudio vindo de outro app ("Abrir com") sem alterar a lista.
  useEffect(() => {
    Linking.getInitialURL().then((url) => url && handleExternal(url));
    const sub = Linking.addEventListener('url', ({ url }) => handleExternal(url));
    return () => sub.remove();
  }, []);

  function handleExternal(uri: string) {
    try {
      setError(null);
      playlist.pause();
      const track = { uri, name: nameFromUri(uri) };
      setExternalTrack(track);
      externalPlayer.replace({ uri });
      externalPlayer.setActiveForLockScreen(true, { title: track.name, artist: 'Miautune' });
      externalPlayer.play();
    } catch (e) {
      showError(e);
    }
  }

  function stopExternal() {
    if (!externalTrack) return;
    externalPlayer.pause();
    setExternalTrack(null);
  }

  function addTracks(newTracks: Track[], playFirst = false) {
    const start = tracks.length;
    newTracks.forEach((t) => playlist.add({ uri: t.uri }));
    setTracks((prev) => [...prev, ...newTracks]);
    if (playFirst) playAt(start);
  }

  function removeTrack(index: number) {
    playlist.remove(index);
    played.current.clear();
    setTracks((prev) => prev.filter((_, i) => i !== index));
  }

  function moveTrack(from: number, to: number) {
    const clampedTo = Math.max(0, Math.min(tracks.length - 1, to));
    if (from === clampedTo) return;
    const moved = tracks[from];
    const nextTracks = [...tracks];
    nextTracks.splice(from, 1);
    nextTracks.splice(clampedTo, 0, moved);

    const isMovingCurrent = !externalTrack && status.currentIndex === from;
    const wasPlaying = status.playing;
    const currentTime = status.currentTime;

    playlist.remove(from);
    playlist.insert({ uri: moved.uri }, clampedTo);

    if (isMovingCurrent) {
      expected.current = clampedTo;
      playlist.skipTo(clampedTo);
      playlist.seekTo(currentTime).catch(() => {});
      if (wasPlaying) playlist.play();
    } else if (from < status.currentIndex && clampedTo >= status.currentIndex) {
      expected.current = status.currentIndex - 1;
    } else if (from > status.currentIndex && clampedTo <= status.currentIndex) {
      expected.current = status.currentIndex + 1;
    }

    played.current.clear();
    setTracks(nextTracks);
  }

  const moveTrackRef = useRef(moveTrack);
  moveTrackRef.current = moveTrack;

  function playAt(index: number) {
    try {
      setError(null);
      stopExternal();
      expected.current = index;
      playlist.skipTo(index);
      const track = tracks[index];
      if (track) {
        playlist.setActiveForLockScreen(true, { title: track.name, artist: 'Miautune' });
      }
      playlist.play();
    } catch (e) {
      showError(e);
    }
  }

  function goToRandom() {
    const count = tracks.length;
    let options = [...Array(count).keys()].filter((i) => !played.current.has(i));
    if (options.length === 0) {
      if (repeat !== 'all') {
        playlist.pause();
        playlist.seekTo(0);
        return;
      }
      played.current.clear();
      options = [...Array(count).keys()].filter((i) => i !== expected.current || count === 1);
    }
    const pick = options[Math.floor(Math.random() * options.length)];
    played.current.add(pick);
    playAt(pick);
  }

  function next() {
    if (externalTrack) return;
    if (shuffle) goToRandom();
    else playlist.next();
  }

  function previous() {
    if (externalTrack) return;
    playlist.previous();
  }

  function togglePlay() {
    if (!externalTrack && tracks.length === 0) return;
    try {
      if (activeStatus.playing) {
        activePlayer.pause();
        return;
      }
      setError(null);
      if (current) {
        activePlayer.setActiveForLockScreen(true, { title: current.name, artist: 'Miautune' });
      }
      activePlayer.play();
    } catch (e) {
      showError(e);
    }
  }

  function stop() {
    activePlayer.pause();
    activePlayer.seekTo(0);
  }

  function toggleShuffle() {
    played.current = new Set([status.currentIndex]);
    setShuffle((s) => !s);
  }

  if (!fontsLoaded) return null;

  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      <View style={styles.brandRow}>
        <Image source={require('./assets/icon.png')} style={styles.brandIcon} />
        <Text style={styles.title}>Miautune</Text>
      </View>

      <View style={styles.nowPlaying}>
        <Text style={styles.trackName} numberOfLines={1}>
          {current ? current.name : 'Nenhuma música'}
        </Text>
        {displayError ? <Text style={styles.errorText}>{displayError}</Text> : null}

        <Slider
          style={styles.slider}
          minimumValue={0}
          maximumValue={Math.max(activeStatus.duration, 1)}
          value={seeking ?? activeStatus.currentTime}
          onValueChange={setSeeking}
          onSlidingComplete={async (v) => {
            await activePlayer.seekTo(v);
            setSeeking(null);
          }}
          minimumTrackTintColor={colors.accent}
          maximumTrackTintColor={colors.trackInactive}
          thumbTintColor={colors.accent}
        />
        <View style={styles.timeRow}>
          <Text style={styles.time}>{formatTime(seeking ?? activeStatus.currentTime)}</Text>
          <Text style={styles.time}>{formatTime(activeStatus.duration)}</Text>
        </View>

        <View style={styles.controls}>
          <ControlButton icon="play-skip-back" onPress={previous} />
          <ControlButton
            icon={activeStatus.playing ? 'pause' : 'play'}
            onPress={togglePlay}
            big
          />
          <ControlButton icon="stop" onPress={stop} />
          <ControlButton icon="play-skip-forward" onPress={next} />
        </View>

        <View style={styles.modes}>
          <Pressable
            style={[styles.mode, repeat !== 'none' && styles.modeActive]}
            onPress={() => setRepeat(NEXT_LOOP[repeat])}
            accessibilityLabel={`Repetir: ${LOOP_LABEL[repeat]}`}
          >
            <View>
              <Ionicons
                name="repeat"
                size={iconSize.md}
                color={repeat === 'none' ? colors.iconInactive : colors.accent}
              />
              {repeat === 'single' && <Text style={styles.loopBadge}>1</Text>}
            </View>
          </Pressable>

          <Pressable
            style={[styles.mode, shuffle && styles.modeActive]}
            onPress={toggleShuffle}
            accessibilityLabel={shuffle ? 'Aleatório ligado' : 'Em ordem'}
          >
            <Ionicons
              name="shuffle"
              size={iconSize.md}
              color={shuffle ? colors.accent : colors.iconInactive}
            />
          </Pressable>
        </View>
      </View>

      <View style={styles.listHeader}>
        <Text style={styles.listTitle}>Lista de reprodução ({tracks.length})</Text>
        <Pressable style={styles.addButton} onPress={() => setBrowserOpen(true)}>
          <Ionicons name="folder" size={iconSize.sm} color={colors.onAccent} />
          <Text style={styles.addText}>Pastas</Text>
        </Pressable>
      </View>

      <FlatList
        data={tracks}
        scrollEnabled={draggingIndex === null}
        keyExtractor={(item, i) => `${item.uri}-${i}`}
        ListEmptyComponent={
          <Text style={styles.empty}>Toque em "📁 Pastas" para adicionar áudios.</Text>
        }
        renderItem={({ item, index }) => {
          const active = !externalTrack && index === status.currentIndex;
          return (
            <DraggableTrackRow
              item={item}
              index={index}
              active={active}
              playing={active && status.playing}
              dragging={draggingIndex === index}
              onPress={() => playAt(index)}
              onRemove={() => removeTrack(index)}
              onDragStart={() => setDraggingIndex(index)}
              onDragEnd={(to) => {
                setDraggingIndex(null);
                moveTrackRef.current(index, to);
              }}
            />
          );
        }}
      />

      <FolderBrowser visible={browserOpen} onClose={() => setBrowserOpen(false)} onAdd={addTracks} />
    </View>
  );
}

const ROW_HEIGHT = 52;
const ROW_STEP = ROW_HEIGHT + spacing.xs;

function DraggableTrackRow({
  item,
  index,
  active,
  playing,
  dragging,
  onPress,
  onRemove,
  onDragStart,
  onDragEnd,
}: {
  item: Track;
  index: number;
  active: boolean;
  playing: boolean;
  dragging: boolean;
  onPress: () => void;
  onRemove: () => void;
  onDragStart: () => void;
  onDragEnd: (toIndex: number) => void;
}) {
  const translateY = useRef(new Animated.Value(0)).current;
  const callbacksRef = useRef({ index, onDragStart, onDragEnd });
  callbacksRef.current = { index, onDragStart, onDragEnd };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        callbacksRef.current.onDragStart();
      },
      onPanResponderMove: (_, gesture) => {
        translateY.setValue(gesture.dy);
      },
      onPanResponderRelease: (_, gesture) => {
        const offset = Math.round(gesture.dy / ROW_STEP);
        translateY.setValue(0);
        callbacksRef.current.onDragEnd(callbacksRef.current.index + offset);
      },
      onPanResponderTerminate: () => {
        translateY.setValue(0);
        callbacksRef.current.onDragEnd(callbacksRef.current.index);
      },
    }),
  ).current;

  return (
    <Animated.View
      style={[
        styles.trackRow,
        active && styles.trackRowActive,
        dragging && styles.trackRowDragging,
        { transform: [{ translateY }] },
      ]}
    >
      <View {...panResponder.panHandlers} style={styles.dragHandle}>
        <Ionicons name="reorder-two" size={iconSize.md} color={colors.iconInactive} />
      </View>
      <Pressable style={styles.trackContent} onPress={onPress}>
        <Text
          style={[styles.trackRowText, active && styles.trackRowTextActive]}
          numberOfLines={1}
        >
          {playing ? '♪ ' : `${index + 1}. `}
          {item.name}
        </Text>
      </Pressable>
      <Pressable hitSlop={10} onPress={onRemove}>
        <Ionicons name="close" size={iconSize.sm} color={colors.textMuted} />
      </Pressable>
    </Animated.View>
  );
}

function ControlButton({
  icon,
  onPress,
  big,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  big?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.ctrl, big && styles.ctrlBig, pressed && { opacity: 0.6 }]}
    >
      <Ionicons
        name={icon}
        size={big ? iconSize.xl : iconSize.lg}
        color={big ? colors.onAccent : colors.text}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  loopBadge: {
    position: 'absolute',
    right: -6,
    top: -4,
    fontFamily: font.bold,
    fontSize: 10,
    color: colors.accent,
  },
  container: {
    flex: 1,
    backgroundColor: colors.background,
    paddingTop: 56,
    paddingHorizontal: spacing.xl,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  brandIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
  },
  title: {
    color: colors.accent,
    fontFamily: font.display,
    fontSize: font.title,
  },
  nowPlaying: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    padding: spacing.xl,
    marginBottom: spacing.xl,
  },
  trackName: {
    color: colors.text,
    fontFamily: font.bold,
    fontSize: font.heading,
    marginBottom: spacing.sm,
  },
  errorText: {
    color: colors.error,
    fontFamily: font.regular,
    fontSize: font.caption,
    marginBottom: spacing.sm,
  },
  slider: { marginHorizontal: -10, height: 36 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { color: colors.textMuted, fontFamily: font.regular, fontSize: font.caption },
  controls: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    marginTop: spacing.lg,
  },
  ctrl: {
    width: 52,
    height: 52,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlBig: { width: 68, height: 68, borderRadius: radius.full, backgroundColor: colors.accent },
  modes: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.md,
    marginTop: spacing.lg,
  },
  mode: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  modeActive: { backgroundColor: colors.surfaceActive },
  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  listTitle: {
    color: colors.text,
    fontFamily: font.display,
    fontSize: spacing.lg,
  },
  addButton: {
    backgroundColor: colors.accent,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  addText: { color: colors.onAccent, fontFamily: font.semibold },
  empty: {
    color: colors.textMuted,
    fontFamily: font.regular,
    textAlign: 'center',
    marginTop: spacing.xxl,
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: ROW_HEIGHT,
    paddingRight: spacing.md,
    paddingLeft: spacing.xs,
    borderRadius: radius.sm,
    marginBottom: spacing.xs,
  },
  trackRowActive: { backgroundColor: colors.card },
  trackRowDragging: {
    backgroundColor: colors.surface,
    zIndex: 10,
    elevation: 6,
  },
  dragHandle: {
    paddingHorizontal: spacing.sm,
    height: '100%',
    justifyContent: 'center',
  },
  trackContent: {
    flex: 1,
    height: '100%',
    justifyContent: 'center',
  },
  trackRowText: {
    color: colors.textSecondary,
    fontFamily: font.semibold,
    fontSize: font.body,
  },
  trackRowTextActive: { color: colors.accent, fontFamily: font.bold },
});