import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { SymbolView } from 'expo-symbols'
import { AppScreen } from '@/components/AppScreen'
import { PageTitle } from '@/components/PageTitle'
import { Panel } from '@/components/Panel'
import { PreviewNotice } from '@/components/PreviewNotice'
import { useAppData } from '@/context/AppDataProvider'
import { colors, spacing } from '@/constants/theme'
import { useAuth } from '@/context/AuthProvider'
import { apiRequest, ApiError, type AccountSearchResult, type BeneficiaryRecipient, type InvitationStatusItem } from '@/services/api'

type ResultPayload = { results: AccountSearchResult[] }
type InvitationPayload = { results: InvitationStatusItem[] }
type BeneficiaryPayload = { results: BeneficiaryRecipient[] }

export default function PeopleScreen() {
  const { beneficiaries } = useAppData()
  const { accessToken, accountRole, clearRejectedSession } = useAuth()
  const insets = useContext(SafeAreaInsetsContext)
  const [showForm, setShowForm] = useState(false)
  const [username, setUsername] = useState('')
  const [relationship, setRelationship] = useState('')
  const [results, setResults] = useState<AccountSearchResult[]>([])
  const [selected, setSelected] = useState<AccountSearchResult | null>(null)
  const [incoming, setIncoming] = useState<InvitationStatusItem[]>([])
  const [outgoing, setOutgoing] = useState<InvitationStatusItem[]>([])
  const [linkedBeneficiaries, setLinkedBeneficiaries] = useState<BeneficiaryRecipient[]>([])
  const [activeInvitationTab, setActiveInvitationTab] = useState<'sent' | 'received'>('sent')
  const [loading, setLoading] = useState(false)
  const [didSearch, setDidSearch] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const invitationRequest = useRef<{ token: string; promise: Promise<void> } | null>(null)
  const activeToken = useRef(accessToken)

  const closeForm = () => {
    setShowForm(false)
    setError('')
  }

  const invitationStatus = (account: AccountSearchResult): 'pending' | 'beneficiary' | null => {
    if (linkedBeneficiaries.some((beneficiary) => beneficiary.account_id === account.account_id)) return 'beneficiary'
    if (outgoing.some((invitation) => invitation.status === 'pending' && invitation.username?.toLowerCase() === account.username.toLowerCase())) return 'pending'
    return null
  }

  const loadInvitations = useCallback(async () => {
    if (!accessToken) return
    if (invitationRequest.current?.token === accessToken) {
      await invitationRequest.current.promise
      return
    }

    const request = (async () => {
      setError('')
      try {
        const requests: Promise<unknown>[] = [apiRequest<InvitationPayload>('/invitations/incoming', { token: accessToken })]
        if (accountRole === 'owner') {
          requests.push(
            apiRequest<InvitationPayload>('/invitations/outgoing', { token: accessToken }),
            apiRequest<BeneficiaryPayload>('/auth/beneficiaries', { token: accessToken }),
          )
        }
        const [received, sent, linked] = await Promise.all(requests) as [InvitationPayload, InvitationPayload?, BeneficiaryPayload?]
        if (activeToken.current !== accessToken) return
        setIncoming(received.results)
        setOutgoing(sent?.results ?? [])
        setLinkedBeneficiaries(linked?.results ?? [])
      } catch (caught) {
        if (activeToken.current !== accessToken) return
        clearRejectedSession(caught)
        setError(caught instanceof ApiError ? caught.message : 'Invitations could not be loaded. Please try again.')
      }
    })()
    const requestRecord = { token: accessToken, promise: request }
    invitationRequest.current = requestRecord
    try {
      await request
    } finally {
      if (invitationRequest.current === requestRecord) invitationRequest.current = null
    }
  }, [accessToken, accountRole, clearRejectedSession])
  useEffect(() => {
    activeToken.current = accessToken
  }, [accessToken])

  useEffect(() => {
    const timer = setTimeout(() => { void loadInvitations() }, 0)
    return () => clearTimeout(timer)
  }, [loadInvitations])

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
    if (invitationStatus(selected)) { setError('This account already has a pending invitation or beneficiary relationship.'); return }
    setSending(true); setError(''); setNotice('')
    try {
      await apiRequest<{ person_id: string }>('/invitations/existing', { method: 'POST', token: accessToken, body: { account_id: selected.account_id, relationship: relationship.trim() } })
      setNotice(`Invitation sent to ${selected.username}.`)
      setSelected(null); setResults([]); setUsername(''); setRelationship('')
      setShowForm(false)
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
      setNotice(action === 'accept' ? 'Invitation accepted. Entry access remains controlled by the ownerâ€™s Legacy Policy.' : 'Invitation declined.')
      await loadInvitations()
    } catch (caught) { clearRejectedSession(caught); setError(caught instanceof ApiError ? caught.message : 'Invitation response failed.') }
  }

  const displayedInvitationTab = accountRole === 'beneficiary' ? 'received' : activeInvitationTab
  const sentInvitationContent = outgoing.length > 0
    ? outgoing.map((item) => (
      <View key={item.invitation_id} style={styles.inviteRow}>
        <View style={styles.personCopy}>
          <Text style={styles.personName}>{item.username}</Text>
          <Text style={styles.personMeta}>{item.relationship} - {item.status}</Text>
        </View>
      </View>
    ))
    : <Text style={styles.personMeta}>You have not sent any invitations yet.</Text>
  const receivedInvitationContent = incoming.length > 0
    ? incoming.map((item) => (
      <View key={item.invitation_id} style={styles.inviteRow}>
        <View style={styles.personCopy}>
          <Text style={styles.personName}>{item.owner_username}</Text>
          <Text style={styles.personMeta}>{item.relationship} - {item.status}</Text>
        </View>
        {item.status === 'pending' ? <View style={styles.rowActions}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Accept invitation from ${item.owner_username}`} onPress={() => void respond(item.invitation_id, 'accept')}><Text style={styles.link}>Accept</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Decline invitation from ${item.owner_username}`} onPress={() => void respond(item.invitation_id, 'decline')}><Text style={styles.link}>Decline</Text></Pressable>
        </View> : null}
      </View>
    ))
    : <Text style={styles.personMeta}>You do not have any invitations yet.</Text>

  return (
    <AppScreen
      onRefresh={accessToken ? loadInvitations : undefined}
      floatingAction={accountRole === 'beneficiary' ? undefined : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add beneficiary"
          accessibilityHint="Opens account search to invite a beneficiary"
          onPress={() => { setError(''); setShowForm(true) }}
          style={({ pressed }) => [styles.floatingAction, pressed && styles.pressed]}
        >
          <SymbolView name={{ ios: 'plus', android: 'add', web: 'add' }} tintColor={colors.surface} size={28} style={styles.actionIcon} />
        </Pressable>
      )}
    >
      <PageTitle title="Beneficiaries" description="Invite existing ENNOVA accounts you trust." />
      <Modal animationType="slide" onRequestClose={closeForm} statusBarTranslucent transparent visible={showForm}>
        <KeyboardAvoidingView behavior="padding" style={styles.modalKeyboard} testID="beneficiary-modal-keyboard-avoidance">
          <View style={[
            styles.modalBackdrop,
            {
              paddingTop: (insets?.top ?? 0) + spacing.md,
              paddingBottom: (insets?.bottom ?? 0) + spacing.md,
            },
          ]}>
            <View accessibilityViewIsModal style={styles.modalSheet} testID="beneficiary-search-modal">
              <View style={styles.modalHeader}>
                <Text accessibilityRole="header" style={styles.formTitle}>Find an ENNOVA account</Text>
                <Pressable accessibilityRole="button" accessibilityLabel="Close beneficiary search" onPress={closeForm} style={styles.closeButton}><Text style={styles.closeText}>Close</Text></Pressable>
              </View>
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.modalContent}>
        {error ? <Text style={styles.errorText} accessibilityRole="alert">{error}</Text> : null}
      {showForm ? <Panel>
        <TextInput accessibilityLabel="Username search" autoCapitalize="none" autoCorrect={false} onChangeText={(value) => { setUsername(value); setDidSearch(false) }} onSubmitEditing={() => void search()} placeholder="Username" style={styles.input} value={username} />
        <Pressable accessibilityRole="button" disabled={loading} style={styles.saveButton} onPress={() => void search()}><Text style={styles.saveText}>{loading ? 'Searching...' : 'Search accounts'}</Text></Pressable>
        {didSearch && results.length === 0 && !loading ? <Text style={styles.personMeta}>No matching accounts. Check the username and try again.</Text> : null}
        {results.map((account) => {
          const status = invitationStatus(account)
          return <Pressable key={account.account_id} accessibilityRole="button" accessibilityLabel={status === 'pending' ? `@${account.username}, invitation pending` : status === 'beneficiary' ? `@${account.username}, already a beneficiary` : `@${account.username}`} accessibilityState={{ selected: selected?.account_id === account.account_id, disabled: status !== null }} disabled={status !== null} style={[styles.result, selected?.account_id === account.account_id && styles.selected, status !== null && styles.unavailableResult]} onPress={() => setSelected(account)}><Text style={styles.personName}>{account.display_name}</Text><Text style={styles.personMeta}>@{account.username}</Text>{status ? <Text style={styles.personMeta}>{status === 'pending' ? 'Invitation pending' : 'Already a beneficiary'}</Text> : null}</Pressable>
        })}
        {selected ? <>
          <TextInput accessibilityLabel="Family relationship" onChangeText={setRelationship} placeholder="Family relationship (e.g. daughter)" style={styles.input} value={relationship} />
          <Pressable accessibilityRole="button" disabled={sending} style={styles.saveButton} onPress={() => void invite()}><Text style={styles.saveText}>{sending ? 'Sending…' : `Invite @${selected.username}`}</Text></Pressable>
        </> : null}
      </Panel> : null}
              </ScrollView>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      {notice ? <Text style={styles.notice}>{notice}</Text> : null}
      {!showForm && error ? <Text style={styles.errorText} accessibilityRole="alert">{error}</Text> : null}
      {accessToken ? <Panel>
        <View style={styles.invitationTabs}>
          {accountRole === 'owner' ? <>
            <Pressable accessibilityRole="button" accessibilityState={{ selected: displayedInvitationTab === 'sent' }} style={[styles.invitationTab, displayedInvitationTab === 'sent' && styles.invitationTabSelected]} onPress={() => setActiveInvitationTab('sent')}>
              <Text style={[styles.invitationTabText, displayedInvitationTab === 'sent' && styles.invitationTabTextSelected]}>My Beneficiaries</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityState={{ selected: displayedInvitationTab === 'received' }} style={[styles.invitationTab, displayedInvitationTab === 'received' && styles.invitationTabSelected]} onPress={() => setActiveInvitationTab('received')}>
              <Text style={[styles.invitationTabText, displayedInvitationTab === 'received' && styles.invitationTabTextSelected]}>Shared With Me</Text>
            </Pressable>
          </> : <Pressable accessibilityRole="button" accessibilityState={{ selected: true }} style={[styles.invitationTab, styles.invitationTabSelected]} onPress={() => setActiveInvitationTab('received')}>
            <Text style={[styles.invitationTabText, styles.invitationTabTextSelected]}>You are invited</Text>
          </Pressable>}
        </View>
        {displayedInvitationTab === 'sent' ? sentInvitationContent : receivedInvitationContent}
      </Panel> : null}
      {!accessToken && beneficiaries.length > 0 ? <View style={styles.list}>{beneficiaries.map((p) => <View key={p.id} style={styles.person}><View style={styles.personCopy}><Text style={styles.personName}>{p.name}</Text><Text style={styles.personMeta}>{p.relation}</Text></View></View>)}</View> : null}
      {!accessToken ? <PreviewNotice>Sign in to search registered accounts and send invitations.</PreviewNotice> : <PreviewNotice>Prolog enforces the owner’s Legacy Policy, including explicit denials and letter release rules.</PreviewNotice>}
    </AppScreen>
  )
}

const styles = StyleSheet.create({
  floatingAction: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 29, backgroundColor: colors.teal, elevation: 6, shadowColor: colors.navy, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.24, shadowRadius: 5 },
  actionIcon: { alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.82 },
  modalKeyboard: { flex: 1 },
  modalBackdrop: { flex: 1, justifyContent: 'center', paddingHorizontal: spacing.md, backgroundColor: 'rgba(15, 31, 49, 0.48)' },
  modalSheet: { width: '100%', maxHeight: '100%', flexShrink: 1, gap: spacing.md, padding: spacing.md, borderRadius: 20, backgroundColor: colors.surface },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  modalContent: { gap: spacing.sm, paddingBottom: spacing.sm },
  closeButton: { minHeight: 40, justifyContent: 'center', paddingHorizontal: spacing.sm },
  closeText: { color: colors.teal, fontSize: 12, fontWeight: '700' },
  formTitle: { color: colors.navy, fontSize: 16, fontWeight: '700' },
  input: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 10, color: colors.ink, fontSize: 13 },
  saveButton: { alignItems: 'center', minHeight: 44, justifyContent: 'center', borderRadius: 10, backgroundColor: colors.cyan },
  saveText: { color: colors.navy, fontSize: 12, fontWeight: '800' },
  notice: { color: colors.successInk, fontSize: 12 }, errorText: { color: '#8A3434', fontSize: 12 },
  invitationTabs: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },
  invitationTab: { minHeight: 44, flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: 10 },
  invitationTabSelected: { borderColor: colors.teal, backgroundColor: colors.cyan },
  invitationTabText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  invitationTabTextSelected: { color: colors.navy },
  list: { paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.surface },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 62, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  personCopy: { flex: 1, gap: 4 }, personName: { color: colors.navy, fontSize: 12, fontWeight: '700' }, personMeta: { color: colors.muted, fontSize: 10 },
  result: { padding: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }, selected: { backgroundColor: colors.cyan }, unavailableResult: { opacity: 0.6 },
  inviteRow: { flexDirection: 'row', alignItems: 'center', minHeight: 55, gap: 12 }, rowActions: { flexDirection: 'row', gap: 12 }, link: { color: colors.navy, fontWeight: '700', fontSize: 12 },
})
