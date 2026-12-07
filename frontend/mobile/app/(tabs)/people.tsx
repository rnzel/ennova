import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { AppScreen } from '@/components/AppScreen'
import { PageTitle } from '@/components/PageTitle'
import { Panel } from '@/components/Panel'
import { PreviewNotice } from '@/components/PreviewNotice'
import { useAppData } from '@/context/AppDataProvider'
import { colors, spacing } from '@/constants/theme'
import { useAuth } from '@/context/AuthProvider'
import { apiRequest, ApiError, type AccountSearchResult, type InvitationStatusItem } from '@/services/api'

type ResultPayload = { results: AccountSearchResult[] }
type InvitationPayload = { results: InvitationStatusItem[] }

export default function PeopleScreen() {
  const { beneficiaries } = useAppData()
  const { accessToken, clearRejectedSession } = useAuth()
  const [showForm, setShowForm] = useState(false)
  const [username, setUsername] = useState('')
  const [relationship, setRelationship] = useState('')
  const [results, setResults] = useState<AccountSearchResult[]>([])
  const [selected, setSelected] = useState<AccountSearchResult | null>(null)
  const [incoming, setIncoming] = useState<InvitationStatusItem[]>([])
  const [outgoing, setOutgoing] = useState<InvitationStatusItem[]>([])
  const [loading, setLoading] = useState(false)
  const [didSearch, setDidSearch] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadInvitations = async () => {
    if (!accessToken) return
    try {
      const [received, sent] = await Promise.all([
        apiRequest<InvitationPayload>('/invitations/incoming', { token: accessToken }),
        apiRequest<InvitationPayload>('/invitations/outgoing', { token: accessToken }),
      ])
      setIncoming(received.results)
      setOutgoing(sent.results)
    } catch (caught) { clearRejectedSession(caught) }
  }
  useEffect(() => { void loadInvitations() }, [accessToken])

  const search = async () => {
    setError(''); setNotice(''); setSelected(null); setResults([]); setDidSearch(false)
    if (!accessToken) { setError('Sign in to search registered ENNOVA accounts.'); return }
    if (username.trim().length < 2) { setError('Enter at least two username characters.'); return }
    setLoading(true)
    try {
      const payload = await apiRequest<ResultPayload>(`/accounts/search?q=${encodeURIComponent(username.trim())}`, { token: accessToken })
      setResults(payload.results)
      setDidSearch(true)
    } catch (caught) {
      clearRejectedSession(caught)
      setError(caught instanceof ApiError ? caught.message : 'Account search failed.')
    } finally { setLoading(false) }
  }

  const invite = async () => {
    if (!accessToken || !selected) return
    if (!relationship.trim()) { setError('Enter the family relationship.'); return }
    setSending(true); setError(''); setNotice('')
    try {
      const issued = await apiRequest<{ person_id: string }>('/invitations/existing', { method: 'POST', token: accessToken, body: { account_id: selected.account_id, relationship: relationship.trim() } })
      setNotice(`Invitation sent to ${selected.username}. After acceptance, use trustee identifier ${issued.person_id} in your Legacy Policy to grant access.`)
      setSelected(null); setResults([]); setUsername(''); setRelationship('')
      await loadInvitations()
    } catch (caught) {
      clearRejectedSession(caught)
      setError(caught instanceof ApiError && caught.status === 400 ? 'This account already has a pending invitation or is unavailable.' : caught instanceof ApiError ? caught.message : 'Invitation could not be sent.')
    } finally { setSending(false) }
  }

  const respond = async (id: string, action: 'accept' | 'decline') => {
    if (!accessToken) return
    setError('')
    try {
      await apiRequest(`/invitations/${encodeURIComponent(id)}/${action}`, { method: 'POST', token: accessToken, body: {} })
      setNotice(action === 'accept' ? 'Invitation accepted. Entry access remains controlled by the owner’s Legacy Policy.' : 'Invitation declined.')
      await loadInvitations()
    } catch (caught) { clearRejectedSession(caught); setError(caught instanceof ApiError ? caught.message : 'Invitation response failed.') }
  }

  return (
    <AppScreen>
      <PageTitle title="Beneficiaries" description="Invite existing ENNOVA accounts you trust." />
      <Pressable accessibilityLabel={showForm ? 'Cancel adding beneficiary' : 'Add beneficiary'} accessibilityRole="button" accessibilityState={{ expanded: showForm }} style={styles.action} onPress={() => setShowForm((open) => !open)}>
        <Text style={styles.actionText}>{showForm ? 'Cancel' : '+  Add beneficiary'}</Text>
      </Pressable>
      {showForm ? <Panel>
        <Text style={styles.formTitle}>Find an ENNOVA account</Text>
        <TextInput accessibilityLabel="Username search" autoCapitalize="none" autoCorrect={false} onChangeText={(value) => { setUsername(value); setDidSearch(false) }} onSubmitEditing={() => void search()} placeholder="Username" style={styles.input} value={username} />
        <Pressable accessibilityRole="button" disabled={loading} style={styles.saveButton} onPress={() => void search()}><Text style={styles.saveText}>{loading ? 'Searching…' : 'Search accounts'}</Text></Pressable>
        {didSearch && results.length === 0 && !loading ? <Text style={styles.personMeta}>No matching accounts. Check the username and try again.</Text> : null}
        {results.map((account) => <Pressable key={account.account_id} accessibilityRole="button" accessibilityState={{ selected: selected?.account_id === account.account_id }} style={[styles.result, selected?.account_id === account.account_id && styles.selected]} onPress={() => setSelected(account)}><Text style={styles.personName}>{account.display_name}</Text><Text style={styles.personMeta}>@{account.username}</Text></Pressable>)}
        {selected ? <>
          <TextInput accessibilityLabel="Family relationship" onChangeText={setRelationship} placeholder="Family relationship (e.g. daughter)" style={styles.input} value={relationship} />
          <Pressable accessibilityRole="button" disabled={sending} style={styles.saveButton} onPress={() => void invite()}><Text style={styles.saveText}>{sending ? 'Sending…' : `Invite @${selected.username}`}</Text></Pressable>
        </> : null}
      </Panel> : null}
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
      {error ? <Text style={styles.errorText} accessibilityRole="alert">{error}</Text> : null}
      {incoming.length > 0 ? <Panel><Text style={styles.formTitle}>Invitations for you</Text>{incoming.map((item) => <View key={item.invitation_id} style={styles.inviteRow}><View style={styles.personCopy}><Text style={styles.personName}>{item.owner_username}</Text><Text style={styles.personMeta}>{item.relationship} · {item.status}</Text></View>{item.status === 'pending' ? <View style={styles.rowActions}><Pressable onPress={() => void respond(item.invitation_id, 'accept')}><Text style={styles.link}>Accept</Text></Pressable><Pressable onPress={() => void respond(item.invitation_id, 'decline')}><Text style={styles.link}>Decline</Text></Pressable></View> : null}</View>)}</Panel> : null}
      {outgoing.length > 0 ? <Panel><Text style={styles.formTitle}>Sent invitations</Text>{outgoing.map((item) => <View key={item.invitation_id} style={styles.inviteRow}><View style={styles.personCopy}><Text style={styles.personName}>{item.username}</Text><Text style={styles.personMeta}>{item.relationship} · {item.status}</Text>{item.person_id ? <Text style={styles.personMeta}>Policy identifier: {item.person_id}</Text> : null}</View></View>)}</Panel> : null}
      {!accessToken && beneficiaries.length > 0 ? <View style={styles.list}>{beneficiaries.map((p) => <View key={p.id} style={styles.person}><View style={styles.personCopy}><Text style={styles.personName}>{p.name}</Text><Text style={styles.personMeta}>{p.relation}</Text></View></View>)}</View> : null}
      {!accessToken ? <PreviewNotice>Sign in to search registered accounts and send invitations.</PreviewNotice> : <PreviewNotice>Invitation acceptance establishes a beneficiary relationship only. The owner’s Legacy Policy and Prolog authorization control entry access.</PreviewNotice>}
    </AppScreen>
  )
}

const styles = StyleSheet.create({
  action: { alignItems: 'center', justifyContent: 'center', minHeight: 46, borderRadius: 12, backgroundColor: colors.teal },
  actionText: { color: colors.surface, fontSize: 13, fontWeight: '700' },
  formTitle: { color: colors.navy, fontSize: 16, fontWeight: '700' },
  input: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 10, color: colors.ink, fontSize: 13 },
  saveButton: { alignItems: 'center', minHeight: 44, justifyContent: 'center', borderRadius: 10, backgroundColor: colors.cyan },
  saveText: { color: colors.navy, fontSize: 12, fontWeight: '800' },
  notice: { color: colors.successInk, fontSize: 12 }, errorText: { color: '#8A3434', fontSize: 12 },
  list: { paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.surface },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 62, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  personCopy: { flex: 1, gap: 4 }, personName: { color: colors.navy, fontSize: 12, fontWeight: '700' }, personMeta: { color: colors.muted, fontSize: 10 },
  result: { padding: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }, selected: { backgroundColor: colors.cyan },
  inviteRow: { flexDirection: 'row', alignItems: 'center', minHeight: 55, gap: 12 }, rowActions: { flexDirection: 'row', gap: 12 }, link: { color: colors.navy, fontWeight: '700', fontSize: 12 },
})
