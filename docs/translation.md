# Translation check (Dutch to French)

`check_french_translation` (since v0.13.0) compares a French translation with its
Dutch source. It is the only tool in this server that reads both texts. The other
French tools see the French alone, so a sentence can pass spelling, grammar, and
readability while a term differs from the one the project agreed on, a number
changed, or a sentence is missing.

## What it does, and what it does not do

The check is local and deterministic. It reports four kinds of review prompts:

| Rule ID | Confidence | Reports |
|---|---|---|
| `tr-term-missing` | medium | A glossary term occurs in a Dutch block, and the French block has none of the agreed renderings. |
| `tr-term-avoid` | high | A wording that the glossary lists to avoid occurs in the translation, with its exact position. |
| `tr-number-mismatch` | medium | The numbers in a Dutch block and its French block differ (amounts, years, standard codes such as `EN 13374-1`). |
| `tr-sentence-count` | low | A Dutch block has two or more sentences, and its French block has fewer sentences and fewer words. |

The findings are prompts for a reviewer, not verdicts. A shortened form, a pronoun, or
two merged sentences can be good French.

The check does not judge whether the French is idiomatic. A word-for-word translation
with the right terms, numbers, and sentence counts passes. To catch that, add a
reviewer who reads only the French, without the Dutch: see
[the workflow template](../templates/translation-workflow.md).

## Input

| Argument | Meaning |
|---|---|
| `source_text` or `source_path` | The Dutch source: inline text, or the absolute path of a UTF-8 file. |
| `text` or `path` | The French translation, the same way. |
| `expected_sha256` | Optional hex SHA-256 the translation must have. On a mismatch nothing is checked. |
| `glossary_path` | Optional absolute path of the glossary file. Without it, only numbers and sentence counts are compared. |

All three files follow the rules in the README section "Checking a file": absolute
paths, `LANGUAGE_MCP_ROOTS`, a 2 MiB limit, and UTF-8 only. The report starts with the
provenance of each input (`Input:`, `Source input:`, `Glossary:`), each with a SHA-256.

### Blocks

A block is a run of non-blank lines. Blank lines separate blocks. Give both texts the
same blocks in the same order: block 3 of the source is compared with block 3 of the
translation. Put each heading, paragraph, list item, metadata field, and alt text in
its own block. A block may span several lines; a term may continue on the next line.

When the block counts differ, the tool returns an error with an `INCOMPLETE:` line
below the `Input:` line. It still runs the glossary and number checks on the
whole text, but that is not block coverage. Fix the block structure and run it again.

Finding positions are UTF-16 offsets into the translation. A `tr-term-avoid` finding
points at the wording itself; the other rules point at the whole block.

## Glossary file

A UTF-8 text file with tab-separated columns. A starter file is in
[templates/translation-glossary.tsv](../templates/translation-glossary.tsv).

| Column | Content |
|---|---|
| `source` | The Dutch term as it occurs in running text. |
| `target` | The accepted French renderings. At least one must occur in the French block. |
| `avoid` | French wordings that must not occur anywhere in the translation. |
| `note` | Free text. It is shown in quotes with an avoid finding and is not checked. |

- Separate variants inside a cell with `|`.
- A line that starts with `#` is a comment. A first row that starts with `source` is
  a header and is skipped.
- A row needs a source with a target or an avoid form. A row with only an avoid form
  bans a wording everywhere.
- The same source variant on two rows is an error: merge the rows and list every
  accepted rendering. The same form as both target and avoid, on one row or on two,
  is an error too, also when the two differ only in a hyphen, an apostrophe, or an
  ending that the target accepts (`isolé` and `isolée`): the avoid form would never be
  reported. Use `!` on the target when the ending matters.
- A glossary without rows and a variant of hyphens only are errors.
- A file has at most 5,000 rows, 50 variants per cell, and 200 characters per variant. A
  glossary error names the line, never its content.

### How terms match

- Case does not matter. A term matches whole words only: `dakrand` does not match
  inside `dakrandbeveiliging`. Quotes and underscores around a term are not part of the
  word (`‘dakrand’`, `_dakrand_`); inside a name they are (`dakrand_x`).
- Dutch source: the last word may take the endings `-en`, `-s`, `-'s`, `-e`, and
  `-n`. The check knows no stem changes, so list those forms yourself:
  `lichtstraat | lichtstraten`, `plat dak | platte daken`.
- French target: each word may take `-e`, `-s`, `-es`, or `-x`. A hyphen and a space
  are interchangeable, and so are straight and curly apostrophes. Avoid forms take
  the plural endings `-s` and `-x` only.
- A variant that ends with `!` matches exactly as written, without the endings. Use
  it when the endings turn a term into another word: `hal! | hallen` no longer
  matches the verb `halen`.
- The longest source variant wins: with rows for `collectieve valbeveiliging` and
  `valbeveiliging`, a block with the long term is checked against the long row only.
- An avoid form inside an accepted rendering is not reported: with target `visite sur
  place` and avoid form `visite`, the correct translation gives no finding. An avoid
  form that is longer than an accepted rendering inside it (`rive de toit` around
  `rive`) is reported.

### Numbers

The numbers of a block are compared without their order: two numbers that changed places
in the French block give no finding. A number that moved to another block does.

Thousands separators are removed (`2.500`, `2 500`, and `2 500` with a no-break,
narrow, or thin space are equal). The comma is the only decimal sign, so `14.30 uur` and `14 h 30` give the
same two numbers. Leading zeros and trailing decimal zeros do not count. A number
Two to twelve written as words (`twee` to `twaalf`, `deux` to `douze`, in any case)
explain the same number in digits on the other side. They never cause a finding on
their own. `één`, `un`, and `une` do not count, because they are also articles. A word
with a hyphen (`vingt-deux`, `soixante-dix`) does not count, and `neuf` (also: new)
counts only before a word that ends in `s` or `x`. Other numbers written as words
(`une vingtaine`) are reported; the finding says that this can be fine.

A number word with another meaning, or inside a spaced compound, can hide a missing
digit: `deux cents` explains a missing `2`, and so does Dutch `acht` in `geef acht`
for `8`.

### Sentences and words

A block is reported only when the French has fewer sentences and fewer words than the
Dutch. Words are counted as in the B1 tools: an elision (`l'eau`) or a hyphenated word
is one word, and digits are not words.

The limit of this rule: a dropped sentence is not reported when the remaining French
still has as many words as the Dutch, which happens because French often runs longer.
In a removal test on 42 page pairs (2026-12-31; one French sentence removed from a
block with at least two sentences on both sides) the prompt still appeared in
74% of the cases, against 95% when only sentences were counted. Read the
translation against the source as well.

## Limits

- Coordination and ellipsis give false prompts: `Échelles à crinoline, de façade et de
  secours` contains no literal `échelle de façade`.
- A conjugated verb is not its infinitive: `nous nettoyons et dégraissons` does not
  match `nettoyer et dégraisser`. List the forms you accept.
- A short form (`la coupole` for `coupole de toit`) is reported unless the glossary
  lists it. When a short form is always fine, add it as a target variant.
- A project glossary decides what is right. A wrong or vague row gives wrong prompts.
- Blocks are compared by order. A block inserted on one side shifts every later pair
  when the counts happen to stay equal.
- The source must be Dutch and the translation French: the endings and the sentence
  splitter are language-specific. Other pairs are extensions that need their own rules.

## Measured on real pages

Run on 42 published Dutch and French page pairs of one company website (3,153 blocks)
with a 293-row project glossary, on 2026-12-04:

- First run: 273 findings. More than a quarter came from two glossary rows that needed
  tuning (a short form that was fine, and `hal` matching `halen`).
- After tuning 16 glossary rows: 105 findings on 36 pages (80 term-missing, 1 avoid,
  2 number, 22 sentence-count), about 0.2 seconds for the largest page.
- A manual read found real deviations (a banned word, calls to action dropped from
  meta descriptions, several terms that differed from the agreed rendering) next to
  false prompts from coordination and conjugated verbs. Precision was not measured.
- The sentence that started this work, `de la visite à la rive finie` for `van
  plaatsbezoek tot afgewerkte dakrand`, is reported for `plaatsbezoek` (agreed:
  `visite sur place`). Its unidiomatic wording is not: that needs the French-only
  reviewer.
