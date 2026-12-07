export const USERNAME_MAX_LENGTH = 64

export type UsernameValidation = {
  normalized: string
  length: number
  valid: boolean
  message: string
}

// Match Python str.strip() whitespace (including U+001C–U+001F and U+0085,
// and excluding U+FEFF) instead of JavaScript String.trim().
const PYTHON_STRIP_EDGE_WHITESPACE = /^[\u0009-\u000D\u001C-\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+|[\u0009-\u000D\u001C-\u0020\u0085\u00A0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]+$/g

/** Mirror backend NFKC, trim, lowercase, length, and allowed-character checks. */
export function validateUsername(value: string): UsernameValidation {
  const normalized = value.normalize('NFKC').replace(PYTHON_STRIP_EDGE_WHITESPACE, '').toLowerCase()
  const length = Array.from(normalized).length
  if (length < 3) {
    return { normalized, length, valid: false, message: 'Your username must be at least 3 characters.' }
  }
  if (length > USERNAME_MAX_LENGTH) {
    return { normalized, length, valid: false, message: 'Your username must be no more than 64 characters.' }
  }
  if (!/^[a-z0-9_.-]+$/.test(normalized)) {
    return {
      normalized,
      length,
      valid: false,
      message: 'Please use only letters, numbers, dots, underscores, or hyphens.',
    }
  }
  return { normalized, length, valid: true, message: 'Username format looks good.' }
}
