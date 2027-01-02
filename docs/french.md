# French checks

`check_french_text`, `check_french_b1_text`, and `validate_french_word` add French
to the server (since v0.10.0; rule layers, plain-language lists, and word frequency
since v0.12.0). They follow the same conventions as the Dutch and
US English tools: local and deterministic (exceptions: the optional Grammalecte lane
depends on a local install, and `get_french_word_details` asks fr.wiktionary.org for a
word outside the bundled lexicon), same output shape
(counts, flagged items, positions as UTF-16 offsets into the checked text), and
the `Input:` provenance line with `input_sha256`.

## Dictionary

- Source: Dicollecte / Grammalecte French dictionaries v7.7 (Olivier R.),
  variant "toutes variantes", from the official release archive
  `https://grammalecte.net/download/fr/dic/hunspell-french-dictionaries-v7.7.zip`,
  downloaded 2026-11-10. License: MPL 2.0.
- "Toutes variantes" accepts both the traditional spellings and the 1990 reform
  spellings. A project that fixes one system can swap `assets/fr.dic` and
  `assets/fr.aff` for the "classique" or "reforme1990" files from the same archive.
- Hashes, the cross-check against the LibreOffice copy, and the license files:
  `assets/fr-SOURCE.txt`, `assets/fr-README.txt`, `assets/fr-LICENSE-MPL-2.0.txt`.
- The dictionary is resolved like the others: bundled `assets/fr` first, then system
  `fr_FR` paths. Without any French dictionary, `check_french_text` and
  `validate_french_word` return an error that starts with `French dictionary not found`;
  `check_french_b1_text` skips only its passive-voice section and says so.

## `check_french_text`

Parameters: `text` or `path` (+ `start`, `end`, `expected_sha256`), optional
`context`, optional `protected_terms` (case-sensitive names; horizontal whitespace
may vary; every word inside a match is skipped and the skipped count is reported; the
Dutch and US English spelling tools follow the same contract). A term is also
covered after an elided word with a straight or typographic apostrophe (`c d j l m
n s t qu jusqu lorsqu puisqu quoiqu`: `d'Voltiq`, `l’Voltiq`); `d'Voltqi` is still
reported. The check does not look at the first letter of the name, so a wrong elision
before a consonant (`d'Bax`) is not reported. `terms_path` adds the terms of a reviewed
file, one per line (see the README).

- Words are checked with hunspell `-a`. Agreement, conjugation, and the choice between
  two valid words (a/à, ou/où, et/est) are checked only by the optional Grammalecte lane
  (below); the report's `Grammar:` line says whether it ran.
- Elisions are accepted with a straight or a typographic apostrophe (`l'ancrage`,
  `d’un`, `qu'il`, `aujourd’hui`, `jusqu'à`, `lorsqu'on`, `puisqu’il`). The dictionary
  decides whether an elision is valid, so an invalid one is still flagged. An elided
  acronym or code (`l'ADN`, `d'IA`, `l'EN795`) is not a word and is skipped.
- Hyphenated words are checked per part (`garde-corps`, `peut-être`, `avez-vous`).
  Non-breaking spaces (U+00A0, U+202F) before `; : ? !` are not part of any word, so
  they cause no flags and shift no positions.
- All-caps tokens of up to five letters (acronyms such as QZX, EN) are skipped, like in
  the other languages. Brand names that are not acronyms (Skylotec) are reported:
  pass them in `protected_terms`.
- The suffix of a digit ordinal (`1er`, `2es`, `3e`, also `2ème`) is not a word for the
  dictionary; the ordinal rule below checks the ending instead. Other letters glued to
  a digit are still checked.
- Spelling stops after 20,000 words with `INCOMPLETE:` and an error result.
- Texts with more than 25 unique words: `hunspell -L` (no suggestions, same tokenizer)
  first finds the rejected words, and `-a` computes suggestions only for those, in four
  parallel chunks, for the first 200 unknown words and for at most 5 s in total; the report says how many more are
  listed without suggestions. French suggestions cost about 0.14 s per unknown word, so
  a long Wikipedia article (16,700 words) used to time out after 20 s and now takes
  about 6 s. The `-L` verdicts matched `-a` exactly on 12,000 French, 1,714 Dutch, and
  2,818 English words (ADR 001 parity; `tests/hunspell-prepass.test.ts`). The same path
  serves the Dutch and US English spelling tools.
- HTML entities (`&nbsp;`, `&eacute;`), Roman ordinals (`XXème`), and the parts of
  inclusive forms with a middle dot (`auteur·rice·s`; a closed list of endings) are not
  reported as words. Any other word next to a middle dot is checked.
- hunspell runs with a forced UTF-8 locale when the client environment has none.

### Rule layer (`src/french-spelling.ts`, since v0.12.0)

Every word in these errors is a valid dictionary word, so hunspell cannot see them.
The rules are closed, source-backed patterns with a stable rule ID, an explanation,
a confidence, original UTF-16 start/end offsets, and the source URL. Code, markup,
links, headings, quotations, and `protected_terms` are masked first (shared with the
Dutch layer). Each rule has incorrect examples and accepted alternatives in
`tests/french-spelling.test.ts`.

| Rule ID | What it reports | Confidence | Source |
|---|---|---|---|
| `fr-elision` | `que`, `jusque`, `je`, `ne`, `ce` (before `est`/`était`) before a vowel; `si il(s)`; `lorsque`/`puisque`/`quoique` before `il(s)`, `elle(s)`, `on`, `en`, `un(e)` | high | OQLF BDL, "Cas où l'élision est obligatoire"; Clés de la rédaction, "lorsque/puisque/quoique" |
| `fr-elision` | `me`, `te`, `se` before a vowel | medium | OQLF BDL (same article) |
| `fr-elision` | `le`, `la`, `de` before a vowel or a mute h (`la école`, `le hôtel`, `de abord`) | medium | OQLF BDL (same article) |
| `fr-elision` | `je`, `ne`, `que` before a mute h (`Je habite`; high); `me`, `te`, `se` before a mute h (medium) | high / medium | OQLF BDL (same article) |
| `fr-elision-h-aspire` | An elision before an aspirated h: `l'haricot` → `le haricot` (or `la`), `d'huit` → `de huit` | high | OQLF BDL, "H aspiré : prononciation et liste de mots" |
| `fr-capital-accent` | Sentence-initial `A` for the preposition: `A propos` → `À propos`, `A partir de` | medium | OQLF BDL, "Majuscules : accents, trémas et cédilles" |
| `fr-hyphen-locution` | `c'est à dire`, `ci dessus`/`ci joint`/..., `là bas`/`là haut`/..., `au dessus`, `par dessous`, `celui ci`, `celle là`, `moi même`/`eux même`, `quelques uns`, `rendez vous` after a determiner or `prendre` | high (`-même`: medium) | Académie française (9th ed.); OQLF BDL, "ci et là" and "trait d'union comme lien grammatical"; OQLF GDT |
| `fr-calendar-lowercase` | A capitalized month or weekday with a date cue (`le 3 Mars`, `en Septembre`, `Mars 2026`, `le Lundi`, `Mardi 5`) | medium | Clés de la rédaction, "mois"; OQLF BDL, weekdays |
| `fr-ordinal-abbreviation` | `2ème`, `2ième`, `XXème`, `1ère`, `1ier` → `2e`, `XXe`, `1re`, `1er` | high | OQLF BDL, "Adjectifs ordinaux : comment les abréger" (section "Finales déconseillées") |
| `fr-etc-punctuation` | `etc...`, `etc…`, or `etc` without its period | high | Clés de la rédaction, "etc./et cetera" |
| `fr-hyphen-locution` | The euphonic t: `a t il`, `a-t'il`, `va t-elle` → `a-t-il`, `va-t-elle` (with spaces on both sides only in a question); `vis à vis` → `vis-à-vis` | high | OQLF BDL, "T euphonique" and "vis-à-vis" |
| `fr-hyphen-locution` | `est ce que`/`est ce qui` in a question: at a sentence start or after `qu'`, `pourquoi`, `comment`, `quand`, `combien` | medium | OQLF BDL, "trait d'union comme lien grammatical" |
| `fr-locution` | `quelque soit` → `quel que soit` (or `quelle que soit`), `quelques soient` → `quels que soient` | medium | OQLF BDL, "QUELQUE et QUEL QUE" |
| `fr-locution` | `en terme de` → `en termes de` | high | OQLF BDL, "EN TERMES DE" |
| `fr-punctuation-spacing` | A glued `:` `; ! ?` or `« »` (see the modes below) | medium | OQLF spacing table; Imprimerie nationale (France) |

Deliberate limits, chosen for precision:

- Elision uses closed lists. `que` before a vowel uses a list of following words, so
  `que oui` and `que onze` stay silent. `le`, `la`, and `de` skip `et`, `ou`, `à`, `un(e)`,
  `onze`, `oui`, `ouate`, and similar (`le onze`, `la une`, `de un à trois` are correct),
  capitalized words (names), hyphenated words, single letters (`le e muet`), and words
  outside the French frequency table, so Dutch, Spanish, or Portuguese fragments on
  bilingual pages (`de uitgang`, `Cartas de amor`) stay silent. `je`, `ne`, `me`, `te`,
  and `se` need a French next word too (`te eten`, `tell me about` stay silent), and no
  elision is reported in a sentence with two Dutch or English function words (`een`,
  `het`, `wat`, `the`, `about`, ...: `Heb je een vraag`). After `je`, `ne`, `me`, `te`,
  and `se` the next word must be a verb (first person after `je`, not a bare participle),
  pronoun, or adverb in LeXiK (`verleng je
  abonnement` is Dutch); `a` counts only after `ne` (`give me a break` is English). `énième` takes no elision
  (`la énième fois`). Before an h, the missing-elision rule
  reports only words on a list of common mute-h words (`homme`, `hôtel`, `heure`,
  `histoire`, `habiter`, `huile`, ...), so a gap in the aspirated-h list can never
  produce a wrong `l'`. The aspirated-h list follows the OQLF list of the main h
  aspiré words with their derivatives (`haricot`, `hasard`, `haut`, `honte`, `héros` but
  not `héroïne`, `huit` but not `huître`, `haïr` but not `Haïti`), plus a few loanwords
  as exact forms (`hacker`, `hashtag`, `handball`, `hobby`, `hooligan`; not
  `hooliganisme`, which usage elides). The Dicollecte dictionary itself accepts
  `l'haricot`, so hunspell alone cannot catch that error. An inverted pronoun after a
  hyphen (`puis-je aller`, `prends-le aussi`) never elides.
- Accented capitals in words (`Etat`, `Ecole`, `Egalement`) are already flagged by
  hunspell with the accented form as first suggestion; only the preposition `A`, which
  is also the valid verb form `a`, needs the rule, and only at a sentence start before a
  word that follows the preposition (`A propos`, `A la`, `A partir`).
- `au delà` is not reported: both `au-delà` and `au delà` are accepted (Clés de la
  rédaction). `en dessous` and `en dehors` take no hyphen. `celle la plus chère` (article
  `la`, no accent) is not a demonstrative. `peut être` (verb + infinitive) and
  `après midi` are ambiguous and left alone.
- `moi même`/`elle même` is skipped before `si`, `quand`, `que`, `pas`, and similar
  words, where `même` can be an adverb. `nous-même` and `vous-même` stay singular.
- Calendar rule: only with an explicit date cue, never at a sentence start, never for
  all-caps text, holiday names (`le 14 Juillet`, `le 1er Mai`, `le 11 Novembre`), or
  `Vendredi saint`, `Mardi gras`, `Vendredi fou` (the OQLF term for Black Friday), and
  `Jeudi noir` (any case), never for a month followed by a two-digit year (`Mai 68`),
  never in a street or place name (`rue du 8 Mai 1945`) or a title (`le Journal du
  Dimanche`), `Mars` only with a day (`le 3 Mars`; `depuis Mars` and `mission Mars 2020`
  are the planet), and never at the start of a
  list item (`-`, `*`, `•`, `–`, `·`, numbered), table cell, or HTML element
  (`• Lundi 3 mars : atelier`). Holidays cover France, Belgium, Switzerland
  (`1er Août`), and Quebec (`24 Juin`, `1er Juillet`). A capitalized cue word (`Le Lundi au soleil` at
  the start of a title) is not a cue. `Mars` without a date cue stays a planet or a
  brand.
- Spacing: only a sign glued to a word and followed by a space or the end is reported,
  so times (`14:30`), URLs, emoticons, and code are left alone. Any space kind (normal,
  U+00A0, U+202F) counts as spaced. Modes (`punctuation_spacing`):
  - `auto` (default): follow the text's own convention. A glued `:` (or a glued `; ! ?`)
    is reported only when the same text spaces that sign in most other places; the
    explanation gives the count. Guillemets follow the same majority rule: Swiss romand
    papers (Le Temps) and some French and Quebec dailies (Le Figaro, Le Devoir) glue them
    as house style. HTML entities count: `&nbsp;!` is spaced. A glued sign after a
    capitalized word outside the French frequency table (`Goal!`) is a foreign title and
    is skipped. Reason: Belgian copy is split. A sample of 25 Belgian French pages
    (official, university, media, company; 885 marks) had 22% glued marks, 42% with a
    normal space, 36% with U+00A0, and almost no U+202F; most sites were internally
    consistent. No Belgian authority settles it: a teacher-training summary of the
    Belgian standard NBN Z 01-002 lists no space, while ULiège, IDELUX, and HEH guides
    teach the French rule.
  - `france`: the France/Belgium norm, a space before all four signs and inside « ».
  - `quebec`: OQLF, a space before the colon only.
  - `off`: no spacing check (Swiss or English fragments).
  Suggestions copy the text's own space kind: U+00A0 by default, U+202F before `; ! ?`
  only when the text already uses it.

### Optional grammar lane (`src/grammar-fr.ts`, since v0.12.0)

When Grammalecte is installed locally, `check_french_text` adds grammar findings in a
separate block: agreement in gender and number, past-participle agreement, conjugation,
confusions (a/à, ou/où, et/est, son/sont...), infinitives, moods, imperatives, and
questions (Grammalecte option families `gn ppas conj conf infi vmode imp inte`). All other
Grammalecte families (typography, spacing, apostrophes, elision, capitals, numbers) are
off: hunspell and the rule layer above cover those.

- Grammalecte is GPL-3.0. It is never bundled, imported, or downloaded by this server: the
  user installs it, and the server runs `python3 -E -s <dir>/grammalecte-cli.py -f <tmp> -j`
  as a separate process. Discovery: `LANGUAGE_MCP_GRAMMALECTE_DIR`, else the newest
  `~/.local/share/grammalecte/<version>/`. `LANGUAGE_MCP_GRAMMALECTE=off` disables it;
  `LANGUAGE_MCP_GRAMMALECTE_PYTHON` replaces the `python3` interpreter.
  Install: download `https://grammalecte.net/zip/Grammalecte-fr-v2.3.0.zip` (SHA-256
  `aaa4219704857778038ecc1db18f6a907994c0125b8e762dcecc69130280684f`) and unzip it into
  `~/.local/share/grammalecte/2.3.0`. No pip packages are needed.
- Parameter `grammar`: `auto` (default) or `off`. The report always says whether grammar
  was checked: `Grammar: Grammalecte 2.3.0 (...)`, `Grammar: not checked (...)`, or
  `Grammar: off.` Spelling and rule findings never depend on it; a missing install,
  crash, or timeout (15 s) only changes that line.
- Findings get rule IDs `fr-grammar-<family>` (for example `fr-grammar-gn`), medium
  confidence, the French Grammalecte message, and the upstream rule ID without its
  numeric suffix as source. Findings inside code, markup, quotations, or protected terms,
  on `#` heading lines or `|` table rows, or overlapping a finding of our own rule layer
  are dropped; of two overlapping Grammalecte findings the first is kept. The report
  lists at most 100 grammar findings and counts the rest.
- Measured (2026-12-01, Grammalecte 2.3.0 with these families): 5 of 6 test errors found
  (missed: `Où tu veux, ou tu vas`), 0 flags on the two correct test sentences, and about
  28 hits on 175,000 characters of correct Wikipedia prose, mostly in titles, lists,
  English fragments, and proper names (`La Grand Place`). Speed: about 0.5 s per call.
  Treat every finding as a review hint. LanguageTool (LGPL) gave similar quality at about
  1 GB RAM and could be a second backend later.
- `tests/grammar-fr.test.ts` uses a fake CLI with recorded JSON; `npx tsx
  tests/eval/grammar-fr.ts` runs the real install.

## `get_french_word_details` (since v0.12.0)

There is no open French service like woordenlijst.org, so the tool reads a bundled
lexicon: a derived index of LeXiK 1.0 (Maxime Carrière, Lectura, 2026, ORTOLANG;
CC BY-SA 4.0), filtered to the 473,203 entries (373,129 distinct forms) with corpus frequency, without proper
nouns (`assets/lexicon/`, 6.3 MB gzip, loaded on first use in about 0.2-0.7 s; the process keeps about 130 MB more resident
memory after that, measured as RSS after garbage collection). The spelling rules load it
too, on the first `je`/`ne`/`me`/`te`/`se` before a vowel.
It reports, per lemma and part of speech: IPA, syllables, liaison consonant, h aspiré,
gender and number, auxiliary and verb group, feminine and plural forms, the UD
features of the form (mood, tense, person), Zipf frequency, and LeXiK's pronunciation
confidence (LeXiK codes A to G and M, N, P, R, S; `G` = model-predicted). LeXiK marks h aspiré as `*h*`; it was right on all
20 words of a hand-checked list (`haricot`, `héros`, `hiérarchie` versus `homme`,
`héroïne`, `huître`). License: LeXiK aggregates Wiktionary/kaikki and GLAFF (CC BY-SA
3.0, which allows adaptations under 4.0), Lexique 3.83/4.10 and the UD French treebanks
GSD, ParisStories, Rhapsodie, and PUD (CC BY-SA), Grammalecte (MPL 2.0), Wikidata (CC0),
INSEE, GeoNames, and ipa-dict (MIT); nothing NonCommercial or GPL is included; attribution, modifications, and the rebuild command are in
`assets/lexicon/README.md`. A full form is looked up first (`c'est-à-dire`), then
without its elision (`l'école` → `école`); input is NFC-normalized. Only for a word
outside the lexicon does the tool ask
fr.wiktionary.org (network; CC BY-SA 4.0, attributed in the output) for pronunciation,
gender, and h aspiré.

The B1 tool uses the lexicon too: a form below the rare-word threshold is not reported
when its lemma is common (`générales`, `consultez`, `démarches`).

## `check_french_b1_text`

Deterministic B1 proxies, not a validated B1 verdict. Parameters: `text` or `path`
(+ range and hash), `context`, `max_sentence_words` (default 25), `warn_sentence_words`
(default 20), `max_para_words` (default 150), `kandel_moles_min` (default 60),
`voice` (`vous` default, or `tu`), and `rare_word_zipf_max` (default 3).

- **Readability:** Kandel & Moles (1958), the French adaptation of Flesch Reading
  Ease: `207 - 1.015 * (words / sentences) - 73.6 * (syllables / words)`. Suppressed
  below 50 words or 3 sentences (short-text guard). The B1 band 60-70 reuses Flesch's
  interpretation table; it is a practical convention, not a validated French B1 norm.
  It does not separate text types well: on a 2026 sample, French Wikipedia had a median
  of 60 (half of the articles land in "B1"), news 61-64, and plain-language
  government pages 51-61 (they use longer words such as `déclaration`). Read the
  score next to sentence length and the plain-language hints, not on its own.
  An elided clitic counts with its word (`l'ancrage` = 1 word), a hyphenated word is
  one word, and one-letter words (`a`, `à`, `y`) count as words. The band label names
  the text, not the score: `easier than B1` (above 70, when the minimum is below 70),
  `B1`, `harder than B1`, `much harder than B1`.
- **Sentence length:** warn above 20 and flag above 25 words (plain-language
  conventions, shared with the English tool; there is no French-specific consensus).
  The longest flagged sentences are listed with positions.
- **Passive voice:** être + past participle, precision first (see below).
- **Sentences:** French legal and reference abbreviations do not end a sentence (`p. ex.`,
  `apr. J.-C.`, `boul.`, `chap.`; `art.`, `al.`, `p.`, and `no.` only before a number:
  `art. 5`, but `le pop art.` ends a sentence), and a leftover piece
  without words is dropped, so the average sentence length is not lowered.
- **Address form:** `vous` expected by default. Reports `tu`, `toi`, `te`, `t'`, `ton`,
  `ta`, `tes`, and `tien`/`tienne`/`tiennes`/`tiens` (after an article), including
  inversion and enclitic forms (`peux-tu`, `dis-toi`, `va-t'en`). With `voice: tu` it
  reports `vous`, `votre`, `vos`, `vôtre(s)` instead. Text inside `« »`, curly double
  quotes, or straight double quotes on one line is reported separately and not counted
  (a straight quote right after a digit is an inch mark, not a quotation).

- **Plain language (since v0.12.0, `src/b1rules-fr.ts`):** administrative jargon and
  buzzwords, wordy phrases, hidden verbs (a weak verb + noun: `procéder à`, `effectuer
  un paiement`, `apporter des modifications`, `prendre la décision de`, `assurer le
  suivi`), filler words, and idioms, each with a plain replacement. The lists are
  original and follow the advice of "Écrire pour être lu" (Fédération
  Wallonie-Bruxelles, Direction de la langue française, 2015: common and concrete
  words, verbs instead of nouns in -tion/-ment, no vague formulas such as `dans les
  plus brefs délais`) and "Rédiger clairement" (European Commission). Word edges are
  Unicode-aware (JavaScript's `\b` does not see `é` as a letter). Every hit is a review
  hint: a legal or technical text may need the term.
- **Word frequency:** known words with a Zipf frequency below `rare_word_zipf_max` are
  flagged, from `assets/frequency/fr-zipf.tsv` (top 50,000 French forms of
  OpenSubtitles2018, CC BY-SA 4.0). The source list keeps an elided clitic as its own
  token, so `l'entreprise` is looked up as `entreprise`. Unknown words are never
  flagged. Spoken-language bias: formal and technical words score low (`ancrage` 2.7),
  so read the list as candidates. A missing table skips only this section. There are
  synonym hints from the Dicollecte/LibreOffice French thesaurus (`thes_fr.dat`, LGPL
  2.1 or later, `assets/synonyms/fr-synonyms.tsv`): at most two, single words, only when
  the thesaurus lists the pair in both directions and the synonym is at least 0.5 Zipf
  more frequent, and since v0.12.0 only when LeXiK gives both words a shared part of
speech (`écope` the verb gets no noun hint); words about religion, ethnicity, or
nationality get no hint. The thesaurus is loose (sense chains), so these are labeled "thesaurus
  hint (check the meaning)": in two random samples of 40 and 45 rare words, between about
  half and two thirds were good substitutes (`ultérieurement` → `après, ensuite`,
  `obtempérer` → `obéir`; bad: `embout` → `about`, `leurrer` → `intimider`).
- **Nominalization density:** `-tion`, `-sion`, `-ance`, `-ence`, and `-ité` words of seven
  letters or more, plus `-ment` nouns after a determiner (`le changement`, not the
  adverb `rapidement`), per 100 words. Everyday nouns (`question`, `sécurité`,
  `document`, `paiement`, `gestion`, `application`, `inscription`) are excluded. Above 5
  per 100 the report says "high": about the 90th percentile of 155 French web and
  Wikipedia texts from Belgium, Switzerland, Quebec, and France (median 3.0; the
  densest were tax, GDPR, and grant-procedure pages). The Dutch tool uses 8, the
  English tool 6.
- **Reader address:** third-person references to the reader (`le demandeur`, `les
  utilisateurs`, `l'usager`, `les personnes intéressées`) are counted, following the
  "Écrire pour être lu" advice to address the reader as `vous`. `nos clients` is not
  counted: it rarely means the reader.

### Syllable counter (`src/syllables-fr.ts`)

Counts the syllables of standard spoken prose: a final mute `e`/`-es` is not counted
(`table` = 1, `sécurité` = 4), a mute `e` inside a word is (`entreprise` = 3), and a
verb `-ent` ending is mute (`parlent`, `étaient`). The rules and their limits are
documented in the module header. `tests/b1-fr.test.ts` anchors about 150 hand-checked
words and documents known misses on purpose.

Measured accuracy: against the syllable counts of Lexique 3.83 (New et al.,
lexique.org, CC BY-SA 4.0; evaluation only, not bundled), the counter gives the same
count for 99.5% of the 10,000 most frequent spellings (99.8% when weighted by
frequency) and for 98.7% of all 125,339 spellings, with a syllable bias of -0.04%.
Reproduce with `npx tsx tests/eval/syllables-fr-lexique.ts <Lexique383.tsv>`. The rules
were adjusted on the frequent misses of that same list, so the rate on other text can
be a little lower. Re-measure before changing the rules. Known error classes:

- "-ent" words: nouns, adjectives, and adverbs outside the closed list are read as verbs
  with a mute ending; `-ment` verbs outside a short list are read as nouns.
- `i`, `u`, or `ou` before a vowel is a glide (`société` = 3, `tué` = 1), except after a
  consonant + `l`/`r` cluster (`client` = 2, `ouvrier` = 3, `cruel` = 2). Words that
  deviate from this pattern are missed (`continuez` counts 3, Lexique 4).
- Schwa variation in the middle of a word (`médecin` counts 3, spoken 2).
- Fixed expressions such as `est-ce` (counts 2, spoken 1), and English loans.

These errors average out over running prose for a readability score, but they make
the score an estimate. Do not compare the Kandel & Moles value to a score from another
tool that counts syllables differently.

### Passive proxy (`src/passive-fr.ts`)

The Dicollecte `-m` morphology has no single past-participle tag. The proxy detects an
être form (including `n'est`, `qu'il est`, inversion `sont-ils`, and `été` after an
avoir form: `a été envoyé`) followed within three bridge words by a participle:

- regular `-é/-ée/-és/-ées` participles whose analysis has a stem in `-er` (high
  confidence);
- a closed list of common irregular participles with their feminine and plural forms
  (`fait`, `mis`, `pris`, `écrit`, `ouvert`, `construit`, `conçu`, ...; high);
- other `-i/-u/-is/-us` participles of `-ir`, `-re`, `-oir` verbs (low, because they
  overlap with adjectives and nouns).

State-like and emotional participles (`situé`, `basé`, `conçu`, `destiné`, `équipé`,
`désolé`, `occupé`, `élevé`, ...) and professions (`député`, `salarié`) are low confidence. Frequent words that only share a
spelling with a verb form (`plus`, `lui`, `puis`, `suis`) and finite endings (`-ais`,
`-ai`, `-ois`) are never read as participles; both lists were checked against the
participle tags of Lexique 3.83. Participles of verbs that take être in compound tenses (`arrivé`, `parti`,
`venu`, `né`, ...), reflexive compound tenses (`s'est ...`, `se sont envolés`, `je me
suis inscrit`, `nous nous sommes trompés`, `vous vous êtes connecté`; `me`/`te` only with
the matching person, so `les documents me sont transmis` is still a passive), and
`c'est ...` are skipped, and so is the conjunction `étant donné (que)`. `issu`,
`redevenu`, and `accouru` are on the être list. `été` is also found after a negation or adverb (`n'a pas encore été
envoyé`), and `d'être` counts as an être form (`avant d'être livré`). A `par` agent
within six words is noted. Not detected: pronominal passives (`se fait`), long
interrupted constructions, and passives on other auxiliaries. Every hit is a review
flag.

### Address-form detector (`src/voice-fr.ts`)

Only pronouns and possessives are detected: a tu imperative without a pronoun
(`Contacte-nous`) is invisible. False-positive risks, all reviewed by hand:

- `tu` is also the past participle of `se taire`: it is skipped right after a form of
  être (`il s'est tu`), but not elsewhere;
- `ton` is a noun after a determiner (`le ton`, `un ton calme`): those are skipped,
  but other noun uses (`ton` in a list) can still be flagged;
- `ta`, `te`, `ton`, `tes` appear in non-French fragments (Latin `Te Deum`, Italian,
  product codes); all-caps `TE` and `TA` are skipped;
- `tiens` is also the imperative of `tenir`; it is only reported after an article
  (`les tiens`).

## Not covered

No built-in grammar engine (see the optional Grammalecte lane above). Synonym hints are
loose (see above).
