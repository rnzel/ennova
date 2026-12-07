import { useEffect, useRef, useState } from 'react'
import { router } from 'expo-router'
import { SymbolView } from 'expo-symbols'
import {
  KeyboardAvoidingView,
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { colors, minimumTouchTarget, spacing } from '@/constants/theme'
import { useAuth } from '@/context/AuthProvider'
import { ApiError } from '@/services/api'
import { apiRequest } from '@/services/api'
import { USERNAME_MAX_LENGTH, validateUsername } from '@/services/usernameValidation'

const PASSWORD_MIN_LENGTH = 10
const PASSWORD_MAX_LENGTH = 128

export default function LoginScreen() {
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [error, setError] = useState('')
  const [usernameConflict, setUsernameConflict] = useState(false)
  const [availability, setAvailability] = useState<'idle' | 'checking' | 'available' | 'taken' | 'error'>('idle')
  const checkedUsernames = useRef(new Set<string>())
  const emailInput = useRef<TextInputInstance>(null)
  const passwordInput = useRef<TextInputInstance>(null)
  const confirmPasswordInput = useRef<TextInputInstance>(null)
  const [rateLimitedUntil, setRateLimitedUntil] = useState<number | null>(null)
  const [rateLimitRemaining, setRateLimitRemaining] = useState(0)
  const [rateLimitNotice, setRateLimitNotice] = useState(false)
  const { login, registerOwner, isLoading } = useAuth()
  const usernameValidation = validateUsername(username)
  const normalizedPassword = password.normalize('NFKC')
  const passwordLength = Array.from(normalizedPassword).length
  const passwordValid = passwordLength >= PASSWORD_MIN_LENGTH && passwordLength <= PASSWORD_MAX_LENGTH
  const passwordMismatch = Boolean(confirmPassword) && normalizedPassword !== confirmPassword.normalize('NFKC')
  useEffect(() => {
    if (mode !== 'register' || !username || !usernameValidation.valid) {
      setAvailability('idle')
      return
    }
    const normalized = usernameValidation.normalized
    if (checkedUsernames.current.has(normalized)) return
    let active = true
    const timer = setTimeout(async () => {
      setAvailability('checking')
      try {
        const result = await apiRequest<{ available: boolean }>(`/auth/username-availability?username=${encodeURIComponent(normalized)}`)
        if (active) {
          checkedUsernames.current.add(normalized)
          setAvailability(result.available ? 'available' : 'taken')
          setUsernameConflict(!result.available)
        }
      } catch {
        if (active) setAvailability('error')
      }
    }, 600)
    return () => { active = false; clearTimeout(timer) }
  }, [mode, username, usernameValidation.normalized, usernameValidation.valid])
  useEffect(() => {
    if (rateLimitedUntil === null) return
    const update = () => {
      const remaining = Math.max(0, Math.ceil((rateLimitedUntil - Date.now()) / 1000))
      setRateLimitRemaining(remaining)
      if (remaining === 0) {
        setRateLimitedUntil(null)
        setRateLimitNotice(false)
      }
    }
    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [rateLimitedUntil])

  const formatWait = (seconds: number) => {
    if (seconds < 60) return `${seconds} second${seconds === 1 ? '' : 's'}`
    const minutes = Math.ceil(seconds / 60)
    return `${minutes} minute${minutes === 1 ? '' : 's'}`
  }

  const submit = async () => {
    setError('')
    if (!username.trim()) {
      if (mode === 'register') setError('Please enter a username.')
      else setError('Enter your username and password to continue.')
      return
    }
    if (!password || (mode === 'register' && (!email.trim() || !confirmPassword))) {
      setError(mode === 'register'
        ? 'Enter your username, email address, and password to continue.'
        : 'Enter your username and password to continue.')
      return
    }
    if (mode === 'register' && (!email.trim().includes('@') || email.trim().length > 254)) {
      setError('Enter a valid email address.')
      return
    }
    if (mode === 'register' && !usernameValidation.valid) return
    if (mode === 'register' && availability === 'taken') return
    if (mode === 'register' && !passwordValid) {
      setError(`Your password must be between ${PASSWORD_MIN_LENGTH} and ${PASSWORD_MAX_LENGTH} characters long.`)
      return
    }
    if (mode === 'register' && passwordMismatch) {
      setError('Your passwords do not match.')
      return
    }

    try {
      if (mode === 'register') {
        await registerOwner(username, email.trim(), password)
      } else {
        await login(username.trim(), password)
      }
      router.replace('/(tabs)')
    } catch (caught) {
      if (mode === 'register' && caught instanceof ApiError && caught.code === 'username_conflict') {
        setUsernameConflict(true)
        setError('')
        return
      }
      if (caught instanceof ApiError && caught.status === 429) {
        setRateLimitNotice(true)
        const retrySeconds = caught.retryAfterSeconds
        if (retrySeconds !== undefined && retrySeconds > 0) {
          setRateLimitedUntil(Date.now() + retrySeconds * 1000)
          setRateLimitRemaining(retrySeconds)
        } else {
          setRateLimitedUntil(null)
          setRateLimitRemaining(0)
        }
        setError('')
      } else {
        setError(caught instanceof ApiError ? caught.message : 'The request could not be completed.')
      }
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.keyboard}
        behavior="padding"
      >
        <ScrollView
          contentContainerStyle={styles.formScroll}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.content}>
            <View style={styles.form}>
              <Text accessibilityRole="header" style={styles.title}>
                {mode === 'login' ? 'Welcome Back' : 'Create your account'}
              </Text>
              <Text style={styles.subtitle}>
                {mode === 'login'
                  ? 'Sign in to continue to your personal vault.'
                  : 'Set up your personal vault to begin.'}
              </Text>

              <View style={styles.fields}>
                <Text style={styles.label}>Username</Text>
                <View style={styles.inputWrap}>
                  <SymbolView
                    name={{ ios: 'person', android: 'person', web: 'person' }}
                    tintColor={colors.muted}
                    size={19} style={{ alignItems: 'center', justifyContent: 'center' }} />

                  <TextInput
                    accessibilityLabel="Username"
                    autoCapitalize="none"
                    autoComplete="username"
                    autoCorrect={false}
                    maxLength={USERNAME_MAX_LENGTH}
                    onChangeText={(value) => {
                      setUsername(value)
                      setAvailability('idle')
                      if (mode === 'register') {
                        setError('')
                        setUsernameConflict(false)
                      }
                    }}
                    placeholder="Enter your username"
                    placeholderTextColor="#8793A4"
                    returnKeyType="next"
                    onSubmitEditing={() => mode === 'register' ? emailInput.current?.focus() : passwordInput.current?.focus()}
                    style={styles.input}
                    textContentType="username"
                    value={username}
                  />
                </View>
                {mode === 'register' ? (
                  <View style={styles.usernameHelp}>
                    <Text style={styles.usernameRequirements}>
                      Use 3–64 characters, including letters, numbers, dots, underscores, or hyphens.
                    </Text>
                    <View style={styles.usernameStatusRow}>
                      {availability === 'checking' ? <ActivityIndicator accessibilityLabel="Checking username availability" size="small" color={colors.teal} /> : null}
                      <Text
                        accessibilityLiveRegion="polite"
                        style={!usernameConflict && usernameValidation.valid ? styles.usernameValid : styles.usernameFeedback}
                      >
                        {usernameConflict || availability === 'taken'
                          ? 'Username already exists. Try another one.'
                          : availability === 'checking'
                            ? 'Checking username availability...'
                            : availability === 'available'
                              ? 'Username is available!'
                              : availability === 'error'
                                ? "Couldn't check username right now. Please try again."
                                : username ? usernameValidation.message : ''}
                      </Text>
                      <Text style={styles.usernameCounter}>
                        {usernameValidation.length}/{USERNAME_MAX_LENGTH}
                      </Text>
                    </View>
                  </View>
                ) : null}
                {mode === 'register' ? <>
                  <Text style={styles.label}>Email address</Text>
                  <View style={styles.inputWrap}>
                    <SymbolView name={{ ios: 'envelope', android: 'mail', web: 'mail' }} tintColor={colors.muted} size={19} style={{ alignItems: 'center', justifyContent: 'center' }} />
                    <TextInput ref={emailInput} accessibilityLabel="Email address" autoCapitalize="none" autoComplete="email" autoCorrect={false} keyboardType="email-address" onChangeText={setEmail} onSubmitEditing={() => passwordInput.current?.focus()} placeholder="Enter your email address" placeholderTextColor="#8793A4" returnKeyType="next" style={styles.input} textContentType="emailAddress" value={email} />
                  </View>
                </> : null}

                <Text style={styles.label}>Password</Text>
                <View style={styles.inputWrap}>
                  <SymbolView
                    name={{ ios: 'lock', android: 'lock', web: 'lock' }}
                    tintColor={colors.muted}
                    size={19} style={{ alignItems: 'center', justifyContent: 'center' }} />

                  <TextInput
                    accessibilityLabel="Password"
                    ref={passwordInput}
                    autoComplete="current-password"
                    onChangeText={setPassword}
                    placeholder="Enter your password"
                    placeholderTextColor="#8793A4"
                    returnKeyType={mode === 'register' ? 'next' : 'go'}
                    onSubmitEditing={() => mode === 'register' ? confirmPasswordInput.current?.focus() : submit()}
                    secureTextEntry={!showPassword}
                    style={styles.input}
                    textContentType="password"
                    value={password}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                    accessibilityState={{ selected: showPassword }}
                    hitSlop={8}
                    onPress={() => setShowPassword((visible) => !visible)}
                    style={styles.visibilityToggle}
                  >
                    <SymbolView
                      name={{
                        ios: showPassword ? 'eye.slash' : 'eye',
                        android: showPassword ? 'visibility_off' : 'visibility',
                        web: showPassword ? 'visibility_off' : 'visibility',
                      }}
                      tintColor={colors.muted}
                      size={20} style={{ alignItems: 'center', justifyContent: 'center' }} />

                  </Pressable>
                </View>
                {mode === 'register' ? <>
                  <Text style={styles.passwordRequirements}>
                    Your password must be between {PASSWORD_MIN_LENGTH} and {PASSWORD_MAX_LENGTH} characters long.
                  </Text>
                  {password ? <Text accessibilityLiveRegion="polite" style={passwordValid ? styles.passwordValid : styles.passwordFeedback}>
                    {passwordValid ? 'Password meets the requirements.' : `Password must be ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} characters long.`}
                  </Text> : null}
                  <Text style={styles.label}>Confirm Password</Text>
                  <View style={styles.inputWrap}>
                    <SymbolView name={{ ios: 'lock', android: 'lock', web: 'lock' }} tintColor={colors.muted} size={19} style={{ alignItems: 'center', justifyContent: 'center' }} />
                    <TextInput ref={confirmPasswordInput} accessibilityLabel="Confirm Password" autoComplete="new-password" onChangeText={setConfirmPassword} onSubmitEditing={submit} placeholder="Re-enter your password" placeholderTextColor="#8793A4" returnKeyType="go" secureTextEntry={!showConfirmPassword} style={styles.input} textContentType="newPassword" value={confirmPassword} />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                      accessibilityState={{ selected: showConfirmPassword }}
                      hitSlop={8}
                      onPress={() => setShowConfirmPassword((visible) => !visible)}
                      style={styles.visibilityToggle}
                    >
                      <SymbolView name={{ ios: showConfirmPassword ? 'eye.slash' : 'eye', android: showConfirmPassword ? 'visibility_off' : 'visibility', web: showConfirmPassword ? 'visibility_off' : 'visibility' }} tintColor={colors.muted} size={20} style={{ alignItems: 'center', justifyContent: 'center' }} />
                    </Pressable>
                  </View>
                  {passwordMismatch ? <Text accessibilityLiveRegion="polite" style={styles.passwordFeedback}>Your passwords do not match.</Text> : null}
                </> : null}
              </View>

              {error ? (
                <View accessibilityRole="alert" style={styles.errorNotice}>
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              ) : null}

              {rateLimitNotice ? (
                <View accessibilityRole="alert" style={styles.errorNotice}>
                  <Text style={styles.rateLimitTitle}>{mode === 'login' ? 'Too Many Attempts' : 'Too Many Requests'}</Text>
                  <Text style={styles.errorText}>{mode === 'login'
                    ? 'For your security, we’ve temporarily limited login attempts.'
                    : 'Registration requests are temporarily limited.'}{' '}
                    {rateLimitedUntil !== null && rateLimitRemaining > 0
                      ? `Please try again in ${formatWait(rateLimitRemaining)}.`
                      : 'Please wait before trying again.'}</Text>
                </View>
              ) : null}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isLoading
                  ? (mode === 'register' ? 'Creating account' : 'Signing in')
                  : (mode === 'register' ? 'Create account now' : 'Sign in')}
                accessibilityState={{ disabled: isLoading || rateLimitRemaining > 0, busy: isLoading }}
                disabled={isLoading || rateLimitRemaining > 0}
                onPress={submit}
                style={({ pressed }) => [styles.submit, pressed && !isLoading && styles.pressed]}
              >
                <Text style={styles.submitText}>
                  {isLoading ? (mode === 'register' ? 'Creating account…' : 'Signing in…')
                    : mode === 'register' ? 'Create Account' : 'Sign In'}
                </Text>
              </Pressable>
              <View style={styles.footerRow}>
                <Text style={styles.footer}>
                  {mode === 'login' ? "Don't have an account?" : 'Already have an account?'}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={mode === 'login' ? 'Create account' : 'Sign in'}
                  accessibilityState={{ disabled: isLoading }}
                  disabled={isLoading}
                  onPress={() => {
                    setMode((current) => current === 'login' ? 'register' : 'login')
                    setError('')
                  }}
                  style={styles.modeToggle}
                >
                  <Text style={styles.modeToggleText}>
                    {mode === 'login' ? 'Create account' : 'Sign in'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  keyboard: {
    flex: 1,
  },
  formScroll: {
    flexGrow: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  form: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  title: {
    color: colors.navy,
    fontSize: 30,
    fontWeight: '700',
    letterSpacing: -0.7,
  },
  subtitle: {
    marginTop: 8,
    marginBottom: 32,
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
  },
  fields: {
    gap: 11,
  },
  label: {
    marginTop: 3,
    color: colors.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  inputWrap: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 15,
    backgroundColor: colors.surface,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: minimumTouchTarget,
    paddingVertical: 8,
    color: colors.navy,
    fontSize: 14,
  },
  usernameHelp: {
    gap: 6,
    marginTop: -3,
  },
  usernameRequirements: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
  },
  usernameStatusRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  usernameFeedback: {
    flex: 1,
    color: colors.danger,
    fontSize: 12,
    lineHeight: 17,
  },
  usernameValid: {
    flex: 1,
    color: colors.successInk,
    fontSize: 12,
    lineHeight: 17,
  },
  usernameCounter: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
    fontVariant: ['tabular-nums'],
  },
  passwordRequirements: {
    marginTop: -5,
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
  },
  passwordFeedback: {
    marginTop: -5,
    color: colors.danger,
    fontSize: 12,
    lineHeight: 17,
  },
  passwordValid: {
    marginTop: -5,
    color: colors.successInk,
    fontSize: 12,
    lineHeight: 17,
  },
  visibilityToggle: {
    width: minimumTouchTarget,
    height: minimumTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: -8,
  },
  errorNotice: {
    marginTop: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: '#F0CACA',
    borderRadius: 12,
    backgroundColor: '#FFF6F6',
  },
  errorText: {
    color: '#8A3434',
    fontSize: 13,
    lineHeight: 18,
  },
  rateLimitTitle: {
    marginBottom: 4,
    color: colors.navy,
    fontSize: 14,
    fontWeight: '700',
  },
  submit: {
    minHeight: 56,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 26,
    borderRadius: 15,
    backgroundColor: colors.teal,
    shadowColor: colors.teal,
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 4,
  },
  submitText: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  pressed: {
    opacity: 0.88,
  },
  footer: {
    color: '#8490A2',
    fontSize: 12,
    textAlign: 'center',
  },
  footerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: 28,
  },
  modeToggle: {
    minHeight: minimumTouchTarget,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  modeToggleText: {
    color: colors.teal,
    fontSize: 12,
    fontWeight: '700',
  },
})
