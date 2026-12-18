// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: n/a (interface)

import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router'
import { Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { ActionButton } from '@/components/ActionButton'
import { AppScreen } from '@/components/AppScreen'
import { useAppData } from '@/context/AppDataProvider'
import { useAuth } from '@/context/AuthProvider'
import { colors, spacing } from '@/constants/theme'
import { apiRequest, ApiError, type ApiEntry, type ApiEntryDetail, type BeneficiaryRecipient, type WritingModeResult } from '@/services/api'
import {
  isPastReleaseDate,
  isPolicyPersonId,
  isValidReleaseDate,
} from '@/services/policySource'
import type { WritingMode } from '@/types'

const writingModes: WritingMode[] = ['Verbatim', 'Light fix', 'Review']

export default function NewEntryScreen({ kind: fixedKind }: { kind?: 'diary' | 'letter' }) {
  const { kind: initialKind } = useLocalSearchParams<{ kind?: string }>()
  const {
    addEntry,
    refreshEntries,
    policyFrozen,
    clearPolicyPublishOutcome,
  } = useAppData()
  const { accessToken, clearRejectedSession } = useAuth()
  const safeAreaBottomInset = useContext(SafeAreaInsetsContext)?.bottom ?? 0
  const [keyboardVisible, setKeyboardVisible] = useState(false)
  const bottomInset = keyboardVisible ? 0 : safeAreaBottomInset
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [writingMode, setWritingMode] = useState<WritingMode>('Verbatim')
  const entryKind = fixedKind ?? (initialKind === 'letter' ? 'letter' : 'diary')
  const [recipient, setRecipient] = useState('')
  const [releaseDate, setReleaseDate] = useState('')
  const [mentionedAccountIds, setMentionedAccountIds] = useState<string[]>([])
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [processedResult, setProcessedResult] = useState<ApiEntry | null>(null)
  const [lightFixSuggestion, setLightFixSuggestion] = useState<string | null>(null)
  const [suggestionMode, setSuggestionMode] = useState<'light_fix' | 'review'>('light_fix')
  const [writingSuggestions, setWritingSuggestions] = useState<string[]>([])
  const [reviewResolution, setReviewResolution] = useState<'accepted' | 'rejected' | null>(null)
  const [retryEntryId, setRetryEntryId] = useState<string | null>(null)
  const [retryMode, setRetryMode] = useState<'light_fix' | 'review' | null>(null)
  const [entrySaved, setEntrySaved] = useState(false)
  const [discardModalVisible, setDiscardModalVisible] = useState(false)
  const savingRef = useRef(false)
  const savedEntryRef = useRef(false)
  const discardModalOpen = useRef(false)
  const pendingRepeatNavigationRef = useRef<(() => void) | null>(null)
  const cancelInProgress = useRef(false)
  const currentFormSnapshot = JSON.stringify({
    title,
    content,
    entryKind,
    writingMode,
    recipient,
    releaseDate,
    mentionedAccountIds,
    tags: content.match(/#[A-Za-z0-9_-]+/g) ?? [],
  })
  const [initialFormSnapshot, setInitialFormSnapshot] = useState(currentFormSnapshot)
  const initialFormSnapshotRef = useRef(initialFormSnapshot)
  const currentFormSnapshotRef = useRef(currentFormSnapshot)
  useLayoutEffect(() => {
    currentFormSnapshotRef.current = currentFormSnapshot
    initialFormSnapshotRef.current = initialFormSnapshot
  }, [currentFormSnapshot, initialFormSnapshot])
  usePreventRemove(
    currentFormSnapshot !== initialFormSnapshot || isSaving,
    ({ repeat }) => {
      if (savingRef.current) return
      if (discardModalOpen.current) return
      if (currentFormSnapshotRef.current === initialFormSnapshotRef.current) {
        repeat()
        return
      }
      pendingRepeatNavigationRef.current = repeat
      discardModalOpen.current = true
      setDiscardModalVisible(true)
    },
  )

  const markFormSaved = (snapshot: string) => {
    initialFormSnapshotRef.current = snapshot
    setInitialFormSnapshot(snapshot)
  }

  const stayInEditor = () => {
    if (!discardModalOpen.current) return
    discardModalOpen.current = false
    pendingRepeatNavigationRef.current = null
    cancelInProgress.current = false
    setDiscardModalVisible(false)
  }

  const discardChanges = () => {
    if (!discardModalOpen.current) return
    const repeat = pendingRepeatNavigationRef.current
    if (!repeat) {
      stayInEditor()
      return
    }
    const currentSnapshot = currentFormSnapshotRef.current
    initialFormSnapshotRef.current = currentSnapshot
    setInitialFormSnapshot(currentSnapshot)
    discardModalOpen.current = false
    pendingRepeatNavigationRef.current = null
    cancelInProgress.current = true
    setDiscardModalVisible(false)
    repeat()
  }

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const showSubscription = Keyboard.addListener(showEvent, () => setKeyboardVisible(true))
    const hideSubscription = Keyboard.addListener(hideEvent, () => setKeyboardVisible(false))
    return () => {
      showSubscription.remove()
      hideSubscription.remove()
    }
  }, [])

  const cancelEntry = () => {
    if (cancelInProgress.current || savingRef.current) return
    cancelInProgress.current = true
    router.back()
  }

  const continueAfterSave = () => {
    setEntrySaved(true)
    router.replace('/(tabs)/journal')
  }

  const save = async (confirmedLightFix?: string) => {
    if (savingRef.current || savedEntryRef.current || entrySaved) return
    const submittedFormSnapshot = currentFormSnapshot
    const body = content
    const trimmedTitle = title.trim()
    const trimmedRecipient = recipient.trim()
    if (!trimmedTitle || !body) return
    if (entryKind === 'letter' && (!trimmedRecipient || !releaseDate)) {
      setError('Letters require a recipient and release date.')
      return
    }
    if (entryKind === 'letter' && !isPolicyPersonId(trimmedRecipient)) {
      setError('Use a valid lowercase person ID from the invitation.')
      return
    }
    if (entryKind === 'letter' && !isValidReleaseDate(releaseDate)) {
      setError('Enter a real release date in YYYY-MM-DD format.')
      return
    }
    if (entryKind === 'letter' && policyFrozen) {
      setError('This policy is frozen and can no longer be changed.')
      return
    }
    setError('')
    clearPolicyPublishOutcome()
    if (!accessToken) {
      addEntry({
        title: trimmedTitle,
        content: body,
        summary: body.slice(0, 150),
        writingMode,
        kind: entryKind,
      })
      markFormSaved(submittedFormSnapshot)
      router.replace('/(tabs)/journal')
      return
    }

    if ((writingMode === 'Light fix' || writingMode === 'Review') && confirmedLightFix === undefined) {
      Keyboard.dismiss()
      savingRef.current = true
      setIsSaving(true)
      try {
        const preview = await apiRequest<WritingModeResult>('/writing-mode-preview', {
          method: 'POST', token: accessToken, body: { content: body, writing_mode: writingMode === 'Review' ? 'review' : 'light_fix' },
        })
        setSuggestionMode(writingMode === 'Review' ? 'review' : 'light_fix')
        setWritingSuggestions(preview.suggestions ?? [])
        setLightFixSuggestion(preview.processed_content ?? '')
      } catch (caught) {
        clearRejectedSession(caught)
        setError(caught instanceof ApiError ? caught.message : 'The AI edit could not be prepared. Try again.')
      } finally {
        savingRef.current = false
        setIsSaving(false)
      }
      return
    }

    const entryId = trimmedTitle
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9.-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || `entry-${Date.now()}`
    const submittedMode = writingMode === 'Light fix' ? 'light_fix' : writingMode.toLowerCase() as 'verbatim' | 'light_fix' | 'review'

    savingRef.current = true
    setIsSaving(true)
    let shouldContinueAfterSave = false
    try {
      const created = await apiRequest<ApiEntry>('/entries', {
        method: 'POST',
        token: accessToken,
        body: {
          entry_id: entryId,
          title: trimmedTitle,
          kind: entryKind,
          content: body,
          writing_mode: submittedMode,
          ...(confirmedLightFix !== undefined ? { processed_content: confirmedLightFix } : {}),
          ...(entryKind === 'diary' ? { mentioned_account_ids: mentionedAccountIds } : {}),
          ...(entryKind === 'letter'
            ? {
                confirmed: true,
                recipient_id: trimmedRecipient,
                scheduled_release_date: releaseDate,
              }
            : {}),
        },
      })
      savedEntryRef.current = true
      markFormSaved(submittedFormSnapshot)
      setEntrySaved(true)
      setProcessedResult(created)
      if (confirmedLightFix !== undefined) setLightFixSuggestion(null)
      try {
        await refreshEntries()
      } catch (refreshError) {
        clearRejectedSession(refreshError)
        setError('The entry was saved, but the journal could not be refreshed.')
        return
      }
      if (writingMode === 'Verbatim') shouldContinueAfterSave = true
    } catch (caught) {
      clearRejectedSession(caught)
      if (submittedMode !== 'verbatim' && caught instanceof ApiError && caught.code === 'ai_service_unavailable') {
        try {
          const existing = await apiRequest<ApiEntryDetail>(`/entries/${encodeURIComponent(entryId)}`, { token: accessToken })
          if (existing.content === body) {
            savedEntryRef.current = true
            setEntrySaved(true)
            markFormSaved(submittedFormSnapshot)
            setRetryEntryId(entryId)
            setRetryMode(submittedMode)
            await refreshEntries().catch(() => undefined)
          }
        } catch {
          // Leave the editor intact when the original cannot be verified.
        }
      }
      setError(
        entryKind === 'letter' && caught instanceof ApiError && caught.status === 409
          ? 'A letter with this title already exists.'
          : caught instanceof ApiError
            ? caught.message
            : 'The entry could not be saved.',
      )
    } finally {
      savingRef.current = false
      setIsSaving(false)
    }
    if (shouldContinueAfterSave) continueAfterSave()
  }

  const retryProcessing = async () => {
    if (!retryEntryId || !retryMode || !accessToken || savingRef.current) return
    savingRef.current = true
    setIsSaving(true)
    setError('')
    try {
      const result = await apiRequest<WritingModeResult>(
        `/entries/${encodeURIComponent(retryEntryId)}/writing-mode`,
        { method: 'POST', token: accessToken, body: { writing_mode: retryMode } },
      )
      setProcessedResult({
        entry_id: retryEntryId,
        kind: entryKind,
        created_at: new Date().toISOString(),
        topics: [],
        ...result,
      })
      setRetryEntryId(null)
      setRetryMode(null)
      await refreshEntries()
    } catch (caught) {
      clearRejectedSession(caught)
      setError(caught instanceof ApiError ? caught.message : 'Writing mode processing failed. Try again.')
    } finally {
      savingRef.current = false
      setIsSaving(false)
    }
  }

  const resolveReview = async (resolution: 'accept' | 'reject') => {
    const reviewId = processedResult?.review_id
    if (!reviewId || !accessToken || savingRef.current || reviewResolution) return
    savingRef.current = true
    setIsSaving(true)
    setError('')
    try {
      const result = await apiRequest<{ status: 'accepted' | 'rejected' }>(
        `/writing-reviews/${encodeURIComponent(reviewId)}/${resolution}`,
        { method: 'POST', token: accessToken },
      )
      setReviewResolution(result.status)
    } catch (caught) {
      clearRejectedSession(caught)
      setError(caught instanceof ApiError ? caught.message : 'The review could not be resolved. Try again.')
    } finally {
      savingRef.current = false
      setIsSaving(false)
    }
  }

  return (
    <EntryComposer
      accessToken={accessToken}
      bottomInset={bottomInset}
      keyboardVisible={keyboardVisible}
      discardModalVisible={discardModalVisible}
      entryKind={entryKind}
      policyFrozen={policyFrozen}
      content={content}
      error={error}
      entrySaved={entrySaved}
      isSaving={isSaving}
      onChangeRecipient={setRecipient}
      onChangeReleaseDate={setReleaseDate}
      onCancel={cancelEntry}
      onDiscardChanges={discardChanges}
      onChangeTitle={setTitle}
      onContinue={continueAfterSave}
      onAcceptReview={() => { void resolveReview('accept') }}
      onRejectReview={() => { void resolveReview('reject') }}
      onSave={save}
      onRetryProcessing={retryProcessing}
      onStayInEditor={stayInEditor}
      onSetContent={setContent}
      onSetWritingMode={setWritingMode}
      processedResult={processedResult}
      retryAvailable={Boolean(retryEntryId)}
      reviewResolution={reviewResolution}
      title={title}
      recipient={recipient}
      releaseDate={releaseDate}
      mentionedAccountIds={mentionedAccountIds}
      onChangeMentionedAccountIds={setMentionedAccountIds}
      writingMode={writingMode}
      lightFixSuggestion={lightFixSuggestion}
      suggestionMode={suggestionMode}
      writingSuggestions={writingSuggestions}
      onBackToEdit={() => setLightFixSuggestion(null)}
      onConfirmLightFix={() => {
        const suggestion = lightFixSuggestion
        if (suggestion === null) return
        void save(suggestion)
      }}
    />
  )
}

type EntryComposerProps = {
  accessToken: string | null
  bottomInset: number
  keyboardVisible: boolean
  discardModalVisible: boolean
  entryKind: 'diary' | 'letter'
  policyFrozen: boolean
  content: string
  error: string
  entrySaved: boolean
  isSaving: boolean
  onChangeRecipient: (recipient: string) => void
  onChangeReleaseDate: (date: string) => void
  onCancel: () => void
  onDiscardChanges: () => void
  onChangeTitle: (title: string) => void
  onContinue: () => void
  onAcceptReview: () => void
  onRejectReview: () => void
  onSave: () => void
  onRetryProcessing: () => void
  onStayInEditor: () => void
  onSetContent: (content: string) => void
  onSetWritingMode: (mode: WritingMode) => void
  processedResult: ApiEntry | null
  reviewResolution: 'accepted' | 'rejected' | null
  retryAvailable: boolean
  title: string
  recipient: string
  releaseDate: string
  mentionedAccountIds: string[]
  onChangeMentionedAccountIds: (accountIds: string[]) => void
  writingMode: WritingMode
  lightFixSuggestion: string | null
  suggestionMode: 'light_fix' | 'review'
  writingSuggestions: string[]
  onBackToEdit: () => void
  onConfirmLightFix: () => void
}

function EntryComposer({
  accessToken,
  bottomInset,
  keyboardVisible,
  discardModalVisible,
  entryKind,
  policyFrozen,
  content,
  error,
  entrySaved,
  isSaving,
  onChangeRecipient,
  onChangeReleaseDate,
  onCancel,
  onDiscardChanges,
  onChangeTitle,
  onContinue,
  onAcceptReview,
  onRejectReview,
  onSave,
  onRetryProcessing,
  onStayInEditor,
  onSetContent,
  onSetWritingMode,
  processedResult,
  reviewResolution,
  retryAvailable,
  title,
  recipient,
  releaseDate,
  mentionedAccountIds,
  onChangeMentionedAccountIds,
  writingMode,
  lightFixSuggestion,
  suggestionMode,
  writingSuggestions,
  onBackToEdit,
  onConfirmLightFix,
}: EntryComposerProps) {
  const [modePickerVisible, setModePickerVisible] = useState(false)
  const [letterSaveVisible, setLetterSaveVisible] = useState(false)
  const [mentionPickerVisible, setMentionPickerVisible] = useState(false)
  const today = new Intl.DateTimeFormat('en', { dateStyle: 'full' }).format(new Date())

  return (
    <AppScreen contentBottomPadding={keyboardVisible ? 0 : spacing.xs} scroll={false}>
      <View style={styles.diaryScreen}>
        <View style={styles.diaryHeader}>
            <Text style={styles.diaryDate}>{today}</Text>
          <View style={styles.headerActions}>
            {entryKind === 'diary' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={mentionedAccountIds.length ? `Mention people, ${mentionedAccountIds.length} selected` : 'Mention people'}
                accessibilityHint="Choose people to mention in this diary entry"
                onPress={() => setMentionPickerVisible(true)}
                style={styles.mentionIconButton}
              >
                <SymbolView
                  name={{ ios: 'person.crop.circle.badge.plus', android: 'person_add', web: 'person_add' }}
                  tintColor={mentionedAccountIds.length ? colors.teal : colors.navy}
                  size={20}
                  style={{ alignItems: 'center', justifyContent: 'center' }}
                />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Writing mode: ${writingMode}`}
              accessibilityHint="Opens writing mode options"
              onPress={() => setModePickerVisible(true)}
              style={styles.modeButton}
            >
              <Text style={styles.modeButtonLabel}>{writingMode}</Text>
              <SymbolView
                name={{ ios: 'chevron.down', android: 'keyboard_arrow_down', web: 'keyboard_arrow_down' }}
                tintColor={colors.teal}
                size={16} style={{ alignItems: 'center', justifyContent: 'center' }} />

            </Pressable>
          </View>
        </View>

        {!accessToken ? (
          <Text style={styles.previewOnly}>Preview only · sign in to save to your account.</Text>
        ) : null}
        <TextInput
          accessibilityLabel="Entry title"
          onChangeText={onChangeTitle}
          placeholder={entryKind === 'letter' ? 'Letter title' : 'Title'}
          placeholderTextColor={colors.muted}
          returnKeyType="next"
          style={[styles.diaryTitleInput, { paddingBottom: 20 }]}
          value={title}
          underlineColorAndroid={colors.border}
        />

        <ScrollView
          testID={entryKind === 'diary' ? 'diary-writing-scroll' : 'letter-writing-scroll'}
          style={styles.diaryWritingScroll}
          contentContainerStyle={styles.diaryWritingContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <TextInput
            accessibilityLabel="Entry content"
            multiline
            onChangeText={onSetContent}
            placeholder={entryKind === 'letter' ? 'Write your letter...' : 'Start writing...'}
            placeholderTextColor={colors.muted}
            style={styles.diaryContentInput}
            textAlignVertical="top"
            value={content}
          />

          {error ? <Text accessibilityRole="alert" style={styles.diaryError}>{error}</Text> : null}
          {retryAvailable ? <Pressable accessibilityRole="button" accessibilityLabel="Retry writing mode" disabled={isSaving} onPress={onRetryProcessing} style={styles.diaryContinue}><Text style={styles.diaryContinueText}>{isSaving ? 'Retrying…' : 'Retry processing saved entry'}</Text></Pressable> : null}
          {processedResult && processedResult.writing_mode !== 'verbatim' ? (
            <View style={styles.diaryReview}>
              <Text style={styles.diaryReviewTitle}>
                {processedResult.writing_mode === 'review' ? 'Review suggestions' : 'Light Fix result'}
              </Text>
              <Text style={styles.diaryReviewNote}>Original entry (unchanged)</Text>
              <Text accessibilityLabel="Original entry text" style={styles.diaryProcessedText}>{content}</Text>
              {processedResult.writing_mode === 'review' ? <Text style={styles.diaryReviewNote}>Proposed revision</Text> : null}
              <Text accessibilityLabel="Processed entry text" style={styles.diaryProcessedText}>
                {processedResult.processed_content}
              </Text>
              {processedResult.writing_mode === 'review' && processedResult.pending ? <Text style={styles.diaryReviewNote}>Your original is unchanged.</Text> : null}
              {processedResult.suggestions?.map((item, index) => <Text key={`${index}-${item}`} style={styles.diaryReviewNote}>{item}</Text>)}
              {processedResult.writing_mode === 'review' && processedResult.pending && !reviewResolution ? <View style={styles.reviewActions}>
                <Pressable accessibilityRole="button" accessibilityLabel="Accept review" disabled={isSaving} onPress={onAcceptReview} style={styles.diaryContinue}><Text style={styles.diaryContinueText}>{isSaving ? 'Saving…' : 'Accept proposal'}</Text></Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel="Reject review" disabled={isSaving} onPress={onRejectReview} style={styles.diaryContinue}><Text style={styles.diaryContinueText}>{isSaving ? 'Saving…' : 'Reject'}</Text></Pressable>
              </View> : null}
              {reviewResolution ? <Text accessibilityRole="alert" style={styles.diaryReviewNote}>Review {reviewResolution}.</Text> : null}
              {processedResult.writing_mode === 'review' && (!processedResult.pending || reviewResolution) ? <Pressable accessibilityRole="button" accessibilityLabel="Continue after review" onPress={onContinue} style={styles.diaryContinue}><Text style={styles.diaryContinueText}>Continue</Text></Pressable> : null}
              {processedResult.writing_mode !== 'review' ? <Pressable accessibilityRole="button" accessibilityLabel="Continue with light fix" onPress={onContinue} style={styles.diaryContinue}><Text style={styles.diaryContinueText}>Continue</Text></Pressable> : null}
            </View>
          ) : null}
        </ScrollView>

        <View testID={entryKind === 'diary' ? 'diary-toolbar' : 'entry-actions'} style={[styles.diaryToolbar, { paddingBottom: bottomInset, marginBottom: 0 }]}>
          <View style={styles.diaryActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Cancel entry"
              accessibilityState={{ disabled: isSaving }}
              disabled={isSaving}
              onPress={onCancel}
              style={styles.diaryCancel}
            >
              <Text style={styles.diaryCancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={isSaving ? 'Saving entry' : entryKind === 'letter' ? 'Save Letter' : 'Save entry'}
              accessibilityState={{ disabled: !title.trim() || !content.trim() || isSaving || entrySaved }}
              disabled={!title.trim() || !content.trim() || isSaving || entrySaved}
              onPress={() => entryKind === 'letter' ? setLetterSaveVisible(true) : onSave()}
              style={[styles.diarySave, (!title.trim() || !content.trim() || isSaving || entrySaved) && styles.saveDisabled]}
            >
              <Text style={styles.diarySaveText}>{isSaving ? 'Saving…' : entryKind === 'letter' ? 'Save Letter' : 'Save'}</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {entryKind === 'letter' ? (
        <LetterSaveModal
          accessToken={accessToken}
          bottomInset={bottomInset}
          isSaving={isSaving}
          onCancel={() => setLetterSaveVisible(false)}
          onConfirm={() => { setLetterSaveVisible(false); onSave() }}
          onSelectRecipient={onChangeRecipient}
          onSelectReleaseDate={onChangeReleaseDate}
          policyFrozen={policyFrozen}
          recipientId={recipient}
          releaseDate={releaseDate}
          visible={letterSaveVisible}
        />
      ) : null}
      {entryKind === 'diary' ? (
        <MentionPeopleModal
          accessToken={accessToken}
          onClose={() => setMentionPickerVisible(false)}
          onToggle={onChangeMentionedAccountIds}
          selectedAccountIds={mentionedAccountIds}
          visible={mentionPickerVisible}
        />
      ) : null}
      <Modal
        animationType="fade"
        transparent
        visible={modePickerVisible}
        onRequestClose={() => setModePickerVisible(false)}
      >
        <View style={styles.modeBackdrop}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close writing mode options" onPress={() => setModePickerVisible(false)} style={StyleSheet.absoluteFill} />
          <View accessibilityViewIsModal style={styles.modeSheet}>
            <Text accessibilityRole="header" style={styles.modeSheetTitle}>Writing mode</Text>
            {writingModes.map((mode) => (
              <Pressable
                key={mode}
                accessibilityRole="button"
                accessibilityLabel={mode}
                accessibilityState={{ selected: writingMode === mode }}
                onPress={() => { onSetWritingMode(mode); setModePickerVisible(false) }}
                style={[styles.modeOption, writingMode === mode && styles.modeOptionSelected]}
              >
                <Text style={styles.modeOptionTitle}>{mode}</Text>
                <Text style={styles.modeOptionDescription}>{modeDescription(mode)}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </Modal>
      <DiscardChangesModal
        onDiscard={onDiscardChanges}
        onStay={onStayInEditor}
        visible={discardModalVisible}
      />
      <LightFixReviewModal
        suggestion={lightFixSuggestion ?? ''}
        mode={suggestionMode}
        suggestions={writingSuggestions}
        visible={lightFixSuggestion !== null}
        isSaving={isSaving}
        error={error}
        onBack={onBackToEdit}
        onConfirm={onConfirmLightFix}
      />
    </AppScreen>
  )
}

function DiscardChangesModal({
  onDiscard,
  onStay,
  visible,
}: {
  onDiscard: () => void
  onStay: () => void
  visible: boolean
}) {
  return (
    <Modal
      animationType="fade"
      onRequestClose={onStay}
      statusBarTranslucent
      transparent
      visible={visible}
    >
      <View style={styles.discardBackdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Stay on editor"
          onPress={onStay}
          style={StyleSheet.absoluteFill}
        />
        <ScrollView
          contentContainerStyle={styles.discardDialogPosition}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={styles.discardScroll}
        >
          <View accessibilityViewIsModal style={styles.discardDialog} testID="discard-changes-modal">
            <Text accessibilityRole="header" style={styles.discardTitle}>
              Discard changes?
            </Text>
            <Text style={styles.discardMessage}>
              You have unsaved changes. Are you sure you want to leave? Your content will be lost.
            </Text>
            <View style={styles.discardActions}>
              <ActionButton
                label="Stay"
                onPress={onStay}
                style={styles.discardAction}
                variant="secondary"
              />
              <ActionButton
                label="Discard"
                onPress={onDiscard}
                style={styles.discardAction}
              />
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  )
}

function LightFixReviewModal({
  suggestion,
  mode,
  suggestions,
  visible,
  isSaving,
  error,
  onBack,
  onConfirm,
}: {
  suggestion: string
  mode: 'light_fix' | 'review'
  suggestions: string[]
  visible: boolean
  isSaving: boolean
  error: string
  onBack: () => void
  onConfirm: () => void
}) {
  return (
    <Modal animationType="fade" onRequestClose={onBack} presentationStyle="overFullScreen" statusBarTranslucent transparent visible={visible}>
      <View style={styles.lightFixBackdrop}>
        <View accessibilityViewIsModal style={styles.lightFixModal} testID="light-fix-review-modal">
          <Text accessibilityRole="header" style={styles.letterModalTitle}>{mode === 'review' ? 'Review AI Suggestions' : 'Review Your Entry'}</Text>
          <Text style={styles.letterModalDescription}>Original entry stays unchanged. Inspect the AI edited version before saving.</Text>
          <ScrollView style={styles.lightFixSuggestionScroll} contentContainerStyle={styles.lightFixSuggestionContent}>
            <Text selectable style={styles.diaryProcessedText}>{suggestion}</Text>
          </ScrollView>
          {suggestions.map((item, index) => <Text key={`${index}-${item}`} style={styles.diaryReviewNote}>{item}</Text>)}
          {error ? <Text accessibilityRole="alert" style={styles.modalError}>{error}</Text> : null}
          <View style={styles.letterModalActions}>
            <Pressable accessibilityRole="button" accessibilityLabel="Back to Edit" disabled={isSaving} onPress={onBack} style={styles.diaryCancel}>
              <Text style={styles.diaryCancelText}>Back to Edit</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Continue & Save" disabled={isSaving} onPress={onConfirm} style={styles.diarySave}>
              <Text style={styles.diarySaveText}>{isSaving ? 'Saving…' : 'Continue & Save'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}

function LetterSaveModal({
  accessToken,
  bottomInset,
  isSaving,
  onCancel,
  onConfirm,
  onSelectRecipient,
  onSelectReleaseDate,
  policyFrozen,
  recipientId,
  releaseDate,
  visible,
}: {
  accessToken: string | null
  bottomInset: number
  isSaving: boolean
  onCancel: () => void
  onConfirm: () => void
  onSelectRecipient: (recipientId: string) => void
  onSelectReleaseDate: (date: string) => void
  policyFrozen: boolean
  recipientId: string
  releaseDate: string
  visible: boolean
}) {
  const [recipients, setRecipients] = useState<BeneficiaryRecipient[]>([])
  const [loadingRecipients, setLoadingRecipients] = useState(false)
  const [recipientError, setRecipientError] = useState('')
  const [month, setMonth] = useState(() => new Date())

  useEffect(() => {
    if (!visible || !accessToken) return
    let active = true
    const loadRecipients = async () => {
      await Promise.resolve()
      if (!active) return
      setLoadingRecipients(true)
      setRecipientError('')
      try {
        const result = await apiRequest<{ results: BeneficiaryRecipient[] }>('/auth/beneficiaries', { token: accessToken })
        if (active) setRecipients(result.results)
      } catch (error: unknown) {
        if (active) setRecipientError(error instanceof ApiError ? error.message : 'Verified beneficiaries could not be loaded.')
      } finally {
        if (active) setLoadingRecipients(false)
      }
    }
    void loadRecipients()
    return () => { active = false }
  }, [accessToken, visible])

  const dates = calendarDays(month)
  const monthTitle = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(month)
  const selectedRecipient = recipients.find((item) => item.recipient_id === recipientId)

  return (
    <Modal animationType="slide" onRequestClose={onCancel} statusBarTranslucent transparent visible={visible}>
      <View style={styles.letterModalBackdrop}>
        <Pressable accessibilityRole="button" accessibilityLabel="Cancel saving letter" onPress={onCancel} style={StyleSheet.absoluteFill} />
        <ScrollView
          contentContainerStyle={[styles.letterModalPosition, { paddingBottom: Math.max(bottomInset, spacing.md) }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={styles.letterModalScroll}
        >
          <View accessibilityViewIsModal style={styles.letterModal} testID="letter-save-modal">
            <Text accessibilityRole="header" style={styles.letterModalTitle}>Save Letter</Text>
            <Text style={styles.letterModalDescription}>Choose a verified recipient and the intended release date. The letter remains private until the existing authorization rules allow access.</Text>

            <Text style={styles.fieldLabel}>Recipient</Text>
            {loadingRecipients ? <Text style={styles.fieldHelp}>Loading verified beneficiaries…</Text> : null}
            {recipientError ? <Text accessibilityRole="alert" style={styles.modalError}>{recipientError}</Text> : null}
            {!accessToken ? <Text style={styles.fieldHelp}>Sign in to select a verified recipient before saving.</Text> : null}
            {accessToken && !loadingRecipients && !recipientError && recipients.length === 0 ? (
              <Text style={styles.fieldHelp}>No verified beneficiaries are available. Accept or register a beneficiary before saving a letter.</Text>
            ) : null}
            <ScrollView nestedScrollEnabled style={styles.recipientOptions}>
              {recipients.map((recipient) => (
                <Pressable
                  key={recipient.recipient_id}
                  accessibilityRole="button"
                  accessibilityLabel={`Select recipient ${recipient.username}`}
                  accessibilityState={{ selected: recipientId === recipient.recipient_id }}
                  onPress={() => onSelectRecipient(recipient.recipient_id)}
                  style={[styles.recipientOption, recipientId === recipient.recipient_id && styles.recipientOptionSelected]}
                >
                  <View style={styles.recipientOptionCopy}>
                    <Text style={styles.recipientOptionName}>{recipient.username}</Text>
                    <Text style={styles.fieldHelp}>{recipient.relationship || 'Verified beneficiary'}</Text>
                  </View>
                  <Text style={styles.recipientOptionCheck}>{recipientId === recipient.recipient_id ? 'Selected' : 'Select'}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <Text style={styles.fieldLabel}>Intended release date</Text>
            <View style={styles.calendarHeader}>
              <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => setMonth((value) => new Date(value.getFullYear(), value.getMonth() - 1, 1))} style={styles.calendarNav}>
                <Text style={styles.calendarNavText}>‹</Text>
              </Pressable>
              <Text accessibilityRole="header" style={styles.calendarMonth}>{monthTitle}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => setMonth((value) => new Date(value.getFullYear(), value.getMonth() + 1, 1))} style={styles.calendarNav}>
                <Text style={styles.calendarNavText}>›</Text>
              </Pressable>
            </View>
            <View style={styles.calendarGrid}>
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => <Text key={`${day}-${index}`} style={styles.calendarWeekday}>{day}</Text>)}
              {dates.map((day, index) => {
                if (!day) return <View key={`blank-${index}`} style={styles.calendarDayEmpty} />
                const isoDate = localIsoDate(day)
                return (
                  <Pressable
                    key={isoDate}
                    accessibilityRole="button"
                    accessibilityLabel={`Release date ${isoDate}`}
                    accessibilityState={{ selected: releaseDate === isoDate }}
                    onPress={() => onSelectReleaseDate(isoDate)}
                    style={[styles.calendarDay, releaseDate === isoDate && styles.calendarDaySelected]}
                  >
                    <Text style={[styles.calendarDayText, releaseDate === isoDate && styles.calendarDayTextSelected]}>{day.getDate()}</Text>
                  </Pressable>
                )
              })}
            </View>
            <Text style={styles.selectedDateText}>{releaseDate ? `Selected: ${releaseDate}` : 'Select a date'}</Text>
            {isPastReleaseDate(releaseDate) ? <Text style={styles.warningText}>This date has passed. A beneficiary can read the letter only if the policy authorizes them.</Text> : null}
            {policyFrozen ? <Text accessibilityRole="alert" style={styles.modalError}>The owner’s policy is frozen, so a new letter cannot be finalized.</Text> : null}
            <Text style={styles.privateStatus}>PRIVATE UNTIL AUTHORIZED</Text>
            <View style={styles.letterModalActions}>
              <Pressable accessibilityRole="button" accessibilityLabel="Cancel letter save" disabled={isSaving} onPress={onCancel} style={styles.diaryCancel}>
                <Text style={styles.diaryCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Confirm and save letter"
                accessibilityState={{ disabled: !selectedRecipient || !isValidReleaseDate(releaseDate) || loadingRecipients || isSaving || policyFrozen }}
                disabled={!selectedRecipient || !isValidReleaseDate(releaseDate) || loadingRecipients || isSaving || policyFrozen}
                onPress={onConfirm}
                style={[styles.diarySave, (!selectedRecipient || !isValidReleaseDate(releaseDate) || loadingRecipients || isSaving || policyFrozen) && styles.saveDisabled]}
              >
                <Text style={styles.diarySaveText}>{isSaving ? 'Saving…' : 'Confirm and save'}</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  )
}

function calendarDays(month: Date): (Date | null)[] {
  const firstWeekday = new Date(month.getFullYear(), month.getMonth(), 1).getDay()
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()
  return Array.from({ length: 42 }, (_, index) => {
    const dayNumber = index - firstWeekday + 1
    return dayNumber > 0 && dayNumber <= daysInMonth
      ? new Date(month.getFullYear(), month.getMonth(), dayNumber)
      : null
  })
}

function MentionPeopleModal({
  accessToken,
  onClose,
  onToggle,
  selectedAccountIds,
  visible,
}: {
  accessToken: string | null
  onClose: () => void
  onToggle: (accountIds: string[]) => void
  selectedAccountIds: string[]
  visible: boolean
}) {
  const [people, setPeople] = useState<BeneficiaryRecipient[]>([])
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')

  useEffect(() => {
    if (!visible || !accessToken) return
    let active = true
    const loadPeople = async () => {
      setLoading(true)
      setLoadError('')
      try {
        const result = await apiRequest<{ results: BeneficiaryRecipient[] }>('/auth/beneficiaries', { token: accessToken })
        if (active) setPeople(result.results)
      } catch (error: unknown) {
        if (active) setLoadError(error instanceof ApiError ? error.message : 'People could not be loaded.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadPeople()
    return () => { active = false }
  }, [accessToken, visible])

  const togglePerson = (accountId: string) => {
    onToggle(selectedAccountIds.includes(accountId)
      ? selectedAccountIds.filter((id) => id !== accountId)
      : [...selectedAccountIds, accountId])
  }
  return (
    <Modal animationType="fade" onRequestClose={onClose} statusBarTranslucent transparent visible={visible}>
      <View style={styles.mentionModalBackdrop}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close mention people" onPress={onClose} style={StyleSheet.absoluteFill} />
        <View accessibilityViewIsModal style={styles.mentionModal} testID="mention-people-modal">
          <Text accessibilityRole="header" style={styles.letterModalTitle}>Mention people</Text>
          {!accessToken ? <Text style={styles.fieldHelp}>Sign in to select people.</Text> : null}
          {loading ? <Text style={styles.fieldHelp}>Loading people…</Text> : null}
          {loadError ? <Text accessibilityRole="alert" style={styles.modalError}>{loadError}</Text> : null}
          {accessToken && !loading && !loadError && people.length === 0 ? (
            <Text style={styles.fieldHelp}>Add people in Beneficiaries to mention them here. They’ll appear after accepting the invitation.</Text>
          ) : null}
          <ScrollView nestedScrollEnabled style={styles.recipientOptions}>
            {people.map((person) => {
              const selected = selectedAccountIds.includes(person.account_id)
              return (
                <Pressable
                  key={person.account_id}
                  accessibilityRole="button"
                  accessibilityLabel={`${selected ? 'Remove' : 'Mention'} ${person.username}`}
                  accessibilityState={{ selected }}
                  onPress={() => togglePerson(person.account_id)}
                  style={[styles.recipientOption, selected && styles.recipientOptionSelected]}
                >
                  <View style={styles.recipientOptionCopy}>
                    <Text style={styles.recipientOptionName}>{person.username}</Text>
                    <Text style={styles.fieldHelp}>{person.relationship || 'Verified beneficiary'}</Text>
                  </View>
                  <Text style={styles.recipientOptionCheck}>{selected ? 'Mentioned' : 'Mention'}</Text>
                </Pressable>
              )
            })}
          </ScrollView>
          <View style={styles.letterModalActions}>
            <Pressable accessibilityRole="button" accessibilityLabel="Done selecting mentions" onPress={onClose} style={[styles.diarySave, styles.mentionDone]}>
              <Text style={styles.diarySaveText}>Done</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  )
}

function localIsoDate(value: Date): string {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`
}

function modeDescription(mode: WritingMode) {
  if (mode === 'Verbatim') return 'Keeps your original text exactly as written.'
  if (mode === 'Light fix') return 'Applies light corrections while preserving the original.'
  return 'Shows review suggestions separately for you to inspect.'
}

const styles = StyleSheet.create({
  diaryScreen: {
    flex: 1,
    minHeight: 0,
  },
  diaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  composerHeading: {
    flex: 1,
    gap: 3,
  },
  composerEyebrow: {
    color: colors.teal,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  diaryDate: {
    flex: 1,
    color: colors.muted,
    fontSize: 11,
    fontWeight: '600',
  },
  letterNotice: {
    gap: 4,
    marginTop: spacing.sm,
    padding: spacing.sm,
    borderRadius: 12,
    backgroundColor: colors.cyan,
  },
  letterNoticeTitle: {
    color: colors.navy,
    fontSize: 12,
    fontWeight: '800',
  },
  letterNoticeText: {
    color: '#426C74',
    fontSize: 10,
    lineHeight: 15,
  },
  letterDetails: {
    gap: 6,
    marginTop: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.surface,
  },
  letterModalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(13, 25, 48, 0.48)',
  },
  lightFixBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
    backgroundColor: 'rgba(13, 25, 48, 0.48)',
  },
  lightFixModal: {
    width: '100%',
    alignSelf: 'center',
    maxWidth: 500,
    maxHeight: '86%',
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    backgroundColor: colors.surface,
  },
  lightFixSuggestionScroll: {
    flexGrow: 0,
    maxHeight: '64%',
    padding: spacing.sm,
    borderRadius: 12,
    backgroundColor: colors.canvas,
  },
  lightFixSuggestionContent: {
    paddingVertical: spacing.xs,
  },
  mentionModalBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
    backgroundColor: 'rgba(13, 25, 48, 0.48)',
  },
  mentionModal: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '82%',
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    backgroundColor: colors.surface,
  },
  mentionDone: {
    alignSelf: 'flex-end',
  },
  letterModalScroll: {
    flexGrow: 0,
    maxHeight: '92%',
  },
  letterModalPosition: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
  },
  letterModal: {
    width: '100%',
    maxWidth: 500,
    alignSelf: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    backgroundColor: colors.surface,
  },
  letterModalTitle: {
    color: colors.navy,
    fontSize: 20,
    fontWeight: '800',
  },
  letterModalDescription: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 17,
  },
  recipientOptions: {
    maxHeight: 132,
    borderRadius: 11,
  },
  recipientOption: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  recipientOptionSelected: {
    borderRadius: 10,
    backgroundColor: colors.cyan,
  },
  recipientOptionCopy: {
    flex: 1,
    gap: 2,
  },
  recipientOptionName: {
    color: colors.navy,
    fontSize: 12,
    fontWeight: '700',
  },
  recipientOptionCheck: {
    color: colors.teal,
    fontSize: 10,
    fontWeight: '800',
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calendarNav: {
    width: 40,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: colors.cyan,
  },
  calendarNavText: {
    color: colors.navy,
    fontSize: 23,
    lineHeight: 26,
  },
  calendarMonth: {
    color: colors.navy,
    fontSize: 13,
    fontWeight: '800',
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calendarWeekday: {
    width: '14.2857%',
    height: 26,
    color: colors.muted,
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  calendarDay: {
    width: '14.2857%',
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  calendarDayEmpty: {
    width: '14.2857%',
    height: 44,
  },
  calendarDaySelected: {
    backgroundColor: colors.teal,
  },
  calendarDayText: {
    color: colors.ink,
    fontSize: 12,
  },
  calendarDayTextSelected: {
    color: colors.surface,
    fontWeight: '800',
  },
  selectedDateText: {
    color: colors.navy,
    fontSize: 11,
    fontWeight: '700',
  },
  privateStatus: {
    alignSelf: 'flex-start',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 12,
    backgroundColor: colors.cyan,
    color: colors.teal,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  modalError: {
    color: colors.danger,
    fontSize: 11,
    lineHeight: 16,
  },
  letterModalActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  letterDetailsTitle: {
    marginBottom: 2,
    color: colors.navy,
    fontSize: 13,
    fontWeight: '800',
  },
  fieldLabel: {
    marginTop: 4,
    color: colors.ink,
    fontSize: 11,
    fontWeight: '700',
  },
  letterDetailInput: {
    minHeight: 42,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    backgroundColor: colors.canvas,
    color: colors.ink,
    fontSize: 13,
  },
  fieldHelp: {
    color: colors.muted,
    fontSize: 10,
    lineHeight: 15,
  },
  diaryWritingScroll: {
    flex: 1,
    minHeight: 0,
  },
  diaryWritingContent: {
    flexGrow: 1,
    paddingBottom: spacing.md,
  },
  previewOnly: {
    marginTop: spacing.xs,
    color: colors.muted,
    fontSize: 10,
  },
  diaryTitleInput: {
    minHeight: 50,
    paddingHorizontal: 0,
    paddingVertical: 5,
    color: colors.navy,
    fontSize: 28,
    fontWeight: '700',
  },
  diaryContentInput: {
    flexGrow: 1,
    minHeight: 280,
    marginTop: spacing.sm,
    padding: 0,
    color: colors.ink,
    fontSize: 17,
    lineHeight: 28,
  },
  diaryError: {
    marginVertical: spacing.sm,
    color: colors.danger,
    fontSize: 12,
    lineHeight: 18,
  },
  diaryReview: {
    gap: 8,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: 14,
    backgroundColor: colors.cyan,
  },
  diaryReviewTitle: {
    color: colors.navy,
    fontSize: 14,
    fontWeight: '800',
  },
  diaryReviewNote: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 17,
  },
  diaryProcessedText: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 22,
  },
  diaryContinue: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    backgroundColor: colors.surface,
  },
  diaryContinueText: {
    color: colors.navy,
    fontSize: 12,
    fontWeight: '700',
  },
  diaryToolbar: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  modeButton: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    borderRadius: 12,
    backgroundColor: colors.cyan,
  },
  mentionIconButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: colors.surface,
  },
  modeButtonLabel: {
    color: colors.navy,
    fontSize: 11,
    fontWeight: '700',
  },
  diaryActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  diaryCancel: {
    minHeight: 42,
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  diaryCancelText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  diarySave: {
    minWidth: 82,
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: colors.teal,
  },
  diarySaveText: {
    color: colors.surface,
    fontSize: 12,
    fontWeight: '800',
  },
  modeBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.md,
    backgroundColor: 'rgba(13, 25, 48, 0.40)',
  },
  discardBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 25, 48, 0.58)',
  },
  discardScroll: {
    flex: 1,
  },
  discardDialogPosition: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.lg,
  },
  discardDialog: {
    width: '100%',
    maxWidth: 460,
    alignSelf: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    backgroundColor: colors.surface,
    shadowColor: colors.navy,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 20,
    elevation: 12,
  },
  discardTitle: {
    color: colors.navy,
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  discardMessage: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 20,
  },
  discardActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  discardAction: {
    flex: 1,
  },
  modeSheet: {
    width: '100%',
    maxWidth: 460,
    gap: 8,
    padding: spacing.md,
    borderRadius: 18,
    backgroundColor: colors.surface,
  },
  modeSheetTitle: {
    marginBottom: 4,
    color: colors.navy,
    fontSize: 16,
    fontWeight: '800',
  },
  modeOption: {
    minHeight: 54,
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: 12,
    borderRadius: 11,
    backgroundColor: colors.canvas,
  },
  modeOptionSelected: {
    backgroundColor: colors.cyan,
  },
  modeOptionTitle: {
    color: colors.navy,
    fontSize: 12,
    fontWeight: '700',
  },
  modeOptionDescription: {
    color: colors.muted,
    fontSize: 10,
  },
  label: {
    marginTop: spacing.sm,
    marginBottom: 7,
    color: colors.ink,
    fontSize: 12,
    fontWeight: '700',
  },
  close: { alignSelf: 'flex-end', padding: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { borderRadius: 16, borderWidth: 1, borderColor: colors.teal, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: colors.cyan },
  chipText: { color: colors.navy, fontSize: 11, fontWeight: '600' },
  resultRow: { padding: 11, borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  resultName: { color: colors.ink, fontWeight: '700', fontSize: 13 },
  reviewBox: { padding: 12, gap: 8, borderRadius: 12, borderWidth: 1, borderColor: colors.teal, backgroundColor: colors.surface },
  reviewActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  processedText: { color: colors.ink, fontSize: 15, lineHeight: 23 },
  input: {
    minHeight: 46,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontSize: 13,
  },
  bodyInput: {
    minHeight: 180,
    padding: 13,
    paddingTop: 13,
    lineHeight: 20,
  },
  choices: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  choice: {
    minHeight: 44,
    minWidth: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 999,
    backgroundColor: colors.surface,
  },
  choiceSelected: {
    borderColor: colors.teal,
    backgroundColor: colors.cyan,
  },
  choiceText: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: '600',
  },
  choiceTextSelected: {
    color: colors.navy,
  },
  helpText: {
    marginTop: 6,
    color: colors.muted,
    fontSize: 10,
    lineHeight: 15,
  },
  warningText: {
    marginTop: 6,
    color: colors.warningInk,
    fontSize: 12,
    lineHeight: 17,
  },
  syntaxHint: {
    marginTop: spacing.sm,
    padding: 10,
    borderRadius: 10,
    backgroundColor: colors.cyan,
    color: '#426C74',
    fontSize: 11,
    lineHeight: 16,
  },
  errorNotice: {
    marginTop: spacing.sm,
    padding: 11,
    borderWidth: 1,
    borderColor: '#E6B7B7',
    borderRadius: 10,
    backgroundColor: '#FFF5F5',
  },
  errorText: {
    color: '#8A3434',
    fontSize: 12,
    lineHeight: 17,
  },
  actions: {
    flexDirection: 'row',
    gap: 9,
    marginTop: spacing.lg,
    marginBottom: spacing.xl,
  },
  cancel: {
    minHeight: 46,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    backgroundColor: colors.surface,
  },
  cancelText: {
    color: colors.navy,
    fontSize: 12,
    fontWeight: '700',
  },
  save: {
    minHeight: 46,
    flex: 1.4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    backgroundColor: colors.cyan,
  },
  saveDisabled: {
    opacity: 0.5,
  },
  saveText: {
    color: colors.navy,
    fontSize: 12,
    fontWeight: '800',
  },
})
