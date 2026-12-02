# Dutch synonym table (Open Dutch WordNet)

`nl-synonyms.tsv` maps 31,199 Dutch lemmas to their Open Dutch WordNet
synonyms: `word<TAB>syn1,syn2,...`, ordered by the number of synsets the word
shares with each synonym (most shared first). It is a derived work from
[Open Dutch WordNet](https://github.com/cltl/OpenDutchWordnet) release 1.4
(`odwn_orbn_gwg-LMF_1.4.xml.gz`, 135,653 synsets / 99,349 lemmata).

## License

CC BY-SA 4.0 (see LICENSE in this directory). This derived table inherits the
license of its source; the server code around it stays MIT. The data asset is
kept separate, the same pattern as the bundled hunspell dictionaries, the
Amsterdam EUPL evaluation corpus, and the Zipf frequency table.

## Required citation

When using this data, cite:

> Postma, M., Van Miltenburg, E., Segers, R., Schoen, A., & Vossen, P. (2016,
> January). Open Dutch WordNet. In Proceedings of the 8th Global WordNet
> Conference (GWC) (pp. 302-310).

## How it was built

One-time extraction (not part of the npm build): parse the Wordnet-LMF XML,
group lemmata per synset (`<Sense synset="eng-30-...">`), and emit each lemma
with the union of its co-lemmata. Multi-word candidates are kept in the table
but are naturally dropped at runtime because the Zipf frequency table only
contains single word forms.

## Runtime use

`src/synonyms.ts` lazily loads this table and combines it with the Zipf
frequency table: a synonym is only suggested when it is strictly more frequent
than the flagged rare word. Suggestions are review hints next to the flagged
word, never automatic replacements — synonyms are sense-based (polysemy), and
the tool does not know which sense a text intends.

# French synonym table (Dicollecte thesaurus)

`fr-synonyms.tsv` maps 31,458 French words to synonyms: `word<TAB>syn1,syn2,...`.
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
among the first twelve synonyms of the candidate's own entry. Output SHA-256
`6383e67929bc31898ccb3b635956c113ffaeb242bc44d4704f0d09c1ae294f6c`.

## Quality

The thesaurus is loose: sense groups chain related words (électeur → votant,
but also accessoire). The symmetry filter and the runtime frequency guard
(suggest only when at least 0.5 Zipf more frequent) remove most noise, but in a
two random samples of 40 and 45 rare words between about half and two thirds of
the suggestions were good substitutes (ultérieurement → après, ensuite;
obtempérer → obéir; almanach → calendrier; erroné → absurde and embout → about
were not). The tool labels them as loose thesaurus
hints. Spellings follow the traditional orthography only (pre-1990).
