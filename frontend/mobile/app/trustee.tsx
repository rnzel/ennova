// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Scripting (Trustee status and report interface)

import { useCallback, useEffect, useState } from 'react'
import { router } from 'expo-router'
import { StyleSheet, Text, TextInput, View } from 'react-native'
import { ActionButton } from '@/components/ActionButton'
import { AppScreen } from '@/components/AppScreen'
import { PageTitle } from '@/components/PageTitle'
import { Panel } from '@/components/Panel'
import { colors, spacing } from '@/constants/theme'
import { useAuth } from '@/context/AuthProvider'
import {
  apiRequest,
  type TrusteeAssignment,
  type TrusteeReport,
} from '@/services/api'

type ResponseType = TrusteeReport['response_type']

function formatStatus(status: TrusteeAssignment['status']): string {
  return {
    active: 'Active',
    check_in_overdue: 'Check-in Overdue',
    trustee_notified: 'Trustee Notified',
    report_pending: 'Report Pending',
    legacy_mode: 'Legacy Mode',
  }[status]
}

function formatDate(value: string | null): string {
  if (!value) return 'Not yet checked in'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Unavailable' : date.toLocaleString()
}

export default function TrusteeDashboard() {
  const { accessToken, clearRejectedSession } = useAuth()
  const [assignments, setAssignments] = useState<TrusteeAssignment[]>([])
  const [details, setDetails] = useState<Record<string, string>>({})
  const [busyOwner, setBusyOwner] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadAssignments = useCallback(async () => {
    if (!accessToken) return
    try {
      const payload = await apiRequest<{ assignments: TrusteeAssignment[] }>(
        '/trustee/assignments',
        { token: accessToken },
      )
      setAssignments(payload.assignments)
      setError('')
    } catch (reason) {
      clearRejectedSession(reason)
      setError('Trustee status could not be loaded. Please try again.')
    } finally {
      setLoading(false)
    }
  }, [accessToken, clearRejectedSession])

  // Initial API synchronization is intentional; the response populates this screen.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadAssignments() }, [loadAssignments])

  const submitResponse = async (
    assignment: TrusteeAssignment,
    responseType: ResponseType,
  ) => {
    if (!accessToken || busyOwner) return
    const reportDetails = details[assignment.owner_id]?.trim() ?? ''
    if (responseType === 'death_confirmation' && !reportDetails) {
      setError('Enter report details before submitting a death confirmation report.')
      return
    }
    setBusyOwner(assignment.owner_id)
    setError('')
    try {
      await apiRequest<TrusteeReport>(
        `/trustee/owners/${encodeURIComponent(assignment.owner_id)}/reports`,
        {
          method: 'POST',
          token: accessToken,
          body: {
            response_type: responseType,
            ...(reportDetails ? { details: reportDetails } : {}),
          },
        },
      )
      setDetails((current) => ({ ...current, [assignment.owner_id]: '' }))
      await loadAssignments()
    } catch (reason) {
      clearRejectedSession(reason)
      setError('Your response could not be submitted. Please review the current status.')
    } finally {
      setBusyOwner(null)
    }
  }

  return (
    <AppScreen onRefresh={accessToken ? loadAssignments : undefined}>
      <PageTitle
        title="Trustee dashboard"
        description="Review check-in status and submit an attestation. Trustee reports do not activate Legacy Mode or grant diary access."
      />
      <ActionButton
        label="Back to Profile"
        variant="secondary"
        onPress={() => router.back()}
      />
      {!accessToken ? (
        <Panel>
          <Text style={styles.detail}>Sign in to view Trustee assignments.</Text>
          <ActionButton
            label="Sign in"
            variant="secondary"
            onPress={() => router.push('/login')}
          />
        </Panel>
      ) : null}
      {loading && accessToken ? (
        <Text style={styles.detail}>Loading assigned Owner status…</Text>
      ) : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {!loading && accessToken && assignments.length === 0 ? (
        <Panel>
          <Text style={styles.detail}>No Owner has assigned you as Trustee.</Text>
        </Panel>
      ) : null}
      {assignments.map((assignment) => {
        const pendingDeathReport = assignment.report?.status === 'pending'
          && assignment.report.response_type === 'death_confirmation'
        return (
          <Panel key={assignment.owner_id}>
            <Text style={styles.owner}>{assignment.owner_username}</Text>
            <Text style={styles.status}>Status: {formatStatus(assignment.status)}</Text>
            <Text style={styles.detail}>
              Last successful check-in: {formatDate(assignment.last_check_in_at)}
            </Text>
            <Text style={styles.detail}>
              Seven-day deadline: {formatDate(assignment.next_deadline_at)}
            </Text>
            {assignment.report ? (
              <View style={styles.report}>
                <Text style={styles.status}>
                  Latest response: {assignment.report.response_type.replace(/_/g, ' ')} ({assignment.report.status})
                </Text>
                {assignment.report.details ? (
                  <Text style={styles.detail}>{assignment.report.details}</Text>
                ) : null}
              </View>
            ) : null}
            {pendingDeathReport ? (
              <Text style={styles.warning}>
                Your report is pending. Only the Owner’s separate authorized testing control can activate Legacy Mode.
              </Text>
            ) : (
              <>
                <TextInput
                  accessibilityLabel={`Death confirmation report details for ${assignment.owner_username}`}
                  multiline
                  onChangeText={(value) => setDetails((current) => ({
                    ...current,
                    [assignment.owner_id]: value,
                  }))}
                  placeholder="Details are required for a death confirmation report"
                  style={styles.input}
                  value={details[assignment.owner_id] ?? ''}
                />
                <ActionButton
                  label="Owner is Safe"
                  variant="secondary"
                  disabled={busyOwner !== null || assignment.status === 'legacy_mode'}
                  onPress={() => void submitResponse(assignment, 'owner_safe')}
                />
                <ActionButton
                  label="Unable to Contact Owner"
                  variant="secondary"
                  disabled={busyOwner !== null || assignment.status === 'legacy_mode'}
                  onPress={() => void submitResponse(assignment, 'unable_to_contact')}
                />
                <ActionButton
                  label="Submit Death Confirmation Report"
                  disabled={
                    busyOwner !== null
                    || assignment.status === 'legacy_mode'
                    || !(details[assignment.owner_id] ?? '').trim()
                  }
                  onPress={() => void submitResponse(assignment, 'death_confirmation')}
                />
              </>
            )}
          </Panel>
        )
      })}
    </AppScreen>
  )
}

const styles = StyleSheet.create({
  owner: {
    color: colors.navy,
    fontSize: 16,
    fontWeight: '700',
  },
  status: {
    color: colors.navy,
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  detail: {
    color: colors.ink,
    fontSize: 12,
    lineHeight: 18,
  },
  warning: {
    color: colors.warningInk,
    fontSize: 12,
    lineHeight: 18,
  },
  error: {
    color: colors.danger,
    fontSize: 12,
  },
  report: {
    gap: spacing.xs,
    padding: spacing.sm,
    borderRadius: 12,
    backgroundColor: colors.neutral,
  },
  input: {
    minHeight: 86,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 11,
    color: colors.ink,
    backgroundColor: colors.surface,
    textAlignVertical: 'top',
  },
})
