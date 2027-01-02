# Selected Dutch spelling rules

Since version 0.6.0, `check_dutch_text` combines the existing OpenTaal/Hunspell
word check with a small, offline rule layer. It does not rewrite text, replace
Hunspell, check general grammar, or assess B1 readability.

## Rule catalog

Each finding includes a stable rule ID, matched text, a suggested replacement,
start and exclusive end offsets in the original JavaScript string (UTF-16 code
units), an explanation, confidence, and the source page, section, and review date.
A report gives the same explanation and source
only once. Confidence is an editorial label (High in the table, but medium for the lists added
in 0.17.0), not a measured probability. Always review a
finding in context.

| Rule ID | Selected examples | Confidence | Source |
| --- | --- | --- | --- |
| `nl-compound-spacing` | `keuken tafel` → `keukentafel`, `contact formulier` → `contactformulier`, `privacy beleid` → `privacybeleid` | High | [Compound rules, rule 2](https://www.vlaanderen.be/team-taaladvies/spellingregels/aaneenschrijven/aaneenschrijven-01-hoofdregels-los-of-aaneen-koppelteken-of-trema) |
| `nl-vowel-collision-hyphen` | `auto ongeluk` → `auto-ongeluk`, `ski instructeur` → `ski-instructeur` | High | [Vowel collisions, rule 1](https://www.vlaanderen.be/team-taaladvies/spellingregels/aaneenschrijven/aaneenschrijven-02-klinkerbotsing-koppelteken-of-trema) |
| `nl-initialism-hyphen` | `btw nummer` → `btw-nummer`, `pc netwerk` → `pc-netwerk`, `tv programma` → `tv-programma`, `AI tool` → `AI-tool`, `IT afdeling` → `IT-afdeling`, `kmo bedrijf` → `kmo-bedrijf` | High | [Initialisms, rule 1](https://www.vlaanderen.be/team-taaladvies/spellingregels/aaneenschrijven/aaneenschrijven-09-combinaties-met-initiaalwoorden-letterwoorden-en-verkortingen) |
| `nl-number-letter-hyphen` | `3D printer` → `3D-printer`, `A4 formaat` → `A4-formaat`, `mp3 speler` → `mp3-speler`, `4G abonnement` → `4G-abonnement` | High | [Digits and letters, rule 1](https://www.vlaanderen.be/team-taaladvies/spellingregels/aaneenschrijven/aaneenschrijven-08-combinaties-met-cijfers-letters-en-symbolen) |
| `nl-calendar-lowercase` | `op Maandag` → `op maandag`, `in Januari` → `in januari`, `12 Mei` → `12 mei` | Medium | [Days and months, rule 1](https://www.vlaanderen.be/team-taaladvies/spellingregels/hoofdletters/hoofdletters-09-namen-van-dagen-feestdagen-periodes-en-historische-gebeurtenissen) |
| `nl-geo-hyphen` | `Zuid Afrika` → `Zuid-Afrika`, `West Vlaanderen` → `West-Vlaanderen` | Medium | [Proper names, rule 6](https://www.vlaanderen.be/team-taaladvies/spellingregels/aaneenschrijven/aaneenschrijven-05-combinaties-met-eigennamen) |

The first rules use a closed list of 19 forms, including selected plurals, with
high confidence. Since version 0.17.0, further closed lists live in
`src/dutch-compounds.ts`. Their findings have medium confidence.
Suggestions use the listed casing for initialisms (`ai tool` → `AI-tool`); other
all-caps typography is left alone.
They do not infer new pairs from dictionary membership or apply general plural
rules. Examples of incorrect spacing are our applications of the source rules,
not necessarily verbatim examples published by Team Taaladvies.

## Closed lists and their guards

No list is extended by analogy: a pair that also occurs in a correct sentence (as
subject and object, or object and verb) is left out, such as `storm schade`,
`website onderhoud`, `vlucht vertraging`, `safari reizen`, `dak controle`, and
`klant gegevens`. A match never crosses a line break.

**Noun pairs** (167, for example `hotel kamer`, `risico analyse`, `zonne paneel`,
`privé zwembad`, `anti slip`; `nl-compound-spacing` or
`nl-vowel-collision-hyphen`). English loan words follow the [rules for English
compounds](https://www.vlaanderen.be/team-taaladvies/spellingregels/engelse-woorden-aaneenschrijven/engelse-woorden-aaneenschrijven-1-hoofdregels-voor-samenstellingen),
`anti` follows [anti and a hyphen](https://www.vlaanderen.be/team-taaladvies/taaladviezen/anti-koppelteken).
In a third of the pairs the first part is no word by itself (`bedrijfs`, `zonne`,
`anti`; `BOUND` in the code). All pairs are left alone when:

- the second word has a capital, or the pair is in all capitals;
- the pair fills a table cell, line, or list item (a search term);
- the word before or after is hyphenated and contains one of the two parts.

Two real words can also stand side by side in a correct sentence, so those pairs
are not reported either when:

- a comma, `en`, `of`, or `noch` follows (`op de factuur datum en nummer`);
- `per`, `na`, `voor`, or `aan` plus the same word follows (`het hotel kamer per kamer`);
- a number or a capitalized word follows (`hotel kamer 12`, `de trein station Brugge`);
- `per`, `elk`, `elke`, `ieder`, `iedere`, `geen`, `als`, or `zo'n` stands directly before;
- `je`, `jij`, `ik`, `we`, `wij`, `het`, `er`, `hij`, `ze`, `zij`, or `u` follows;
- for `risico`: a word for a neuter noun stands before (`dit risico`).

**Material plus roof word** (`EPDM dak` → `EPDM-dak`, `pvc goot` → `pvc-goot`,
`PIR plaat` → `PIR-plaat`, `asbest dak` → `asbestdak`, `pannen dak` →
`pannendak`). The materials are EPDM, TPO, PVC (also in lowercase), PIR and PUR
(capitals only), asbest, bitumen, roofing, and pannen (with `dak` only), each
with its own list of roof words. This is usually a compound; reading the material
as a separate adjective is sometimes defensible. A plural or mass noun (`daken`,
`platen`, `folie`, `isolatie`, and similar) is not reported after a preposition
(`met`, `van`, `uit`, `in`, `op`, `door`, `voor`, `onder`, `over`, `tussen`,
`tegen`, `naast`, `zonder`), after `is`, `zijn`, `wordt`, `worden`, or `blijft`,
after a conjunction or question word (`dat`, `omdat`, `als`, `waarom`, `hoe`, and
similar), or after a word in `-t` that can be a verb (`Maakt EPDM daken
waterdicht?`). No material is reported when it fills a cell or line, before a comma,
`en`, or `of`, or before the same word repeated (`asbest plaat voor plaat`).

**Number in digits** (`10 daagse` → `10-daagse`; also `daags`, `jarig`, `jarige`,
`persoons`, `tal`, `uurs`; `nl-number-letter-hyphen`, [rule
2](https://www.vlaanderen.be/team-taaladvies/spellingregels/aaneenschrijven/aaneenschrijven-08-combinaties-met-cijfers-letters-en-symbolen)).
The explanation gives the written form for 2 to 12 and 20 (`tiendaagse`,
`twintigtal`). One to four digits only; not reported for a year from 1900 to 2100
or after a point, comma, slash, or colon; `tal` not before `van`; `daags`
only after `een`; `jarig` not after `de`; `jarige` only after `een` or before `bestaan`, `jubileum`, `ervaring`,
`garantie`, `overeenkomst`, `contract`, `looptijd`, or `verjaardag`.

**Region plus place** (`nl-geo-hyphen`): listed names only, with both capitals.
Not reported when a capitalized word follows, or stands before it (except a word
that starts the sentence, and `Republiek`), because it may be a company or an
English name, or when `nv`, `bv`, `vzw`, or a similar form follows. `Frans`, `Wit`,
and `Klein` are also personal names: those places need a preposition, `en`, `of`, or a
comma before them. Official names without a hyphen (`Oost Gelre`, `New York`) are not
listed.

Limits: the lists miss most separated compounds; the guards also silence some
real errors (`wij werken met EPDM daken`, `een hotel kamer en ontbijt`); an unusual
word order can still give a false finding (`Neem in het hotel kamer twaalf`).

## Correct forms the dictionary check accepts

The tokenizer drops digits, dots, and hyphens around a word, and the dictionary
checks a hyphenated Dutch word as one unit. `src/dutch-accept.ts` therefore
looks again at each rejected word, in its original context. An accepted word
counts as checked. The contextual rules above do not change.

| Form | Accepted when |
| --- | --- |
| `asbestdak`, `Frans-Polynesische`, `24-uurs` | A rule suggests this form, also with a first capital |
| `Eén`, `Eénmalig` | The form with the accent on the whole first vowel (`één`) is known. A capital may lack the accent: [Team Taaladvies, accents on capitals](https://www.vlaanderen.be/team-taaladvies/taaladviezen/accenten-op-hoofdletters) |
| `excl.`, `bijv.` | The dictionary knows the word with its dot |
| `3D-illustratie`, `4K-scherm` | Each part with a digit has at most two letters, and the rest is a known word |
| `10-jarig`, `24-uurs`, `2-persoons` | The whole word is known, or the tail is known after `twee` or `vierentwintig` (`tweepersoons`) |
| `annulerings- en reisverzekering` | The part forms a known word with the end of one of the next 8 words in the sentence, that end is a word of at least 4 letters, and the dictionary does not list the part as wrong |
| `photo.jpg`, `img/foto.webp` | A file name with a listed, all-lowercase or all-uppercase extension |
| `Oktober is nat.` | The lowercase word is known and the capital starts a sentence, line, heading, or list item. `Ijzer` stays reported (`IJzer`) |
| `AI-agent`, `CO2-uitstoot` | An initialism (2 to 6 capitals and digits) plus a known lowercase word |

A word with digits that stays unknown is reported whole (`3D-ilustratie`).
`validate_dutch_word` sees no sentence: for `Oktober` it answers that the word
is lowercase except at the start of a sentence.

Limits:

- A wrong capital in an initialism is silent: `MKB-bedrijf` passes even when the
  house style wants `mkb-`.
- A number with a tail is accepted even when it should be joined to the next
  word (`2-persoons bed`).
- Hunspell joins almost any two nouns, so a real but unlikely word before a
  suspended hyphen is silent. A part after a leading hyphen (`-persoonskamers`)
  gets no second look.
- Every line start counts as a start, so a month after a hard line wrap is
  silent here.
- Still reported: `AI-agents` (the dictionary does not know `agents`), `HR-SaaS`,
  and `Eénzelfde` or `Eénvormig` (no accented form in the dictionary).

## Order of the unknown words

`check_dutch_text` sorts the unknown words (`src/dutch-triage.ts`). It never
hides one. The report has two parts:

- **Check first**: possible errors, one line per word with up to three suggestions
  and the first position, strongest signal first. The first suggestion is the form
  that gave the signal. Most of these words are still correct: in a sample of 150,
  10 were clear errors and 16 more had a hyphen or capital worth a look.
- **Other unknown words**: one line per group with each word, its count, and its
  first position (`@`): `names` (a capital, or an inner capital or digit),
  `compounds` (splits into known parts, also with a linking `s`, `e`, `en`, or
  `n`), `english` (lowercase and known to the en_US dictionary), and `other`
  (with one suggestion when it is at most two edits away).

**Real errors also occur in the second part**, for example a misspelled name or a
typo that splits into two known words. Check it too.

A word goes to the first part on one of these signals:

| Signal | Example |
| --- | --- |
| A missing or wrong accent or diaeresis | `belgie`, `categorieen` |
| `Ij` at the start | `Ijsland` |
| A linking `s` or `n` added or dropped gives a known word that is in the frequency table or suggested (8 letters or more) | `stadcentrum` |
| A suggestion one edit away (two from 8 letters; a swap counts as one) that is a common word | `vergaderign` |
| A similar suggestion, when the word does not split into known parts | `werkzamheden` |
| A capital the dictionary refuses or requires | `Oktober`, `nederland` |
| A hyphen where the joined word is known, or after a prefix such as `anti-` before a consonant | `web-pagina`, `anti-slip` |
| A lowercase part of a word with one hyphen that neither dictionary knows | `klanten-bestandd` |

The signals based on a similar word skip English words and capitals in the
middle of a sentence. A newer English word that en_US does not know (`linter`)
can therefore land in the first part, and so can a correct compound close to
another word (`huwelijkstaart`).

Limits: words over 40 characters and words past 20,000 candidate forms in one
request go to `other`. When hunspell hits its time limit, the report says
`Not sorted` and puts every word in `other`. A report lists at most 300 unknown
words, likely errors first, and counts the rest. Above 3,000 distinct unknown words nothing is judged and
all of them are in `other`. Suggestions exist for the first 200 unknown words
only, and for as many as fit in 5 s; the other signals still apply.

## Protected text and proper names

The new rule layer excludes fenced and inline code, URLs, email addresses,
Markdown headings, HTML headings, code, titles, citations, quotations and emphasis,
HTML tags, link destinations, quoted text, and text marked with Markdown emphasis. Internal capitals in a
selected spaced compound are treated conservatively as a possible name or title.
Excluded spans remain barriers: a match cannot bridge hidden code or markup.

Calendar checks require a nearby explicit time cue, such as `op`, `volgende`,
`in`, or a day number. Sentence-initial calendar words and ambiguous uses such as
`Mei belt`, `werken bij Maandag`, and internal capitalized cues such as
`Elke Maandag` are left alone. All-caps typography is also preserved. Named
holidays are not part of this rule. Names and titles cannot be recognized perfectly from unmarked text.

For a known name or unmarked title, pass `protected_terms`:

```json
{
  "text": "We lezen Afspraak op Maandag. We gebruiken een 3D printer.",
  "protected_terms": ["Afspraak op Maandag"]
}
```

Terms are case-sensitive literal strings, matched at word boundaries; horizontal
whitespace may vary (spaces, tabs, or nonbreaking spaces). They are not regular
expressions, and they are compared as written: a term in composed Unicode form
does not match the same word typed with combining accents. The tool accepts up to 100 terms, each between
1 and 200 characters. The rule layer skips every occurrence of a protected term,
and the dictionary check does not report the words inside an occurrence (the
report says how many words were skipped). The same words elsewhere in the text
are still checked, so a term is not a general whitelist.

`terms_path` reads more terms (up to 2,000) from a reviewed file, one per line; they
work in the same way (see the README for the format and for who may add a word).
`check_dutch_text` sorts the terms of that file like the unknown words of a text. When
one would land under `Check first`, the report says so, with at most ten terms:
`Check these terms in the file: kapott → kapot.` It is a warning only, and the term
still counts. Limits:

- Only terms that are one plain word are judged; a term with a space, a digit, or
  another sign is not, and a term with a capital mostly reads as a name.
- Similar words are looked up for the first 48 unknown lowercase terms, because the
  lookup is slow; the line says so when the file has more.
- The line shows words from the file. An agent that can pass `terms_path` can already
  read the same file with `path`, so `LANGUAGE_MCP_ROOTS` is the limit for both.

The dictionary check also covers these forms of a term (the rule layer is
unchanged):

- `'s` or `’s` (`Voltiq's`); an apostrophe after a name in s, x, or z (`Bax'`);
  `-s` without an apostrophe after a consonant, `e`, or a vowel plus `y` (`Voltiqs`,
  `Sydneys`); and the closing quote of a name in single quotes. After another vowel
  the apostrophe is required, so `Noras` for `Nora's` is still reported.
- A hyphenated compound on either side, when the rest is a dictionary word or a
  code with a digit and at most two letters (`Voltiq-dak`, `dak-Voltiq`, `Voltiq-7B`). `Voltiq-dakk` is
  still reported, and so is `Voltiqdak`. The rest is looked up as written, so
  `Voltiq-dak-systeem` is reported because `dak-systeem` is.

`check_us_english_text` covers `'s`, `’s`, an apostrophe after a final s, and the
same hyphenated compounds. A British form in the name itself is not reported; one
next to it (`Voltiq-bespoke`) is.

The rule layer checks the supplied text, while the dictionary check stops after
20,000 words and says so. Compound matches allow horizontal whitespace, including
nonbreaking spaces, but do not cross line breaks. The text masking is a
conservative safeguard, not a full Markdown, HTML, or syntax parser. For MDX,
extract the actual prose before calling the tool.

## Accepted variants and regression tests

These source-backed exceptions must remain accepted by the rule layer:

- `rode kool` and `rodekool`; `half uur` and `halfuur`; `bruin brood` and
  `bruinbrood`; `fijn stof` and `fijnstof`.
- Optional clarity hyphens, such as `skiuitrusting` and `ski-uitrusting`,
  `proactief` and `pro-actief`.
- Meaning-dependent alternatives, such as `te veel` and `het teveel`,
  `ten slotte` and `tenslotte`, or `veel gebruikte kleren` and `veelgebruikte kleren`.
- Numeral and measurement exceptions: `vitamine C`, `formule 1`, `100 euro`,
  `100 eurobiljet`, `24 uurseconomie`, `50 meterbad`, and `120km-weg`.
- Verb phrases such as `een offerte aanvragen`, `als ik een offerte aanvraag`,
  and `zodra ik het menu uitdraai`, and double objects such as `onze klanten service
  bieden`. The ambiguous pairs `offerte aanvraag`, `menu uitdraai`, and
  `klanten service` are deliberately excluded, including when a particular
  occurrence would be a misspelled noun.
- A place or tool followed by a plural object: `in de keuken tafels neerzetten`,
  `met de auto ongelukken veroorzaken`, `bij het eerste contact gegevens opvragen`.
  The pairs `keuken tafels`, `auto ongelukken`, and `contact gegevens` are excluded
  for that reason. A listed pair directly followed by `je`, `jij`, `ik`, `we`, or
  `wij` is read as a verb (`nummer je`, `tafel je`) and skipped.
- Calendar words after `op`, `tot`, or a similar cue are flagged even when the
  capitalized word is a surname (`wachtte op Vrijdag`): pass such names, and
  official names such as `Nationaal Comité 4 en 5 Mei`, in `protected_terms`.

See [word groups and compounds](https://www.vlaanderen.be/team-taaladvies/spellingregels/aaneenschrijven/aaneenschrijven-15-woordgroep-of-samenstelling)
and the source pages in the catalog. Tests cover both the pure rule function and
real MCP calls through the source server. They also check repeated findings,
Unicode boundaries, emoji before a finding, protected spans, source metadata,
and ordinary spelling suggestions alongside the new findings.

## Verb patterns (since v0.22.0)

Three closed patterns in `src/closed-grammar.ts`, medium confidence, from
[Verb spelling, rules 1 and 2](https://www.vlaanderen.be/team-taaladvies/spellingregels/werkwoorden-vervoegen/werkwoorden-vervoegen-1-spelling-van-de-stam-en-de-tegenwoordige-tijd-ott):

| Rule ID | Example | Left alone |
| --- | --- | --- |
| `nl-verb-hij-stem` | `hij word` → `hij wordt`, `dat ze vind` → `dat ze vindt` | `Als hij Word gebruikt`, `Net als hij vind ik`, `Als ik de fouten zoek en ze vind` |
| `nl-verb-gebeurd-er` | `wat gebeurd er` → `wat gebeurt er` | `wat er gebeurd is` |
| `nl-verb-ik-t` | `Ik wordt` → `Ik word` | `Net als ik vindt zij dat`, `Mijn broer of ik wordt voorzitter`, `Dat ik wordt gevormd in de kindertijd` |

The pronoun must certainly open a clause: at the start of a sentence, after a comma,
or after a closed list of words such as `dat`, `omdat`, and `maar`. Not covered:
other verbs (`hij antwoord`), other subjects (`de klant word`), other positions
(`en ik wordt boos`, `of ze word gebeld`), and inverted order (`Word hij lid?`). A
sentence about the word itself needs quotation marks, or it gets a finding (`Als ik
wordt gebruikt, bedoelen we de aanvrager`). So does the program name in lowercase
(`Als hij word gebruikt`).

Left out, because no simple guard separates the error from a correct sentence:

- a doubled word: `Wat hij schreef schreef hij zelf`;
- an article plus a demonstrative: `in het deze week verschenen rapport`;
- `hun` plus a verb, `u` plus a stem, and `wij` plus a singular.

## Attribution and reuse

Rule sources: Team Taaladvies, Vlaamse overheid. Reviewed October 6, 2026.
Our implementation and short English explanations are original. The source
information is not represented as part of our MIT code license.

The [Vlaanderen.be disclaimer](https://www.vlaanderen.be/over-vlaanderenbe/disclaimer)
permits reuse of the information without further conditions under article II.55,
first paragraph, of the Bestuursdecreet. It also retains intellectual property
rights and disclaims fitness for other purposes. This is not a public-domain or
Creative Commons declaration and does not automatically cover external sources,
photographs, or linked dictionaries. Keep source attribution and review dates
when adding or changing rules.
