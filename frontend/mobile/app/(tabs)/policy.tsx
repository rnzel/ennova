import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { AppScreen } from '@/components/AppScreen'
import { PageTitle } from '@/components/PageTitle'
import { Panel } from '@/components/Panel'
import { PreviewNotice } from '@/components/PreviewNotice'
import { useAppData } from '@/context/AppDataProvider'
import { useAuth } from '@/context/AuthProvider'
import { colors, spacing } from '@/constants/theme'
import { ApiError, apiRequest, type BeneficiaryRecipient } from '@/services/api'
import { buildPolicySource, type PolicyAccessLevel, type PolicySelector } from '@/services/policySource'

type PermissionChoice = { value: PolicyAccessLevel; title: string; description: string }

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

export default function PolicyScreen() {
  const { accessToken, clearRejectedSession } = useAuth()
  const {
    entries,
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
  const [beneficiaryId, setBeneficiaryId] = useState('')
  const [selectorKind, setSelectorKind] = useState<'all' | 'tag' | 'mentioning'>('all')
  const [selectedTag, setSelectedTag] = useState('')
  const [accessLevel, setAccessLevel] = useState<PolicyAccessLevel>('none')
  const [deniedLevel, setDeniedLevel] = useState<PolicyAccessLevel>('none')
  const [custodianId, setCustodianId] = useState('')
  const [unavailableDays, setUnavailableDays] = useState('90')
  const [trusteeId, setTrusteeId] = useState('')
  const [writingMode, setWritingMode] = useState<'verbatim' | 'light_fix' | 'review'>('light_fix')
  const [advancedVisible, setAdvancedVisible] = useState(false)
  const [generationError, setGenerationError] = useState('')

  useEffect(() => {
    if (!accessToken) return
    let active = true
    apiRequest<{ results: BeneficiaryRecipient[] }>('/auth/beneficiaries', { token: accessToken })
      .then(({ results }) => {
        if (!active) return
        setPeopleState({ token: accessToken, results, error: '' })
        setBeneficiaryId((current) => current || results[0]?.recipient_id || '')
      })
      .catch((error: unknown) => {
        if (!active) return
        clearRejectedSession(error)
        setPeopleState({
          token: accessToken,
          results: [],
          error: error instanceof ApiError ? error.message : 'Beneficiaries could not be loaded.',
        })
      })
    return () => { active = false }
  }, [accessToken, clearRejectedSession])

  const availableTags = Array.from(new Set([
    ...entries.flatMap((entry) => entry.topics ?? []).map((tag) => tag.trim()).filter(Boolean),
    ...(entries.some((entry) => entry.kind === 'letter') ? ['Letters'] : []),
  ])).sort((left, right) => left.localeCompare(right))

  const selector: PolicySelector = selectorKind === 'tag'
    ? { kind: 'tag', value: selectedTag }
    : selectorKind === 'mentioning'
      ? { kind: 'mentioning', value: beneficiaryId }
      : { kind: 'all' }

  let generated: { source: string; error: string }
  try {
    generated = {
      source: buildPolicySource({
        beneficiaryId,
        accessLevel,
        deniedLevel,
        selector,
        custodianId,
        unavailableDays,
        trusteeId,
        writingMode,
      }),
      error: '',
    }
  } catch (error) {
    generated = {
      source: '',
      error: error instanceof Error ? error.message : 'Review the policy selections.',
    }
  }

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

  const choosePerson = (
    label: string,
    current: string,
    onChange: (id: string) => void,
    optional = false,
  ) => (
    <View style={styles.group}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.choiceRow}>
        {optional ? select('', 'None', current, onChange) : null}
        {people.map((person) => (
          <Pressable
            key={`${label}-${person.recipient_id}`}
            accessibilityRole="button"
            accessibilityState={{ selected: current === person.recipient_id, disabled: policyFrozen }}
            disabled={policyFrozen}
            onPress={() => { onChange(person.recipient_id); clearPolicyPublishOutcome(); setGenerationError('') }}
            style={[styles.choice, current === person.recipient_id && styles.choiceSelected, policyFrozen && styles.disabled]}
          >
            <Text style={[styles.choiceText, current === person.recipient_id && styles.choiceTextSelected]}>{person.username}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  )

  return (
    <AppScreen>
      <PageTitle
        eyebrow="ACCESS CONTROL"
        title="Your access policy"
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
        <Text style={styles.sectionTitle}>Beneficiary permissions</Text>
        <Text style={styles.help}>Select a linked beneficiary. Their registered identity is used in the generated policy.</Text>
        {peopleLoading ? <Text style={styles.help}>Loading beneficiaries…</Text> : null}
        {peopleError ? <Text accessibilityRole="alert" style={styles.error}>{peopleError}</Text> : null}
        {accessToken && !peopleLoading && !peopleError && people.length === 0 ? (
          <Text style={styles.help}>Add and link beneficiaries from the Beneficiaries page before setting individual permissions.</Text>
        ) : null}
        {people.length ? choosePerson('Beneficiary', beneficiaryId, setBeneficiaryId) : null}

        <Text style={styles.fieldLabel}>Entries they may access</Text>
        <View style={styles.choiceRow}>
          {select('all', 'All entries', selectorKind, (value) => setSelectorKind(value as 'all' | 'tag' | 'mentioning'))}
          {select('tag', 'By tag', selectorKind, (value) => setSelectorKind(value as 'all' | 'tag' | 'mentioning'))}
          {select('mentioning', 'Mentioning beneficiary', selectorKind, (value) => setSelectorKind(value as 'all' | 'tag' | 'mentioning'))}
        </View>
        {selectorKind === 'tag' ? (
          availableTags.length ? (
            <View style={styles.choiceRow}>
              {availableTags.map((tag) => (
                <Pressable
                  key={tag}
                  accessibilityRole="button"
                  accessibilityState={{ selected: selectedTag === tag, disabled: policyFrozen }}
                  disabled={policyFrozen}
                  onPress={() => { setSelectedTag(tag); clearPolicyPublishOutcome(); setGenerationError('') }}
                  style={[styles.choice, selectedTag === tag && styles.choiceSelected, policyFrozen && styles.disabled]}
                >
                  <Text style={[styles.choiceText, selectedTag === tag && styles.choiceTextSelected]}>{tag}</Text>
                </Pressable>
              ))}
            </View>
          ) : <Text style={styles.help}>No saved entry tags are available. Add a tag to an entry first.</Text>
        ) : null}

        <Text style={styles.fieldLabel}>Access level</Text>
        <View style={styles.choiceColumn}>
          {permissionChoices.map((choice) => (
            <Pressable
              key={`allow-${choice.value}`}
              accessibilityRole="button"
              accessibilityState={{ selected: accessLevel === choice.value, disabled: policyFrozen }}
              disabled={policyFrozen}
              onPress={() => { setAccessLevel(choice.value); clearPolicyPublishOutcome(); setGenerationError('') }}
              style={[styles.permissionChoice, accessLevel === choice.value && styles.choiceSelected, policyFrozen && styles.disabled]}
            >
              <Text style={[styles.choiceText, accessLevel === choice.value && styles.choiceTextSelected]}>{choice.title}</Text>
              <Text style={styles.help}>{choice.description}</Text>
            </Pressable>
          ))}
        </View>

        <Text style={styles.fieldLabel}>Deny or restrict</Text>
        <Text style={styles.help}>A deny rule overrides an allow rule at the same or lower access level.</Text>
        <View style={styles.choiceColumn}>
          {denyChoices.map((choice) => (
            <Pressable
              key={`deny-${choice.value}`}
              accessibilityRole="button"
              accessibilityState={{ selected: deniedLevel === choice.value, disabled: policyFrozen }}
              disabled={policyFrozen}
              onPress={() => { setDeniedLevel(choice.value); clearPolicyPublishOutcome(); setGenerationError('') }}
              style={[styles.permissionChoice, deniedLevel === choice.value && styles.choiceSelected, policyFrozen && styles.disabled]}
            >
              <Text style={[styles.choiceText, deniedLevel === choice.value && styles.choiceTextSelected]}>{choice.title}</Text>
              <Text style={styles.help}>{choice.description}</Text>
            </Pressable>
          ))}
        </View>
      </Panel>

      <Panel>
        <Text style={styles.sectionTitle}>Custodian or trustee</Text>
        <Text style={styles.help}>Custody records the configured unavailability threshold. It does not prove death or grant reading access.</Text>
        {people.length ? choosePerson('Custodian', custodianId, setCustodianId, true) : null}
        {custodianId ? (
          <View style={styles.daysRow}>
            <Text style={styles.fieldLabel}>Unavailable for (days)</Text>
            <TextInput
              accessibilityLabel="Unavailable days"
              editable={!policyFrozen}
              keyboardType="number-pad"
              onChangeText={(value) => { setUnavailableDays(value); clearPolicyPublishOutcome(); setGenerationError('') }}
              style={styles.daysInput}
              value={unavailableDays}
            />
          </View>
        ) : null}
        {people.length ? choosePerson('Optional trustee', trusteeId, setTrusteeId, true) : null}
        <Text style={styles.help}>A trustee receives no access unless a separate permission allows it.</Text>
      </Panel>

      <Panel>
        <Text style={styles.sectionTitle}>Default writing mode</Text>
        <Text style={styles.help}>Choose how new writing is processed. Your original entry remains preserved.</Text>
        <View style={styles.choiceColumn}>
          {([
            ['verbatim', 'Verbatim', 'Keep the text exactly as written.'],
            ['light_fix', 'Light Fix', 'Apply light corrections while preserving the original.'],
            ['review', 'Review', 'Show suggested edits for you to approve or reject.'],
          ] as const).map(([value, title, description]) => (
            <Pressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: writingMode === value, disabled: policyFrozen }}
              disabled={policyFrozen}
              onPress={() => { setWritingMode(value); clearPolicyPublishOutcome(); setGenerationError('') }}
              style={[styles.permissionChoice, writingMode === value && styles.choiceSelected, policyFrozen && styles.disabled]}
            >
              <Text style={[styles.choiceText, writingMode === value && styles.choiceTextSelected]}>{title}</Text>
              <Text style={styles.help}>{description}</Text>
            </Pressable>
          ))}
        </View>
      </Panel>

      <Panel>
        <Text style={styles.sectionTitle}>Review policy</Text>
        <Text style={styles.help}>The backend validates this generated policy before replacing the active one. Individual letters keep their own release date in the Letter Composer.</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: advancedVisible }}
          onPress={() => setAdvancedVisible((value) => !value)}
          style={styles.advancedToggle}
        >
          <Text style={styles.advancedText}>{advancedVisible ? 'Hide' : 'Show'} advanced policy language</Text>
        </Pressable>
        {advancedVisible ? <Text selectable style={styles.source}>{generated.source || 'Choose a beneficiary before granting or restricting access.'}</Text> : null}
        {generationError || generated.error ? <Text accessibilityRole="alert" style={styles.error}>{generationError || generated.error}</Text> : null}
        {outcomeMessage ? <Text accessibilityRole="status" style={styles.success}>{outcomeMessage}</Text> : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Review and publish policy"
          accessibilityState={{ disabled: policyFrozen || isPublishingPolicy || Boolean(generated.error) }}
          disabled={policyFrozen || isPublishingPolicy || Boolean(generated.error)}
          onPress={() => {
            setGenerationError('')
            clearPolicyPublishOutcome()
            requestPolicyConfirmation(generated.source)
          }}
          style={[styles.publishButton, (policyFrozen || isPublishingPolicy || Boolean(generated.error)) && styles.disabledButton]}
        >
          <Text style={styles.publishText}>{isPublishingPolicy ? 'Submitting…' : 'Review policy replacement'}</Text>
        </Pressable>
      </Panel>
    </AppScreen>
  )
}

const styles = StyleSheet.create({
  notice: { gap: 4, padding: spacing.md, borderWidth: 1, borderColor: colors.warningInk, borderRadius: 12, backgroundColor: colors.warning },
  noticeTitle: { color: colors.warningInk, fontWeight: '800', fontSize: 13 },
  sectionTitle: { color: colors.navy, fontSize: 16, fontWeight: '800' },
  group: { gap: spacing.xs },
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
  daysRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  daysInput: { minWidth: 88, minHeight: 40, paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: 10, color: colors.ink, textAlign: 'center' },
  advancedToggle: { minHeight: 42, justifyContent: 'center' },
  advancedText: { color: colors.teal, fontSize: 12, fontWeight: '700' },
  source: { padding: spacing.sm, borderRadius: 10, backgroundColor: colors.neutral, color: colors.ink, fontFamily: 'monospace', fontSize: 11, lineHeight: 17 },
  publishButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.teal },
  publishText: { color: colors.surface, fontSize: 12, fontWeight: '800' },
  disabled: { opacity: 0.55 },
  disabledButton: { opacity: 0.55 },
})
