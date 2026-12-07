import { useEffect, useState } from 'react'
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AppScreen } from '@/components/AppScreen'
import { ChatConversation } from '@/components/ChatConversation'
import { useAuth } from '@/context/AuthProvider'
import { apiRequest } from '@/services/api'
import { colors, spacing } from '@/constants/theme'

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
  return (
    <AppScreen scroll={false} contentBottomPadding={keyboardVisible ? 0 : insets.bottom + spacing.sm}>
      {owners.length > 0 ? <View style={styles.selector}>
        <Text style={styles.label}>Ask about</Text>
        {accountRole === 'owner' ? <Pressable style={styles.option} onPress={() => setSelectedOwner('')}><Text style={styles.optionText}>{selectedOwner ? 'My diary' : 'My diary ✓'}</Text></Pressable> : null}
        {owners.map((owner) => <Pressable key={owner.owner_id} style={styles.option} onPress={() => setSelectedOwner(owner.owner_id)}><Text style={styles.optionText}>{owner.owner_username} · {owner.relationship}{selectedOwner === owner.owner_id ? ' ✓' : ''}</Text></Pressable>)}
      </View> : null}
      {accountRole ? <ChatConversation key={`${accessToken}:${role}:${selectedOwner}`} role={role} token={accessToken} clearRejectedSession={clearRejectedSession} ownerId={selectedOwner || (accountRole === 'beneficiary' ? account?.owner_id : undefined)} /> : <ChatConversation role="owner" token={null} clearRejectedSession={clearRejectedSession} />}
    </AppScreen>
  )
}

const styles = StyleSheet.create({ selector: { padding: 10, gap: 6 }, label: { color: colors.navy, fontWeight: '700', fontSize: 12 }, option: { padding: 8, borderRadius: 8, backgroundColor: colors.cyan }, optionText: { color: colors.navy, fontSize: 12 } })
