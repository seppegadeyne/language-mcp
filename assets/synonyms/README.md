# French synonym table (Dicollecte thesaurus)

`fr-synonyms.tsv` maps 31,457 French words to synonyms: `word<TAB>syn1,syn2,...`.
It is derived from the French thesaurus `thes_fr.dat` (myThes 2.3, Frédéric
Labbé, Dicollecte), as distributed in
[LibreOffice/dictionaries](https://github.com/LibreOffice/dictionaries/tree/master/fr_FR/dictionaries)
(downloaded 2026-12-01, SHA-256
`52efa736c37f98d7f0abfe5dd4345b6f712880ca0ca664c15a8168d9475a0b46`).

## License

LGPL 2.1 or later, as stated in the upstream `README_thes_fr.txt` ("LGPL : GNU
Lesser General Public License version 2.1 ou supérieure"). The full license
text is in `fr-LICENSE-LGPL-2.1.txt`. This derived data file stays under the
LGPL; the server code that reads it stays MIT.

## How it was built

One-time extraction (not part of the npm build): for each single-word headword,
take the first four synonyms of every sense group, drop multi-word and
hyphenated candidates, and keep a candidate only when the headword also appears
among the first twelve synonyms of the candidate's own entry.

Changed on 2027-01-01: the word "aboyer" had an invisible zero-width space
(U+200B) in 13 places. Those 13 characters were removed from the output. That
gave a second row for "aboyer", which was dropped; the original row is kept.

SHA-256 of `fr-synonyms.tsv`:
`1934eac0f81404ff337e739f6425af07f1b5f33ac5d88d0d54d5197c25df3ae0`

## Quality

The thesaurus is loose: sense groups chain related words (électeur → votant,
but also accessoire). The symmetry filter and the runtime frequency guard
(suggest only when at least 0.5 Zipf more frequent) remove most noise, but in a
two random samples of 40 and 45 rare words between about half and two thirds of
the suggestions were good substitutes (ultérieurement → après, ensuite;
obtempérer → obéir; almanach → calendrier; erroné → absurde and embout → about
were not). The tool labels them as loose thesaurus
hints. Spellings follow the traditional orthography only (pre-1990).
