import { useEffect, useState } from 'react'
import { Keyboard } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AppScreen } from '@/components/AppScreen'
import { ChatConversation } from '@/components/ChatConversation'
import { useAuth } from '@/context/AuthProvider'
import { apiRequest } from '@/services/api'
import { spacing } from '@/constants/theme'

type LinkedOwner = { owner_id: string; owner_username: string; person_id: string; relationship: string }

export default function AssistantScreen() {
  const { accountRole, accessToken, clearRejectedSession, account } = useAuth()
  const insets = useSafeAreaInsets()
  const [owners, setOwners] = useState<LinkedOwner[]>([])
  const [selectedOwner, setSelectedOwner] = useState('')
  const [keyboardVisible, setKeyboardVisible] = useState(false)
  useEffect(() => {
    if (!accessToken) return
    apiRequest<{ results: LinkedOwner[] }>('/beneficiary/relationships', { token: accessToken })
      .then(({ results }) => { setOwners(results); if (results.length === 1) setSelectedOwner(results[0].owner_id) })
      .catch(clearRejectedSession)
  }, [accessToken])
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true))
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  const askingLinkedDiary = Boolean(selectedOwner)
  const role = askingLinkedDiary || accountRole === 'beneficiary' ? 'beneficiary' : 'owner'
  const diaryOptions = [
    ...(accountRole === 'owner' ? [{ id: '', label: 'My diary' }] : []),
    ...owners.map((owner) => ({
      id: owner.owner_id,
      label: `${owner.owner_username} · ${owner.relationship}`,
    })),
  ]
  return (
    <AppScreen scroll={false} contentBottomPadding={keyboardVisible ? 0 : insets.bottom + spacing.sm}>
      {accountRole ? <ChatConversation
        key={`${accessToken}:${role}:${selectedOwner}`}
        role={role}
        token={accessToken}
        clearRejectedSession={clearRejectedSession}
        ownerId={selectedOwner || (accountRole === 'beneficiary' ? account?.owner_id : undefined)}
        diaryOptions={diaryOptions}
        selectedDiaryId={selectedOwner}
        onSelectDiary={setSelectedOwner}
      /> : <ChatConversation role="owner" token={null} clearRejectedSession={clearRejectedSession} />}
    </AppScreen>
  )
}
