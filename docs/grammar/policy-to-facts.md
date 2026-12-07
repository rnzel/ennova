# Policy-to-Prolog fact mapping

The frontend sends policy source only. The backend lexer and parser produce an immutable AST; the interpreter serializes that AST to a fixed set of Prolog facts. Policy text is never interpolated as a Prolog goal. App facts come separately from owner-scoped persisted records and account relationships.

## Concise policy statements

| Policy source | Interpreted fact |
|---|---|
| `protocol maria:` then `allow existence` | `grant(maria, existence, all_entries).` |
| `allow summary for tag "Family"` | `grant(maria, summary, tagged(family)).` |
| `allow full_access for mentioning maria` | `grant(maria, verbatim, mentioning(maria)).` |
| `deny existence for tag "Private"` | `deny(maria, existence, tagged(private)).` |
| `deny summary ...` | `deny(Person, summary, Selector).` |
| `deny full_access ...` | `deny(Person, verbatim, Selector).` |
| `custodian adam_jr after 90 days unavailable` | `custody_rule(adam_jr, trustee_unavailable, 90).` |
| `trustee is lola` | `trustee(lola).` |
| `default writing light_fix` | `default_mode(light_fix).` |

The legacy forms `may see`, `may read`, `may not`, `transfer custody`, and `default writing mode:` still map to the same AST and facts. Legacy `release letter "Title" to maria when date >= YYYY-MM-DD` is accepted for old policy records and interpreted as `release(maria, 'Title', date(Y,M,D)).`; its person/title identifies a compatibility permission. Its date is not the release schedule for new letter checks.

## Facts supplied by the backend

The Python-Prolog bridge supplies registered person IDs, death/frozen state, entry kind, tags, extracted mentions, and letter metadata. Letter metadata includes:

```prolog
letter(EntryId, Title).
letter_recipient(EntryId, PersonId).
letter_release_date(EntryId, date(Year, Month, Day)).
```

These facts come from saved records. The letter recipient must match the requesting registered beneficiary, and the stored date must have arrived before a letter can be used. Both checks occur alongside the policy decision inside the backend's Prolog evaluation. The assistant receives only records already authorized and released.

## Safety semantics

F4 serializes policy facts; it does not decide access. F5's `can_access/5` requires registration, the death trigger, a valid entry/request, a matching grant, and no matching deny. No match means deny. `level_rank/2` allows lower requested levels under a higher grant; deny rules apply to the denied level and higher levels. Syntax errors are rejected before a policy version is accepted. Prolog process errors, malformed facts, and malformed responses fail closed.

Custodian and trustee facts preserve the existing language components. They do not independently authorize reading or release data when someone is unavailable.
