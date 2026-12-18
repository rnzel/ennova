// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Scripting (API orchestration and in-memory UI state)

import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { initialEntries, initialPolicy } from '../data/mockData'
import type { Beneficiary, DiaryEntry, NewBeneficiary, NewEntry } from '../types'
import { useAuth } from './AuthProvider'
import {
  ApiError,
  apiRequest,
  fetchReleasedLetter,
  fetchReleasedLetters,
  fetchNotifications,
  markNotificationRead as markNotificationReadRequest,
  markReleasedLetterRead,
  type ApiEntryDetail,
  type ApiEntryList,
  type InAppNotification,
  type PolicyUpdateResponse,
  type ReleasedLetterDetail,
  type ReleasedLetterSummary,
} from '@/services/api'

export type PolicyPublishOutcome = {
  source: string
  mode: 'backend' | 'preview'
}

type PolicyConfirmation = {
  mode: 'backend' | 'preview'
  source: string
}

type AppData = {
  entries: DiaryEntry[]
  beneficiaries: Beneficiary[]
  policy: string
  policyConfirmation: PolicyConfirmation | null
  policyConfirmationError: string
  policyPublishOutcome: PolicyPublishOutcome | null
  policyFrozen: boolean
  isPublishingPolicy: boolean
  addEntry: (entry: NewEntry) => void
  addBeneficiary: (beneficiary: NewBeneficiary) => void
  setPolicy: (policy: string) => void
  requestPolicyConfirmation: (source: string) => void
  cancelPolicyConfirmation: () => void
  confirmPolicyUpdate: () => Promise<boolean>
  clearPolicyPublishOutcome: () => void
  refreshEntries: () => Promise<void>
  loadEntryDetail: (entryId: string, forceRefresh?: boolean) => Promise<ApiEntryDetail>
  entryDetails: Record<string, ApiEntryDetail>
  entriesLoading: boolean
  entriesError: string
  inboxLetters: ReleasedLetterSummary[]
  inboxUnreadCount: number
  inboxLoading: boolean
  inboxError: string
  refreshInboxLetters: () => Promise<void>
  loadInboxLetter: (ownerId: string, entryId: string) => Promise<ReleasedLetterDetail>
  markInboxLetterRead: (ownerId: string, entryId: string) => Promise<void>
  notifications: InAppNotification[]
  notificationUnreadCount: number
  notificationsLoading: boolean
  notificationsError: string
  refreshNotifications: () => Promise<void>
  markNotificationRead: (notificationId: string) => Promise<void>
}

const AppDataContext = createContext<AppData | null>(null)

export function AppDataProvider({ children }: PropsWithChildren) {
  const { accessToken, accountRole, clearRejectedSession } = useAuth()
  const [entries, setEntries] = useState(initialEntries)
  const [beneficiaries, setBeneficiaries] = useState<Beneficiary[]>([])
  const [policyState, setPolicyState] = useState({
    token: accessToken,
    source: accessToken ? '' : initialPolicy,
  })
  const policy = policyState.token === accessToken
    ? policyState.source
    : accessToken ? '' : initialPolicy
  const setPolicy = (source: string) => setPolicyState({ token: accessToken, source })
  const [policyConfirmation, setPolicyConfirmation] = useState<PolicyConfirmation | null>(null)
  const [policyConfirmationError, setPolicyConfirmationError] = useState('')
  const [policyPublishOutcome, setPolicyPublishOutcome] = useState<PolicyPublishOutcome | null>(null)
  const [policyFrozen, setPolicyFrozen] = useState(false)
  const [isPublishingPolicy, setIsPublishingPolicy] = useState(false)
  const [entriesLoading, setEntriesLoading] = useState(false)
  const [entriesError, setEntriesError] = useState('')
  const [inboxState, setInboxState] = useState<{
    token: string | null
    letters: ReleasedLetterSummary[]
    loading: boolean
    error: string
  }>({ token: accessToken, letters: [], loading: false, error: '' })
  const inboxLetters = inboxState.token === accessToken ? inboxState.letters : []
  const inboxLoading = inboxState.token === accessToken && inboxState.loading
  const inboxError = inboxState.token === accessToken ? inboxState.error : ''
  const inboxUnreadCount = inboxLetters.reduce((count, letter) => count + Number(!letter.read), 0)
  const [notificationState, setNotificationState] = useState<{
    token: string | null
    notifications: InAppNotification[]
    unreadCount: number
    loading: boolean
    error: string
  }>({ token: accessToken, notifications: [], unreadCount: 0, loading: false, error: '' })
  const notifications = notificationState.token === accessToken
    ? notificationState.notifications
    : []
  const notificationUnreadCount = notificationState.token === accessToken
    ? notificationState.unreadCount
    : 0
  const notificationsLoading = notificationState.token === accessToken && notificationState.loading
  const notificationsError = notificationState.token === accessToken ? notificationState.error : ''
  const [entryDetailState, setEntryDetailState] = useState<{
    token: string | null
    entries: Record<string, ApiEntryDetail>
  }>({ token: accessToken, entries: {} })
  const entryDetails = entryDetailState.token === accessToken ? entryDetailState.entries : {}
  const entryDetailCache = useRef(new Map<string, ApiEntryDetail>())
  const entryDetailRequests = useRef(new Map<string, Promise<ApiEntryDetail>>())
  const entriesRequest = useRef<{ token: string; promise: Promise<void> } | null>(null)
  const inboxRequest = useRef<{ token: string; promise: Promise<void> } | null>(null)
  const notificationRequest = useRef<{ token: string; promise: Promise<void> } | null>(null)
  const entriesOwnerToken = useRef<string | null>(null)
  const currentToken = useRef(accessToken)
  useEffect(() => {
    currentToken.current = accessToken
  }, [accessToken])

  useEffect(() => {
    entryDetailCache.current.clear()
    entryDetailRequests.current.clear()
  }, [accessToken, accountRole])

  const loadEntryDetail = useCallback((entryId: string, forceRefresh = false): Promise<ApiEntryDetail> => {
    if (!accessToken || accountRole !== 'owner') {
      return Promise.reject(new ApiError(403, 'owner_required', 'Sign in as the owner to read this entry.'))
    }
    const requestKey = `${accessToken}:${entryId}`
    const cached = entryDetailCache.current.get(requestKey)
    if (cached && !forceRefresh) return Promise.resolve(cached)
    const pending = entryDetailRequests.current.get(requestKey)
    if (pending) return pending
    const token = accessToken
    const request = apiRequest<ApiEntryDetail>(`/entries/${encodeURIComponent(entryId)}`, { token })
      .then((detail) => {
        if (currentToken.current === token) {
          entryDetailCache.current.set(requestKey, detail)
          setEntryDetailState((current) => ({
            token,
            entries: current.token === token
              ? { ...current.entries, [entryId]: detail }
              : { [entryId]: detail },
          }))
        }
        return detail
      })
      .finally(() => {
        if (entryDetailRequests.current.get(requestKey) === request) {
          entryDetailRequests.current.delete(requestKey)
        }
      })
    entryDetailRequests.current.set(requestKey, request)
    return request
  }, [accessToken, accountRole])

  const refreshEntries = useCallback(async () => {
    if (!accessToken) return
    if (accountRole === 'beneficiary') {
      setEntries([])
      setEntriesError('')
      setEntriesLoading(false)
      return
    }
    if (accountRole !== 'owner') {
      setEntries([])
      setEntriesError('Your account access could not be confirmed. Please sign in again.')
      setEntriesLoading(false)
      return
    }
    if (entriesRequest.current?.token === accessToken) {
      await entriesRequest.current.promise
      return
    }

    const token = accessToken
    setEntriesLoading(true)
    setEntriesError('')
    const requestRecord = { token, promise: Promise.resolve() }
    const request = apiRequest<ApiEntryList>('/entries', { token })
      .then((response) => {
        if (currentToken.current !== token) return
        const mappedEntries: DiaryEntry[] = response.entries.map((entry): DiaryEntry => {
          const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(
            new Date(entry.created_at),
          )
          return {
            id: entry.entry_id,
            title: entry.title ?? entry.entry_id,
            date,
            createdAt: entry.created_at,
            summary: entry.preview?.trim()
              || (entry.topics.length ? `Topics: ${entry.topics.join(', ')}` : 'No preview available.'),
            content: entry.preview?.trim() ?? '',
            writingMode: 'Verbatim',
            source: 'api',
            kind: entry.kind,
            topics: entry.topics,
            mentionedAccountIds: entry.mentioned_account_ids ?? [],
            disclaimer: entry.disclaimer,
          }
        })
        setEntries(mappedEntries)
        entriesOwnerToken.current = token
      })
      .catch((error: unknown) => {
        if (currentToken.current !== token) return
        clearRejectedSession(error)
        if (entriesOwnerToken.current !== token) setEntries([])
        setEntriesError('Entries could not be loaded. Please try again.')
      })
      .finally(() => {
        if (entriesRequest.current === requestRecord) {
          entriesRequest.current = null
          if (currentToken.current === token) setEntriesLoading(false)
        }
      })
    requestRecord.promise = request
    entriesRequest.current = requestRecord
    await request
  }, [accessToken, accountRole, clearRejectedSession])

  const refreshInboxLetters = useCallback(async () => {
    if (!accessToken) {
      setInboxState({ token: null, letters: [], loading: false, error: '' })
      return
    }
    if (inboxRequest.current?.token === accessToken) {
      await inboxRequest.current.promise
      return
    }

    const token = accessToken
    setInboxState((current) => ({
      token,
      letters: current.token === token ? current.letters : [],
      loading: true,
      error: '',
    }))
    const requestRecord = { token, promise: Promise.resolve() }
    const request = fetchReleasedLetters(token)
      .then((response) => {
        if (currentToken.current !== token) return
        setInboxState({ token, letters: response.letters, loading: false, error: '' })
      })
      .catch((error: unknown) => {
        if (currentToken.current !== token) return
        clearRejectedSession(error)
        setInboxState((current) => ({
          token,
          letters: current.token === token ? current.letters : [],
          loading: false,
          error: 'Released letters could not be loaded. Please try again.',
        }))
      })
      .finally(() => {
        if (inboxRequest.current === requestRecord) inboxRequest.current = null
      })
    requestRecord.promise = request
    inboxRequest.current = requestRecord
    await request
  }, [accessToken, clearRejectedSession])

  const loadInboxLetter = useCallback((ownerId: string, entryId: string) => {
    if (!accessToken) {
      return Promise.reject(new ApiError(401, 'authentication_error', 'Sign in to open this letter.'))
    }
    return fetchReleasedLetter(accessToken, ownerId, entryId)
  }, [accessToken])

  const markInboxLetterRead = useCallback(async (ownerId: string, entryId: string) => {
    if (!accessToken) {
      throw new ApiError(401, 'authentication_error', 'Sign in to update this letter.')
    }
    const token = accessToken
    await markReleasedLetterRead(token, ownerId, entryId)
    if (currentToken.current !== token) return
    setInboxState((current) => ({
      ...current,
      letters: current.token === token
        ? current.letters.map((letter) => letter.owner_id === ownerId && letter.entry_id === entryId
          ? { ...letter, read: true }
          : letter)
        : current.letters,
      error: '',
    }))
  }, [accessToken])

  const refreshNotifications = useCallback(async () => {
    if (!accessToken) {
      setNotificationState({
        token: null,
        notifications: [],
        unreadCount: 0,
        loading: false,
        error: '',
      })
      return
    }
    if (notificationRequest.current?.token === accessToken) {
      await notificationRequest.current.promise
      return
    }

    const token = accessToken
    setNotificationState((current) => ({
      token,
      notifications: current.token === token ? current.notifications : [],
      unreadCount: current.token === token ? current.unreadCount : 0,
      loading: true,
      error: '',
    }))
    const requestRecord = { token, promise: Promise.resolve() }
    const request = fetchNotifications(token)
      .then((response) => {
        if (currentToken.current !== token) return
        setNotificationState({
          token,
          notifications: response.notifications,
          unreadCount: response.unread_count,
          loading: false,
          error: '',
        })
      })
      .catch((error: unknown) => {
        if (currentToken.current !== token) return
        clearRejectedSession(error)
        setNotificationState((current) => ({
          token,
          notifications: current.token === token ? current.notifications : [],
          unreadCount: current.token === token ? current.unreadCount : 0,
          loading: false,
          error: 'Notifications could not be loaded. Please try again.',
        }))
      })
      .finally(() => {
        if (notificationRequest.current === requestRecord) notificationRequest.current = null
      })
    requestRecord.promise = request
    notificationRequest.current = requestRecord
    await request
  }, [accessToken, clearRejectedSession])

  const markNotificationRead = useCallback(async (notificationId: string) => {
    if (!accessToken) {
      throw new ApiError(401, 'authentication_error', 'Sign in to update notifications.')
    }
    const token = accessToken
    try {
      await markNotificationReadRequest(token, notificationId)
    } catch (error) {
      clearRejectedSession(error)
      throw error
    }
    if (currentToken.current !== token) return
    setNotificationState((current) => {
      if (current.token !== token) return current
      const notification = current.notifications.find(
        (item) => item.notification_id === notificationId,
      )
      if (!notification || notification.read_at) return current
      return {
        ...current,
        notifications: current.notifications.map((item) => (
          item.notification_id === notificationId
            ? { ...item, read_at: new Date().toISOString() }
            : item
        )),
        unreadCount: Math.max(0, current.unreadCount - 1),
      }
    })
  }, [accessToken, clearRejectedSession])

  useEffect(() => {
    if (!accessToken) return
    const refreshTimer = setTimeout(() => { void refreshEntries() }, 0)
    return () => clearTimeout(refreshTimer)
  }, [accessToken, accountRole, refreshEntries])

  const addEntry = (entry: NewEntry) => {
    const createdAt = new Date()
    setEntries((current) => [
      {
        ...entry,
        id: `entry-${Date.now()}`,
        date: new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(createdAt),
        createdAt: createdAt.toISOString(),
      },
      ...current,
    ])
  }

  const addBeneficiary = (beneficiary: NewBeneficiary) => {
    setBeneficiaries((current) => [
      ...current,
      {
        ...beneficiary,
        id: `beneficiary-${Date.now()}`,
        status: 'Pending',
        lastSeen: 'Not yet',
      },
    ])
  }

  const requestPolicyConfirmation = (source: string) => {
    setPolicyPublishOutcome(null)
    setPolicyConfirmationError('')
    setPolicyConfirmation({
      source,
      mode: accessToken ? 'backend' : 'preview',
    })
  }

  const cancelPolicyConfirmation = () => {
    setPolicyConfirmation(null)
    setPolicyConfirmationError('')
  }

  const confirmPolicyUpdate = async (): Promise<boolean> => {
    if (!policyConfirmation || isPublishingPolicy) return false
    const confirmation = policyConfirmation

    if (!accessToken) {
      if (confirmation.mode === 'backend') {
        setPolicyConfirmationError('Sign in again to publish this policy.')
        return false
      }
      setPolicy(confirmation.source)
      setPolicyConfirmation(null)
      setPolicyPublishOutcome({
        source: confirmation.source,
        mode: 'preview',
      })
      return true
    }

    setIsPublishingPolicy(true)
    setPolicyConfirmationError('')
    try {
      await apiRequest<PolicyUpdateResponse>('/policy', {
        method: 'PUT',
        token: accessToken,
        body: { source: confirmation.source },
      })
      setPolicy(confirmation.source)
      setPolicyFrozen(false)
      setPolicyConfirmation(null)
      setPolicyPublishOutcome({
        source: confirmation.source,
        mode: 'backend',
      })
      return true
    } catch (error) {
      clearRejectedSession(error)
      const message = error instanceof ApiError && error.status === 401
        ? 'Your session expired. Sign in again to publish this policy.'
        : error instanceof ApiError
          ? error.message
          : 'The policy could not be saved.'
      if (error instanceof ApiError && error.code === 'policy_frozen') {
        setPolicyFrozen(true)
      }
      setPolicyConfirmationError(message)
      return false
    } finally {
      setIsPublishingPolicy(false)
    }
  }

  return (
    <AppDataContext.Provider
      value={{
        entries,
        beneficiaries,
        policy,
        policyConfirmation,
        policyConfirmationError,
        policyPublishOutcome,
        policyFrozen,
        isPublishingPolicy,
        addEntry,
        addBeneficiary,
        setPolicy,
        requestPolicyConfirmation,
        cancelPolicyConfirmation,
        confirmPolicyUpdate,
        clearPolicyPublishOutcome: () => setPolicyPublishOutcome(null),
        refreshEntries,
        loadEntryDetail,
        entryDetails,
        entriesLoading,
        entriesError,
        inboxLetters,
        inboxUnreadCount,
        inboxLoading,
        inboxError,
        refreshInboxLetters,
        loadInboxLetter,
        markInboxLetterRead,
        notifications,
        notificationUnreadCount,
        notificationsLoading,
        notificationsError,
        refreshNotifications,
        markNotificationRead,
      }}
    >
      {children}
    </AppDataContext.Provider>
  )
}

export function useAppData() {
  const context = useContext(AppDataContext)
  if (!context) {
    throw new Error('useAppData must be used within AppDataProvider')
  }
  return context
}
