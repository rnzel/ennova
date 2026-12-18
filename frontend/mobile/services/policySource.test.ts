// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: Functional (policy source helper tests)

import {
  buildPolicySource,
  isPastReleaseDate,
  isPolicyPersonId,
  isValidReleaseDate,
  toPolicyPersonId,
} from './policySource'

describe('policy source helpers', () => {
  it('creates valid person IDs and rejects reserved or malformed IDs', () => {
    expect(toPolicyPersonId('123 Sample')).toBe('person_123_sample')
    expect(toPolicyPersonId('release')).toBe('person_release')
    expect(isPolicyPersonId('sample_person_2')).toBe(true)
    expect(isPolicyPersonId('2sample')).toBe(false)
    expect(isPolicyPersonId('allow')).toBe(false)
    expect(isPolicyPersonId('Sample')).toBe(false)
  })

  it('generates simple permission, deny, custodian, trustee, and writing statements', () => {
    expect(buildPolicySource({
      beneficiaryId: 'maria',
      accessLevel: 'summary',
      deniedLevel: 'full_access',
      selector: { kind: 'tag', value: 'Family' },
      custodianId: 'adam_jr',
      unavailableDays: '90',
      trusteeId: 'lola',
      writingMode: 'light_fix',
    })).toBe([
      'protocol maria:',
      '    allow summary for tag "Family"',
      '    deny full_access for tag "Family"',
      'custodian adam_jr after 90 days unavailable',
      'trustee is lola',
      'default writing light_fix',
      '',
    ].join('\n'))
  })

  it('supports global existence and mention selectors', () => {
    expect(buildPolicySource({
      beneficiaryId: 'maria',
      accessLevel: 'existence',
      deniedLevel: 'none',
      selector: { kind: 'all' },
      writingMode: 'review',
    })).toBe('protocol maria:\n    allow existence\ndefault writing review\n')

    expect(buildPolicySource({
      beneficiaryId: 'maria',
      accessLevel: 'full_access',
      deniedLevel: 'none',
      selector: { kind: 'mentioning', value: 'maria' },
      custodianId: '',
      unavailableDays: '90',
      trusteeId: '',
      writingMode: 'verbatim',
    })).toContain('allow full_access for mentioning maria')
  })

  it('omits the default writing statement when no mode is supplied', () => {
    expect(buildPolicySource({
      beneficiaryId: 'maria',
      accessLevel: 'existence',
      deniedLevel: 'none',
      selector: { kind: 'all' },
    })).toBe('protocol maria:\n    allow existence\n')
  })

  it('rejects missing policy identifiers, tags, and invalid unavailability periods', () => {
    const base = {
      beneficiaryId: '',
      accessLevel: 'summary' as const,
      deniedLevel: 'none' as const,
      selector: { kind: 'all' } as const,
      custodianId: '',
      unavailableDays: '90',
      trusteeId: '',
      writingMode: 'light_fix' as const,
    }
    expect(() => buildPolicySource(base)).toThrow('Select a registered beneficiary.')
    expect(() => buildPolicySource({ ...base, beneficiaryId: 'maria', selector: { kind: 'tag', value: '' } })).toThrow('Select an entry tag.')
    expect(() => buildPolicySource({ ...base, beneficiaryId: 'maria', custodianId: 'adam', unavailableDays: '-2' })).toThrow('whole number')
  })

  it('validates real calendar dates for the Letter Composer', () => {
    expect(isValidReleaseDate('2040-02-29')).toBe(true)
    expect(isValidReleaseDate('2041-02-29')).toBe(false)
    expect(isValidReleaseDate('2040-13-01')).toBe(false)
    expect(isValidReleaseDate('2040-5-01')).toBe(false)
    expect(isPastReleaseDate('2040-01-01', new Date(2040, 0, 2))).toBe(true)
    expect(isPastReleaseDate('2040-01-02', new Date(2040, 0, 2))).toBe(false)
  })
})
