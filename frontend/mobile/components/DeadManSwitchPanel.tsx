// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Scripting (owner check-in and report orchestration)

import { useCallback, useEffect, useState } from 'react'
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { ActionButton } from '@/components/ActionButton'
import { Panel } from '@/components/Panel'
import { colors, spacing } from '@/constants/theme'
import { useAuth } from '@/context/AuthProvider'
import {
  ApiError,
  apiRequest,
  type AccountSearchResult,
  type DeadManSwitchStatus,
} from '@/services/api'

const DEATH_TRIGGER_CONFIRMATION = 'I CONFIRM DEATH TRIGGER'

const statusLabels: Record<DeadManSwitchStatus['status'], string> = {
  active: 'Active',
  check_in_overdue: 'Check-in Overdue',
  trustee_notified: 'Trustee Notified',
  report_pending: 'Report Pending',
  legacy_mode: 'Legacy Mode',
}

function displayDate(value: string | null): string {
  if (!value) return 'Not yet checked in'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleString()
}

export function DeadManSwitchPanel() {
  const { accessToken, clearRejectedSession } = useAuth()
  const [status, setStatus] = useState<DeadManSwitchStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<AccountSearchResult[]>([])
  const [selected, setSelected] = useState<AccountSearchResult | null>(null)
  const [searchError, setSearchError] = useState('')
  const [resolution, setResolution] = useState('')
  const [triggerVisible, setTriggerVisible] = useState(false)
  const [triggerPassword, setTriggerPassword] = useState('')
  const [triggerPhrase, setTriggerPhrase] = useState('')

  const loadStatus = useCallback(async () => {
    if (!accessToken) return
    try {
      const current = await apiRequest<DeadManSwitchStatus>(
        '/dead-man-switch/status',
        { token: accessToken },
      )
      setStatus(current)
      setMessage('')
    } catch (error) {
      clearRejectedSession(error)
      setMessage('Dead Man’s Switch status could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [accessToken, clearRejectedSession])

  useEffect(() => {
    // Initial API synchronization is intentional; the response populates this panel.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadStatus()
  }, [loadStatus])

  const submitCheckIn = async () => {
    if (!accessToken || busy) return
    setBusy(true)
    setMessage('')
    try {
      await apiRequest('/dead-man-switch/check-in', {
        method: 'POST',
        token: accessToken,
      })
      await loadStatus()
      setMessage('Check-in recorded using server time.')
    } catch (error) {
      clearRejectedSession(error)
      setMessage(error instanceof ApiError && error.status === 403
        ? 'Check-in is unavailable after Legacy Mode begins.'
        : 'Your check-in could not be recorded. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const searchTrustees = async () => {
    if (!accessToken || query.trim().length < 2) {
      setSearchError('Enter at least two characters to search.')
      return
    }
    setSearchError('')
    setResults([])
    try {
      const payload = await apiRequest<{ results: AccountSearchResult[] }>(
        `/accounts/search?q=${encodeURIComponent(query.trim())}`,
        { token: accessToken },
      )
      setResults(payload.results)
      if (payload.results.length === 0) setSearchError('No matching registered accounts.')
    } catch (error) {
      clearRejectedSession(error)
      setSearchError('Registered accounts could not be searched.')
    }
  }

  const saveTrustee = async () => {
    if (!accessToken || !selected || busy) return
    setBusy(true)
    setSearchError('')
    try {
      await apiRequest('/dead-man-switch/trustee', {
        method: 'PUT',
        token: accessToken,
        body: { account_id: selected.account_id },
      })
      setSelected(null)
      setResults([])
      setQuery('')
      await loadStatus()
    } catch (error) {
      clearRejectedSession(error)
      setSearchError('The Trustee assignment could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  const resolveReport = async () => {
    if (!accessToken || !status?.pending_report || !resolution.trim() || busy) return
    setBusy(true)
    try {
      await apiRequest(
        `/dead-man-switch/reports/${encodeURIComponent(status.pending_report.report_id)}/resolve`,
        {
          method: 'POST',
          token: accessToken,
          body: { resolution: resolution.trim() },
        },
      )
      setResolution('')
      await loadStatus()
    } catch (error) {
      clearRejectedSession(error)
      setMessage('The Trustee report could not be resolved.')
    } finally {
      setBusy(false)
    }
  }

  const activateTestingTrigger = async () => {
    if (
      !accessToken
      || busy
      || !triggerPassword
      || triggerPhrase !== DEATH_TRIGGER_CONFIRMATION
    ) return
    setBusy(true)
    try {
      await apiRequest('/death-trigger', {
        method: 'POST',
        token: accessToken,
        body: {
          password: triggerPassword,
          confirmation: triggerPhrase,
        },
      })
      setTriggerVisible(false)
      setTriggerPassword('')
      setTriggerPhrase('')
      await loadStatus()
    } catch (error) {
      clearRejectedSession(error)
      setMessage(error instanceof ApiError && error.status === 401
        ? 'The password or confirmation was not accepted.'
        : 'The testing-only Death Trigger could not be activated.')
    } finally {
      setBusy(false)
    }
  }

  const legacyMode = status?.status === 'legacy_mode'

  return (
    <Panel>
      <Text style={styles.heading}>Dead Man’s Switch</Text>
      <Text style={styles.description}>
        Seven consecutive days is this project’s inactivity threshold. Inactivity and
        Trustee reports never prove death or activate Legacy Mode.
      </Text>
      {!accessToken ? (
        <Text style={styles.detail}>Sign in as the Owner to manage check-ins.</Text>
      ) : null}
      {loading && accessToken ? (
        <Text style={styles.detail}>Loading check-in status…</Text>
      ) : null}
      {status ? (
        <View style={styles.statusBlock}>
          <Text style={styles.status}>Status: {statusLabels[status.status]}</Text>
          <Text style={styles.detail}>
            Last successful check-in: {displayDate(status.last_check_in_at)}
          </Text>
          <Text style={styles.detail}>
            Next deadline: {displayDate(status.next_deadline_at)}
          </Text>
          {status.trustee_username ? (
            <Text style={styles.detail}>Assigned Trustee: {status.trustee_username}</Text>
          ) : (
            <Text style={styles.warning}>Assign one registered Trustee to include them in in-app check-in alerts.</Text>
          )}
          {status.reports[0] && !status.pending_report ? (
            <View style={styles.statusBlock}>
              <Text style={styles.status}>
                Latest report: {status.reports[0].status.replace(/_/g, ' ')}
              </Text>
              <Text style={styles.detail}>
                Submitted: {displayDate(status.reports[0].submitted_at)}
              </Text>
              {status.reports[0].resolution ? (
                <Text style={styles.detail}>
                  Resolution: {status.reports[0].resolution}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
      {message ? <Text accessibilityRole="alert" style={styles.message}>{message}</Text> : null}
      <ActionButton
        label={busy ? 'Recording check-in…' : 'I’m Safe — Check In'}
        disabled={busy || loading || legacyMode || !status?.trustee_account_id}
        onPress={() => void submitCheckIn()}
      />

      <View style={styles.divider} />
      <Text style={styles.subheading}>
        {status?.trustee_username ? 'Change assigned Trustee' : 'Assign one Trustee'}
      </Text>
      <Text style={styles.detail}>
        Search for an existing registered non-Owner account. Trustee assignment does not grant diary access.
      </Text>
      <TextInput
        accessibilityLabel="Search registered Trustee accounts"
        autoCapitalize="none"
        onChangeText={setQuery}
        placeholder="Search username"
        style={styles.input}
        value={query}
      />
      <ActionButton
        label="Search accounts"
        variant="secondary"
        disabled={busy || legacyMode}
        onPress={() => void searchTrustees()}
      />
      {results.map((result) => (
        <Pressable
          key={result.account_id}
          accessibilityRole="button"
          accessibilityLabel={`Select ${result.username} as Trustee`}
          accessibilityState={{ selected: selected?.account_id === result.account_id }}
          onPress={() => setSelected(result)}
          style={({ pressed }) => [
            styles.result,
            selected?.account_id === result.account_id && styles.selectedResult,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.detail}>{result.username}</Text>
        </Pressable>
      ))}
      {selected ? (
        <ActionButton
          label={`Assign ${selected.username} as Trustee`}
          disabled={busy || legacyMode}
          onPress={() => void saveTrustee()}
        />
      ) : null}
      {searchError ? <Text accessibilityRole="alert" style={styles.message}>{searchError}</Text> : null}

      {status?.pending_report ? (
        <View style={styles.report}>
          <Text style={styles.subheading}>Pending Trustee death confirmation report</Text>
          <Text style={styles.detail}>{status.pending_report.details}</Text>
          <Text style={styles.detail}>
            Submitted: {displayDate(status.pending_report.submitted_at)}
          </Text>
          <TextInput
            accessibilityLabel="Report resolution"
            multiline
            onChangeText={setResolution}
            placeholder="Describe how you are resolving this report"
            style={[styles.input, styles.multiline]}
            value={resolution}
          />
          <ActionButton
            label="Resolve report"
            variant="secondary"
            disabled={busy || !resolution.trim()}
            onPress={() => void resolveReport()}
          />
          <Text style={styles.detail}>
            Resolving a report does not activate the Death Trigger.
          </Text>
        </View>
      ) : null}

      <View style={styles.divider} />
      <Text style={styles.subheading}>Testing-only control</Text>
      <Text style={styles.detail}>
        This Owner-authenticated prototype control freezes the saved policy and starts Legacy Mode.
      </Text>
      <ActionButton
        label="Simulate Death Trigger (Testing Only)"
        variant="secondary"
        disabled={busy || legacyMode}
        onPress={() => setTriggerVisible(true)}
      />

      <Modal
        animationType="fade"
        onRequestClose={() => setTriggerVisible(false)}
        transparent
        visible={triggerVisible}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modal}>
            <Text style={styles.subheading}>Confirm testing-only activation</Text>
            <Text style={styles.detail}>
              This cannot be undone. Enter your password and the exact confirmation phrase.
            </Text>
            <TextInput
              accessibilityLabel="Owner password"
              autoCapitalize="none"
              onChangeText={setTriggerPassword}
              placeholder="Owner password"
              secureTextEntry
              style={styles.input}
              value={triggerPassword}
            />
            <TextInput
              accessibilityLabel="Death Trigger confirmation phrase"
              autoCapitalize="characters"
              onChangeText={setTriggerPhrase}
              placeholder={DEATH_TRIGGER_CONFIRMATION}
              style={styles.input}
              value={triggerPhrase}
            />
            <ActionButton
              label="Confirm Death Trigger"
              disabled={
                busy
                || !triggerPassword
                || triggerPhrase !== DEATH_TRIGGER_CONFIRMATION
              }
              onPress={() => void activateTestingTrigger()}
            />
            <ActionButton
              label="Cancel"
              variant="secondary"
              disabled={busy}
              onPress={() => setTriggerVisible(false)}
            />
          </View>
        </View>
      </Modal>
    </Panel>
  )
}

const styles = StyleSheet.create({
  heading: {
    color: colors.navy,
    fontSize: 16,
    fontWeight: '700',
  },
  subheading: {
    color: colors.navy,
    fontSize: 13,
    fontWeight: '700',
  },
  description: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
  },
  statusBlock: {
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: 12,
    backgroundColor: colors.neutral,
  },
  status: {
    color: colors.navy,
    fontSize: 13,
    fontWeight: '700',
  },
  detail: {
    color: colors.ink,
    fontSize: 12,
    lineHeight: 18,
  },
  warning: {
    color: colors.warningInk,
    fontSize: 12,
  },
  message: {
    color: colors.danger,
    fontSize: 12,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: spacing.xs,
    backgroundColor: colors.border,
  },
  input: {
    minHeight: 46,
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    color: colors.ink,
    backgroundColor: colors.surface,
    fontSize: 13,
  },
  multiline: {
    minHeight: 88,
    paddingTop: spacing.sm,
    textAlignVertical: 'top',
  },
  result: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
  },
  selectedResult: {
    borderColor: colors.teal,
    backgroundColor: colors.cyan,
  },
  pressed: {
    opacity: 0.75,
  },
  report: {
    gap: spacing.sm,
    paddingTop: spacing.sm,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: spacing.md,
    backgroundColor: 'rgba(23, 36, 58, 0.55)',
  },
  modal: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: 18,
    backgroundColor: colors.surface,
  },
})
