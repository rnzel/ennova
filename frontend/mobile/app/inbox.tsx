// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: n/a (beneficiary Inbox interface)

import { useEffect } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { router } from 'expo-router'
import { AppScreen } from '@/components/AppScreen'
import { PageTitle } from '@/components/PageTitle'
import { Panel } from '@/components/Panel'
import { useAppData } from '@/context/AppDataProvider'
import { useAuth } from '@/context/AuthProvider'
import { colors, minimumTouchTarget, spacing } from '@/constants/theme'

export default function InboxScreen() {
  const { accessToken } = useAuth()
  const {
    inboxLetters,
    inboxLoading,
    inboxError,
    refreshInboxLetters,
  } = useAppData()

  useEffect(() => {
    if (accessToken) void refreshInboxLetters()
  }, [accessToken, refreshInboxLetters])

  return (
    <AppScreen
      onRefresh={accessToken ? refreshInboxLetters : undefined}
    >
      <PageTitle
        title="Inbox"
        description="Letters of Wishes released to you by their owners."
      />
      <Panel>
        <Text accessibilityRole="header" style={styles.sectionTitle}>Released Letters</Text>
        {inboxLoading && inboxLetters.length === 0 ? (
          <Text style={styles.message}>Loading released letters…</Text>
        ) : !accessToken ? (
          <Text style={styles.message}>Sign in to view letters shared with you.</Text>
        ) : inboxError && inboxLetters.length === 0 ? (
          <View style={styles.state}>
            <Text accessibilityRole="alert" style={styles.error}>{inboxError}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Retry loading released letters"
              onPress={() => void refreshInboxLetters()}
              style={styles.retryButton}
            >
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : inboxLetters.length === 0 ? (
          <Text style={styles.message}>No released Letters of Wishes are available.</Text>
        ) : (
          <View style={styles.letterList}>
            {inboxLetters.map((letter) => (
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`Open Letter of Wishes ${letter.title} from ${letter.sender_name}`}
                accessibilityHint={letter.read ? 'Read letter' : 'Unread letter'}
                key={`${letter.owner_id}:${letter.entry_id}`}
                onPress={() => router.push({
                  pathname: '/inbox/[ownerId]/[entryId]',
                  params: { ownerId: letter.owner_id, entryId: letter.entry_id },
                })}
                style={({ pressed }) => [styles.letterRow, pressed && styles.pressed]}
              >
                <View style={styles.letterText}>
                  <Text style={styles.letterTitle}>{letter.title}</Text>
                  <Text style={styles.sender}>From {letter.sender_name}</Text>
                  <Text style={styles.date}>Released {formatReleaseDate(letter.release_date)}</Text>
                  <Text style={styles.kind}>Letter of Wishes</Text>
                </View>
                <View style={[styles.status, letter.read ? styles.read : styles.unread]}>
                  <Text style={[styles.statusText, letter.read ? styles.readText : styles.unreadText]}>
                    {letter.read ? 'Read' : 'Unread'}
                  </Text>
                </View>
              </Pressable>
            ))}
          </View>
        )}
        {inboxError && inboxLetters.length > 0 ? (
          <Text accessibilityRole="alert" style={styles.error}>{inboxError}</Text>
        ) : null}
      </Panel>
      {inboxLetters.length > 0 ? (
        <Panel>
          <Text style={styles.disclaimer}>{inboxLetters[0].disclaimer}</Text>
        </Panel>
      ) : null}
    </AppScreen>
  )
}

function formatReleaseDate(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)))
}

const styles = StyleSheet.create({
  sectionTitle: {
    color: colors.navy,
    fontSize: 17,
    fontWeight: '700',
  },
  letterList: {
    gap: spacing.sm,
  },
  letterRow: {
    minHeight: minimumTouchTarget,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingVertical: spacing.sm,
  },
  letterText: {
    flex: 1,
    gap: spacing.xs,
  },
  letterTitle: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  sender: {
    color: colors.muted,
    fontSize: 13,
  },
  date: {
    color: colors.muted,
    fontSize: 12,
  },
  kind: {
    color: colors.teal,
    fontSize: 12,
    fontWeight: '700',
  },
  status: {
    borderRadius: 16,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  read: {
    backgroundColor: colors.neutral,
  },
  unread: {
    backgroundColor: colors.warning,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  readText: {
    color: colors.neutralInk,
  },
  unreadText: {
    color: colors.warningInk,
  },
  message: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 20,
  },
  state: {
    gap: spacing.sm,
  },
  error: {
    color: colors.danger,
    fontSize: 13,
    lineHeight: 20,
  },
  retryButton: {
    minHeight: minimumTouchTarget,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.md,
    borderRadius: 12,
    backgroundColor: colors.cyan,
  },
  retryText: {
    color: colors.teal,
    fontSize: 13,
    fontWeight: '700',
  },
  disclaimer: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
  },
  pressed: {
    opacity: 0.75,
  },
})
