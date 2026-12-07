// Team: Roldan Jr. Bazares (Front End); Ranzel Jay Gobris (Lead Developer / Back End); Bart Jayson Lola (Q/A); Jallil Sultan (UI/UX Designer); Jezelle Gabion (Documentator)
// Paradigm: n/a (frontend data types)

export type WritingMode = 'Verbatim' | 'Light fix' | 'Review'

export type DiaryEntry = {
  id: string
  title: string
  date: string
  createdAt?: string
  summary: string
  content: string
  writingMode: WritingMode
  source?: 'mock' | 'api'
  kind?: 'diary' | 'letter'
  topics?: string[]
  mentionedAccountIds?: string[]
  disclaimer?: string
}

export type BeneficiaryStatus = 'Granted' | 'Review' | 'Pending'

export type Beneficiary = {
  id: string
  name: string
  email: string
  relation: string
  status: BeneficiaryStatus
  lastSeen: string
}

export type NewEntry = Omit<DiaryEntry, 'id' | 'date'>
export type NewBeneficiary = Pick<Beneficiary, 'name' | 'email' | 'relation'>
