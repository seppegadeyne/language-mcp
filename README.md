# language-mcp

A local MCP server for Dutch, US English, French, and Finnish language checks, built for AI agents
(Hermes, Claude, and others) that write resumes, cover letters, blog articles,
and website copy.

**Currently supported: Dutch, US English, French, and Finnish.** Dutch, US English, and French
use bundled hunspell dictionaries; Finnish uses Voikko (external, user-installed); see
[Finnish checks](docs/finnish.md). Additional languages can
be implemented by adding dictionaries, language-specific rules, and MCP tools;
they are not supported automatically by selecting an arbitrary language.

## Tools

| Tool | Source | Network | Purpose |
|---|---|---|---|
| `check_us_english_text` | hunspell en_US + British form detection (local) | No | Check text for typos and British spelling or vocabulary, with US replacements; also `more then ten`, `plug ins`, and `the the` |
| `check_us_english_b1_text` | hunspell en_US `-m` + rule layers (local) | No | B1 plain-language proxies: readability (Flesch Reading Ease, Flesch-Kincaid, ARI), sentence/paragraph length, passive voice, jargon, wordy phrases, hidden verbs, filler, idioms, nominalization density, "you" address |
| `validate_us_english_word` | hunspell en_US + British form detection (local) | No | Check a single English word for correct US English spelling and suggest replacements |
| `check_dutch_text` | OpenTaal/hunspell + selected spelling rules (local) | No | Check words, selected compounds, hyphens, calendar capitalization, and three verb patterns (`hij word`, `wat gebeurd er`, `ik wordt`); list likely errors first and group the other unknown words; return suggestions, positions, rule IDs, explanations, confidence, and source links |
| `check_dutch_b1_text` | OpenTaal/hunspell `-m` + rule layers (local) | No | B1 simplicity proxies: readability (Flesch-Douma, ARI, LIX, Brouwer Leesindex), sentence/paragraph length, passive voice, officialese jargon, filler, idioms, rare words from a Zipf frequency table, je/u address. Compact report; `detail: "full"` adds ARI, LIX, Brouwer, and nominalization density |
| `validate_dutch_word` | OpenTaal/hunspell (local) | No | Check a single Dutch word locally for correct spelling, with suggestions |
| `check_french_text` | hunspell fr (Dicollecte, "toutes variantes") + selected rules (local) | No | Spell-check French text: unknown words with suggestions and positions, plus rule findings for missing elisions (also before a mute h) and wrong elisions before an aspirated h, hyphenated locutions, capitalized months and weekdays in dates, ordinal abbreviations, `etc.`, a capital `À`, and punctuation spacing (auto, France, Quebec, or off), optional grammar findings from a locally installed Grammalecte, each with a rule ID, confidence, and OQLF/Académie source |
| `check_french_b1_text` | hunspell fr `-m` + rule layers (local) | No | B1 plain-language proxies: readability (Kandel & Moles), sentence/paragraph length, passive voice (être + participle), administrative jargon, wordy phrases, hidden verbs, filler, idioms, rare-word flags from a Zipf frequency table, nominalization density, reader references, tu/vous address form (default `vous`) |
| `validate_french_word` | hunspell fr (local) | No | Check a single French word for correct spelling and suggest replacements |
| `check_finnish_text` | Voikko (external, user-installed) | No | Spell-check Finnish text: unknown words with suggestions, rule findings (fixed expressions, % and units, decimal comma, clock times, calendar capitals, number compounds), grammar findings from the Voikko grammar checker |
| `check_finnish_b1_text` | Voikko (external, user-installed) | No | B1 plain-language proxies: Wiio index, sentence/paragraph length, passive voice, jargon/wordy/hidden-verb/filler/idiom/reader-reference rules, word frequency, nominalizations, long compounds, sinä/te address form |
| `validate_finnish_word` | Voikko (external, user-installed) | No | Check a single Finnish word for correct spelling, with suggestions |
| `get_finnish_word_details` | Voikko (external, user-installed) | No | Morphological analysis (base form, word class, case, possessive suffix, compound parts), hyphenation, and Zipf frequency for the form and the base form |
| `check_french_translation` | Project glossary (TSV) + deterministic comparison (local) | No | Compare a French translation with its Dutch source, block by block: glossary terms without an agreed rendering, wordings to avoid, numbers and standard codes that differ, and blocks with fewer sentences and fewer words. Review prompts, not verdicts; no judgment on idiom |
| `get_french_word_details` | LeXiK 1.0 lexicon (bundled, CC BY-SA 4.0); Wiktionnaire fallback | Only for words not in the lexicon | Lemma, part of speech, gender/number, conjugation features, auxiliary and verb group, feminine and plural forms, IPA, syllables, liaison consonant, h aspiré, frequency |
| `get_dutch_word_details` | woordenlijst.org (MolexServe) | Yes | Retrieve lemma details: part of speech, pronunciation, hyphenation, paradigm, and diminutive forms |

The local tools use bundled hunspell dictionaries: OpenTaal for Dutch (v2.20.23)
and SCOWL en_US (2026.02.25) for US English, plus a small reviewed list of web
and software words (`src/english-words.ts`). The detector for British forms
catches terms that hunspell does not flag (`whilst`, `towards`, `bespoke`,
`webshop`, `sole trader`, `findability`, etc.), including categories from the
Straffe Sites US English guidelines, and provides a US replacement for each match.

French uses the Dicollecte/Grammalecte dictionary (v7.7, "toutes variantes": both traditional
and 1990 reform spellings are accepted). Details, limits, and licenses: [French checks](docs/french.md).

Finnish uses Voikko (libvoikko plus the voikko-fi dictionary), installed separately and run as
an external process; nothing from Voikko is bundled. Details, limits, and licenses:
[Finnish checks](docs/finnish.md).

`get_dutch_word_details` queries the internal XML service at woordenlijst.org
(INT/Taalunie). This unofficial integration uses caching and rate limiting
(1.2 seconds between calls); use it only for individual important words.
Tool descriptions and status messages are in US English; Dutch words and
upstream dictionary labels retain their original language.

## Dutch spelling rules

`check_dutch_text` also checks selected patterns that a word dictionary misses:
`btw nummer` → `btw-nummer`, `keuken tafel` → `keukentafel`, `auto ongeluk` →
`auto-ongeluk`, and `3D printer` → `3D-printer`. Calendar cues such as `op Maandag`
and `in Januari` produce medium-confidence suggestions for lowercase spelling.
Each rule finding includes its ID, explanation, original source positions,
confidence, and a precise Team Taaladvies source link.

The rule layer protects code, marked headings, quotations, and other selected
non-prose spans. Pass optional `protected_terms` for exact case-sensitive names
or unmarked titles; horizontal whitespace may vary. Words inside an occurrence
of a protected term are also not reported as unknown (the same contract as in
`check_us_english_text` and `check_french_text`); the same words elsewhere in
the text are still checked. The spelling tools take `protected_terms`
(since v0.11.0 for Dutch, US English, and French). Since v0.16.3 the spell check
also covers forms of a name in the tool's language: French elisions (`d'Voltiq`),
Dutch and English possessives, Dutch and English hyphenated compounds with a known
word or digit code (`Voltiq-7B`), and common Finnish case endings (`Voltiqilla`).
Accepted variants such as `rode kool` / `rodekool`, optional clarity hyphens, and
meaning-dependent word groups are not automatically joined or rewritten.

This is a small, local spelling layer, not a general grammar checker. See the
[rule catalog, exceptions, limits, and attribution](docs/dutch-spelling.md).
B1 readability remains a separate check.

### A project word list: `terms_path`

The four spelling tools (`check_dutch_text`, `check_us_english_text`,
`check_french_text`, `check_finnish_text`) also take `terms_path`: the absolute path
of a UTF-8 text file with one term per line. The terms add to `protected_terms` and
work in exactly the same way, so an agent does not have to retype the names of a
project in every call.

For Dutch, the report names terms in the file that look like errors. It judges only
terms that are one plain word, and compares only lowercase ones with similar words, so
a wrong capitalized term or phrase gets no warning. Terms that overlap in millions of
places (such as `.`, `..`, and `...` in a text full of periods) give an input error.

```json
{ "path": "/abs/site/page.md", "terms_path": "/abs/site/project-terms.txt" }
```

```text
# Names (lines that start with # are comments)
Voltiq
Acme Solar
```

The report names the file, its hash, and the number of terms:
`Terms: file /abs/site/project-terms.txt, 2 terms, sha256 9f2c…`. The line
`… words skipped inside protected terms.` counts both sources together. A file has at
most 2,000 terms of at most 200 characters. When the file is missing, too long, not
UTF-8, or outside `LANGUAGE_MCP_ROOTS`, the tool returns an `Input error:` and checks
nothing; the error names a line number at most, never the content of the file.

**Who may add a word:** a person, or a change that a person reviewed. An agent may
propose a word, but it never adds one to silence a report: a wrong word on the list
hides that error in every text. The tools only read the file. `check_dutch_text` warns
when a term itself looks like an error (`Check these terms in the file: kapott →
kapot.`). Start from [templates/project-terms.txt](templates/project-terms.txt).

## B1 simplicity checks

Both B1 tools report deterministic proxies with the same structure: a
readability block, passive voice, rule hits with plain alternatives and
positions in the source text, nominalization density, and a reader-address
check. Thresholds are tool parameters because conventions differ by sector.

### Dutch

`check_dutch_b1_text` reports deterministic B1 proxies, not a validated B1
verdict: "B1" applied to texts is an editorial convention (Rijksoverheid
guideline: write new material at B1, aiming for A2), not an empirically
validated text norm.

The default report is compact. An example on a made-up text:

```
Dutch B1 simplicity check (B1 proxies, not a validated B1 verdict)
Input: inline text, 727 code points, input_sha256 4533d477…
Flesch-Douma: 74.9 (easier than B1; target 60-70)
125 words, 11 sentences, avg 11.4; 3 over 15 words, 2 over 20; 0 of 3 paragraphs over 150 words (@ = position in the input)
Longest sentences (2 over 20 words; split first):
- 26 words @363: "Daarna bespreekt onze schrijnwerker met jou welke materialen het best passen bij de dakra…"
- 24 words @56: "Thans wordt elk dak door onze ploeg gecontroleerd voordat we een voorstel voor de herstel…"
Passive voice (2; high = worden, low = zijn, may be a state):
- "wordt gecontroleerd" [high] @56: "Thans wordt elk dak door onze ploeg gecontroleerd voordat we een voorstel voor de herstel…"
- "worden gepland" [high] @570: "Grotere werken worden in overleg gepland."
Formal or vague wording (2):
- "Thans" → nu @56
- "Met betrekking tot" → over @291
Filler words (1):
- "Wellicht" → misschien @202
Rare words (5): thans @56, werkdagen @269, bijgebouw @520, regenwater @502, offerte @246
Address: 2x u-form, expected je (@216, @719); also 4x je-form
```

`@n` is the position in the input (in the range when you pass `start`), and
the quoted text starts there; line breaks in a quote read as spaces. Empty
sections are left out, and a report without findings says `No findings.`. A double quote inside
a quote reads as a single one.

Parameters besides `text` or `path`: `context`, `max_sentence_words` (default
20), `warn_sentence_words` (15), `max_para_words` (150), `flesch_douma_min`
(60), `voice` (`je` or `u`), `rare_word_zipf_max` (3), and `detail`
(`compact`, the default, or `full`).

What the tool measures:

- Readability: Flesch-Douma reading ease (NL-adapted Flesch; practical B1
  band ~60-70; the band label names the text: `easier than B1`, `B1`,
  `harder than B1`, `much harder than B1`). The formula is suppressed below
  50 words / 3 sentences (short-sample guard; the guard is intentional, see
  the evaluation baseline).
- Sentence and paragraph length against configurable thresholds (defaults:
  warn >15, flag >20 words per sentence; 150 words per paragraph, matching
  common editorial guidelines). Up to five of the longest sentences over the
  limit are quoted.
- Passive voice: `hunspell -m` morphology batch plus the words around the
  auxiliary (wordt/worden/werd + past participle = high confidence; is/zijn +
  past participle = low-confidence zijn-passive). The
  participle may come first ("gebruikt wordt", "geplaatst kan worden").
  Weak participles are checked against the dictionary, strong ones against a
  closed list, and possessive "zijn" and fixed adjectives ("is geschikt") are
  not reported. These are review flags: a state and a perfect tense can look
  the same, so editors judge each hit. At most 15 are listed, high first.
- Officialese jargon with plain alternatives (betreffende → over, thans →
  nu, in het kader van → voor...), filler words, and idioms to avoid for
  NT2 readers.
- Rare words: known words below Zipf 3 in a bundled table of the top 50,000
  Dutch word forms (derived from FrequencyWords/OpenSubtitles2018 —
  spoken-language bias, documented in `assets/frequency/README.md`). One line
  with at most eight words, rarest first. A word with a capital in
  mid-sentence counts as a name and is left out. Words that the table does not
  know are never flagged: Dutch compounds and proper names dominate that set.
- je/u address (default je, configurable to u), with up to ten positions of
  the wrong form.

`detail: "full"` adds a `Details:` block: ARI, LIX (Björnsson 1968; Swedish
scale, not validated for Dutch — compounds inflate it), Brouwer Leesindex A
(1963 Dutch Flesch recalibration that weighs sentence length twice as heavily
as Flesch-Douma), the share of long words, the rare words with Zipf values (up
to 20, names included), and nominalization density
(-ing/-tie/-heid/-iteit words per 100 words).

All checks are local and offline: the same bundled OpenTaal assets and
hunspell binary as the spelling tools, plus pure TypeScript rule layers in
the spirit of the British-form detector.

The Dutch B1 proxies are grounded in an evaluation baseline: the bundled
City of Amsterdam complex–simple corpus (1,311 sentence pairs, EUPL-1.2,
evaluation-only — nothing from it runs at check time) with a harness that
measures how much more often each proxy flags the complex side of a pair
(`tests/eval/b1-amsterdam.ts`, committed baseline in
`tests/eval/baseline-v1.json`, protocol in `docs/b1-eval.md`). On that set,
passive voice separates +17.0 percentage points (v0.18.1; the committed
baseline file predates it and shows +11.8) and sentence length +10.4;
the rare-word signal separates +3.8; nominalization density and the
long-word share barely separate, and the readability formulas have 0%
coverage on single sentences because of the short-sample guard.

### US English

`check_us_english_b1_text` applies the same approach to US English, with
English formulas, thresholds, and rule sources:

- Readability: Flesch Reading Ease (practical B1 band 60-70, "plain
  English" in Flesch's table), Flesch-Kincaid grade level (default target
  9 or lower), and ARI. A zero-dependency syllable counter agrees with the
  CMU Pronouncing Dictionary on about 94% of the 10,000 most common US
  English words. The same short-sample guard applies.
- Sentence and paragraph length: defaults warn above 20 and flag above 25
  words per sentence (plainlanguage.gov average and the GOV.UK limit), and
  the longest flagged sentences are listed with positions.
- Passive voice: `hunspell -m` with the bundled en_US dictionary marks
  regular -ed forms (affix flag D); a closed list covers irregular
  participles (written, built, sold). Detects be-passives, get-passives,
  and pronoun contractions ("it's built"), notes a "by" agent, skips "used
  to", and marks adjectival uses ("is located") as low confidence.
- Formal jargon and buzzwords (utilize → use, prior to → before, robust,
  leverage), wordy phrases (in order to → to, due to the fact that →
  because), hidden verbs (make a decision → decide, provide assistance →
  help), filler words, and idioms, based on the Federal Plain Language
  Guidelines and the GOV.UK "words to avoid" list. British spellings stay
  in `check_us_english_text`.
- Nominalization density (-tion/-sion/-ment/-ance/-ence/-ity per 100
  words, everyday nouns excluded) and reader address: third-person
  references to the reader ("users", "the customer") are reported when the
  expected address is "you" (default).

### French

`check_french_b1_text` applies the same approach to French (details and honest
accuracy statements in [docs/french.md](docs/french.md)):

- Readability: Kandel & Moles (1958), the French adaptation of Flesch Reading Ease
  (`207 - 1.015 * words/sentences - 73.6 * syllables/words`), with a French syllable
  counter in its own module (mute final e not counted; 99.5% exact on the 10,000 most
  frequent spellings of Lexique 3.83). The same short-sample guard applies, and the
  score is an estimate because syllables are counted heuristically.
- Sentence and paragraph length: defaults warn above 20 and flag above 25 words per
  sentence, 150 per paragraph; all are tool parameters.
- Passive voice: être + past participle, precision first. Regular `-é` participles come
  from the dictionary morphology, common irregular ones from a closed list; participles
  of verbs that take être in compound tenses (`arrivé`, `parti`) and reflexive compound
  tenses (`se sont envolés`, `nous nous sommes trompés`) are skipped. Hits are review flags.
- Address form: `voice` defaults to `vous` and reports `tu`, `toi`, `te`, `t'`, `ton`, `ta`,
  `tes`, `tien(ne)(s)` (or the reverse for `voice: tu`). Quotations are reported
  separately. Third-person references to the reader (`le demandeur`, `les
  utilisateurs`) are reported as well.
- Plain language: administrative jargon and buzzwords (`nonobstant`, `ledit`,
  `solliciter`, `innovant`), wordy phrases (`afin de`, `dans le cadre de`, `dans les
  plus brefs délais`), hidden verbs (`procéder à la vérification` → `vérifier`,
  `effectuer un paiement` → `payer`), filler words, and idioms, with plain
  replacements. The lists are original and follow the advice of "Écrire pour être
  lu" (Fédération Wallonie-Bruxelles) and "Rédiger clairement" (European
  Commission).
- Word frequency: rare-word flags from a bundled Zipf table of the top 50,000 French
  word forms (FrequencyWords/OpenSubtitles2018, same method and bias as the Dutch
  table), with loose synonym hints from the Dicollecte thesaurus (LGPL).
- Nominalization density: `-tion`, `-sion`, `-ance`, `-ence`, `-ité`, and `-ment` after
  a determiner (so adverbs such as `rapidement` are not counted); "high" above 5 per
  100 words, about the 90th percentile of 155 French web and Wikipedia texts.
- No B1 verdict.

### Finnish

`check_finnish_b1_text` applies the same approach to Finnish; details and honest
statements in [docs/finnish.md](docs/finnish.md):

- Readability: the Wiio index (1968, school-year scale), a long-word index
  counted on Voikko base forms (a word form grows with every case ending).
- Sentence and paragraph length: defaults warn above 15 and flag above 20
  words per sentence, 150 per paragraph; the longest flagged sentences are
  listed with positions.
- Passive voice: Voikko morphology (finite, negated, and passive-perfect);
  review flags, not verdicts.
- Plain language: 133 rules for jargon, wordy phrases, hidden verbs, filler,
  idioms, and third-person references to the reader, each with a plain Finnish
  alternative. 47 rules cite a source page and 86 are editorial; three were added
  from a native review of website copy, the other 130 have not been
  reviewed by a native speaker.
- Word frequency: rare-word flags from the bundled Zipf table (top 50,000
  forms, OpenSubtitles2018); default 3.25 because the lowest value in the
  table is 3.05.
- Nominalizations (`-minen` and derived action nouns), long compounds (at
  least 3 parts), reader address, and `sinä`/`te` voice consistency (default
  `sinä`).
- No selkokieli certification and no general grammar checker beyond the
  (local) Voikko grammar codes in `check_finnish_text`.

`check_french_text` adds a rule layer next to the dictionary check (details in
[docs/french.md](docs/french.md)): missing elisions (`que il` → `qu'il`, `si il` →
`s'il`, `la école` → `l'école`, `le hôtel` → `l'hôtel`), wrong elisions before an aspirated h
(`l'haricot` → `le haricot`), `A propos` → `À propos`, hyphenated locutions (`c'est-à-dire`, `ci-dessus`, `celui-ci`, `eux-mêmes`,
`rendez-vous`, `y a-t-il`, `vis-à-vis`, `est-ce que`), `quel que soit` and `en termes de`, capitalized months and weekdays in a date context, ordinal
abbreviations (`2e`, not `2ème`), `etc.` punctuation, and spacing before `: ; ! ?` and
inside `« »`. The `punctuation_spacing` parameter defaults to `auto`, which follows the
text's own convention for each sign, guillemets included (Belgian copy is split between
spaced and glued signs, and Swiss and some French papers glue guillemets); `france`,
`quebec` (OQLF), and `off` select a fixed convention. With a local Grammalecte install
(GPL-3.0, run as a separate process, never bundled; see ADR 002), the report adds
grammar findings: agreement, participles, conjugation, and confusions such as a/à.

## Translation check (Dutch to French)

`check_french_translation` is the only tool that reads a translation next to its
source. Give it the Dutch text (`source_text` or `source_path`), the French text
(`text` or `path`), and optionally a project glossary (`glossary_path`). Both texts
need the same blocks in the same order, separated by blank lines.

```text
French translation check (Dutch source; glossary terms, numbers, sentence counts; deterministic)
Input: file /abs/page.fr.txt, range [0, 138) of 138 code points, 138 code points checked, input_sha256 e68a…, file_sha256 e68a…
Source input: file /abs/page.nl.txt, range [0, 165) of 165 code points, 165 code points checked, input_sha256 880e…, file_sha256 880e…
Glossary: /abs/glossary.tsv, 3 entries, file_sha256 15f4…
2 blocks compared, 3 glossary term occurrences checked, 5 findings (2 term-missing, 1 avoid, 1 number, 1 sentence-count).
Findings (review prompts, not verdicts):
- [tr-term-missing] block 1 (position 0, end 42; medium confidence, glossary line 4)
  The source has "plat dak", but the translation has none of the glossary renderings: "toiture plate". A shortened or pronominal rendering can be fine; check it.
  Dutch: "Sandwichpanelen voor je plat dak"
  French: "Panneaux sandwich pour votre toit-terrasse"
- [tr-term-avoid] block 1 (position 29, end 42; high confidence, glossary line 4)
  "toit-terrasse" is listed as a wording to avoid; use: "toiture plate". Note: French from France
- [tr-number-mismatch] block 2 (position 44, end 137; medium confidence)
  Numbers differ: missing in the translation: 2500, 3. A number written out in words is fine; check it.
  Dutch: "Wij plaatsen ze op bedrijfsdaken in heel België, van plaatsbezoek tot afgewerkte dakrand. Een dak van 2.500 m² ligt er in 3 dagen."
  French: "Nous les posons sur des toits d'entreprise partout en Belgique, de la visite à la rive finie."
- [tr-sentence-count] block 2 (position 44, end 137; low confidence)
  The source block has 2 sentences and the translation has 1, with fewer words (21 to 17). Merging sentences is fine; check that nothing was dropped.
- [tr-term-missing] block 2 (position 44, end 137; medium confidence, glossary line 2)
  The source has "plaatsbezoek", but the translation has none of the glossary renderings: "visite sur place". A shortened or pronominal rendering can be fine; check it.
  Dutch: "Wij plaatsen ze op bedrijfsdaken in heel België, van plaatsbezoek tot afgewerkte dakrand. Een dak van 2.500 m² ligt er in 3 dagen."
This check does not judge whether the French is idiomatic; have a reviewer who reads only the French do that.
```

It does not judge whether the French is idiomatic: pair it with a reviewer who reads
only the French. The glossary format, the matching rules, the limits, and measured
results are in [docs/translation.md](docs/translation.md). A starter glossary and a
workflow for agent guidelines are in [templates/](templates/).

## Checking a file: `path`, ranges, and hashes

The check tools (`check_dutch_text`, `check_dutch_b1_text`,
`check_us_english_text`, `check_us_english_b1_text`, `check_french_text`,
`check_french_b1_text`, `check_finnish_text`, `check_finnish_b1_text`) accept either `text` or
`path`. With `path`, the server reads the local UTF-8 file itself, so an agent
never has to retype a long document into a tool call. Every report includes an
`Input:` line with the SHA-256 of the exact text that was checked:

```text
Input: file /abs/cv.md, range [0, 5401) of 5401 code points, 5401 code points checked, input_sha256 9f2c…, file_sha256 9f2c…
```

| Argument | Meaning |
|---|---|
| `path` | Absolute path of a UTF-8 text file (max 2 MiB; binary and invalid UTF-8 are refused). |
| `start`, `end` | Optional half-open range `[start, end)` in Unicode code points of the file. |
| `expected_sha256` | Optional hex SHA-256 the checked text must have. On a mismatch nothing is checked and the tool returns an error with the actual hash. With a range, pass the hash of the range: the error says so when it gets the hash of the whole file. Works with `text` too. |

A call without `text` and `path`, or with both, returns an `Input error:` that says
which of the two happened. A parameter that a tool does not have is ignored, and the
report says so: `Ignored parameters: protected_terms (this tool does not have it).`
The line follows the `Input:` line; a word tool or an error has it at the end. It
lists at most ten names, never the values.

Hashes cover the exact UTF-8 bytes without normalization, so for a whole file
`input_sha256` equals `sha256sum <file>`. With a range, finding positions are
relative to the range start. To limit which folders the server may read, set
`LANGUAGE_MCP_ROOTS` to one or more folders (separated by `:`, or `;` on
Windows); without it, any file readable by the server process is allowed. Use absolute
folders: a variable with a relative entry, or with no folder at all, refuses every path.
A path outside the folders gives the same error as a file that does not exist.

`check_french_translation` reads its source, translation, and glossary files under
the same rules, without ranges.

A normal page fits in one call. Spell checks stop after 20,000 words. When that happens the report starts with
`INCOMPLETE:` and the tool returns an error, so a partial check never counts as
full coverage: split the file into ranges instead; for a file the line names the
start of the next range. Start a range at an empty line outside a code block: after a start
inside a block the prose behind it can be read as code, so such a report is an `INCOMPLETE:`
error that names the position after the block. Inline text has the same 2 MiB limit as a file.

Each check runs in its own process for at most 50 seconds, after at most 65 seconds of
waiting for other checks, and with at most 1 GB of JavaScript memory ([ADR 004](docs/adr/004-checks-in-child-processes.md)). Past a limit the
tool returns an error that starts with `Check stopped:`, nothing of that text counts as
checked, and the other chats on the server go on. A list of rule findings ends after 100
entries and a list of unknown words after 300, with possible errors first and names last; a
line says how many more there are.

A spelling report says with a `Skipped:` line how many words are in code, comments, tags,
headings, links, quotations, marked titles, or another script, when that is at least 20 words
or 10% of the text. When it is most of the text, the line starts with `Mostly skipped:` and
the report does not say OK. A B1 report has that line when it did not read at least half of
the words. Without any word to check, each report says `No words were checked`.

When the client closes the input of the server, running and waiting checks still get 5 seconds
to answer. One message can have at most 10 MiB: a larger one ends the server with an error on
stderr, so pass long texts with `path`. Reload the server after an update of its files: until
then a check can return an error that says so.

This supports full-coverage review: a lead agent records the file hash or chunk
hashes in its manifest, delegates the checks per chunk, and verifies that each
report's `input_sha256` matches.

## Example: check US English copy

Call `check_us_english_text` with:

```json
{
  "text": "We build custom online stores with colorful designs and clear navigation."
}
```

The tool reports the number of words checked, unknown words, and British forms.
It also reports three grammar slips. `more then` needs a number after it and a word
such as `no`, `with`, `for`, or `have` before it; a sentence with `if` or `when`, or
with `ago` after the number, is skipped because a comma may be missing there. `plug
ins` and a doubled `the` are reported on one line only.
It provides suggestions and positions for flagged words. Review suggestions in
context: proper names and technical terms may be valid even when flagged.
For plain-language checks on the same copy, call `check_us_english_b1_text`
with the same text. For Dutch copy, use `check_dutch_text` and
`check_dutch_b1_text` instead; for French copy, use `check_french_text` and
`check_french_b1_text`.

## Installation

Requirements: Node 22+ and `hunspell` on PATH (`pacman -S hunspell`).
Finnish additionally needs libvoikko and the voikko-fi dictionary (for example
Arch `libvoikko` and the AUR `voikko-fi`; see [Finnish checks](docs/finnish.md)
for the install commands per distribution).

```bash
npm install
npm run build   # Compile TypeScript into dist/
```

## Tests

```bash
npm test        # Run node:test through tsx
```

## Hermes configuration (stdio)

```yaml
mcp_servers:
  language:
    command: node
    args: [/absolute/path/to/language-mcp/dist/cli.js]
    connect_timeout: 60
    enabled: true
    timeout: 120
```

## License and attribution

Code: MIT.

Dictionary assets:
- `assets/nl.dic` / `assets/nl.aff`: © OpenTaal — Revised BSD License and/or CC BY 3.0. Full terms are in `assets/LICENSE.txt`; source: https://github.com/OpenTaal/opentaal-hunspell. Reusing these assets requires attribution to OpenTaal.
- `assets/en_US.dic` / `assets/en_US.aff`: SCOWL 2026.02.25, normal size (Kevin Atkinson, permissive copyright notice), with an affix file from Geoff Kuenning's Ispell (BSD). See `assets/en_US-LICENSE.txt`, `assets/en_US-README.txt`, and `assets/en_US-SOURCE.txt`; source: https://wordlist.aspell.net/dicts.

- `assets/fr.dic` / `assets/fr.aff`: French dictionary from Dicollecte/Grammalecte v7.7 by Olivier R., variant "toutes variantes", © the Dicollecte contributors, licensed under the Mozilla Public License 2.0. Source: https://grammalecte.net/ (archive https://grammalecte.net/download/fr/dic/hunspell-french-dictionaries-v7.7.zip, downloaded 2026-11-10, SHA-256 and provenance cross-check in `assets/fr-SOURCE.txt`). The files are unmodified copies. See `assets/fr-LICENSE-MPL-2.0.txt` and `assets/fr-README.txt`. MPL 2.0 is file-level copyleft: it applies to these dictionary files, not to the MIT-licensed code, and changes to the dictionary files themselves must stay under MPL 2.0.

Data assets (each bundled with its own license and attribution file, kept
separate from the MIT code):

- `assets/frequency/nl-zipf.tsv`: Zipf frequencies for the top 50,000 Dutch
  word forms, derived from hermitdave/FrequencyWords `nl_50k.txt`
  (OpenSubtitles2018). Content CC BY-SA 4.0; see
  `assets/frequency/README.md` (includes the spoken-language bias caveat).
- `assets/frequency/fr-zipf.tsv`: Zipf frequencies for the top 50,000 French
  word forms, derived the same way from FrequencyWords `fr_50k.txt`
  (OpenSubtitles2018). Content CC BY-SA 4.0; see `assets/frequency/README.md`.
- `assets/frequency/fi-zipf.tsv`: Zipf frequencies for the top 50,000 Finnish
  word forms, derived the same way from FrequencyWords `fi_50k.txt`
  (OpenSubtitles2018). Content CC BY-SA 4.0; see `assets/frequency/README.md`.

Voikko (libvoikko and the voikko-fi dictionary) is GPL and NOT bundled: the
user installs it, and the server runs it as an external process.
- `assets/synonyms/fr-synonyms.tsv`: French synonym table (31,457 words),
  derived from the Dicollecte/LibreOffice French thesaurus `thes_fr.dat` 2.3
  (Frédéric Labbé). LGPL 2.1 or later; see `assets/synonyms/fr-LICENSE-LGPL-2.1.txt`
  and `assets/synonyms/README.md`.
- `assets/lexicon/fr-lexik.tsv.gz`: French lexicon (473,203 entries, 373,129 distinct forms) derived from
  LeXiK 1.0 (CARRIERE, Maxime (2026), LeXiK — lexique phonétique et grammatical du
  français, version 1.0, Lectura, https://lectura.world, ORTOLANG). Modified
  adaptation, CC BY-SA 4.0; see `assets/lexicon/LICENSE` and `assets/lexicon/README.md`.
- `assets/eval/amsterdam-complex-simple/`: City of Amsterdam complex–simple
  sentence pairs (EUPL-1.2) and the Hobo 2022 lexical-simplification set,
  bundled as evaluation-only assets for the B1 harness; never used at
  runtime. See the README in that directory.

Evaluation baselines (`tests/eval/`) are committed artifacts of the runs
documented in `docs/b1-eval.md`.

`get_dutch_word_details` data: woordenlijst.org (Instituut voor de Nederlandse
Taal / Taalunie), accessed through its public web service without a separate
API agreement.
