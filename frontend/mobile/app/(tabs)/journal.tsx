// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (journal UI)

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'expo-router'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { AppScreen } from '@/components/AppScreen'
import { PageTitle } from '@/components/PageTitle'
import { WriteEntryButton } from '@/components/WriteEntryButton'
import { useAppData } from '@/context/AppDataProvider'
import { useAuth } from '@/context/AuthProvider'
import { colors, spacing } from '@/constants/theme'
import type { DiaryEntry } from '@/types'

type JournalCategory = 'diary' | 'letter'

export default function JournalScreen() {
  const { entries, refreshEntries, entriesLoading, entriesError } = useAppData()
  const { accountRole } = useAuth()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<JournalCategory>('diary')
  const filtered = useMemo(
    () => entries
      .filter((entry) => {
        if (entry.kind !== category) return false
        const text = `${entry.title} ${entry.summary}`.toLowerCase()
        return text.includes(query.toLowerCase())
      })
      .sort((left, right) => entryTimestamp(right) - entryTimestamp(left)),
    [entries, query, category],
  )

  return (
    <AppScreen floatingAction={accountRole === 'beneficiary' ? undefined : <WriteEntryButton variant="floating" />}>
      <PageTitle
        title="Journal"
        description="Your private collection of memories, notes, and letters."
      />
      {accountRole === 'beneficiary' ? (
        <View style={styles.status}>
          <Text style={styles.statusText}>
            Permitted memories are explored through answers controlled by the owner’s policy.
          </Text>
          <Link href="/assistant" style={styles.retryText}>Open assistant</Link>
        </View>
      ) : null}
      <View style={styles.categories}>
        {([
          ['diary', 'Diary'],
          ['letter', 'Letter'],
        ] as const).map(([kind, label]) => (
          <Pressable
            key={kind}
            accessibilityRole="button"
            accessibilityState={{ selected: category === kind }}
            onPress={() => setCategory(kind)}
            style={[styles.categoryButton, category === kind && styles.categoryButtonSelected]}
          >
            <Text style={[styles.categoryLabel, category === kind && styles.categoryLabelSelected]}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        accessibilityLabel="Search entries"
        onChangeText={setQuery}
        placeholder="Search your journal"
        placeholderTextColor={colors.muted}
        style={styles.search}
        value={query}
      />
      {entriesLoading ? (
        <View style={styles.status}><Text style={styles.statusText}>Loading entries…</Text></View>
      ) : null}
      {entriesError ? (
        <View style={styles.status}>
          <Text style={styles.statusText}>{entriesError}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry loading entries"
            style={styles.retryButton}
            onPress={() => void refreshEntries()}
          >
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : null}
      <View style={styles.list}>
        {filtered.map((entry) => <JournalEntryCard entry={entry} key={entry.id} />)}
        {!entriesLoading && !entriesError && filtered.length === 0 && accountRole !== 'beneficiary' && (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>
              {entries.length === 0 ? 'Your journal is empty' : 'No entries found'}
            </Text>
            <Text style={styles.emptyText}>
              {entries.length === 0
                ? 'Write a new entry to add your first memory.'
                : 'Try a different search.'}
            </Text>
          </View>
        )}
      </View>
    </AppScreen>
  )
}

function entryTimestamp(entry: DiaryEntry) {
  const timestamp = Date.parse(entry.createdAt ?? entry.date)
  return Number.isNaN(timestamp) ? 0 : timestamp
}

function JournalEntryCard({ entry }: { entry: DiaryEntry }) {
  const { entryDetails, loadEntryDetail } = useAppData()
  const detail = entryDetails[entry.id]
  const [previewUnavailable, setPreviewUnavailable] = useState(false)

  useEffect(() => {
    if (entry.source !== 'api' || detail || previewUnavailable) return
    let active = true
    loadEntryDetail(entry.id).catch(() => {
      if (active) setPreviewUnavailable(true)
    })
    return () => { active = false }
  }, [detail, entry.id, entry.source, loadEntryDetail, previewUnavailable])

  const preview = entry.source === 'api'
    ? detail?.content || (previewUnavailable ? 'Preview unavailable.' : 'Loading preview…')
    : entry.summary || entry.content

  return (
    <View style={styles.entryCard}>
      <Link href={{ pathname: '/entries/[id]', params: { id: entry.id } }} asChild>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={`${entry.title || 'Journal entry'}, ${entry.date}`}
          style={({ pressed }) => [styles.entryCardPressable, pressed && styles.entryCardPressed]}
        >
          <View style={styles.entryHeader}>
            {entry.title ? <Text numberOfLines={1} style={styles.entryTitle}>{entry.title}</Text> : <View style={styles.entryTitleSpacer} />}
            <Text numberOfLines={1} style={styles.entryDate}>{entry.date}</Text>
          </View>
          <Text numberOfLines={2} style={styles.entryPreview}>{preview}</Text>
        </Pressable>
      </Link>
    </View>
  )
}

const styles = StyleSheet.create({
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    backgroundColor: colors.surface,
  },
  statusText: {
    flex: 1,
    color: colors.muted,
    fontSize: 12,
  },
  retryText: {
    color: colors.teal,
    fontSize: 12,
    fontWeight: '700',
  },
  retryButton: {
    minHeight: 44,
    justifyContent: 'center',
  },
  categories: {
    flexDirection: 'row',
    gap: 10,
  },
  categoryButton: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  categoryButtonSelected: {
    borderColor: colors.teal,
    backgroundColor: colors.teal,
  },
  categoryLabel: {
    color: colors.navy,
    fontSize: 12,
    fontWeight: '700',
  },
  categoryLabelSelected: {
    color: colors.surface,
  },
  search: {
    minHeight: 46,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontSize: 13,
  },
  list: {
    paddingBottom: spacing.xl + 76,
    gap: 12,
  },
  entryCard: {
    width: '100%',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    padding: 16,
    backgroundColor: colors.surface,
    overflow: 'hidden',
  },
  entryCardPressable: {
    minHeight: 88,
    justifyContent: 'center',
    gap: 8,
    padding: 18,
  },
  entryCardPressed: {
    opacity: 0.75,
  },
  entryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 4,
  },
  entryTitle: {
    flex: 1,
    minWidth: 0,
    color: colors.navy,
    fontSize: 15,
    fontWeight: '700',
  },
  entryTitleSpacer: {
    flex: 1,
  },
  entryDate: {
    flexShrink: 0,
    color: colors.muted,
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'right',
  },
  entryPreview: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
  },
  empty: {
    alignItems: 'center',
    gap: 6,
    padding: spacing.xl,
  },
  emptyTitle: {
    color: colors.navy,
    fontSize: 15,
    fontWeight: '700',
  },
  emptyText: {
    color: colors.muted,
    fontSize: 12,
    textAlign: 'center',
  },
})
