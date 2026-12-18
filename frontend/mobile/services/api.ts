// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Scripting (typed API boundary)

export type ApiAccount = {
  account_id: string
  username: string
  email: string
  owner_id: string
  person_id: string | null
  role: 'owner' | 'beneficiary' | 'trustee'
}

export type DeadManSwitchStatus = {
  status: 'active' | 'check_in_overdue' | 'trustee_notified' | 'report_pending' | 'legacy_mode'
  last_check_in_at: string | null
  activation_at: string
  next_deadline_at: string
  threshold_days: 7
  trustee_account_id: string | null
  trustee_username: string | null
  death_triggered_at: string | null
  pending_report: TrusteeReport | null
  reports: TrusteeReport[]
}

export type TrusteeReport = {
  report_id: string
  event_id: string
  owner_id: string
  trustee_account_id: string
  response_type: 'owner_safe' | 'unable_to_contact' | 'death_confirmation'
  details: string | null
  submitted_at: string
  status: 'received' | 'pending' | 'resolved' | 'triggered'
  resolved_at: string | null
  resolved_by: string | null
  resolution: string | null
}

export type InAppNotification = {
  notification_id: string
  notification_type: 'owner_inactivity' | 'trustee_inactivity' | 'trustee_owner_recovered'
  title: string
  body: string
  owner_id: string
  destination: '/settings' | '/trustee'
  created_at: string
  read_at: string | null
}

export type InAppNotificationList = {
  notifications: InAppNotification[]
  unread_count: number
}

export type TrusteeAssignment = {
  owner_id: string
  owner_username: string
  status: 'active' | 'check_in_overdue' | 'trustee_notified' | 'report_pending' | 'legacy_mode'
  last_check_in_at: string | null
  next_deadline_at: string | null
  report: TrusteeReport | null
}

export type OwnerRegistrationRequest = {
  username: string
  email: string
  password: string
}

export type BeneficiaryRegistrationRequest = OwnerRegistrationRequest & {
  invitation_code: string
}

export type LoginResponse = {
  access_token: string
  token_type: 'Bearer'
}

export type ApiEntry = {
  entry_id: string
  title?: string
  preview?: string
  kind: 'diary' | 'letter'
  created_at: string
  topics: string[]
  disclaimer?: string
  letter_status?: 'private'
  writing_mode?: 'verbatim' | 'light_fix' | 'review'
  processed_content?: string
  changes?: { operation: 'equal' | 'insert' | 'delete'; text: string }[]
  suggestions?: string[]
  pending?: boolean
  review_id?: string
  derived_version_id?: string
  mentioned_account_ids?: string[]
}

export type WritingReview = {
  review_id: string
  entry_id: string
  source_digest: string
  content: string
  suggestions: string[]
  created_at: string
  status: 'pending' | 'accepted' | 'rejected'
  accepted_version_id: string | null
  resolved_at: string | null
}

export type ApiEntryList = {
  entries: ApiEntry[]
}

export type ApiEntryDetail = ApiEntry & {
  content: string
  names: string[]
  title?: string
  recipient?: string
  recipient_id?: string
  release_date?: string
  scheduled_release_date?: string
  mentioned_account_ids?: string[]
}

export type ReleasedLetterSummary = {
  owner_id: string
  entry_id: string
  title: string
  sender_name: string
  release_date: string
  read: boolean
  kind: 'letter_of_wishes'
  disclaimer: string
}

export type ReleasedLetterDetail = ReleasedLetterSummary & {
  content: string
}

export type ReleasedLetterList = {
  letters: ReleasedLetterSummary[]
  unread_count: number
}

export type WritingModeResult = Pick<ApiEntry, 'writing_mode' | 'processed_content' | 'changes' | 'suggestions' | 'pending' | 'review_id' | 'derived_version_id'>

export type PolicyUpdateResponse = {
  version: number
  status: 'active'
}

export type AskCitation = {
  entry_id: string
  date: string
}

export type AskResponse = {
  answer: string
  citations: AskCitation[]
}

export type OwnerAskResponse = AskResponse & {
  conversation_id: string
  no_record: boolean
  disclaimer?: string
}

export type InvitationResponse = {
  invitation_code: string
  person_id: string
  expires_at: string
  access_scope: BeneficiaryAccessScope
}

export type AccountSearchResult = { account_id: string; username: string; display_name: string }
export type BeneficiaryAccessScope = 'MENTIONED_ONLY' | 'ALL_ENTRIES'
export type BeneficiaryRecipient = { recipient_id: string; account_id: string; username: string; relationship: string | null; access_scope: BeneficiaryAccessScope }
export type InvitationStatusItem = { invitation_id: string; username?: string; owner_username?: string; person_id?: string; relationship: string | null; access_scope?: BeneficiaryAccessScope; status: string; expires_at: string }

export class ApiError extends Error {
  status: number
  code: string
  line?: number
  column?: number
  retryAfterSeconds?: number

  constructor(status: number, code: string, message: string, line?: number, column?: number, retryAfterSeconds?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.line = line
    this.column = column
    this.retryAfterSeconds = retryAfterSeconds
  }
}

type ApiOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  token?: string
  timeoutMs?: number
}

const API_TIMEOUT_MS = 15_000

function getBaseUrl(): string {
  const value = process.env.EXPO_PUBLIC_API_BASE_URL?.trim()
  if (!value) {
    throw new ApiError(
      0,
      'api_configuration',
      'The app server is not configured. Please try again later.',
    )
  }
  return value.replace(/\/+$/, '')
}

function safeError(status: number, code: string, retryAfterSeconds?: number, publicMessage?: string): ApiError {
  if (code === 'ai_service_unavailable') {
    return new ApiError(status, code, 'AI is temporarily unavailable. Please try again.')
  }
  if (code === 'invalid_request') {
    return new ApiError(status, code, 'Please review the information and try again.')
  }
  if (code === 'invalid_beneficiary') {
    return new ApiError(status, code, 'That invitation is invalid or has expired.')
  }
  if (code === 'rate_limited' || status === 429) {
    return new ApiError(status, code, 'Too many attempts. Please try again later.', undefined, undefined, retryAfterSeconds)
  }
  if ((code === 'conflict' || status === 409) && publicMessage === 'That username is already in use.') {
    return new ApiError(status, 'username_conflict', 'That username is already in use.')
  }
  if ((code === 'conflict' || status === 409) && publicMessage === 'That email address is already in use.') {
    return new ApiError(status, 'email_conflict', 'That email address is already in use.')
  }
  if (code === 'conflict' || status === 409) {
    return new ApiError(status, code, 'The requested resource already exists.')
  }
  if (status === 401) {
    return new ApiError(status, code, 'The username or password is incorrect.')
  }
  if (status === 403) {
    return new ApiError(status, code, 'You are not allowed to perform this action.')
  }
  if (status >= 500) {
    return new ApiError(status, code, 'The server is temporarily unavailable.')
  }
  return new ApiError(status, code, 'The request could not be completed.')
}

export async function apiRequest<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const baseUrl = getBaseUrl()
  const controller = new AbortController()
  const timeout = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? API_TIMEOUT_MS,
  )

  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    })

    const text = await response.text()
    let payload: unknown = null
    if (text) {
      try {
        payload = JSON.parse(text)
      } catch {
        payload = null
      }
    }

    if (!response.ok) {
      const code =
        typeof payload === 'object' &&
        payload !== null &&
        'code' in payload &&
        typeof payload.code === 'string'
          ? payload.code
          : 'request_failed'
      const line =
        typeof payload === 'object' &&
        payload !== null &&
        'line' in payload &&
        typeof payload.line === 'number'
          ? payload.line
          : undefined
      const column =
        typeof payload === 'object' &&
        payload !== null &&
        'column' in payload &&
        typeof payload.column === 'number'
          ? payload.column
          : undefined
      const publicMessage =
        typeof payload === 'object' && payload !== null && 'message' in payload && typeof payload.message === 'string'
          ? payload.message
          : undefined
      const error = safeError(response.status, code, undefined, publicMessage)
      if (response.status === 429) {
        const retryAfterHeader = response.headers?.get('Retry-After')
        let retryAfterSeconds: number | undefined
        if (retryAfterHeader) {
          const seconds = Number(retryAfterHeader)
          const retryDate = Date.parse(retryAfterHeader)
          if (Number.isFinite(seconds) && seconds >= 0) retryAfterSeconds = Math.ceil(seconds)
          else if (Number.isFinite(retryDate)) retryAfterSeconds = Math.max(0, Math.ceil((retryDate - Date.now()) / 1000))
        }
        const retryAt = typeof payload === 'object' && payload !== null && 'retry_at' in payload && typeof payload.retry_at === 'string'
          ? Date.parse(payload.retry_at)
          : NaN
        if (retryAfterSeconds === undefined && Number.isFinite(retryAt)) {
          retryAfterSeconds = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000))
        }
        error.retryAfterSeconds = retryAfterSeconds
      }
      error.line = line
      error.column = column
      if (code === 'policy_frozen') {
        throw new ApiError(
          response.status,
          code,
          'This policy is frozen and can no longer be changed.',
          line,
          column,
        )
      }
      if (code === 'policy_syntax_error') {
        throw new ApiError(
          response.status,
          code,
          line && column
            ? `Policy syntax error at line ${line}, column ${column}.`
            : 'The policy text contains a syntax error.',
          line,
          column,
        )
      }
      throw error
    }

    return payload as T
  } catch (error) {
    if (error instanceof ApiError) {
      throw error
    }
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiError(0, 'timeout', 'The request timed out. Please try again.')
    }
    throw new ApiError(0, 'network_error', 'Unable to reach the server. Check your connection.')
  } finally {
    clearTimeout(timeout)
  }
}

export function fetchReleasedLetters(token: string): Promise<ReleasedLetterList> {
  return apiRequest<ReleasedLetterList>('/inbox/letters', { token })
}

export function fetchReleasedLetter(
  token: string,
  ownerId: string,
  entryId: string,
): Promise<ReleasedLetterDetail> {
  return apiRequest<ReleasedLetterDetail>(
    `/inbox/letters/${encodeURIComponent(ownerId)}/${encodeURIComponent(entryId)}`,
    { token },
  )
}

export function markReleasedLetterRead(
  token: string,
  ownerId: string,
  entryId: string,
): Promise<{ status: 'read' }> {
  return apiRequest<{ status: 'read' }>(
    `/inbox/letters/${encodeURIComponent(ownerId)}/${encodeURIComponent(entryId)}/read`,
    { method: 'POST', token },
  )
}

export function fetchNotifications(token: string): Promise<InAppNotificationList> {
  return apiRequest<InAppNotificationList>('/notifications', { token })
}

export function markNotificationRead(
  token: string,
  notificationId: string,
): Promise<{ status: 'read' }> {
  return apiRequest<{ status: 'read' }>(
    `/notifications/${encodeURIComponent(notificationId)}/read`,
    { method: 'POST', token },
  )
}

