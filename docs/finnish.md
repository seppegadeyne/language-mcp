# Finnish checks

`check_finnish_text`, `check_finnish_b1_text`, `validate_finnish_word`, and
`get_finnish_word_details` add Finnish to the server (since v0.14.0). The
tools follow the same conventions as the other languages: local and
deterministic, same output shape (counts, flagged items, positions as UTF-16
offsets into the checked text), and the `Input:` provenance line with
`input_sha256`. Finnish needs a local Voikko install (below); the spelling
tools return an error without it, and the B1 tool still reports the sections
that do not need morphology.

## Engine: Voikko, not hunspell

Finnish is agglutinative: fifteen cases, possessive suffixes, clitics, and
free compounding. hunspell's affix model covers this poorly, and no
maintained Finnish hunspell dictionary exists; the old Hunspell-fi, ispell-fi,
and myspell-fi lists were merged into Voikko years ago. The server runs
libvoikko's command-line tools (`voikkospell`, `voikkogc`, `voikkohyphenate`)
as separate processes, never importing or bundling them
([ADR 003](adr/003-voikko-external-process-for-finnish.md)). The voikko-fi
dictionary is GPL and is NOT bundled: the user installs libvoikko and the
dictionary.

Install: Arch Linux `libvoikko` plus the dictionary from the AUR package
`voikko-fi`, or unpack the dictionary under `~/.voikko` (the dictionary search
order is in ADR 003); Debian and Ubuntu `libvoikko-dev voikko-fi`; Fedora
`voikko-tools voikko-fi`; other systems, see
[https://voikko.puimula.org/](https://voikko.puimula.org/). Tested with
libvoikko 4.3.3 and the dictionary variant `fi-x-standard`.

Environment variables (never required for the other languages):

- `LANGUAGE_MCP_VOIKKO=off` disables Voikko; the tools say so.
- `LANGUAGE_MCP_VOIKKO_BIN_DIR` points the wrapper at a private binary
  directory (used by the tests, which replay recorded output from
  `tests/helpers/fake-voikko` and never need a real install).
- `LANGUAGE_MCP_VOIKKO_DICT_DIR` points the tools at a dictionary directory
  (passed as `-p`, like `voikkospell -p`).

What each tool does without Voikko:

- `check_finnish_text` and `validate_finnish_word` and
  `get_finnish_word_details` return `Finnish spell check unavailable: Voikko
  not found (...). Install libvoikko and the voikko-fi dictionary; see
  docs/finnish.md.`
- `check_finnish_b1_text` still reports sentence and paragraph statistics and
  the Wiio line notes the skip; every other section prints `skipped (Voikko
  not found)`.

Two measured defects of libvoikko 4.3.3 are worked around in `src/voikko.ts`:

1. `voikkospell` reading stdin from a pipe corrupts the word that straddles
   every 4096-byte boundary of the input (an example given in the wrapper:
   `Asiantuntevaa` → `AsiantuntevaAsiantuntevaa`) and prints the last block
   twice; reading from a regular file is clean. The wrapper writes the input
   to a private temporary file and never a pipe.
2. `voikkogc` checks only the first 200 sentences of a paragraph: nothing after
   them is checked, and the only sign is a "terminating punctuation missing"
   finding at the cut. A paragraph that holds a sentence of more than 250 words
   gets no findings at all, and a line of more than 99,999 characters is read
   as two paragraphs. The wrapper sends chunks of at most 100 sentence ends,
   150 words without a sentence end, or 50,000 characters. A problem that
   spans a cut inside such a long stretch (a word repeated on both sides of
   it) is not found.

The order of a word's readings is not stable either: two builds of the same
dictionary (voikko-fi 2.5) return the same readings for every word, but in a
different order for 39 of the 742 recorded test words. The wrapper sorts the
readings itself (name readings last, then the shorter base form, then
code-point order), and no check depends on Voikko's own numbering.

The wrapper also forces a UTF-8 locale (without one, all tools print `E: Error
while reading from stdin` and exit 0), sends a sentinel word (`ja`) after the
real words, requires the returned blocks to match the input words exactly, and
fails closed on any mismatch. The temporary folder (`language-mcp-voikko-*`,
readable by the user only) is removed after every call; a server that is
killed during a call can leave one behind in the system temp directory.

## `check_finnish_text`

Parameters: `text` or `path` (+ `start`/`end` code-point range,
`expected_sha256`), optional `context`, optional `protected_terms` (case-sensitive
names or titles; horizontal whitespace may vary; up to 100; words fully inside
an occurrence are not reported and the skipped count is shown; a protected term
that is one part of a hyphenated compound, such as `GloriaFood-vaihtoehto`, is not
reported either, while the other parts are still checked), optional `terms_path` (a
reviewed file with more terms, one per line; see the README), and `grammar`
(`auto` default, or `off`).

The spell check also covers a term with one of these case endings: genitive,
partitive, illative, inessive, elative, adessive, ablative, allative, essive, and
translative, with a linking `i` after a consonant (`Voltiqin`, `Voltiqilla`,
`Acmen`, `Acmeen`), an optional colon, and an optional `kin`, `kaan`/`kään`,
`ko`/`kö`, `han`/`hän`, or `pa`/`pä`. A letter-by-letter acronym is covered only
with the colon (`EU:n`, not `EUn`); one of four or more letters with a vowel may go
without (`IKEAn`). The list is closed: plural forms, illatives in `-hVn` or `-seen`,
the comitative, possessive suffixes, consonant gradation, and an enclitic without a
case ending are still reported. The limit: vowel harmony and the choice of ending are
not checked, so `Ruokagossä` and a typo that looks like an ending (`Acmena` for
`Acmea`) are not reported. A native speaker has not reviewed
this list.

- Unknown words (with suggestions, position, and count). Case endings after a
  colon (`EU:n`, `USA:ssa`, `5:een`; a closed list, any other word after a colon is
  checked), abbreviations with a dot (`esim.`),
  hyphenated compounds (`linja-auto`, `24-vuotias`), and apostrophes
  (`vaa'an`) are handled. A hyphenated compound whose parts are all known but
  that Voikko does not accept as written is listed separately as
  "hyphenated compounds to review".
- Rule findings (below): selected patterns that a word-by-word dictionary
  check cannot see because every word is valid on its own.
- Grammar findings (below): a small measured set of voikkogc error codes.
- Spelling stops after 20,000 words with `INCOMPLETE:`.
- A soft hyphen (U+00AD) inside a word and decomposed Unicode (NFD, common in
  text from macOS) do not split a word; positions stay offsets into the text
  as given.

Before the rule and grammar layers run, code, markup, links, headings,
quotations, and the protected terms are masked.

Real output for
`check_finnish_text` with
`"Tulen alunperin Helsingistä, ja olen 24 vuotias. Kisssa nukkuu klo 14:30."`
(path and hash values shortened):

```text
Finnish spell check (Voikko 4.3.3, dictionary fi-x-standard, external process, local)
9 words checked, 1 unknown words.
3 rule findings (selected patterns; review before changing text).
Grammar: Voikko grammar checker (external process; selected error codes), 0 findings.
Not checked: most agreement errors, missing words, word choice, and literal translations.
Unknown words (a typo, or a correct word the dictionary lacks; do not rewrite a correct word):
- Kisssa → Kiassa, Kissa, Kissaa, Kisassa, Kisussa (position 49)
Rule-based spelling findings:
- [fi-fixed-phrase] "alunperin" → "alun perin" (position 6, end 15; medium confidence)
- [fi-number-compound-hyphen] "24 vuotias" → "24-vuotias" (position 37, end 47; high confidence)
- [fi-clock-separator] "14:30" → "14.30" (position 67, end 72; medium confidence)
```

### Rule layer (`src/finnish-spelling.ts`)

Every word in these errors is a valid dictionary word, so Voikko cannot see
them. Same contract as the Dutch and French layers: closed, source-backed
patterns, a stable rule ID, an English explanation, UTF-16 start/end offsets,
a confidence, and the source URL. Code, markup, links, headings, quotations,
and `protected_terms` are masked first (shared with the other languages);
every rule has incorrect examples and accepted alternatives in
`tests/finnish-spelling.test.ts`.

| Rule ID | What it reports | Example | Confidence | Source (Kielitoimiston ohjepankki) |
|---|---|---|---|---|
| `fi-fixed-phrase` | Fixed expressions written as one word: `alunperin`, `kokoajan`, `ennenkuin` | `kokoajan` → `koko ajan` | medium | [yhdyssana-vai-ei-nurin-pain-vai-nurinpain](https://kielitoimistonohjepankki.fi/ohje/yhdyssana-vai-ei-nurin-pain-vai-nurinpain/) |
| `fi-percent-space` | Number glued to `%`: `10%` → `10 %` (with `%:n` → `%:n`) | `10%` | high | [prosenttimerkki](https://kielitoimistonohjepankki.fi/ohje/prosenttimerkki/) |
| `fi-unit-space` | Number glued to a unit or currency sign: `59€` → `59 €`, `30km` → `30 km`, `20°C` → `20 °C` | `59€` | medium | [lyhenteet-taivutuspaatteen-merkitseminen](https://kielitoimistonohjepankki.fi/ohje/lyhenteet-taivutuspaatteen-merkitseminen/) |
| `fi-decimal-comma` | Decimal point before a unit or `%`: `2.5 kg` → `2,5 kg` | `14.6 °C` | medium | [luvut-ja-numerot-desimaaliluvut](https://kielitoimistonohjepankki.fi/ohje/luvut-ja-numerot-desimaaliluvut/) |
| `fi-clock-separator` | Clock time after `klo`/`kello` with a colon: `klo 9:15` → `klo 9.15` | `klo 14:30` | medium | [ajanilmaukset-kellonajat-merkinta-ja-taivutus](https://kielitoimistonohjepankki.fi/ohje/ajanilmaukset-kellonajat-merkinta-ja-taivutus/) |
| `fi-calendar-capital` | Weekday, month, or holiday capitalized inside a sentence: `Maanantaina` → `maanantaina`, `Joulukuuta` → `joulukuuta` | `viime Tammikuussa` | high | [ajanilmaukset-lyhenteet-ajan-yksikot-ja-viikonpaivat](https://kielitoimistonohjepankki.fi/ohje/ajanilmaukset-lyhenteet-ajan-yksikot-ja-viikonpaivat/), [alkukirjain-kuukausien-nimet](https://kielitoimistonohjepankki.fi/ohje/alkukirjain-kuukausien-nimet/), [alkukirjain-juhla-ja-merkkipaivien-nimet](https://kielitoimistonohjepankki.fi/ohje/alkukirjain-juhla-ja-merkkipaivien-nimet/) |
| `fi-colon-ending` | An inflection ending after an all-caps acronym written with an apostrophe: `YK'ssa` → `YK:ssa`. An acronym that may be read as a word (4 or more letters with a vowel) gets both forms: `NATO'n` → `NATO:n / NATOn` | `EU'n` | medium | [lyhenteet-taivutuspaatteen-merkitseminen](https://kielitoimistonohjepankki.fi/ohje/lyhenteet-taivutuspaatteen-merkitseminen/) |
| `fi-abbreviation-period` | Inner abbreviations and unit signs with a period: `klo.` → `klo`, `km.` → `km` | `kpl.` | medium | [lyhenteet-pisteettomat](https://kielitoimistonohjepankki.fi/ohje/lyhenteet-pisteettomat/) |
| `fi-number-compound-hyphen` | Age and number compounds without a hyphen: `35 vuotias` → `35-vuotias`, `1990 luvulla` → `1990-luvulla`, and the reverse error (`100-vuotta` → `100 vuotta`) | `24 vuotias` | high | [yhdysmerkki-yhdyssanassa-jossa-lyhenne-numero-tms-tosi-tv-f1-kilpailu](https://kielitoimistonohjepankki.fi/ohje/yhdysmerkki-yhdyssanassa-jossa-lyhenne-numero-tms-tosi-tv-f1-kilpailu/), [ajanilmaukset-ika-ja-syntymapaivat-numeroin](https://kielitoimistonohjepankki.fi/ohje/ajanilmaukset-ika-ja-syntymapaivat-numeroin/), [prosenttimerkki](https://kielitoimistonohjepankki.fi/ohje/prosenttimerkki/) |
| `fi-comma-conjunction` | A clause starting with `että`, `jotta`, or `koska` without a comma | `... kyllä että ...` | low | [pilkku-ja-alistuskonjunktiolla-esim-etta-jos-alkava-lause](https://kielitoimistonohjepankki.fi/ohje/pilkku-ja-alistuskonjunktiolla-esim-etta-jos-alkava-lause/) |

| `fi-noun-string` | Two nouns side by side in the nominative, a keyword string: `Pizzeria verkkotilaus` needs a genitive (`Pizzerian verkkotilaus`) or one compound. Needs Voikko morphology, so it runs in `check_finnish_text` (`src/noun-string-fi.ts`, wired in `src/server.ts`), not in the pure rule layer | `Pizzeria verkkotilaus` | medium | [yhdyssana-vai-ei](https://kielitoimistonohjepankki.fi/ohje/yhdyssana-vai-ei/) and the native review (2026-12-06) |

Corpus hits (215 texts, 7 genres; every hit was read in context) for the rules above: zero in
easy-yle-selko, easy-selkosanomat, easy-infofinland, standard-yle, and
official; `fi-fixed-phrase` 1 (standard-wikipedia), `fi-percent-space` 1
(webcopy), `fi-unit-space` 4 (webcopy), `fi-clock-separator` 5 (webcopy),
`fi-comma-conjunction` 3 (2 standard-wikipedia, 1 webcopy). All 14 judged
correct in context. No corpus hits, so covered by unit tests only:
`fi-decimal-comma`, `fi-calendar-capital`, `fi-colon-ending`,
`fi-abbreviation-period`, `fi-number-compound-hyphen`.

#### Noun strings (`fi-noun-string`)

Match: two adjacent letter-only words with only a space or tab between them (no
punctuation, conjunction, or line break), where every Voikko reading of each word
is a common noun in the nominative singular (`CLASS=nimisana`, `SIJAMUOTO=nimento`,
`NUMBER=singular`). A word with no analysis (an unknown brand), a proper name
(`NAME_CLASSES`), a protected term, code, a quotation, and a digit never match; an
adjective before the noun (`Intialainen ravintola`) is no noun, so the finding
covers `ravintola verkkotilaus`. The suggestion `<genitive> <second word>` appears
only when Voikko verifies word 1 + `n` as the singular genitive of the same word
(`Pizzerian`, `Leipomon`); `Lihakaupan` (consonant gradation) and `Kebabin`
cannot be built that way, so those findings carry no suggestion. The reversed
order in `Noutotilaus ravintola` (`Ravintolan noutotilaukset`) is also left to the reader.

Measured exclusions (false-positive run, `npx tsx tests/eval/finnish-noun-string-corpus.ts`
over the 215-text corpus, 117,164 words): the plain two-noun match gave 160 hits and
nearly all were ordinary prose. They fell into these groups, each now excluded:
determiners and quantifiers that Voikko tags as nouns (`koko ravintola`, `moni asiakas`,
`sama laatu`, `kaikki`, `itse`, `läpi`); readings with a possessive suffix (`yrityksesi
rahoitus`, `hierojamme`); participles (`Kelan maksama eläke`, `yhteenlaskettu kesto`);
words ending in `-nen` (adjectives before a noun); a second word that is a title before a
capitalized name (`esikuntapäällikkö eversti Buschenhagen`); and the same word twice
(`kirja kirja`, left to the duplicate-word grammar finding). After these, 5 hits remain
(0.04 per 1,000 words): `kuntoutus yksilöfysioterapia`, `yksilö allasterapia`, and
`Huippu persoona` (keyword-string style, plausibly true), and `nimikkoeläin orava` (an
apposition) and `boheemi taiteilijaluonne` (an adjective Voikko tags as a noun), which are
false positives. Each exclusion above has a negative test in `tests/finnish-noun-string.test.ts`.

A glued number with a decimal point gets one finding, from the percent or
unit rule, with the comma in its suggestion (`2.5m` → `2,5 m`).

Documented exclusions (see the rule comments in `src/finnish-spelling.ts`):
skipped fixed expressions (a joined form is a real word or accepted by
dictionaries, or the page lists a variant); a closed unit list (left out on
purpose: `l`, `s`, `t`, `h`, `min`, and G/D/B-like codes in model numbers);
the `-inen` list (`kertainen`, `kerroksinen`, ...); `Vappu` only after a
greeting adjective (it is also a first name); weekday, month, and holiday
names only mid-sentence after a lowercase word, a digit, or a comma (a holiday
also after a greeting adjective that starts the sentence: `Hyvää Joulua`), and
never when the next word is capitalized too (a title: `Tammikuun Lumi`); a number
compound is not reported right after a form of `vuosi` (`Vuonna 2020 henkinen
hyvinvointi`, `vuoden 2010 luvun`); `fi-comma-conjunction` never reports a
sentence with fewer than four words, a short clause after a one-word main
clause, clauses with `sekä ... että`, `koska hyvänsä` / `koska tahansa`, or a
multi-part conjunction where the comma is optional (`sen sijaan että`,
`sen vuoksi että`, `siinä tapauksessa että`).

### Grammar lane (`src/grammar-fi.ts`)

Voikko's own grammar checker (`voikkogc`, same external-process rule as the
rest). The report lists at most 100 grammar findings and counts the rest. The
allowlist is the measured set; codes 2, 5, 6, 7, 9, 10, 12, and 17 are never
reported (code 6 gave proper names, code 17 gave titles and fragments):

| Code | Slug | Confidence | What it flags |
|---|---|---|---|
| 1 | `autocorrect-pair` | medium | A common mistake Voikko knows: e.g. `alunperin` → `alun perin` |
| 3 | `space-before-punctuation` | medium | A space before a punctuation mark |
| 4 | `extra-comma` | low | A superfluous comma; check the clause boundary |
| 8 | `duplicate-word` | high | The same word twice in a row |
| 11 | `foreign-quotation-mark` | medium | A quotation mark that is not the Finnish style |
| 13 | `negative-verb-mismatch` | high | The negative verb and the main verb are in different persons (`en olet`) |
| 14, 15 | `wrong-infinitive` | medium | A verb form probably wrong after this construction |
| 16 | `sentence-ends-with-conjunction` | low | A sentence ending with a conjunction |
| 18 | `extra-main-verb-or-missing-comma` | low | Two main verbs without a connecting word |

- Parameter `grammar`: `auto` (default) or `off`. The report always says
  whether grammar ran: `Grammar: off.`, `Grammar: Voikko grammar checker
  (external process; selected error codes), N findings.`, or `Grammar: not
  checked (...)`. Spelling and rule findings never depend on it.
- Code, markup, quotations, and `protected_terms` are masked before the
  checks; findings inside them are dropped. A grammar finding that overlaps a
  rule finding is dropped (the rule explains the span first), and findings
  inside protected spans are skipped. Findings carry rule IDs `fi-grammar-<slug>`,
  the confidence from the table, the Voikko message, and the code as the source.
- Long paragraphs are checked in chunks (see the engine section); a problem
  that spans a cut is not found.
- One finding per problem: a span explained by a rule finding is never also
  listed as an unknown word (the rule covers it), and grammar findings that
  overlap a rule finding are dropped.

## `validate_finnish_word`

Parameters: `word`. Output with one real example:

```text
"kisssa" is not in the dictionary. That is not proof of an error: names, compounds, and new words are often missing. Closest known words: kissa, kissaa, kisassa, kisussa, Kiassa. (Voikko 4.3.3, dictionary fi-x-standard)
```

Accepts case endings after a colon (`EU:n`), hyphenated compounds
(`linja-auto`), and apostrophes (`vaa'an`). A trailing dot is allowed
(`kissa.`), and an abbreviation needs its dot: `esim.` is correct, `esim` is
not. One word per call; a soft hyphen inside the word is ignored.

## `get_finnish_word_details`

Parameter: `word`. Reads Voikko's analyses (no network access): spell check,
hyphenation, every analysis's base form, word class, case, number, person,
mood, tense, participle, possessive suffix, comparison, and compound parts
(from the `WORDBASES` and `STRUCTURE` fields), plus Zipf frequency for the
form and the base form (from the bundled table).

Real output for `talossamme`:

```text
Finnish word details: "talossamme" (Voikko 4.3.3, dictionary fi-x-standard, external process)
Spelling: known word.
Hyphenation: ta-los-sam-me
Analyses (1):
1. talo, noun, case: inessive, singular, possessive suffix: our
Word frequency (Zipf, OpenSubtitles2018 top 50k): form 3.48, base form 5.11
```

An unknown word gets suggestions only.

## `check_finnish_b1_text`

Deterministic B1 proxies, not a validated B1 verdict. Finnish plain language
is `selkokieli` (easy Finnish); this tool does not certify selkokieli, it
flags only the sections below. All thresholds are tool parameters; the same
short-sample guard as the other languages applies (formulas suppressed below
50 words or 3 sentences).

Parameters: `text` or `path` (+ `start`/`end`, `expected_sha256`), optional
`context`, `max_sentence_words` (default 20), `warn_sentence_words` (default
15), `max_para_words` (default 150), `wiio_max` (default 10), `voice`
(`sinä` default; `sina` accepted as the ASCII spelling), `rare_word_zipf_max`
(default 3.25), `compound_parts_min` (default 3).

### Readability

- Wiio (1968): index = 2.7 + 0.3 * PS, where PS is the share of words with 4
  or more syllables per 100 words (school-year scale). Long words are counted
  on Voikko base forms, because a Finnish word form grows with every case
  ending: on surface forms the long-word share is 26 to 37% per genre; on
  base forms 18 to 27%. Korpela's reading: under 7 simple, 7 to 10 average,
  over 10 difficult. The default `wiio_max` is 10; bands are `easier than B1`
  below `wiio_max - 3`, `B1` up to `wiio_max`, `harder than B1` up to
  `wiio_max + 3`, `much harder than B1` above. Band label names the text, not
  the score.
- A word with several readings counts on its first one in the wrapper's fixed
  order. A proper name counts on its base form too: Voikko knows
  `Helsingissä` only as written, so the tool asks for capitalized words a
  second time (`Helsingissä` has four syllables, `Helsinki` three).
- Median Wiio per genre: easy-yle-selko 8.1, easy-selkosanomat 8.4,
  easy-infofinland 9.5, standard-yle 9.8, standard-wikipedia 10.4, official
  10.7, webcopy 10.4. At the default, B1 or easier: 97% (yle-selko), 70%
  (selkosanomat), 67% (infofinland) of easy texts; 67% (standard-yle), 24%
  (official), 27% (wikipedia) of standard texts. News text and easy Finnish
  overlap on this index; sentence length separates them better (see below).
- Example report lines for one official text (Wiio line, words/sentences,
  passive share):

```text
Readability:
- Wiio index: 14.2 (band: much harder than B1; B1 target up to 10; school-year scale; long words counted on base forms from Voikko)
- Words: 264, sentences: 19, avg 13.9 words/sentence

Passive voice (Voikko morphology; review flags, not verdicts):
- Sentences with a passive: 7 of 19 (37%)
```

### Sentence and paragraph length

Defaults: warn above 15 and flag above 20 words per sentence, and 150 words
per paragraph. Finnish sentences are short in words, because one word form
carries what other languages spread over several words. Median words per
sentence on the corpus: easy genres 5.85 (yle-selko) to 7.95 (infofinland),
standard 10.25 (yle) to 11.84 (wikipedia), official 10.72, webcopy 8.41. The
longest flagged sentences are listed with positions. A case ending after a
colon belongs to its word (`EU:ssa`, `YK:n`, `5:een` are one word each).

### Passive voice

Voikko morphology, three constructions:

- finite passive forms (`tehdään`, `tehtiin`; PERSON=4): high confidence;
- negated passive (`ei tehdä`): high confidence;
- passive perfect (`on tehty`, `oli päätetty`): medium confidence, and low
  when a nominative noun follows the participle (`on koulutettu hieroja` is
  usually an adjective, `on myönnetty oleskelulupa` a passive; the tool cannot
  tell them apart).

Not counted: participles used as adjectives without `olla` (`tehty työ`),
superlatives (`on Suomen suosituin puolue`), `niin sanottu`, the zero-person
construction (`täytyy`), and 3rd person plural. These are review flags, not
verdicts. Pooled sentence share per genre: easy-infofinland 10.9%,
easy-selkosanomat 15.3%, easy-yle-selko 8.0%, official 18.6%,
standard-wikipedia 22.6%, standard-yle 17.6%, webcopy 9.0%.

### Plain-language rules (`src/b1rules-fi-data.ts`)

133 rules: jargon 47, wordy 25, hidden-verb 21, filler 11, idiom 21,
reader-reference 8. The report marks each hit `[source]` or `[editorial]`: 47
rules cite a source page, 86 are editorial. 130 were written for this
project by a language model and checked against Voikko; 127 of them have not
been reviewed by a native speaker. Three (`fi-jargon-sopimusaika`,
`fi-jargon-juomaraha`, `fi-wordy-arvonlisavero`) were added from a native
review of website copy (2026-12-07; see "Native review"). Matching is on Voikko base forms (so
`suoritetaan tarkastus` matches `suorittaa tarkastus`); the pattern syntax
(`!`, `=`, `@case`, `loose`) is documented in the header of the data file. A
two-word rule such as `tehdä päätös` matches within four words in either
order, but not across a comma, a dash, a parenthesis, or `ja`/`tai`. Every
hit is a review hint.

Hits per 1,000 words on the corpus:

| genre | jargon | wordy | hidden-verb | filler | idiom | reader-ref |
|---|---|---|---|---|---|---|
| easy-infofinland | 0.33 | 0.26 | 0.98 | 0 | 0 | 0.65 |
| easy-selkosanomat | 0.22 | 0 | 0.87 | 0 | 0 | 1.52 |
| easy-yle-selko | 0 | 0 | 0.15 | 0 | 0 | 0.15 |
| official | 1.92 | 0.75 | 0.21 | 0 | 0 | 0.59 |
| standard-wikipedia | 1.58 | 0.16 | 0.16 | 0.11 | 0.05 | 0.19 |
| standard-yle | 2.21 | 0.51 | 0.43 | 0.17 | 0 | 0.51 |
| webcopy | 3.16 | 0.15 | 0.39 | 0.10 | 1.07 | 2.48 |

Known noise: `räätälöity` (idiom rule) fires on plain use (20 hits in
webcopy); the `asiakas` reader-reference rule fires when the customer is not
the reader; `=koskien` also matches the plural genitive of `koski` (rapids).
Three hidden-verb rules fire more often in easy Finnish than in standard
text (`tehdä päätös` 0.41 against 0.10 per 1,000 words, `tehdä hakemus`,
`tehdä ilmoitus`), because the noun there is the document or the official
act itself. They stay as prompts and carry a note that says so.

### Native review

Rules that a native Finnish reviewer confirmed or changed are listed here, with
the rule (ID or pattern), the date, and the outcome (confirmed, reworded,
narrowed, removed, added).

| Rule | Date | Outcome |
|---|---|---|
| `fi-noun-string` (two nominative nouns side by side) | 2026-12-06 | added: the review flagged keyword strings, and the tests use eight headings with their corrected forms |
| `fi-name-compound-hyphen` (a name left uninflected before a noun: `GloriaFood tietojen vienti`) | 2026-12-14 | added as a detector (`src/name-compound-fi.ts`): the reviewer could not understand a machine-translated title built on this pattern. Kotus writes a name and a noun with a hyphen (`GloriaFood-tietojen vienti`, `Fetch Menu -avain`) or inflects the name. A name is a protected term, a camel-case word, or a word Voikko reads only as a proper name; inflected camel-case names (`OmaVerossa`, `GloriaFoodin`) are skipped. Since v0.16.2 a protected term that is itself inflected (`Stripen asiakaslista`) is skipped too: callers list such forms, and a genitive before a noun is correct. The exceptions are a base form that Voikko knows as a name (`Amazon`) and a term in `-ia` (`Telia`), which are still reported. The cost: a protected base form that looks inflected and that Voikko does not know (`Nissan`, `Canon`, `Vista`) is no longer reported. This change was not reviewed by a native speaker. Corpus: 0 hits in easy, standard, and official texts after that fix (2 before: `OmaVerossa`, `OmaKelassa`), 2 in web copy (`Ruka majoitus`, a true hit, and `KartoitusKäymme`, a heading glued to a sentence by text extraction) |

| `fi-jargon-sopimusaika` (`sopimusaika` → `sitoutuminen`, `ei sitoutumista`) | 2026-12-07 | added (editorial): bureaucratic in marketing copy; the note says to keep the term in a contract |
| `fi-jargon-juomaraha` (`juomaraha` → `tippi`) | 2026-12-07 | added (editorial): both are correct, `tippi` is the everyday word; the note says so |
| `fi-wordy-arvonlisavero` (`arvonlisävero` → `alv`) | 2026-12-07 | added (editorial) and narrowed to a hint: the review called the full term correct but long. On the corpus it fires 2 times in official tax texts, 1 in web copy, 0 in easy or standard texts |
| `fi-wordy-passive-temporal` (`noudettaessa` → `kun noudat` / `noudon yhteydessä`) | 2026-12-07 | added as a detector (`src/b1wording-fi.ts`), not a data rule: Voikko gives only MOOD=E-infinitive, so the passive is told from the active (`ottaessa`) by rebuilding the active form from the base verb. `tarvittaessa` is exempt (the review itself used it). Corpus: 4 hits in official texts, 1 each in Wikipedia and YLE, 2 in web copy, 0 in easy texts |
| `fi-wordy-per` (`2 % per tilaus` → `2 % tilauksesta`, `tilausta kohden`) | 2026-12-07 | added as a detector, narrowed: only after an amount (number, `%`, `€`, `euroa`, `prosenttia`) and not before a Latin word. A first version without the amount cue also fired on `millimoolia per litra` in Wikipedia text. Known miss: `kulut per tilaus` without an amount |
| Stacked `-si` and redundant `sinun` (`sinun nimesi, sinun kuvasi … asiakkaasi … tilaussivustollasi`) | 2026-12-07 | added as a proxy (report section, not a rule ID): see "Possessive suffixes" below |

Not turned into rules (2026-12-07 review): term consistency across a site (`kuljetusalue`/`toimitusalue`,
`aikaikkuna`/`aikaväli`, `provisio`/`komissio`) is the caller's glossary, not a
language rule; translation stiffness and word order cannot be detected without
guessing; content choices (a payment method or marketplace unknown to Finnish
readers) are not language; `aloitusmaksu` is an ordinary word and
`vähimmäissopimusaika` too specific.

The 127 other plain-language rules and the ten spelling rules still wait for review.

### Review hints: passive -ttaessa, `per`, possessive suffixes

Added after a native review of website copy (2026-12-07). They live in
`src/b1wording-fi.ts` (pure, over Voikko analyses) and need Voikko.

- **Passive temporal** (`noudettaessa`, `käytettäessä`): reported under "Wordy
  phrases" as `fi-wordy-passive-temporal`, with `kun` + verb or `-n yhteydessä`
  as the alternative. Every Voikko analysis must be an E-infinitive and the
  surface must end in `-ttaessa`/`-ttäessä` and differ from the active form
  built from the base verb (`ottaessa`, `tuottaessa` are active). `tarvittaessa`
  is exempt.
- **`per`** (`2 % per tilaus`): reported under "Wordy phrases" as `fi-wordy-per`.
  Decision: `per` stays an unknown word in `check_finnish_text` (Voikko's
  dictionary does not accept it, and we do not add a spelling exception for a
  word we want to discourage), and the B1 tool gives the hint. The hint is
  surface-based, lowercase `per` only, after a number, `%`, `€`, `euro(a)`, or
  `prosentti(a)`, and not before `se`, `capita`, `cent`.
- **Possessive suffixes** (`Possessive suffixes (-si)` section, parameter
  `possessive_stack_min`, default 3): counts words that carry a second-person
  possessive suffix (POSSESSIVE=2s; every analysis must be that noun; a word
  that is also a verb, such as `nimesi`, counts only directly after `sinun`).
  It reports the number of words, the sentences with at least
  `possessive_stack_min` of them, and `sinun` + possessive pairs (`sinun nimesi`)
  as redundant-pronoun hints. Corpus (215 texts, 115,334 words): 15 sentences
  at 3 or more, all in texts that address the reader as `sinä` (infofinland
  4, official 8, webcopy 3; none in YLE, Selkosanomat, or Wikipedia) and 2 at
  4 or more. The proxy does not separate easy from standard text (AUC 0.51),
  so it is a hint about heavy address in web copy, not a readability score.

### Word frequency

Rare-word flags from the bundled Zipf table (OpenSubtitles2018, top 50,000
forms, FrequencyWords, CC BY-SA 4.0). The lowest value in the table is 3.05, so
the default 3 used by the other languages would flag nothing; the Finnish
default is 3.25, which flags about 3% of the known words in every genre
(median 2.0 to 3.6%). At 3.5 it is about 8%, at 4.0 about 20%. A word counts
as known when its form or the base form of any of its readings is in the
table; its value is the highest of them, so one reading with a rare base form
does not decide (`nuorille`: `nuora` or `nuori`). A word with none of them in
the table is never flagged.
Consequence: truly rare words and most compounds are not flagged at all; the
section lists mid-frequency words only. Spoken-language bias.

### Nominalizations

`-minen` forms and derived action nouns (`tarkastus`, `käyttö`, `valinta`),
found through Voikko's word structure. The suffix test does not check that
the base is a verb: property nouns from adjectives (`mahdollisuus`,
`kokonaisuus`, `rakkaus`) count too, as `-heid` and `-ité` do in the Dutch
and French tools. Known limits: `puhelu`-type nouns count although they are
everyday words; `hakemus` and `päätös` are missed (Voikko gives no verb
base); nominalizations inside compounds are not counted. Above 9 per 100
words the report says "high" (the 90th percentile over all texts is 9.05).

### Long compounds

Three or more parts by default (`compound_parts_min`), from Voikko's word
structure. A word with several readings counts only when every reading has
that many parts: Voikko also reads `verkkosivuilta` as `verkko` + `sivu` +
`ilta` and `keskustelemaan` as `keskus` + `tele` + `maan`. On the corpus that
drops 204 of 2,667 candidates. 90th percentile: 3.91 per 100 words (all
texts).

### Reader address

Third-person references to the reader (`asiakas`, `käyttäjä`, `hakija`,
`tilaaja`, `ostaja`, `vuokralainen`, `osallistuja`, `matkustaja`), following
the "address the reader directly" advice, are counted; the report says to
address the reader as the expected form (`sinä` by default).

### Address form

`sinä` against `te` (pronouns, possessive suffixes, 2nd person verb forms, and
imperatives; an imperative counts only when every Voikko analysis of the word
is an imperative — `tee`, `anna`, `varaa`, `tilaa` also have noun or name
readings and are skipped). Default `sinä`. `te` is the plural or the formal
"you"; the tool cannot tell which.

Not counted, because Voikko gives these forms a second-person reading they
do not have in context: the verb after a negation (`ei ole`, `ei tarvitse`;
`älä ole` still counts), a possessive reading that is only one of several
analyses (`tilanne`, `kuusi`), `sinä` as a form of `se` before a word in the
essive (`sinä päivänä`), a hyphenated first part (`TE-keskus`), and the noun
`kulut`. On the corpus the 25 most frequent forms that count (`voit`, `olet`,
`saat`, `sinulla`, ...) are all real address forms. Homographs outside that
list can still be wrong: a plural noun that is also a verb form (`maksat`)
counts as `sinä`.

### Measured separation

AUC = the chance that a random standard text scores higher than a random easy
text (0.5 = no separation). From `tests/eval/b1-fi-corpus.ts` (full output in
`tests/eval/baseline-fi-v1.json` holds the numbers; 215 texts, 115,334 words):

| metric | AUC |
|---|---|
| words per sentence | 0.941 |
| sentences over 15 words | 0.927 |
| sentences over 20 words | 0.855 |
| sentences with a passive | 0.795 |
| Wiio index | 0.767 |
| jargon rule hits | 0.755 |
| long compounds per 100 words | 0.626 |
| wordy | 0.603 |
| rare-word share (Zipf < 3.25) | 0.600 |
| nominalizations per 100 words | 0.577 |
| filler | 0.529 |
| idiom | 0.512 |
| reader-reference | 0.500 |
| hidden-verb | 0.479 |

Honest reading: sentence length separates easy from standard Finnish well;
Wiio and the passive share moderately; nominalization density, compound
density, and most rule categories barely. They are review prompts for a
writer, not difficulty measures. Re-run with
`npx tsx tests/eval/b1-fi-corpus.ts <dir>` (the corpus is not bundled;
point it at a folder of texts).

### Syllable counter

Counts syllables by the Kielitoimisto syllabification rules (the counter is
NOT tuned to
`voikkohyphenate`, which gives typographic hyphenation points and does not
split `hen-ki-lö-ä` between the last two vowels). Measured against a
compound-aware reference built from Voikko's word structure (36,846 unique
words): the share of words with 4 or more syllables differs from the reference
by 0.06 to 0.18 percentage points per genre. Remaining differences are
compound joints (`sähkötyöt`, `yhteistyö`: the rule counts 4, the reference
3). Re-measure with `npx tsx tests/eval/syllables-fi-voikko.ts` before
changing the rules.

## Not covered

- No general grammar checking beyond Voikko's own checks (code 1, 3, 4, 8, 11,
  13, 14, 15, 16, 18).
- Compounds written as two words (`asiakas palvelu`) are not reported: Voikko
  accepts nearly any compound, so a dictionary cannot tell which split is an
  error.
- No colloquial or dialect vocabulary beyond the dictionary.
- No selkokieli certification (see above).
- No translation check for Finnish.
- Rare-word limits: mid-frequency words only; see the word-frequency section.
- Of the 133 plain-language rules, 127 have not been reviewed by a native speaker; the three native-review additions are editorial.
- A case ending after a colon joins its word only after a capital letter or a
  digit and with at most four letters (`EU:ssa`, `5:een`); after a letter and
  digit code it still counts as its own word (`A4:n` is two words).
- Names and Swedish words on bilingual pages come back as unknown words:
  pass them in `protected_terms`.

## Licenses and sources

- Voikko (libvoikko) and voikko-fi: GPL, external, not bundled. Nothing from
  Voikko is imported, vendored, or downloaded; see ADR 003. libvoikko's core
  is tri-licensed and distributions tag it GPL-2.0-or-later.
- Rules: Kielitoimiston ohjepankki (Kotus), one page per rule; rules are
  restated in our own words with a link, no text is copied.
- Frequency: `assets/frequency/fi-zipf.tsv`, top 50,000 forms from
  OpenSubtitles2018 via FrequencyWords, CC BY-SA 4.0 (see
  `assets/frequency/README.md`).
- The evaluation corpus (215 texts, 7 genres) is not redistributed and is not
  bundled; `tests/eval/` scripts take the folder as an argument.
