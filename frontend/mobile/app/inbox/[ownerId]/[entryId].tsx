// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: n/a (authorized Letter of Wishes presentation)

import { useCallback, useRef, useState } from 'react'
import { Link, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { AppScreen } from '@/components/AppScreen'
import { PageTitle } from '@/components/PageTitle'
import { Panel } from '@/components/Panel'
import { useAppData } from '@/context/AppDataProvider'
import { useAuth } from '@/context/AuthProvider'
import { colors, minimumTouchTarget, spacing } from '@/constants/theme'
import type { ReleasedLetterDetail } from '@/services/api'

export default function ReleasedLetterScreen() {
  const params = useLocalSearchParams<{ ownerId?: string | string[]; entryId?: string | string[] }>()
  const ownerId = oneParam(params.ownerId)
  const entryId = oneParam(params.entryId)
  const { accessToken, clearRejectedSession } = useAuth()
  const { loadInboxLetter, markInboxLetterRead } = useAppData()
  const [letter, setLetter] = useState<ReleasedLetterDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [readError, setReadError] = useState('')
  const request = useRef<Promise<void> | null>(null)

  const load = useCallback(async () => {
    if (request.current) return request.current
    if (!accessToken || !ownerId || !entryId) {
      setError('This released letter is unavailable.')
      return
    }

    setLoading(true)
    setError('')
    setReadError('')
    const pending = (async () => {
      try {
        const detail = await loadInboxLetter(ownerId, entryId)
        setLetter(detail)
        if (!detail.read) {
          try {
            await markInboxLetterRead(ownerId, entryId)
            setLetter({ ...detail, read: true })
          } catch {
            setReadError('The letter was opened, but its read status could not be updated.')
          }
        }
      } catch (requestError) {
        clearRejectedSession(requestError)
        setError('This released letter is unavailable. Return to Inbox and try again.')
      } finally {
        setLoading(false)
        request.current = null
      }
    })()
    request.current = pending
    return pending
  }, [
    accessToken,
    clearRejectedSession,
    entryId,
    loadInboxLetter,
    markInboxLetterRead,
    ownerId,
  ])

  useFocusEffect(useCallback(() => {
    void load()
  }, [load]))

  return (
    <AppScreen onRefresh={accessToken ? load : undefined}>
      <PageTitle
        eyebrow="Letter of Wishes"
        title={letter?.title ?? 'Released letter'}
        description={letter
          ? `From ${letter.sender_name} · Released ${formatReleaseDate(letter.release_date)}`
          : 'Original letter content is shown only after release authorization.'}
      />
      <Panel>
        {loading && !letter ? (
          <Text style={styles.message}>Loading letter…</Text>
        ) : error && !letter ? (
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        ) : letter ? (
          <>
            <View style={styles.statusRow}>
              <Text style={styles.sender}>From {letter.sender_name}</Text>
              <Text style={[styles.status, letter.read ? styles.read : styles.unread]}>
                {letter.read ? 'Read' : 'Unread'}
              </Text>
            </View>
            <Text style={styles.date}>Released {formatReleaseDate(letter.release_date)}</Text>
            <Text selectable style={styles.content}>{letter.content}</Text>
            {readError ? <Text accessibilityRole="alert" style={styles.error}>{readError}</Text> : null}
            <Text style={styles.disclaimer}>{letter.disclaimer}</Text>
          </>
        ) : (
          <Text style={styles.message}>This released letter is unavailable.</Text>
        )}
        {error && letter ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <Link href="/inbox" asChild>
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Back to Inbox"
            style={styles.backButton}
          >
            <Text style={styles.backText}>Back to Inbox</Text>
          </Pressable>
        </Link>
      </Panel>
    </AppScreen>
  )
}

function oneParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

function formatReleaseDate(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'long',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, day)))
}

const styles = StyleSheet.create({
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  sender: {
    flex: 1,
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  status: {
    overflow: 'hidden',
    borderRadius: 16,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    fontSize: 11,
    fontWeight: '700',
  },
  read: {
    backgroundColor: colors.neutral,
    color: colors.neutralInk,
  },
  unread: {
    backgroundColor: colors.warning,
    color: colors.warningInk,
  },
  date: {
    color: colors.muted,
    fontSize: 12,
  },
  content: {
    color: colors.ink,
    fontSize: 15,
    lineHeight: 25,
    paddingVertical: spacing.sm,
  },
  disclaimer: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  message: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 20,
  },
  error: {
    color: colors.danger,
    fontSize: 13,
    lineHeight: 20,
  },
  backButton: {
    minHeight: minimumTouchTarget,
    justifyContent: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.md,
    borderRadius: 12,
    backgroundColor: colors.cyan,
  },
  backText: {
    color: colors.teal,
    fontSize: 13,
    fontWeight: '700',
  },
})
