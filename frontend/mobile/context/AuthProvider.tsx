// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Scripting (authentication session orchestration)

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type PropsWithChildren,
} from 'react'
import Constants, { AppOwnership, ExecutionEnvironment } from 'expo-constants'
import {
  ApiError,
  apiRequest,
  type ApiAccount,
  type BeneficiaryRegistrationRequest,
  type LoginResponse,
  type OwnerRegistrationRequest,
} from '@/services/api'

type AuthContextValue = {
  account: ApiAccount | null
  username: string | null
  accountRole: ApiAccount['role'] | null
  accessToken: string | null
  isLoading: boolean
  login: (username: string, password: string) => Promise<void>
  registerOwner: (username: string, email: string, password: string) => Promise<void>
  registerBeneficiary: (
    invitationCode: string,
    username: string,
    email: string,
    password: string,
  ) => Promise<void>
  logout: () => void
  clearRejectedSession: (error: unknown) => boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)
const SESSION_STORAGE_KEY = 'ennova.auth.session.v1'

type SecureStoreModule = typeof import('expo-secure-store')
let expoGoSession: string | null = null

function isExpoGo(): boolean {
  return Constants.executionEnvironment === ExecutionEnvironment.StoreClient
    && (Constants.appOwnership === AppOwnership.Expo
      || (typeof Constants.expoVersion === 'string' && Constants.expoVersion.length > 0))
}

function secureStore(): SecureStoreModule | null {
  try {
    // This function is called only after the Expo Go storage branch has returned.
    return require('expo-secure-store') as SecureStoreModule
  } catch {
    return null
  }
}

async function readStoredSession(): Promise<string | null> {
  if (isExpoGo()) return expoGoSession
  try {
    return await secureStore()?.getItemAsync(SESSION_STORAGE_KEY) ?? null
  } catch {
    return null
  }
}

async function writeStoredSession(value: string): Promise<void> {
  if (isExpoGo()) {
    expoGoSession = value
    return
  }
  try {
    await secureStore()?.setItemAsync(SESSION_STORAGE_KEY, value)
  } catch {
    // The current native binary may not include SecureStore yet.
  }
}

function removeStoredSession(): void {
  if (isExpoGo()) {
    expoGoSession = null
    return
  }
  try {
    void secureStore()?.deleteItemAsync(SESSION_STORAGE_KEY).catch(() => undefined)
  } catch {
    // The current native binary may not include SecureStore yet.
  }
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [account, setAccount] = useState<ApiAccount | null>(null)
  const [username, setUsername] = useState<string | null>(null)
  const [accountRole, setAccountRole] = useState<ApiAccount['role'] | null>(null)
  const [accessToken, setAccessToken] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let active = true
    void readStoredSession()
      .then((value) => {
        if (!active || !value) return
        const stored = JSON.parse(value) as { access_token?: unknown; username?: unknown }
        if (typeof stored.access_token !== 'string' || typeof stored.username !== 'string') return
        const claims = readSessionClaims(stored.access_token)
        if (!claims || claims.exp <= Math.floor(Date.now() / 1000)) {
          removeStoredSession()
          return
        }
        setAccessToken(stored.access_token)
        setUsername(stored.username)
        setAccountRole(claims.role)
        setAccount({
          account_id: claims.sub,
          username: stored.username,
          email: '',
          owner_id: claims.owner_id,
          person_id: stored.username.toLowerCase(),
          role: claims.role,
        })
      })
      .catch(() => undefined)
      .finally(() => { if (active) setIsLoading(false) })
    return () => { active = false }
  }, [])

  const persistSession = async (token: string, normalizedUsername: string) => {
    await writeStoredSession(JSON.stringify({ access_token: token, username: normalizedUsername }))
  }

  const login = async (username: string, password: string) => {
    setIsLoading(true)
    try {
      const response = await apiRequest<LoginResponse>('/auth/login', {
        method: 'POST',
        body: { username, password },
      })
      const normalizedUsername = username.trim().toLowerCase()
      await persistSession(response.access_token, normalizedUsername)
      setAccessToken(response.access_token)
      const claims = readSessionClaims(response.access_token)
      setAccount(claims ? { account_id: claims.sub, username: normalizedUsername, email: '', owner_id: claims.owner_id, person_id: normalizedUsername, role: claims.role } : null)
      setUsername(username.trim())
      setAccountRole(readSessionRole(response.access_token))
    } finally {
      setIsLoading(false)
    }
  }

  const registerOwner = async (username: string, email: string, password: string) => {
    setIsLoading(true)
    try {
      const requestBody: OwnerRegistrationRequest = {
        username,
        email: email.trim(),
        password,
      }
      const registered = await apiRequest<ApiAccount>('/auth/register-owner', {
        method: 'POST',
        body: requestBody,
      })
      const response = await apiRequest<LoginResponse>('/auth/login', {
        method: 'POST',
        body: { username, password },
      })
      await persistSession(response.access_token, registered.username)
      setAccount(registered)
      setUsername(registered.username)
      setAccountRole(registered.role)
      setAccessToken(response.access_token)
    } finally {
      setIsLoading(false)
    }
  }

  const registerBeneficiary = async (
    invitationCode: string,
    username: string,
    email: string,
    password: string,
  ) => {
    setIsLoading(true)
    try {
      const requestBody: BeneficiaryRegistrationRequest = {
        invitation_code: invitationCode,
        username,
        email: email.trim(),
        password,
      }
      const registered = await apiRequest<ApiAccount>('/auth/register-beneficiary', {
        method: 'POST',
        body: requestBody,
      })
      const response = await apiRequest<LoginResponse>('/auth/login', {
        method: 'POST',
        body: { username, password },
      })
      await persistSession(response.access_token, registered.username)
      setAccount(registered)
      setUsername(registered.username)
      setAccountRole(registered.role)
      setAccessToken(response.access_token)
    } finally {
      setIsLoading(false)
    }
  }

  const logout = () => {
    removeStoredSession()
    setAccessToken(null)
    setAccount(null)
    setUsername(null)
    setAccountRole(null)
  }

  const clearRejectedSession = (error: unknown) => {
    if (error instanceof ApiError && error.status === 401) {
      logout()
      return true
    }
    return false
  }

  return (
    <AuthContext.Provider
      value={{
        account,
        username,
        accountRole,
        accessToken,
        isLoading,
        login,
        registerOwner,
        registerBeneficiary,
        logout,
        clearRejectedSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

function readSessionRole(token: string): ApiAccount['role'] | null {
  const claims = readSessionClaims(token)
  return claims?.role ?? null
}

function readSessionClaims(token: string): { sub: string; owner_id: string; role: ApiAccount['role']; exp: number } | null {
  try {
    const encodedClaims = token.split('.')[1]
    if (!encodedClaims) return null
    const base64 = encodedClaims.replace(/-/g, '+').replace(/_/g, '/')
    const claims = JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')))
    return typeof claims.sub === 'string' && typeof claims.owner_id === 'string' && Number.isInteger(claims.exp) && (claims.role === 'owner' || claims.role === 'beneficiary' || claims.role === 'trustee')
      ? { sub: claims.sub, owner_id: claims.owner_id, role: claims.role, exp: claims.exp }
      : null
  } catch {
    return null
  }
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within AuthProvider')
  }
  return context
}
