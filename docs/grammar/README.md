# ENNOVA Legacy Policy Language

The Policy Maker builds a policy from linked beneficiaries, saved entry tags, access levels, restrictions, custody settings, and a default writing mode. It displays the resulting language in Advanced View. Publishing sends source to the backend; the lexer, recursive-descent parser, interpreter, and Prolog authorization rules remain authoritative.

## Concise syntax

```text
protocol maria:
    allow existence
    allow summary for tag "Family"
    deny full_access for tag "Private"

custodian adam_jr after 90 days unavailable
trustee is lola
default writing light_fix
```

`protocol` identifies a registered beneficiary by their policy person ID. Permission statements without `for` apply to all diary and letter entries. Selectors can narrow a statement to a tag or entries mentioning an identifier.

| Statement | Meaning |
|---|---|
| `allow existence` | The beneficiary can learn whether matching records exist and count them. |
| `allow summary for tag "Family"` | The beneficiary can receive summaries for matching entries. |
| `allow full_access for tag "Family"` | The beneficiary can receive original text for matching entries. |
| `deny existence for tag "Private"` | Matching entries are hidden, even if another rule allows them. |
| `deny summary ...` | Summary and verbatim access are denied for matching entries. |
| `deny full_access ...` | Original text is denied; lower access levels may still be allowed. |
| `custodian adam_jr after 90 days unavailable` | Records the existing unavailability threshold. It does not prove death or grant access. |
| `trustee is lola` | Names the trustee; trustee status alone grants no reading permission. |
| `default writing review` | Selects the default writing mode: `verbatim`, `light_fix`, or `review`. |

Supported selectors are `for tag "..."` and `for mentioning identifier`. Tags are taken from entry tags supported by the backend; the interface only offers tags currently present in the owner's entries. Letters also have the backend-managed `Letters` category. Diary mentions created from the mention control are linked to the beneficiary's registered policy identifier before Prolog evaluates a `mentioning` selector.

## Authorization and letters

Prolog denies by default. The beneficiary must be registered and linked to the owner, the death trigger must be active, the selector must match, and an allow rule must cover the requested level. A matching deny overrides an allow. Invalid policy text is rejected before replacing the active version; bridge and parse failures fail closed.

Letter recipient and release date belong to each saved letter. To reveal a letter, the backend requires the requesting beneficiary to be the saved recipient, Prolog to authorize verbatim access under the owner's policy, and the saved letter release date to have arrived. Only then can original text reach the assistant. A global policy date is not used for new policy authorizations.

Older policy statements remain parseable for stored-policy compatibility. In particular, legacy `release letter ... when date >= ...` statements still identify a recipient permission, but their date does not override the release date stored on the letter.

## Samples

- [`sample_maria.policy`](sample_maria.policy): existence, summaries, original text, a restriction, custodian, and default mode.
- [`sample_deny.policy`](sample_deny.policy): explicit restrictions and a trustee identity.
- [`sample_custody_without_trustee.policy`](sample_custody_without_trustee.policy): custodian threshold and writing mode without a trustee.
- [`sample_empty_protocol.policy`](sample_empty_protocol.policy): an empty protocol grants nothing.

The grammar is specified in [`grammar.ebnf`](grammar.ebnf). The source-to-fact mapping is in [`policy-to-facts.md`](policy-to-facts.md).
