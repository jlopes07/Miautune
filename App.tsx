import { useEffect, useRef, useState } from 'react';
import { FlatList, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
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

const NEXT_LOOP: Record<AudioPlaylistLoopMode, AudioPlaylistLoopMode> = {
  none: 'all',
  all: 'single',
  single: 'none',
};

const LOOP_LABEL: Record<AudioPlaylistLoopMode, string> = {
  none: '🔁 Desligado',
  all: '🔁 Todas',
  single: '🔂 Uma',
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
  const [tracks, setTracks] = useState<Track[]>(loadTracks);
  const [repeat, setRepeat] = useState<AudioPlaylistLoopMode>('none');
  const [shuffle, setShuffle] = useState(false);
  const [browserOpen, setBrowserOpen] = useState(false);
  const [seeking, setSeeking] = useState<number | null>(null);
  const [externalTrack, setExternalTrack] = useState<Track | null>(null);
  const [error, setError] = useState<string | null>(null);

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
  const displayError = error ?? (statusError ? `${statusError.message ?? 'Erro de áudio'} (${statusError.code ?? '?'})` : null);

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

  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      <Text style={styles.title}>Miautune</Text>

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
          minimumTrackTintColor={ACCENT}
          maximumTrackTintColor="#332d45"
          thumbTintColor={ACCENT}
        />
        <View style={styles.timeRow}>
          <Text style={styles.time}>{formatTime(seeking ?? activeStatus.currentTime)}</Text>
          <Text style={styles.time}>{formatTime(activeStatus.duration)}</Text>
        </View>

        <View style={styles.controls}>
          <ControlButton label="⏮" onPress={previous} />
          <ControlButton label={activeStatus.playing ? '⏸' : '▶'} onPress={togglePlay} big />
          <ControlButton label="⏹" onPress={stop} />
          <ControlButton label="⏭" onPress={next} />
        </View>

        <View style={styles.modes}>
          <Pressable style={[styles.mode, repeat !== 'none' && styles.modeActive]} onPress={() => setRepeat(NEXT_LOOP[repeat])}>
            <Text style={styles.modeText}>{LOOP_LABEL[repeat]}</Text>
          </Pressable>
          <Pressable style={[styles.mode, shuffle && styles.modeActive]} onPress={toggleShuffle}>
            <Text style={styles.modeText}>🔀 {shuffle ? 'Aleatório' : 'Em ordem'}</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.listHeader}>
        <Text style={styles.listTitle}>Lista de reprodução ({tracks.length})</Text>
        <Pressable style={styles.addButton} onPress={() => setBrowserOpen(true)}>
          <Text style={styles.addText}>📁 Pastas</Text>
        </Pressable>
      </View>

      <FlatList
        data={tracks}
        keyExtractor={(item, i) => `${item.uri}-${i}`}
        ListEmptyComponent={<Text style={styles.empty}>Toque em "📁 Pastas" para adicionar áudios.</Text>}
        renderItem={({ item, index }) => {
          const active = !externalTrack && index === status.currentIndex;
          return (
            <Pressable style={[styles.trackRow, active && styles.trackRowActive]} onPress={() => playAt(index)}>
              <Text style={[styles.trackRowText, active && styles.trackRowTextActive]} numberOfLines={1}>
                {active && status.playing ? '♪ ' : `${index + 1}. `}
                {item.name}
              </Text>
              <Pressable hitSlop={10} onPress={() => removeTrack(index)}>
                <Text style={styles.remove}>✕</Text>
              </Pressable>
            </Pressable>
          );
        }}
      />

      <FolderBrowser visible={browserOpen} onClose={() => setBrowserOpen(false)} onAdd={addTracks} />
    </View>
  );
}

function ControlButton({ label, onPress, big }: { label: string; onPress: () => void; big?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.ctrl, big && styles.ctrlBig, pressed && { opacity: 0.6 }]}
    >
      <Text style={[styles.ctrlText, big && styles.ctrlTextBig]}>{label}</Text>
    </Pressable>
  );
}

const ACCENT = '#a78bfa';

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#121018', paddingTop: 56, paddingHorizontal: 20 },
  title: { color: ACCENT, fontSize: 28, fontWeight: '800', marginBottom: 16 },
  nowPlaying: { backgroundColor: '#1e1a29', borderRadius: 20, padding: 20, marginBottom: 20 },
  trackName: { color: '#fff', fontSize: 18, fontWeight: '600', marginBottom: 8 },
  errorText: { color: '#ff8a8a', fontSize: 12, marginBottom: 8 },
  slider: { marginHorizontal: -10, height: 36 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { color: '#9a93b0', fontSize: 12 },
  controls: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', marginTop: 16 },
  ctrl: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#2a2438', alignItems: 'center', justifyContent: 'center' },
  ctrlBig: { width: 68, height: 68, borderRadius: 34, backgroundColor: ACCENT },
  ctrlText: { color: '#fff', fontSize: 20 },
  ctrlTextBig: { color: '#121018', fontSize: 28 },
  modes: { flexDirection: 'row', justifyContent: 'center', gap: 12, marginTop: 16 },
  mode: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 16, backgroundColor: '#2a2438' },
  modeActive: { backgroundColor: '#4c3d7a' },
  modeText: { color: '#fff', fontSize: 14 },
  listHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  listTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  addButton: { backgroundColor: ACCENT, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 14 },
  addText: { color: '#121018', fontWeight: '700' },
  empty: { color: '#9a93b0', textAlign: 'center', marginTop: 24 },
  trackRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 12, borderRadius: 12, marginBottom: 4 },
  trackRowActive: { backgroundColor: '#1e1a29' },
  trackRowText: { flex: 1, color: '#d6d1e6', fontSize: 15 },
  trackRowTextActive: { color: ACCENT, fontWeight: '700' },
  remove: { color: '#9a93b0', fontSize: 16, paddingLeft: 12 },
});
