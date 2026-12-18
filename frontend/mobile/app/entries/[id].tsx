import { useCallback, useEffect, useState } from 'react'
import { Link, useLocalSearchParams } from 'expo-router'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { AppScreen } from '@/components/AppScreen'
import { PageTitle } from '@/components/PageTitle'
import { Panel } from '@/components/Panel'
import { useAppData } from '@/context/AppDataProvider'
import { useAuth } from '@/context/AuthProvider'
import { colors } from '@/constants/theme'
import { ApiError } from '@/services/api'

export default function EntryDetailScreen() {
  const params = useLocalSearchParams<{ id: string }>()
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  const { entries, entryDetails, loadEntryDetail } = useAppData()
  const { accessToken, accountRole, clearRejectedSession } = useAuth()
  const entry = entries.find((item) => item.id === id)
  const detail = id ? entryDetails[id] : undefined
  const isApiEntry = entry?.source === 'api' || (Boolean(accessToken) && accountRole === 'owner')
  const [errorState, setErrorState] = useState<{ entryId: string; message: string } | null>(null)
  const error = errorState && errorState.entryId === id ? errorState.message : ''
  const [retryCount, setRetryCount] = useState(0)
  const [showOriginal, setShowOriginal] = useState(false)

  const refreshDetail = useCallback(async () => {
    if (!id || !isApiEntry || accountRole !== 'owner') return
    try {
      await loadEntryDetail(id, true)
      setErrorState(null)
    } catch (caught: unknown) {
      clearRejectedSession(caught)
      setErrorState({
        entryId: id,
        message: caught instanceof ApiError && caught.status === 404
          ? 'This entry could not be found in your journal.'
          : 'This entry could not be loaded. Check your connection and try again.',
      })
    }
  }, [id, isApiEntry, accountRole, loadEntryDetail, clearRejectedSession, setErrorState])

  useEffect(() => {
    if (!id || !isApiEntry || detail || accountRole !== 'owner') return
    let active = true
    loadEntryDetail(id).catch((caught: unknown) => {
      if (!active) return
      clearRejectedSession(caught)
      setErrorState({
        entryId: id,
        message: caught instanceof ApiError && caught.status === 404
          ? 'This entry could not be found in your journal.'
          : 'This entry could not be loaded. Check your connection and try again.',
      })
    })
    return () => { active = false }
  }, [id, isApiEntry, detail, accountRole, loadEntryDetail, clearRejectedSession, retryCount])

  if (accessToken && accountRole !== 'owner') {
    return (
      <AppScreen>
        <PageTitle title="Entry unavailable" description="Only the diary owner can open the full entry." />
      </AppScreen>
    )
  }

  if (id && isApiEntry && !detail && !error) {
    return (
      <AppScreen onRefresh={accountRole === 'owner' ? refreshDetail : undefined}>
        <View style={styles.titleRow}>
          <Text accessibilityRole="header" style={styles.title}>
            {entry?.title ?? 'Loading entry'}
          </Text>
          <Text style={styles.date}>{entry?.date ?? ''}</Text>
        </View>
        <Panel>
          {entry?.topics?.length ? (
            <Text style={styles.apiNoticeText}>Topics: {entry.topics.join(', ')}</Text>
          ) : null}
          <View
            accessible
            accessibilityLabel="Loading entry content"
            accessibilityRole="progressbar"
            style={styles.loadingContent}
          >
            <ActivityIndicator color={colors.teal} size="small" />
            <Text style={styles.apiNoticeText}>Loading entry content…</Text>
          </View>
        </Panel>
      </AppScreen>
    )
  }

  if (isApiEntry && !detail && error) {
    return (
      <AppScreen onRefresh={accountRole === 'owner' ? refreshDetail : undefined}>
        <PageTitle title="Entry unavailable" description="The saved entry could not be retrieved." />
        <Panel>
          <View style={styles.apiNotice}>
            <Text style={styles.apiNoticeTitle}>{error}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Retry loading entry" style={styles.button} onPress={() => { setErrorState(null); setRetryCount((count) => count + 1) }}>
              <Text style={styles.buttonText}>Try again</Text>
            </Pressable>
          </View>
        </Panel>
      </AppScreen>
    )
  }

  if (!id || (!entry && !detail && !isApiEntry)) {
    return (
      <AppScreen onRefresh={isApiEntry && accountRole === 'owner' ? refreshDetail : undefined}>
        <PageTitle title="Entry not found" description="It may have been cleared when the app restarted." />
        <Link href="/(tabs)/journal" asChild>
          <Pressable accessibilityRole="link" accessibilityLabel="Back to journal" style={styles.button}>
            <Text style={styles.buttonText}>Back to journal</Text>
          </Pressable>
        </Link>
      </AppScreen>
    )
  }

  const title = detail?.title ?? entry?.title ?? id ?? 'Diary entry'
  const createdAt = detail?.created_at ? new Date(detail.created_at) : null
  const date = createdAt && !Number.isNaN(createdAt.getTime())
    ? new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(createdAt)
    : entry?.date ?? ''
  const kind = detail?.kind ?? entry?.kind ?? 'diary'
  const content = detail?.content ?? entry?.content ?? ''
  const correctedContent = detail?.processed_content
  const hasProcessedVersion = (detail?.writing_mode === 'light_fix' || detail?.writing_mode === 'review') && Boolean(correctedContent)
  const displayedContent = hasProcessedVersion && !showOriginal ? correctedContent : content
  const mentionedAccountIds = detail?.mentioned_account_ids ?? entry?.mentionedAccountIds ?? []

  return (
    <AppScreen onRefresh={isApiEntry && accountRole === 'owner' ? refreshDetail : undefined}>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        <Text style={styles.date}>{date}</Text>
      </View>
      <Panel>
        {error ? <Text accessibilityRole="alert" style={styles.apiNoticeText}>{error}</Text> : null}
        {kind === 'letter' && detail?.recipient ? <Text style={styles.apiNoticeText}>Recipient: {detail.recipient}</Text> : null}
        {kind === 'letter' && detail?.release_date ? <Text style={styles.apiNoticeText}>Release date: {detail.release_date}</Text> : null}
        {detail?.topics.length ? <Text style={styles.apiNoticeText}>Topics: {detail.topics.join(', ')}</Text> : null}
        {kind === 'diary' && mentionedAccountIds.length > 0 ? (
          <View style={styles.mentions}>
            <Text style={styles.mentionsTitle}>Mentioned accounts · no access granted</Text>
            {mentionedAccountIds.map((accountId) => (
              <Text key={accountId} style={styles.mentionsAccount}>{accountId}</Text>
            ))}
          </View>
        ) : null}
        {hasProcessedVersion ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={showOriginal ? 'Show AI edit' : 'View Original Text'}
            onPress={() => setShowOriginal((current) => !current)}
            style={styles.originalToggle}
          >
            <Text style={styles.originalToggleText}>{showOriginal ? 'Hide Original Text' : 'View Original Text'}</Text>
          </Pressable>
        ) : null}
        <Text selectable style={styles.content}>{displayedContent}</Text>
        {detail?.disclaimer ? <Text style={styles.apiNoticeText}>{detail.disclaimer}</Text> : null}
      </Panel>
    </AppScreen>
  )
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, paddingVertical: 5 },
  title: { flex: 1, color: colors.navy, fontSize: 28, fontWeight: '700', letterSpacing: -0.5 },
  date: { paddingTop: 10, color: colors.muted, fontSize: 12, textAlign: 'right' },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  ownerView: { color: colors.muted, fontSize: 10 },
  apiNotice: { gap: 7, marginVertical: 12, padding: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 11, backgroundColor: colors.cyan },
  apiNoticeTitle: { color: colors.navy, fontSize: 13, fontWeight: '700' },
  apiNoticeText: { marginTop: 8, color: '#426C74', fontSize: 12, lineHeight: 18 },
  mentions: { gap: 5, marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: colors.cyan },
  mentionsTitle: { color: colors.muted, fontSize: 10, fontWeight: '700' },
  mentionsAccount: { color: colors.navy, fontSize: 11 },
  loadingContent: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 12 },
  content: { color: colors.ink, fontSize: 16, lineHeight: 27, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 12 },
  originalToggle: {justifyContent: 'center', width: '100%'},
  originalToggleText: { color: colors.teal, fontSize: 13, fontWeight: '700', textAlign: 'right' },
  footer: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  footerText: { color: colors.muted, fontSize: 10 },
  button: { alignItems: 'center', padding: 14, borderRadius: 11, backgroundColor: colors.cyan },
  buttonText: { color: colors.navy, fontWeight: '700' },
})
