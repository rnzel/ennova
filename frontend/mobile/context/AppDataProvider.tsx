// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Scripting (API orchestration and in-memory UI state)

import { createContext, useCallback, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react'
import { initialEntries, initialPolicy } from '../data/mockData'
import type { Beneficiary, DiaryEntry, NewBeneficiary, NewEntry } from '../types'
import { useAuth } from './AuthProvider'
import { ApiError, apiRequest, type ApiEntryDetail, type ApiEntryList, type PolicyUpdateResponse } from '@/services/api'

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
  loadEntryDetail: (entryId: string) => Promise<ApiEntryDetail>
  entryDetails: Record<string, ApiEntryDetail>
  entriesLoading: boolean
  entriesError: string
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
  const [entryDetailState, setEntryDetailState] = useState<{
    token: string | null
    entries: Record<string, ApiEntryDetail>
  }>({ token: accessToken, entries: {} })
  const entryDetails = entryDetailState.token === accessToken ? entryDetailState.entries : {}
  const entryDetailCache = useRef(new Map<string, ApiEntryDetail>())
  const entryDetailRequests = useRef(new Map<string, Promise<ApiEntryDetail>>())
  const currentToken = useRef(accessToken)
  useEffect(() => {
    currentToken.current = accessToken
  }, [accessToken])

  useEffect(() => {
    entryDetailCache.current.clear()
    entryDetailRequests.current.clear()
  }, [accessToken, accountRole])

  const loadEntryDetail = useCallback((entryId: string): Promise<ApiEntryDetail> => {
    if (!accessToken || accountRole !== 'owner') {
      return Promise.reject(new ApiError(403, 'owner_required', 'Sign in as the owner to read this entry.'))
    }
    const requestKey = `${accessToken}:${entryId}`
    const cached = entryDetailCache.current.get(requestKey)
    if (cached) return Promise.resolve(cached)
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
    await Promise.resolve()
    if (accountRole === 'beneficiary') {
      setEntries([])
      setEntriesError('')
      return
    }
    if (accountRole !== 'owner') {
      setEntries([])
      setEntriesError('Your account access could not be confirmed. Please sign in again.')
      return
    }
    setEntriesLoading(true)
    setEntriesError('')
    try {
      const response = await apiRequest<ApiEntryList>('/entries', { token: accessToken })
      setEntries(response.entries.map((entry) => {
        const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(
          new Date(entry.created_at),
        )
        return {
          id: entry.entry_id,
          title: entry.title ?? entry.entry_id,
          date,
          createdAt: entry.created_at,
          summary: entry.topics.length
            ? `Topics: ${entry.topics.join(', ')}`
            : 'Metadata only; entry content is not available.',
          content: '',
          writingMode: 'Verbatim',
          source: 'api',
          kind: entry.kind,
          topics: entry.topics,
          mentionedAccountIds: entry.mentioned_account_ids ?? [],
          disclaimer: entry.disclaimer,
        }
      }))
    } catch (error) {
      clearRejectedSession(error)
      setEntries([])
      setEntriesError(
        error instanceof Error
          ? 'Entries could not be loaded. Please try again.'
          : 'Entries could not be loaded.',
      )
    } finally {
      setEntriesLoading(false)
    }
  }, [accessToken, accountRole, clearRejectedSession])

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
