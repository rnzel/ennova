import { router } from 'expo-router'
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { AppScreen } from '@/components/AppScreen'
import { PageTitle } from '@/components/PageTitle'
import { Panel } from '@/components/Panel'
import { PreviewNotice } from '@/components/PreviewNotice'
import { useAppData } from '@/context/AppDataProvider'
import { useAuth } from '@/context/AuthProvider'
import { colors, spacing } from '@/constants/theme'
import { ApiError, apiRequest, type BeneficiaryRecipient, type DeadManSwitchStatus } from '@/services/api'
import { buildPolicySource, type PolicyAccessLevel, type PolicySelector } from '@/services/policySource'

type PermissionChoice = { value: PolicyAccessLevel; title: string; description: string }
type BeneficiaryPolicySettings = { selectorKind: 'all' | 'mentioning'; accessLevel: PolicyAccessLevel; deniedLevel: PolicyAccessLevel }

const permissionChoices: PermissionChoice[] = [
  { value: 'none', title: 'No access', description: 'This policy grants no access.' },
  { value: 'existence', title: 'Existence', description: 'They can know whether matching entries exist and count them.' },
  { value: 'summary', title: 'Summary', description: 'They can receive summaries of matching entries.' },
  { value: 'full_access', title: 'Verbatim', description: 'They can read original text of matching entries, subject to restrictions.' },
]

const denyChoices: PermissionChoice[] = [
  { value: 'none', title: 'No restriction', description: 'No extra deny rule.' },
  { value: 'existence', title: 'Hide entries', description: 'Explicitly deny all access to matching entries.' },
  { value: 'summary', title: 'Hide summaries', description: 'Explicitly deny summary and verbatim access.' },
  { value: 'full_access', title: 'Hide original text', description: 'Deny verbatim access while allowing lower levels.' },
]

const switchStatusLabels: Record<DeadManSwitchStatus['status'], string> = {
  active: 'Active',
  check_in_overdue: 'Check-in overdue',
  trustee_notified: 'Trustee notified',
  report_pending: 'Trustee report pending',
  legacy_mode: 'Legacy Mode active',
}

function displayPolicyDate(value: string | null): string {
  if (!value) return 'Not yet recorded'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleString()
}

export default function PolicyScreen() {
  const { accessToken, accountRole, clearRejectedSession } = useAuth()
  const insets = useContext(SafeAreaInsetsContext)
  const {
    requestPolicyConfirmation,
    policyFrozen,
    isPublishingPolicy,
    policyPublishOutcome,
    clearPolicyPublishOutcome,
  } = useAppData()
  const [peopleState, setPeopleState] = useState<{
    token: string
    results: BeneficiaryRecipient[]
    error: string
  }>({ token: '', results: [], error: '' })
  const people = peopleState.token === accessToken ? peopleState.results : []
  const peopleLoading = Boolean(accessToken) && peopleState.token !== accessToken
  const peopleError = peopleState.token === accessToken ? peopleState.error : ''
  const peopleRequest = useRef<{ token: string; promise: Promise<void> } | null>(null)
  const activeToken = useRef(accessToken)
  const [deadManState, setDeadManState] = useState<{
    token: string | null
    status: DeadManSwitchStatus | null
    error: string
  }>({ token: null, status: null, error: '' })
  const currentDeadManState = deadManState.token === accessToken
    ? deadManState
    : { token: accessToken, status: null, error: '' }
  const deadManLoading = Boolean(
    accessToken && accountRole === 'owner' && deadManState.token !== accessToken,
  )
  const [beneficiaryId, setBeneficiaryId] = useState('')
  const [selectorKind, setSelectorKind] = useState<'all' | 'mentioning'>('all')
  const [accessLevel, setAccessLevel] = useState<PolicyAccessLevel>('none')
  const [deniedLevel, setDeniedLevel] = useState<PolicyAccessLevel>('none')
  const [beneficiarySettings, setBeneficiarySettings] = useState<Record<string, BeneficiaryPolicySettings>>({})
  const [beneficiaryModalVisible, setBeneficiaryModalVisible] = useState(false)
  const [advancedVisible, setAdvancedVisible] = useState(false)
  const [generationError, setGenerationError] = useState('')

  const loadPeople = useCallback(async () => {
    if (!accessToken) return
    if (peopleRequest.current?.token === accessToken) {
      await peopleRequest.current.promise
      return
    }

    const request = (async () => {
      setPeopleState((current) => current.token === accessToken ? { ...current, error: '' } : current)
      try {
        const { results } = await apiRequest<{ results: BeneficiaryRecipient[] }>('/auth/beneficiaries', { token: accessToken })
        if (activeToken.current !== accessToken) return
        setPeopleState({ token: accessToken, results, error: '' })
        setBeneficiaryId((current) => results.some((person) => person.recipient_id === current) ? current : results[0]?.recipient_id || '')
      } catch (error: unknown) {
        if (activeToken.current !== accessToken) return
        clearRejectedSession(error)
        setPeopleState((current) => ({
          token: accessToken,
          results: current.token === accessToken ? current.results : [],
          error: error instanceof ApiError ? error.message : 'Beneficiaries could not be loaded.',
        }))
      }
    })()
    const requestRecord = { token: accessToken, promise: request }
    peopleRequest.current = requestRecord
    try {
      await request
    } finally {
      if (peopleRequest.current === requestRecord) peopleRequest.current = null
    }
  }, [accessToken, clearRejectedSession])

  useEffect(() => {
    activeToken.current = accessToken
  }, [accessToken])

  const loadDeadManStatus = useCallback(async () => {
    if (!accessToken || accountRole !== 'owner') return
    try {
      const status = await apiRequest<DeadManSwitchStatus>(
        '/dead-man-switch/status',
        { token: accessToken },
      )
      if (activeToken.current !== accessToken) return
      setDeadManState({ token: accessToken, status, error: '' })
    } catch (error: unknown) {
      if (activeToken.current !== accessToken) return
      clearRejectedSession(error)
      setDeadManState({
        token: accessToken,
        status: null,
        error: 'Owner check-in and Trustee status could not be loaded.',
      })
    }
  }, [accessToken, accountRole, clearRejectedSession])

  useEffect(() => {
    void loadDeadManStatus()
  }, [loadDeadManStatus])

  useEffect(() => {
    void loadPeople()
  }, [loadPeople])

  const refreshPolicyData = useCallback(async () => {
    await Promise.all([loadPeople(), loadDeadManStatus()])
  }, [loadDeadManStatus, loadPeople])

  let generated: { source: string; error: string }
  try {
    const individualLines = Object.entries(beneficiarySettings).flatMap(([personId, settings]) => {
      const personSelector: PolicySelector = settings.selectorKind === 'mentioning'
        ? { kind: 'mentioning', value: personId }
        : { kind: 'all' }
      return buildPolicySource({
        beneficiaryId: personId,
        accessLevel: settings.accessLevel,
        deniedLevel: settings.deniedLevel,
        selector: personSelector,
      }).split('\n').filter((line) => line.length > 0)
    })
    generated = {
      source: individualLines.length ? `${individualLines.join('\n')}\n` : '',
      error: '',
    }
  } catch (error) {
    generated = {
      source: '',
      error: error instanceof Error ? error.message : 'Review the policy selections.',
    }
  }

  const policySummary = Object.entries(beneficiarySettings).map(([personId, settings]) => {
    const personName = people.find((person) => person.recipient_id === personId)?.username ?? 'Linked beneficiary'
    const permission = permissionChoices.find((choice) => choice.value === settings.accessLevel)
    const scope = settings.selectorKind === 'mentioning' ? 'entries mentioning them' : 'all entries'
    const restriction = denyChoices.find((choice) => choice.value === settings.deniedLevel)
    const summary = settings.accessLevel === 'none'
      ? 'No access is granted.'
      : `${permission?.description ?? 'Access is limited by the saved policy'} Scope: ${scope}.`
    return {
      personId,
      text: `${personName}: ${summary}${settings.deniedLevel === 'none' ? '' : ` Additional deny rule: ${restriction?.description ?? 'an explicit restriction applies.'}`}`,
    }
  })

  const outcomeMessage = policyPublishOutcome?.source === generated.source
    ? policyPublishOutcome.mode === 'preview'
      ? 'Preview saved locally only. Sign in to send this policy to the backend.'
      : 'Policy saved successfully.'
    : ''

  const select = (value: string, label: string, current: string, onChange: (next: string) => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: current === value, disabled: policyFrozen }}
      disabled={policyFrozen}
      onPress={() => { onChange(value); clearPolicyPublishOutcome(); setGenerationError('') }}
      style={[styles.choice, current === value && styles.choiceSelected, policyFrozen && styles.disabled]}
    >
      <Text style={[styles.choiceText, current === value && styles.choiceTextSelected]}>{label}</Text>
    </Pressable>
  )

  return (
    <AppScreen
      contentBottomPadding={spacing.xl + (insets?.bottom ?? 0) + 76}
      onRefresh={accessToken ? refreshPolicyData : undefined}
    >
      <PageTitle
        title="Your Access Policy"
        description="Choose who can access your records and what they can see."
      />
      {!accessToken ? <PreviewNotice>Preview only. Sign in to choose linked beneficiaries and publish a policy.</PreviewNotice> : null}
      {policyFrozen ? (
        <View accessibilityRole="alert" style={styles.notice}>
          <Text style={styles.noticeTitle}>Policy is frozen</Text>
          <Text style={styles.help}>The backend has frozen this policy, so it can no longer be changed.</Text>
        </View>
      ) : null}

      <Panel>
        <Text style={styles.sectionTitle}>Beneficiaries</Text>
        <Text style={styles.help}>Select a person to choose which entries they can access.</Text>
        {peopleLoading ? <Text style={styles.help}>Loading beneficiaries…</Text> : null}
        {peopleError ? <Text accessibilityRole="alert" style={styles.error}>{peopleError}</Text> : null}
        {accessToken && !peopleLoading && !peopleError && people.length === 0 ? (
          <Text style={styles.help}>Add and link beneficiaries from the Beneficiaries page before setting individual permissions.</Text>
        ) : null}
        <View style={styles.beneficiaryList}>
          {people.map((person) => {
            const settings = beneficiarySettings[person.recipient_id]
            const accessTitle = permissionChoices.find((choice) => choice.value === settings?.accessLevel)?.title ?? 'No access set'
            return (
              <Pressable
                key={person.recipient_id}
                accessibilityRole="button"
                accessibilityLabel={person.username}
                disabled={policyFrozen}
                onPress={() => {
                  const saved = beneficiarySettings[person.recipient_id]
                  setBeneficiaryId(person.recipient_id)
                  setSelectorKind(saved?.selectorKind ?? 'all')
                  setAccessLevel(saved?.accessLevel ?? 'none')
                  setDeniedLevel(saved?.deniedLevel ?? 'none')
                  setBeneficiaryModalVisible(true)
                }}
                style={[styles.beneficiaryCard, policyFrozen && styles.disabled]}
              >
                <View style={styles.beneficiaryCopy}>
                  <Text style={styles.beneficiaryName}>{person.username}</Text>
                  <Text style={styles.help}>{person.relationship || 'Beneficiary'} · {accessTitle}</Text>
                </View>
                <Text style={styles.beneficiaryArrow}>›</Text>
              </Pressable>
            )
          })}
        </View>
      </Panel>

      <Modal transparent visible={beneficiaryModalVisible} animationType="slide" onRequestClose={() => setBeneficiaryModalVisible(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.beneficiaryModal}>
            <View style={styles.modalHeading}>
              <View style={styles.beneficiaryCopy}>
                <Text style={styles.sectionTitle}>Policy for {people.find((person) => person.recipient_id === beneficiaryId)?.username ?? 'beneficiary'}</Text>
                <Text style={styles.help}>Choose entries and access level for this person.</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Close beneficiary policy settings" onPress={() => setBeneficiaryModalVisible(false)} style={styles.closeButton}>
                <Text style={styles.closeText}>×</Text>
              </Pressable>
            </View>
            <ScrollView style={styles.modalScroll} keyboardShouldPersistTaps="handled">
            <Panel>
              <Text style={styles.fieldLabel}>Entries they may access</Text>
              <View style={styles.choiceRow}>
                {select('all', 'All entries', selectorKind, (value) => setSelectorKind(value as 'all' | 'mentioning'))}
                {select('mentioning', 'Mentioning them', selectorKind, (value) => setSelectorKind(value as 'all' | 'mentioning'))}
              </View>
              <Text style={styles.fieldLabel}>What they can see</Text>
              <View style={styles.choiceColumn}>
                {permissionChoices.map((choice) => (
                  <Pressable key={`allow-${choice.value}`} accessibilityRole="button" accessibilityState={{ selected: accessLevel === choice.value, disabled: policyFrozen }} disabled={policyFrozen} onPress={() => { setAccessLevel(choice.value); clearPolicyPublishOutcome(); setGenerationError('') }} style={[styles.permissionChoice, accessLevel === choice.value && styles.choiceSelected, policyFrozen && styles.disabled]}>
                    <Text style={[styles.choiceText, accessLevel === choice.value && styles.choiceTextSelected]}>{choice.title}</Text>
                    <Text style={styles.help}>{choice.description}</Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.fieldLabel}>Deny or restrict</Text>
              <Text style={styles.help}>Optional. A deny rule overrides an allow rule at the same or lower access level.</Text>
              <View style={styles.choiceColumn}>
                {denyChoices.map((choice) => (
                  <Pressable key={`deny-${choice.value}`} accessibilityRole="button" accessibilityState={{ selected: deniedLevel === choice.value, disabled: policyFrozen }} disabled={policyFrozen} onPress={() => { setDeniedLevel(choice.value); clearPolicyPublishOutcome(); setGenerationError('') }} style={[styles.permissionChoice, deniedLevel === choice.value && styles.choiceSelected, policyFrozen && styles.disabled]}>
                    <Text style={[styles.choiceText, deniedLevel === choice.value && styles.choiceTextSelected]}>{choice.title}</Text>
                    <Text style={styles.help}>{choice.description}</Text>
                  </Pressable>
                ))}
              </View>
            </Panel>
            </ScrollView>
            <Pressable accessibilityRole="button" disabled={policyFrozen} onPress={() => { setBeneficiarySettings((current) => ({ ...current, [beneficiaryId]: { selectorKind, accessLevel, deniedLevel } })); clearPolicyPublishOutcome(); setGenerationError(''); setBeneficiaryModalVisible(false) }} style={[styles.publishButton, policyFrozen && styles.disabledButton]}>
              <Text style={styles.publishText}>Save beneficiary settings</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <Panel>
        <Text style={styles.sectionTitle}>Owner check-in and Trustee</Text>
        <Text style={styles.help}>
          These settings are managed in Settings and are separate from the Legacy Policy. A Trustee can report status but receives no diary access from that role.
        </Text>
        {accessToken && accountRole === 'owner' ? (
          <>
            {deadManLoading ? <Text style={styles.help}>Loading Owner and Trustee status…</Text> : null}
            {currentDeadManState.error ? (
              <Text accessibilityRole="alert" style={styles.error}>{currentDeadManState.error}</Text>
            ) : null}
            {currentDeadManState.status ? (
              <View style={styles.statusBlock}>
                <Text style={styles.statusText}>
                  Status: {switchStatusLabels[currentDeadManState.status.status]}
                </Text>
                <Text style={styles.help}>
                  Last Owner check-in: {displayPolicyDate(currentDeadManState.status.last_check_in_at)}
                </Text>
                <Text style={styles.help}>
                  Next check-in deadline: {displayPolicyDate(currentDeadManState.status.next_deadline_at)}
                </Text>
                <Text style={styles.help}>
                  Assigned Trustee: {currentDeadManState.status.trustee_username ?? 'None'}
                </Text>
              </View>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Manage check-ins and Trustee in Settings"
              onPress={() => router.push('/settings')}
              style={styles.settingsLink}
            >
              <Text style={styles.advancedText}>Manage check-ins and Trustee in Settings</Text>
            </Pressable>
          </>
        ) : (
          <Text style={styles.help}>The Owner can view and manage check-in and Trustee settings in Settings.</Text>
        )}
        <Text style={styles.help}>
          Missed check-ins and Trustee reports do not activate Legacy Mode. Only the Owner-authorized, testing-only Death Trigger can activate it; Prolog then applies the saved policy, which is frozen. Access is denied by default, and explicit deny rules override allows.
        </Text>
      </Panel>

      <Panel>
        <Text style={styles.sectionTitle}>Review policy</Text>
        <Text style={styles.help}>
          This Legacy Policy governs what beneficiaries may access after the Owner activates Legacy Mode. Prolog denies access by default, and explicit deny rules override allows.
        </Text>
        <View style={styles.summaryBlock}>
          <Text style={styles.fieldLabel}>Plain-language summary</Text>
          {policySummary.length ? policySummary.map((item) => (
            <Text key={item.personId} style={styles.summaryText}>{item.text}</Text>
          )) : (
            <Text style={styles.help}>No beneficiary permissions are configured. Access remains denied by default.</Text>
          )}
        </View>
        <Text style={styles.help}>
          Review the complete generated policy source before replacing the whole active policy. Individual letters keep their own release date in the Letter Composer.
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: advancedVisible }}
          onPress={() => setAdvancedVisible((value) => !value)}
          style={styles.advancedToggle}
        >
          <Text style={styles.advancedText}>{advancedVisible ? 'Hide' : 'Show'} generated policy source</Text>
        </Pressable>
        {advancedVisible ? <Text selectable style={styles.source}>{generated.source || 'No policy statements have been generated yet.'}</Text> : null}
        {generationError || generated.error ? <Text accessibilityRole="alert" style={styles.error}>{generationError || generated.error}</Text> : null}
        {outcomeMessage ? <Text accessibilityRole="status" style={styles.success}>{outcomeMessage}</Text> : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Review and publish policy"
          accessibilityState={{ disabled: policyFrozen || isPublishingPolicy || Boolean(generated.error) || !generated.source.trim() }}
          disabled={policyFrozen || isPublishingPolicy || Boolean(generated.error) || !generated.source.trim()}
          onPress={() => {
            setGenerationError('')
            clearPolicyPublishOutcome()
            requestPolicyConfirmation(generated.source)
          }}
          style={[styles.publishButton, (policyFrozen || isPublishingPolicy || Boolean(generated.error)) && styles.disabledButton]}
        >
          <Text style={styles.publishText}>{isPublishingPolicy ? 'Submittingâ€¦' : 'Review policy replacement'}</Text>
        </Pressable>
      </Panel>
    </AppScreen>
  )
}

const styles = StyleSheet.create({
  notice: { gap: 4, padding: spacing.md, borderWidth: 1, borderColor: colors.warningInk, borderRadius: 12, backgroundColor: colors.warning },
  noticeTitle: { color: colors.warningInk, fontWeight: '800', fontSize: 13 },
  sectionTitle: { color: colors.navy, fontSize: 16, fontWeight: '800' },
  beneficiaryList: { gap: spacing.xs, marginTop: spacing.sm },
  beneficiaryCard: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, padding: spacing.md, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  beneficiaryCopy: { flex: 1, gap: 3 },
  beneficiaryName: { color: colors.navy, fontSize: 14, fontWeight: '800' },
  beneficiaryArrow: { color: colors.teal, fontSize: 24, fontWeight: '600' },
  modalBackdrop: { flex: 1, justifyContent: 'center', padding: spacing.md, backgroundColor: 'rgba(15, 34, 54, 0.45)' },
  beneficiaryModal: { maxHeight: '92%', gap: spacing.sm, padding: spacing.md, borderRadius: 18, backgroundColor: colors.canvas },
  modalHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  closeButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: colors.surface },
  closeText: { color: colors.navy, fontSize: 24, lineHeight: 26 },
  modalScroll: { flexShrink: 1 },
  fieldLabel: { marginTop: spacing.sm, color: colors.ink, fontSize: 12, fontWeight: '700' },
  help: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  error: { color: colors.danger, fontSize: 12, lineHeight: 17 },
  success: { color: colors.successInk, fontSize: 12, fontWeight: '700' },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  choiceColumn: { gap: spacing.xs },
  choice: { minHeight: 40, justifyContent: 'center', paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface },
  choiceSelected: { borderColor: colors.teal, backgroundColor: colors.cyan },
  choiceText: { color: colors.ink, fontSize: 11, fontWeight: '700' },
  choiceTextSelected: { color: colors.teal },
  permissionChoice: { gap: 3, padding: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface },
  statusBlock: { gap: spacing.xs, padding: spacing.sm, borderRadius: 12, backgroundColor: colors.neutral },
  statusText: { color: colors.navy, fontSize: 12, fontWeight: '700' },
  settingsLink: { minHeight: 44, justifyContent: 'center' },
  summaryBlock: { gap: spacing.xs, padding: spacing.sm, borderRadius: 12, backgroundColor: colors.neutral },
  summaryText: { color: colors.ink, fontSize: 12, lineHeight: 18 },
  advancedToggle: { minHeight: 42, justifyContent: 'center' },
  advancedText: { color: colors.teal, fontSize: 12, fontWeight: '700' },
  source: { padding: spacing.sm, borderRadius: 10, backgroundColor: colors.neutral, color: colors.ink, fontFamily: 'monospace', fontSize: 11, lineHeight: 17 },
  publishButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.teal },
  publishText: { color: colors.surface, fontSize: 12, fontWeight: '800' },
  disabled: { opacity: 0.55 },
  disabledButton: { opacity: 0.55 },
})
