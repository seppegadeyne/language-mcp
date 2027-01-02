# AGENTS.md

Guidelines for AI agents (Hermes, etc.) working in this repository.

## Core architecture (do not change without a reason)

- **Spell-check engine: C hunspell binary, NOT pure JavaScript (nspell).**
  We invoke the `hunspell` C binary through the `-a`/ispell pipe
  (`src/hunspell.ts`) for Dutch, US English, and French checks. Finnish does not
  use hunspell: it runs the externally installed Voikko binaries
  (`voikkospell`, `voikkogc`, `voikkohyphenate`) as a separate process
  (`src/voikko.ts`, ADR 003). This is a deliberate decision; see
  [ADR 001](docs/adr/001-hunspell-binary-over-nspell.md) and
  [ADR 003](docs/adr/003-voikko-external-process-for-finnish.md). Never bundle the
  Voikko dictionary (GPL).
  The key reason: for English, the `-a` pipe checks each part of words separated
  by hyphens or em dashes ("data-driven", "real-time"). nspell has no equivalent,
  so we would have to implement that splitting ourselves, risking false positives.
  This does not hold for Dutch: `assets/nl.aff` sets `BREAK 0`, so a hyphenated
  Dutch word is checked as one unit. `src/dutch-accept.ts` re-judges the Dutch
  words hunspell rejects, with the text around them (abbreviation dot, digits,
  hyphens, file names, sentence capitals); keep such rules there, not in the
  shared tokenizer.
  The detector for British forms (`src/britticisms.ts`) is independent of
  either engine and must remain unchanged when switching engines.
  Do not switch to nspell unless a specific target cannot run C hunspell,
  and only after an A/B parity test (correctness and suggestions, including
  the top eight), not on assumptions.

- US English extra words live in `src/english-words.ts` (used by
  `check_us_english_text` and `validate_us_english_word`). Add only a general web
  or software word that the bundled dictionary rejects and that reports show is
  correct: no client names, project terms, file names, or code words. A
  capitalized `Centre` beside another capitalized word is a name, not a British form.

- **Every check runs in a child process** (`src/isolate.ts`, ADR 004): `tool()` sends each
  call to a pool, and the server itself never runs a check. Never call a handler, a
  rule layer, or an external tool from the server side. Start external tools in the same
  process group (no `detached`) and through `capture` in `src/hunspell.ts`, so that the
  limits for time, memory, and output cover them.
- **Text is hostile input.** Time stays linear in its length: no pattern that can retry
  from every position of a run, no loop over all findings inside a loop over all
  findings. Anchor a run with a lookbehind, bound a repeat, or sort and search.
  `tests/bounded-shapes.test.ts` times every exported analysis function and fails on a new
  one that is not listed in `tests/helpers/slow-shapes.ts`.
- Text of a document, glossary, file name, or website enters a report line only through
  `shown()` (one line, no control characters, bounded), and NFC only through `nfc()`.
  Never spread a list that grows with the text into a call (`Math.max(...list)`).

## Tool naming (since v0.3.0)

- `check_<language>_text` → check the spelling of a complete text (`dutch`, `us_english`, or `french`).
- `validate_<language>_word` → check a single word: yes/no plus suggestions.
- `get_dutch_word_details` → detailed lemma data from woordenlijst.org (network access).
- `get_french_word_details` → lemma data from the bundled LeXiK lexicon
  (`assets/lexicon/`, CC BY-SA 4.0, rebuild with `scripts/build-fr-lexicon.py`);
  fr.wiktionary.org only when the lexicon has no entry.
- `get_finnish_word_details` → morphology, hyphenation, and Zipf frequency from
  the external Voikko install; no network.
- Naming convention: verb + language + object. Do not omit the verb prefix
  (for example, `dutch_word_details` is obsolete and has been renamed).
- Use consistent language identifiers: `dutch`, `us_english`, `french`, and `finnish`.

## B1 simplicity layer (since v0.4.0)

- `check_dutch_b1_text` reports deterministic B1 proxies (readability
  Flesch-Douma/ARI, sentence and paragraph length, passive voice, officialese
  jargon, filler, idioms, nominalization density, je/u voice consistency),
  NOT a validated B1 verdict. Keep that positioning in descriptions.
- Passive detection runs a separate `hunspell -m` batch (`src/passive.ts`):
  the `-a` ispell pipe returns no morphology. A weak participle (-d/-t) counts
  only when its -e form has `ts:VBpe` (inseparable verbs: `ts:VBh1`) with the
  word as stem, so nouns (`onderhoud`, `gewicht`) drop out; inflected forms are
  attributive. Strong participles (-n) come from the closed list in
  `src/dutch-participles.ts`; separable prefixes are derived. Per auxiliary it
  looks back one word (two across a modal), else forward to the end of the
  clause (3 words for `zijn`), and skips possessive `zijn`, participles before
  a noun, and fixed adjectives. Keep `gesloten` reported. Extend the closed
  lists with a test for both directions.
- The default report is compact (since v0.19.0): figures, the longest
  sentences over the limit, findings, at most eight rare words, address form.
  Agents read it often: add a line only when they act on it, and put other
  data under `detail: "full"`. Leave out empty sections. Every `@n` points at
  the quoted text, so quote slices of the input (a `"` inside becomes `'`). No synonym hints: they were
  often wrong. `tests/eval/b1-amsterdam.ts` and `tests/eval/usage-corpus.ts`
  parse the headings; change them together.
- Formal words live in `src/formal-words-nl.ts`. An entry needs a public source and an
  alternative that fits when it is pasted in; add its three examples to
  `tests/formal-words-nl.test.ts` (formal, plain, ordinary use). Never pick a word
  because it scores on the Amsterdam corpus.
- Thresholds (sentence/paragraph length, Flesch-Douma minimum, voice) are
  tool parameters because sector conventions differ; do not hard-code new
  limits inside the modules.

## US English B1 layer (since v0.5.0)

- `check_us_english_b1_text` mirrors the Dutch tool: Flesch Reading Ease,
  Flesch-Kincaid grade, ARI, sentence/paragraph length (defaults 20/25
  words: plainlanguage.gov and GOV.UK), passive voice, jargon, wordy
  phrases, hidden verbs, filler, idioms, nominalization density, and "you"
  address. Same positioning: proxies, not a validated B1 verdict.
- Shared prose pipeline: `analyzeProse(text, 'en' | 'nl')` and
  `computeReadability(..., lang)` take a language; defaults stay Dutch.
  Per-language abbreviation lists live in `src/prose.ts`.
- `src/syllables-en.ts` is calibrated against the CMU Pronouncing
  Dictionary (~94% exact on the 10,000 most common words). Re-measure
  against cmudict before changing its rules; anchored cases are in
  `tests/b1-en.test.ts`.
- English passive detection (`src/passive-en.ts`): en_US `-m` output has
  no ts: tags; regular -ed forms carry `fl:D`, irregular participles are
  bare lemmas, so they come from a closed list. `hunspellMorph` skips
  hyphenated words because the en_US dictionary splits them into one
  block per part.
- British spellings belong in `src/britticisms.ts`, not in the English
  B1 rules (no double reporting).
- Token and rule positions are offsets into the original text; never look
  them up with `text.indexOf(word)` (it matches inside other words).

## Shared B1 conventions (all languages)

- Prose word counts include one-letter words (`u`, `a`, `I`, `à`, `y`); only
  the spelling tokenizer (`src/tokenize.ts`) skips them. A dotted abbreviation
  (`o.a.`, `e.g.`) is one word. `hunspellMorph` accepts letter-only words:
  hunspell prints no block for a symbol, which fails the whole batch.
- Band labels name the text, not the score: `easier than B1`, `B1`,
  `harder than B1`, `much harder than B1`. The minimum parameters
  (`flesch_douma_min`, `flesch_min`, `kandel_moles_min`) move the band edge,
  not only the label.
- Run `npx tsx tests/eval/b1-amsterdam.ts` before and after a change to the
  Dutch B1 layer and report the separation numbers (`docs/b1-eval.md`).

## Dutch contextual spelling layer (since v0.6.0)

- `src/dutch-spelling.ts` adds selected compound, hyphen, and calendar rules
  to `check_dutch_text`; C Hunspell remains the word-check engine.
- The reviewed lists live in `src/dutch-compounds.ts`. Every form a rule suggests
  must pass the word check: it is derived from the lists (`isSuggestedForm`), so
  never add a second hand-made list.
- Use closed, source-backed patterns, not arbitrary dictionary-based joins.
  Add both incorrect examples and accepted alternatives as regression tests.
  Exclude ambiguous finite verbs (`offerte aanvraag`, `menu uitdraai`) and
  double objects (`klanten service`), not only infinitives. Test typography,
  quotation variants, malformed markup, and Unicode-aware word boundaries.
- Every finding needs a stable rule ID, an original English explanation,
  original UTF-16 start/end offsets, confidence, and precise source metadata.
- `protected_terms` has one contract in the four spelling tools
  (`spellTokens` in `src/server.ts`, forms in `src/protected-forms.ts`): words
  fully inside an occurrence are not reported, and the count of skipped words is.
  An occurrence includes the forms of the name in the tool's language: French
  elision (`d'Acme`), Dutch and English possessives (`Acme's`; Dutch `Voltiqs`),
  hyphenated compounds with a dictionary word or digit code (Dutch and English),
  and a closed list of Finnish case endings. Rule layers do not use these forms.
  It is not a general whitelist: add a form only with a must-still-report test.
- `terms_path` (`src/terms.ts`) is a reviewed word list from a file: `withInput` adds its
  terms to `protected_terms`, so never give it a second meaning or a second reader
  (`resolveInput` only). A bad file fails closed, and an error never shows its content.
  The server never writes the file. Never add a word to a project's list to silence a
  report: propose it to a person.
- `scanTerms` finds all terms in one walk. `tests/terms.test.ts` compares it with the
  old loop per term (`tests/helpers/term-loops.ts`). In the rule layers an earlier term
  hides its text from a later one: the order of the list counts.
- An unknown word is never called wrong (`UNKNOWN_WORDS_HEADING`, `notInDictionary`
  in `src/server.ts`; same wording in every language). Each spelling report has one
  `Not checked:` line. When a rule covers a class on it, shorten the line and move
  the example in `tests/report-wording.test.ts` to a positive test.
- `check_dutch_text` sorts unknown words (`src/dutch-triage.ts`): likely errors,
  then names, compounds, English, and other. Sort, never drop in silence: a
  report lists at most 300 unknown words (`keepUnknown` in `src/server.ts`), likely
  errors first, and counts the rest (`tests/dutch-triage.test.ts` compares the sets);
  a word past a limit of the sorter goes to `other`. The Dutch headings live in that module.
- `src/closed-grammar.ts` holds the closed grammar patterns (Dutch and US English). A
  new pattern needs at least 20 correct sentences that come close, in
  `tests/closed-grammar.test.ts`; drop it when an ordinary one still fires.
- Calendar homographs require explicit time cues. Preserve marked titles,
  quoted text, and caller-supplied case-sensitive `protected_terms`. Do not
  claim universal proper-name recognition or general grammar checking.
- Mask protected spans with length-preserving barriers, not whitespace that
  lets a match bridge hidden code or markup. Keep B1 behavior independent.
- Sources, reuse terms, exceptions, and limits: `docs/dutch-spelling.md`.

## File input and provenance (since v0.9.0)

- `src/source.ts` resolves `text` or `path` (+ `start`/`end` code-point range,
  `expected_sha256`) for the six check tools; `withInput` in `src/server.ts`
  adds the `Input:` provenance line after each report header.
- Hash the exact UTF-8 bytes and never normalize (BOM, newlines): callers
  compare `input_sha256` with `sha256sum` and with coverage manifests.
- Ranges are Unicode code points; finding positions stay UTF-16 offsets into
  the checked text. Do not mix the two units.
- `LANGUAGE_MCP_ROOTS` optionally restricts readable folders. Keep the file
  limit, binary and UTF-8 refusals; add a test for every new input rule. The roots
  are checked again on the open file handle, because a link can change in between.
  Show a path only through `shownPath`. `scanTerms` stops at a fixed amount of work.
- Register every tool with `tool()` in `src/server.ts`, never with `server.tool` or
  `server.registerTool`: the SDK drops unknown parameters without a word, and `tool()`
  adds the `Ignored parameters:` line (names only, cleaned and capped, never values).
  It must not mutate the handler's result, because some handlers return a constant.
- Every tool has annotations: `READ_ONLY` by default, `READ_ONLY_NETWORK` only for a
  tool that can use the network. Every check tool closes its description with
  `SPELL_LIMITS` or `FILE_LIMITS`; `tests/input-contract.test.ts` checks all of this.

## French layer (since v0.10.0)

- `check_french_text`, `check_french_b1_text`, `validate_french_word`; details,
  limits, and licenses in `docs/french.md`.
- Dictionary: Dicollecte/Grammalecte v7.7 "toutes variantes" (MPL 2.0), bundled as
  `assets/fr.dic`/`fr.aff` with `assets/fr-SOURCE.txt` provenance. A missing
  dictionary gives a clear `French dictionary not found` error from the spelling
  tools, and the B1 tool skips only its passive section.
- Readability is Kandel & Moles (1958), not Flesch-Douma or Flesch. Syllables
  come from `src/syllables-fr.ts` (heuristic; mute final e not counted),
  measured against Lexique 3.83 with `tests/eval/syllables-fr-lexique.ts`
  (Lexique is CC BY-SA and not bundled). Re-measure before changing its rules
  and keep the accuracy statement in `docs/french.md` honest.
- The fr morphology (`-m`) has no single participle tag; `src/passive-fr.ts`
  combines `st:` stems with a closed list. Precision first: skip être-compound
  participles and reflexives rather than guess.
- The default address form is `vous` (website copy). The tu/vous detector
  (`src/voice-fr.ts`) matches pronouns and possessives only.
- Since v0.12.0 French has the same layers as Dutch and English:
  `src/french-spelling.ts` (elision, hyphenated locutions, calendar capitals,
  ordinals, `etc.`, punctuation spacing with `punctuation_spacing`
  france/quebec/off) reuses `protectText` and the finding shape from
  `src/dutch-spelling.ts`; `src/b1rules-fr.ts` holds jargon, wordy phrases,
  hidden verbs, filler, idioms, nominalization density, and reader references;
  `assets/frequency/fr-zipf.tsv` feeds the shared `rareWordLines` in `src/server.ts`;
  `assets/synonyms/fr-synonyms.tsv` (LGPL, Dicollecte thesaurus) gives loose hints.
- Optional grammar: `src/grammar-fr.ts` runs a user-installed Grammalecte (GPL-3.0)
  as a separate process only (ADR 002). Never import, vendor, or download it, and keep
  every test independent of a real install (fake CLI with recorded JSON, run by Node
  through `LANGUAGE_MCP_GRAMMALECTE_PYTHON`). Its explanations are Grammalecte's French
  messages: an intentional exception to the US English message policy (upstream data).
- `punctuation_spacing` defaults to `auto` (follow the text's own convention): Belgian
  copy is split between spaced and glued signs. Elision rules report an h-word only
  when it is on the mute-h list; the aspirated-h list follows the OQLF list.
- A lookbehind with an open run of spaces (`(?<=[.!?]\s*)word`) is quadratic on Node 22: put
  a lookahead for the next word in front of it (`(?=word)(?<=...)word`). The shape guard
  (`tests/bounded-shapes.test.ts`) shows this on every Node version.
- French regexes need Unicode word edges: JavaScript `\b` is ASCII-only and
  never matches next to `é`. Use the `w()` helper in `src/b1rules-fr.ts` or
  `WORD_EDGE` lookarounds. Every new French rule gets incorrect examples and
  accepted alternatives in `tests/french-spelling.test.ts` or
  `tests/b1-fr-rules.test.ts`; run it over real French prose for false positives.

## Finnish layer (since v0.14.0)

- `check_finnish_text`, `check_finnish_b1_text`, `validate_finnish_word`,
  `get_finnish_word_details`; details, limits, and licenses in `docs/finnish.md`.
- Engine: libvoikko (`voikkospell`, `voikkogc`, `voikkohyphenate`) as an external
  process (`src/voikko.ts`, ADR 003). Never bundle or import the GPL dictionary.
  The wrapper writes stdin from a temp file (pipe input corrupts at 4096-byte
  boundaries), sends chunks of at most 100 sentence ends, 150 words, or 50,000
  characters to `voikkogc`, sends a sentinel word, forces a UTF-8 locale, and
  fails closed on any mismatch. Recordings are only added by running
  `npm run test:record`; tests replay `tests/helpers/fake-voikko` and never need
  a real Voikko (`npm test` forces record mode off). Measure Voikko behavior
  with the system library only: check `LD_LIBRARY_PATH` before a probe.
- `src/finnish-spelling.ts` (rule layer, closed patterns, Kotus sources) and
  `src/grammar-fi.ts` (a measured allowlist of voikkogc codes; spelling is never
  double-reported by the grammar lane).
- Wiio index counts long words (>=4 syllables) on Voikko base forms (`src/readability.ts`);
  `src/syllables-fi.ts` follows the Kielitoimisto rules, not `voikkohyphenate`.
  Re-measure with `tests/eval/syllables-fi-voikko.ts` before changing its rules.
- Positions from every Finnish detector are offsets into the original text
  (sentence start + word start); never look them up with `text.indexOf(word)`.
- Voikko returns every reading of a word. A detector that accepts a reading from
  any analysis flags ordinary words (`tilanne` = `tila` + your, `ole` after `ei`
  = imperative, `tehtävä` = participle of `tehdä`): require every analysis to
  agree, or a context cue, and test with real sentences from the corpus.
  The order of the readings differs per dictionary build: the wrapper sorts them
  (`compareAnalyses`), so never rely on Voikko's own numbering, and compare a
  second machine with `npx tsx tests/eval/voikko-live.ts`.
- The loose rule matcher works in a window of four words and never crosses a
  comma, dash, parenthesis, or coordinating conjunction. Keep it linear in the
  sentence length; the speed tests use one very long sentence.
- Both tokenizers keep a word whole across a soft hyphen (U+00AD) and combining
  marks (NFD text); `clean` is NFC without soft hyphens, positions stay original.
- The rule data file `src/b1rules-fi-data.ts` was written by a language specialist
  model: do not reword rules without a Finnish reviewer; fix matching in
  `src/b1rules-fi.ts` instead. Run `npx tsx tests/eval/b1-fi-corpus.ts` before
  and after a change to the Finnish B1 layer and report the AUCs.
- Feedback from a native Finnish reviewer is that review. Apply it where it
  belongs (rule text or alternative in the data file, a pattern in
  `src/finnish-spelling.ts`, a detector), add the reviewer's sentence as a test
  (the flagged example and the accepted alternative), and record the rule and the
  outcome under "Native review" in `docs/finnish.md`. Keep every "not reviewed by
  a native speaker" statement (docs, README) true by counting what was reviewed.
  Never name the reviewer, and keep the reviewer's own texts out of the repository.
- The rare-word default differs per language (`RARE_ZIPF_DEFAULT_FI`, 3.25);
  the table's lowest value is 3.05.

## Translation check (since v0.13.0)

- `check_french_translation` (`src/translation.ts`: pure, no I/O) compares a French
  translation with its Dutch source: glossary terms, avoid forms, numbers, and sentence
  counts per block. Details, limits, and measured results: `docs/translation.md`.
- Positioning: review prompts, not verdicts, and no judgment on idiom. Do not add
  rules that guess whether French "sounds translated"; that is a reviewer's job
  (`templates/translation-workflow.md`).
- The glossary is caller data (TSV: source, target, avoid, note). Fix a false prompt
  in the glossary first (a target variant, or `!` for an exact form); change the
  matching only for a whole class of cases, with a test for both directions.
- Edges differ per language: Dutch source terms use `WORD_EDGE`; French forms use
  letters, digits, and the hyphen as word characters, so an apostrophe is a boundary
  (`l'acrotère`) and `terrasse` does not match inside `toit-terrasse`.
- A block-count mismatch fails closed (`INCOMPLETE:`, `isError`), like the spelling
  word cap. Keep the three inputs on `resolveInput` (roots, size, UTF-8 rules).
- `templates/` holds a starter glossary and a workflow for other installs; a test
  parses the starter glossary, so keep it valid.

## Development practices

- TypeScript, Node 22+ (run the suite on the lowest version too: older V8 is slower on some patterns). Tests: `npx tsx --test tests/*.test.ts` (node:test + assert).
- Build: `npx tsc -p tsconfig.json` → `dist/cli.js`.
- Read CONSTRAINTS.md before writing code. Never weaken it to make a change pass; tightening is fine.
- Always run the build, tests, and a manual MCP smoke test (for example,
  `hermes mcp test language`) before reporting a change as complete.
- Run `npx tsx tests/eval/usage-corpus.ts` before and after a change to a spelling,
  rule, or B1 layer and report both numbers (`docs/usage-eval.md`). The corpus is
  private client text outside the repository: publish totals only, never a sentence,
  name, or file name from it.
- A change lands on `master` as one commit `type(scope): summary (vX.Y.Z)`:
  bump the version in `package.json`, `package-lock.json` (two places), and the
  server identity in `src/server.ts`, and update the test count in
  `CONSTRAINTS.md`. Documentation-only commits need no version. More than one
  agent pushes to this repository: pull with rebase before you start and before
  you push, and never force-push.

## Public repository language policy

- Write all first-party documentation, comments, test descriptions, tool
  descriptions, and user-facing messages in **US English**.
- Check new or changed prose with language-mcp's `check_us_english_text` tool
  before reporting completion. Review every flag; fix actual errors and
  explain intentional exceptions rather than blindly accepting suggestions.
- Preserve identifiers, API contracts, dictionary contents, upstream license
  and attribution files, Dutch test fixtures, and British detector inputs.
  Dutch words and upstream response values are language data, not prose to translate.
- The server currently supports Dutch, US English, French, and Finnish. Describe
  additional languages as extensions that require dictionaries, rules, and
  tools, not as languages already supported.

## Dependencies and runtime

- The `hunspell` executable and dictionaries (Dutch, US English, and French) must be
  available. Dictionaries are bundled in `assets/`, with system dictionaries
  as fallbacks. This is an intentional runtime dependency (see ADR 001).
- Voikko (libvoikko plus the voikko-fi dictionary) is an optional runtime
  dependency for Finnish tools only (see ADR 003); it is never bundled.
