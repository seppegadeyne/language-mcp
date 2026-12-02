# French lexicon (LeXiK 1.0)

`fr-lexik.tsv.gz` feeds `get_french_word_details` (`src/lexicon-fr.ts`): pronunciation (IPA),
syllables, h aspiré/muet, gender/number, lemma, verb group, auxiliary, and corpus frequency.

## License and citation

CC BY-SA 4.0 (`LICENSE`, the text as shipped by LeXiK). This file is a modified
adaptation of LeXiK and is redistributed under the same license.

> CARRIERE, Maxime (2026). *LeXiK* — lexique phonétique et grammatical du français,
> version 1.0. Lectura. https://lectura.world (ORTOLANG)

## Provenance

LeXiK aggregates these sources (see LeXiK `provenance/DOCUMENTATION_PROVENANCE.md`):

- kaikki.org / Wiktionary extract (CC BY-SA 3.0)
- GLAFF (CC BY-SA 3.0)
- Grammalecte (MPL 2.0)
- Wikidata (CC0)
- INSEE (Licence Ouverte 2.0)
- GeoNames (CC BY 4.0)
- ipa-dict (MIT)
- Lexique 3.83/4.10 (CC BY-SA 4.0)
- Universal Dependencies French treebanks GSD, ParisStories, Rhapsodie, PUD (CC BY-SA)

Nothing NonCommercial or GPL is included: ParTUT (CC BY-NC-SA) is excluded upstream, and
Morphalou (LGPL-LR) was used by LeXiK for checking only.

`LEXIK-PROVENANCE.md` is LeXiK's own provenance documentation (unmodified, French), with
the license of every source. `ipa-dict-LICENSE-MIT.txt` is the MIT notice of ipa-dict
(used by LeXiK to confirm pronunciations); the Grammalecte/Dicollecte MPL 2.0 text is
`assets/fr-LICENSE-MPL-2.0.txt`.

CC BY-SA 3.0 section 4(b) allows distributing an adaptation under a later version of the
license with the same license elements, so redistribution under CC BY-SA 4.0 is permitted.

## Modifications

- Kept only forms with corpus frequency (any of OpenSubtitles, Wikipedia, Gutenberg).
- Removed proper nouns (`PROPN`).
- Lowercased forms; one row per (form, lemma id); UD features of the same row merged with `;`.
- Reduced to 12 columns: `form lemma upos feats gender aux group fem plur phone zipf conf`
  (`zipf` = log10(max per-million frequency) + 3).
- Pronunciation markup kept as in LeXiK: `*h*` = h aspiré, `.` = syllable break,
  `[z]` = latent/liaison consonant, `{a|b}` = variants. Confidence codes A-G and M, N, P, R, S as in LeXiK's
  documentation; `G` = model-predicted.
- 473,203 rows; gzip level 9, no timestamp or file name in the header.

## Rebuild

Inputs come from the LeXiK 1.0 download (ORTOLANG, https://lectura.world):

```sh
python3 -I scripts/build-fr-lexicon.py \
  formes_mots/lexik_formes_mots.tsv.gz lemmes/lexik_lemmes.tsv.gz annexes/lexik_multext.tsv.gz \
  assets/lexicon/fr-lexik.tsv.gz
```

The script prints the row count and SHA-256 sums. The build is deterministic.

| File | SHA-256 |
|---|---|
| `lexik_formes_mots.tsv.gz` (input) | `43df3316f4efb4b4192bbd04e15a2abf647b92839313132ffac470008f1bdf6d` |
| `lexik_lemmes.tsv.gz` (input) | `a4ed2ad413883f1adc116fd99cabc1dc64568deed8e096247dbe749d6e819c23` |
| `lexik_multext.tsv.gz` (input) | `cb4b01ed3359cd9af94b99f916965b82a70085e9da246b9702ee72694dfab665` |
| `fr-lexik.tsv.gz` (output) | `886ab9236f5ebf6334ffda6f3cfff2e4057476c43db933833121f958ae0f56d4` |
