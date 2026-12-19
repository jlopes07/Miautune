import Storage from 'expo-sqlite/kv-store';

export type Track = { uri: string; name: string };

const KEY = 'playlist';

export function loadTracks(): Track[] {
  try {
    return JSON.parse(Storage.getItemSync(KEY) ?? '[]');
  } catch {
    return [];
  }
}

export function saveTracks(tracks: Track[]) {
  Storage.setItemSync(KEY, JSON.stringify(tracks));
}
