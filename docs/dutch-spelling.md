# Selected Dutch spelling rules

Since version 0.6.0, `check_dutch_text` combines the existing OpenTaal/Hunspell
word check with a small, offline rule layer. It does not rewrite text, replace
Hunspell, check general grammar, or assess B1 readability.

## Rule catalog

Each finding includes a stable rule ID, matched text, a suggested replacement,
start and exclusive end offsets in the original JavaScript string (UTF-16 code
units), an explanation, confidence, and the source page, section, and review date.
Confidence is an editorial label, not a measured probability. Always review a
finding in context.

| Rule ID | Selected examples | Confidence | Source |
| --- | --- | --- | --- |
| `nl-compound-spacing` | `keuken tafel` → `keukentafel`, `contact formulier` → `contactformulier`, `privacy beleid` → `privacybeleid` | High | [Compound rules, rule 2](https://www.vlaanderen.be/team-taaladvies/spellingregels/aaneenschrijven/aaneenschrijven-01-hoofdregels-los-of-aaneen-koppelteken-of-trema) |
| `nl-vowel-collision-hyphen` | `auto ongeluk` → `auto-ongeluk`, `ski instructeur` → `ski-instructeur` | High | [Vowel collisions, rule 1](https://www.vlaanderen.be/team-taaladvies/spellingregels/aaneenschrijven/aaneenschrijven-02-klinkerbotsing-koppelteken-of-trema) |
| `nl-initialism-hyphen` | `btw nummer` → `btw-nummer`, `pc netwerk` → `pc-netwerk`, `tv programma` → `tv-programma`, `AI tool` → `AI-tool`, `IT afdeling` → `IT-afdeling`, `kmo bedrijf` → `kmo-bedrijf` | High | [Initialisms, rule 1](https://www.vlaanderen.be/team-taaladvies/spellingregels/aaneenschrijven/aaneenschrijven-09-combinaties-met-initiaalwoorden-letterwoorden-en-verkortingen) |
| `nl-number-letter-hyphen` | `3D printer` → `3D-printer`, `A4 formaat` → `A4-formaat`, `mp3 speler` → `mp3-speler`, `4G abonnement` → `4G-abonnement` | High | [Digits and letters, rule 1](https://www.vlaanderen.be/team-taaladvies/spellingregels/aaneenschrijven/aaneenschrijven-08-combinaties-met-cijfers-letters-en-symbolen) |
| `nl-calendar-lowercase` | `op Maandag` → `op maandag`, `in Januari` → `in januari`, `12 Mei` → `12 mei` | Medium | [Days and months, rule 1](https://www.vlaanderen.be/team-taaladvies/spellingregels/hoofdletters/hoofdletters-09-namen-van-dagen-feestdagen-periodes-en-historische-gebeurtenissen) |

The compound rules use a closed list of 19 forms, including selected plurals.
Suggestions use the listed casing for initialisms (`ai tool` → `AI-tool`); other
all-caps typography is left alone.
They do not infer new pairs from dictionary membership or apply general plural
rules. Examples of incorrect spacing are our applications of the source rules,
not necessarily verbatim examples published by Team Taaladvies.

## Correct forms the dictionary check accepts

The tokenizer drops digits, dots, and hyphens around a word, and the dictionary
checks a hyphenated Dutch word as one unit. `src/dutch-accept.ts` therefore
looks again at each rejected word, in its original context. An accepted word
counts as checked. The contextual rules above do not change.

| Form | Accepted when |
| --- | --- |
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

No contextual verb-spelling rules are included. In particular, the tool does
not yet distinguish `Hij word`, `Ik word`, `Word je`, and `Wordt je vader`.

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
