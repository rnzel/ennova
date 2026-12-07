import { Link } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { colors } from '@/constants/theme'
import type { DiaryEntry } from '@/types'

export function MemoryRow({ entry }: { entry: DiaryEntry }) {
  return (
    <Link href={{ pathname: '/entries/[id]', params: { id: entry.id } }} asChild>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${entry.title}, ${entry.date}`}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View style={styles.copy}>
          <Text numberOfLines={1} style={styles.title}>{entry.title}</Text>
          <Text numberOfLines={1} style={styles.date}>{entry.date}</Text>
        </View>
      </Pressable>
    </Link>
  )
}

const styles = StyleSheet.create({
  row: {
    width: '100%',
    alignSelf: 'stretch',
    minHeight: 62,
    justifyContent: 'center',
    marginTop: 26,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  copy: {
    width: '100%',
    minWidth: 0,
    gap: 5,
    paddingLeft: 10,
    marginBottom: 5,
    borderLeftWidth: 2,
    borderLeftColor: colors.teal,
  },
  title: {
    width: '100%',
    color: colors.muted,
    fontSize: 14,
    fontWeight: '700',
  },
  date: {
    width: '100%',
    paddingBottom: 10,
    color: colors.muted,
    fontSize: 10,
  },
  pressed: {
    opacity: 0.7,
  },
})
