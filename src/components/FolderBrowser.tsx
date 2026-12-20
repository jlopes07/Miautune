import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Album, AssetField, MediaType, Query, requestPermissionsAsync } from 'expo-media-library';
import type { Track } from '../storage';
import { colors, font, spacing } from '../theme';

type Folder = { title: string; tracks: Track[] };

type Props = {
  visible: boolean;
  onClose: () => void;
  onAdd: (tracks: Track[]) => void;
};

async function loadAudioFolders(): Promise<Folder[]> {
  const albums = await Album.getAll();
  const folders = await Promise.all(
    albums.map(async (album) => {
      const assets = await new Query()
        .album(album)
        .eq(AssetField.MEDIA_TYPE, MediaType.AUDIO)
        .exeForMetadata();
      const tracks = assets.map((a) => ({ uri: a.id, name: a.filename ?? 'Sem nome' }));
      return { title: await album.getTitle(), tracks };
    }),
  );
  return folders.filter((f) => f.tracks.length > 0).sort((a, b) => a.title.localeCompare(b.title));
}

export function FolderBrowser({ visible, onClose, onAdd }: Props) {
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [denied, setDenied] = useState(false);
  const [open, setOpen] = useState<Folder | null>(null);

  useEffect(() => {
    if (!visible || folders) return;
    (async () => {
      const { granted } = await requestPermissionsAsync(false, ['audio']);
      if (!granted) return setDenied(true);
      setFolders(await loadAudioFolders());
    })();
  }, [visible, folders]);

  function close() {
    setOpen(null);
    onClose();
  }

  function add(tracks: Track[]) {
    onAdd(tracks);
    close();
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={open ? () => setOpen(null) : close}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Pressable hitSlop={10} onPress={open ? () => setOpen(null) : close}>
            <Text style={styles.back}>{open ? '‹ Pastas' : '✕'}</Text>
          </Pressable>
          <Text style={styles.title} numberOfLines={1}>{open ? open.title : 'Pastas'}</Text>
          {open ? (
            <Pressable onPress={() => add(open.tracks)}>
              <Text style={styles.action}>+ Todas</Text>
            </Pressable>
          ) : <View />}
        </View>

        {denied ? (
          <Text style={styles.info}>Permissão negada. Libere o acesso a áudio nas configurações do Android.</Text>
        ) : !folders ? (
          <ActivityIndicator style={{ marginTop: 32 }} color={colors.accent} />
        ) : open ? (
          <FlatList
            data={open.tracks}
            keyExtractor={(t) => t.uri}
            renderItem={({ item }) => (
              <Pressable style={styles.row} onPress={() => add([item])}>
                <Text style={styles.rowText} numberOfLines={1}>{item.name}</Text>
                <Text style={styles.action}>+</Text>
              </Pressable>
            )}
          />
        ) : (
          <FlatList
            data={folders}
            keyExtractor={(f) => f.title}
            ListEmptyComponent={<Text style={styles.info}>Nenhum áudio encontrado no aparelho.</Text>}
            renderItem={({ item }) => (
              <Pressable style={styles.row} onPress={() => setOpen(item)}>
                <Text style={styles.rowText} numberOfLines={1}>📁 {item.title}</Text>
                <Text style={styles.count}>{item.tracks.length}</Text>
              </Pressable>
            )}
          />
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    paddingTop: 48,
    paddingHorizontal: spacing.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
    gap: spacing.md,
  },
  back: { color: colors.accent, fontFamily: font.semibold, fontSize: font.heading },
  title: {
    flex: 1,
    color: colors.text,
    fontFamily: font.display,
    fontSize: 20,
  },
  action: {
    color: colors.accent,
    fontFamily: font.semibold,
    fontSize: 16,
  },
  info: {
    color: colors.textMuted,
    fontFamily: font.regular,
    textAlign: 'center',
    marginTop: 32,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.card,
  },
  rowText: {
    flex: 1,
    color: colors.textSecondary,
    fontFamily: font.semibold,
    fontSize: font.body,
  },
  count: { color: colors.textMuted, fontFamily: font.regular, marginLeft: spacing.md },
});
