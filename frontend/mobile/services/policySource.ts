// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (pure policy-source helpers)

const reservedPolicyWords = new Set([
  'protocol',
  'allow',
  'deny',
  'full_access',
  'for',
  'tag',
  'custodian',
  'after',
  'may',
  'see',
  'existence',
  'of',
  'read',
  'summary',
  'verbatim',
  'not',
  'entries',
  'mentioning',
  'tagged',
  'release',
  'letter',
  'to',
  'when',
  'date',
  'transfer',
  'custody',
  'if',
  'trustee',
  'unavailable',
  'for',
  'days',
  'is',
  'default',
  'writing',
  'mode',
  'light_fix',
  'review',
])

export type PolicyAccessLevel = 'none' | 'existence' | 'summary' | 'full_access'
export type PolicySelector =
  | { kind: 'all' }
  | { kind: 'tag'; value: string }
  | { kind: 'mentioning'; value: string }

export type PolicyBuilderValues = {
  beneficiaryId: string
  accessLevel: PolicyAccessLevel
  deniedLevel: PolicyAccessLevel
  selector: PolicySelector
  custodianId?: string
  unavailableDays?: string
  trusteeId?: string
  writingMode?: 'verbatim' | 'light_fix' | 'review'
}

function policySelectorSource(selector: PolicySelector): string {
  if (selector.kind === 'all') return ''
  if (selector.kind === 'tag') {
    if (!selector.value.trim()) throw new Error('Select an entry tag.')
    return ` for tag ${JSON.stringify(selector.value.trim())}`
  }
  if (!isPolicyPersonId(selector.value)) throw new Error('Select a registered beneficiary for the mention selector.')
  return ` for mentioning ${selector.value}`
}

export function buildPolicySource(values: PolicyBuilderValues): string {
  const lines: string[] = []
  const selector = policySelectorSource(values.selector)
  const protocolLines: string[] = []

  if (values.accessLevel !== 'none') {
    if (!isPolicyPersonId(values.beneficiaryId)) throw new Error('Select a registered beneficiary.')
    protocolLines.push(`    allow ${values.accessLevel}${selector}`)
  }
  if (values.deniedLevel !== 'none') {
    if (!isPolicyPersonId(values.beneficiaryId)) throw new Error('Select a registered beneficiary.')
    protocolLines.push(`    deny ${values.deniedLevel}${selector}`)
  }
  if (protocolLines.length) {
    lines.push(`protocol ${values.beneficiaryId}:`, ...protocolLines)
  }

  if (values.custodianId) {
    if (!isPolicyPersonId(values.custodianId)) throw new Error('Select a registered custodian.')
    if (values.unavailableDays === undefined || !/^\d+$/.test(values.unavailableDays)) {
      throw new Error('Enter a whole number of unavailable days.')
    }
    lines.push(`custodian ${values.custodianId} after ${values.unavailableDays} days unavailable`)
  }
  if (values.trusteeId) {
    if (!isPolicyPersonId(values.trusteeId)) throw new Error('Select a registered trustee.')
    lines.push(`trustee is ${values.trusteeId}`)
  }
  if (values.writingMode) lines.push(`default writing ${values.writingMode}`)
  return `${lines.join('\n')}\n`
}

export function isPolicyPersonId(value: string): boolean {
  return /^[a-z][a-z0-9_]*$/.test(value) && !reservedPolicyWords.has(value)
}

export function toPolicyPersonId(value: string, fallback = 'person'): string {
  let identifier = value.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_')
  if (!identifier) identifier = fallback
  if (!/^[a-z]/.test(identifier)) identifier = `person_${identifier}`
  if (reservedPolicyWords.has(identifier)) identifier = `person_${identifier}`
  return identifier
}

export function isValidReleaseDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return false

  const date = new Date(0)
  date.setUTCHours(0, 0, 0, 0)
  date.setUTCFullYear(year, month - 1, day)
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

export function isPastReleaseDate(value: string, today = new Date()): boolean {
  if (!isValidReleaseDate(value)) return false
  const currentDate = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-')
  return value < currentDate
}
