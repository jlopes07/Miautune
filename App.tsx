import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as DocumentPicker from 'expo-document-picker';
import {
  AudioPlaylistLoopMode,
  useAudioPlaylist,
  useAudioPlaylistStatus,
} from 'expo-audio';

type Track = { uri: string; name: string };

const NEXT_LOOP: Record<AudioPlaylistLoopMode, AudioPlaylistLoopMode> = {
  none: 'all',
  all: 'single',
  single: 'none',
};

const LOOP_LABEL: Record<AudioPlaylistLoopMode, string> = {
  none: '🔁 Repetir: desligado',
  all: '🔁 Repetir: todas',
  single: '🔂 Repetir: uma',
};

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function App() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const playlist = useAudioPlaylist({ loop: 'none' });
  const status = useAudioPlaylistStatus(playlist);

  const current = tracks[status.currentIndex];
  const progress = status.duration > 0 ? status.currentTime / status.duration : 0;

  async function addFiles() {
    const result = await DocumentPicker.getDocumentAsync({
      type: 'audio/*',
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (result.canceled) return;
    const newTracks = result.assets.map((a) => ({ uri: a.uri, name: a.name }));
    newTracks.forEach((t) => playlist.add({ uri: t.uri }));
    setTracks((prev) => [...prev, ...newTracks]);
  }

  function removeTrack(index: number) {
    playlist.remove(index);
    setTracks((prev) => prev.filter((_, i) => i !== index));
  }

  function togglePlay() {
    if (tracks.length === 0) return;
    if (status.playing) playlist.pause();
    else playlist.play();
  }

  function stop() {
    playlist.pause();
    playlist.seekTo(0);
  }

  function playAt(index: number) {
    playlist.skipTo(index);
    playlist.play();
  }

  function cycleLoop() {
    playlist.loop = NEXT_LOOP[status.loop];
  }

  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      <Text style={styles.title}>Miautune</Text>

      <View style={styles.nowPlaying}>
        <Text style={styles.trackName} numberOfLines={1}>
          {current ? current.name : 'Nenhuma música'}
        </Text>
        <View style={styles.progressBar}>
          <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
        </View>
        <View style={styles.timeRow}>
          <Text style={styles.time}>{formatTime(status.currentTime)}</Text>
          <Text style={styles.time}>{formatTime(status.duration)}</Text>
        </View>

        <View style={styles.controls}>
          <ControlButton label="⏮" onPress={() => playlist.previous()} />
          <ControlButton label={status.playing ? '⏸' : '▶'} onPress={togglePlay} big />
          <ControlButton label="⏹" onPress={stop} />
          <ControlButton label="⏭" onPress={() => playlist.next()} />
        </View>

        <Pressable
          style={[styles.loopButton, status.loop !== 'none' && styles.loopActive]}
          onPress={cycleLoop}
        >
          <Text style={styles.loopText}>{LOOP_LABEL[status.loop]}</Text>
        </Pressable>
      </View>

      <View style={styles.listHeader}>
        <Text style={styles.listTitle}>Lista de reprodução ({tracks.length})</Text>
        <Pressable style={styles.addButton} onPress={addFiles}>
          <Text style={styles.addText}>+ Adicionar</Text>
        </Pressable>
      </View>

      <FlatList
        data={tracks}
        keyExtractor={(item, i) => `${item.uri}-${i}`}
        ListEmptyComponent={
          <Text style={styles.empty}>Toque em "+ Adicionar" para escolher arquivos de áudio.</Text>
        }
        renderItem={({ item, index }) => {
          const active = index === status.currentIndex;
          return (
            <Pressable
              style={[styles.trackRow, active && styles.trackRowActive]}
              onPress={() => playAt(index)}
            >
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
  trackName: { color: '#fff', fontSize: 18, fontWeight: '600', marginBottom: 16 },
  progressBar: { height: 6, backgroundColor: '#332d45', borderRadius: 3, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: ACCENT },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  time: { color: '#9a93b0', fontSize: 12 },
  controls: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', marginTop: 16 },
  ctrl: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#2a2438', alignItems: 'center', justifyContent: 'center' },
  ctrlBig: { width: 68, height: 68, borderRadius: 34, backgroundColor: ACCENT },
  ctrlText: { color: '#fff', fontSize: 20 },
  ctrlTextBig: { color: '#121018', fontSize: 28 },
  loopButton: { marginTop: 16, alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 16, borderRadius: 16, backgroundColor: '#2a2438' },
  loopActive: { backgroundColor: '#4c3d7a' },
  loopText: { color: '#fff', fontSize: 14 },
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
