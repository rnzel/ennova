import { validateUsername } from './usernameValidation'

describe('validateUsername', () => {
  it('mirrors backend normalization before validating', () => {
    expect(validateUsername('  ＦＯＯ  ')).toMatchObject({
      normalized: 'foo',
      length: 3,
      valid: true,
    })
  })

  it('accepts uppercase and special characters in any position or sequence', () => {
    expect(validateUsername('A.._-Z')).toMatchObject({ normalized: 'a.._-z', valid: true })
  })

  it('rejects short, long, and unsupported normalized values', () => {
    expect(validateUsername('ab').valid).toBe(false)
    expect(validateUsername('a'.repeat(65)).valid).toBe(false)
    expect(validateUsername('ab@')).toMatchObject({
      valid: false,
      message: 'Please use only letters, numbers, dots, underscores, or hyphens.',
    })
  })

  it('matches Python strip whitespace instead of JavaScript trim whitespace', () => {
    expect(validateUsername('\u0085foo\u0085')).toMatchObject({ normalized: 'foo', valid: true })
    expect(validateUsername('\uFEFFfoo\uFEFF').valid).toBe(false)
  })
})
