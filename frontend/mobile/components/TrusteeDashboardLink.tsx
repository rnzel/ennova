// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Scripting (scoped Trustee dashboard discovery)

import { useEffect, useState } from 'react'
import { router } from 'expo-router'
import { Text } from 'react-native'
import { ActionButton } from '@/components/ActionButton'
import { Panel } from '@/components/Panel'
import { useAuth } from '@/context/AuthProvider'
import { apiRequest, type TrusteeAssignment } from '@/services/api'

export function TrusteeDashboardLink() {
  const { accessToken, clearRejectedSession } = useAuth()
  const [hasAssignments, setHasAssignments] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!accessToken) return
    let active = true
    void apiRequest<{ assignments: TrusteeAssignment[] }>(
      '/trustee/assignments',
      { token: accessToken },
    ).then((payload) => {
      if (active) setHasAssignments(payload.assignments.length > 0)
    }).catch((reason: unknown) => {
      if (!active) return
      clearRejectedSession(reason)
      setError('Trustee assignments could not be loaded.')
    })
    return () => { active = false }
  }, [accessToken, clearRejectedSession])

  if (!accessToken || (!hasAssignments && !error)) return null
  return (
    <Panel>
      {error ? <Text accessibilityRole="alert">{error}</Text> : null}
      {hasAssignments ? (
        <ActionButton
          label="Open Trustee dashboard"
          variant="secondary"
          onPress={() => router.push('/trustee')}
        />
      ) : null}
    </Panel>
  )
}
