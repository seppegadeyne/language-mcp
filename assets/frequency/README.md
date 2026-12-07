# Zipf word-frequency tables (OpenSubtitles2018)

Two tables, built the same way: `nl-zipf.tsv` (Dutch, below) and `fr-zipf.tsv`
(French, see the French section at the end).

## Dutch

`nl-zipf.tsv` maps the top 50,000 Dutch word forms to Zipf frequencies,
derived from `content/2018/nl/nl_50k.txt` of
[hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords)
(word + count pairs from OpenSubtitles2018).

Zipf = log10(count / totalTokens × 1e9), with totalTokens = 258,103,024 over
the 50k list. Examples: `ik` 7.589, `bekend` 5.008, `vanzelfsprekend` 3.753.

## License

Content license: **CC BY-SA 4.0** (per the FrequencyWords README; code there
is MIT). This derived table inherits CC BY-SA 4.0: attribution + share-alike
for the data file. The server code around it stays MIT; this file is a
separately licensed data asset, same pattern as the bundled hunspell
dictionaries.

## Known bias

OpenSubtitles is spoken language: informal/colloquial vocabulary scores
higher, formal and officialese words score lower than in balanced corpora.
For a "difficult word" signal this is partly useful (officialese gets
flagged) but it adds noise on formal technical vocabulary. The tool output
states this bias explicitly.

## Regeneration

    curl -sL -o nl_50k.txt https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/nl/nl_50k.txt
    # then zipf = log10(count / sum(counts) * 1e9) per word

The table is a static snapshot (2018 corpus); it is not refreshed
automatically.

## French

`fr-zipf.tsv` maps the top 50,000 French word forms to Zipf frequencies,
derived from `content/2018/fr/fr_50k.txt` of the same repository
(downloaded 2026-12-01, SHA-256
`f81f7c570b6433764da99aa30f4dfb08d81c5926301377b709af23a13b1f9596`).
Forms are lowercased (first occurrence kept); totalTokens = 312,994,233 over
the 50k list. Examples: `de` 7.431, `sécurité` 5.281, `entreprise` 4.645,
`ultérieurement` 2.651.

The source list keeps an elided clitic as its own token (`l'`, `d'`, `qu'`),
so the server strips a leading clitic before the lookup (`l'entreprise` →
`entreprise`). Forms such as `aujourd'hui` and `peut-être` are in the table
as written.

License, bias, and regeneration follow the Dutch table: content CC BY-SA 4.0
with attribution and share-alike for this data file; spoken language, so
formal and technical vocabulary scores low (`ancrage` 2.745).

    curl -sL -o fr_50k.txt https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/fr/fr_50k.txt
    # zipf = log10(count / sum(counts) * 1e9) per lowercased word, first occurrence kept

## Finnish

`fi-zipf.tsv` maps the top 50,000 Finnish word forms to Zipf frequencies,
derived from `content/2018/fi/fi_50k.txt` of the same repository
(downloaded 2026-12-07, SHA-256
`8bc1d43dd54ea0c4432b1f6ae497759a332e984224819cf8a4f2337681c803b4`).
Forms are lowercased (first occurrence kept); totalTokens = 119,115,210 over
the 50k list. Examples: `on` 7.533, `talo` 5.114, `talossa` 4.966,
`yhdistys` 3.342.

The table keeps surface forms as they appear in the corpus: it is not a
lemma table. A rare inflected form of a common word (`talossa`) is present
at its own frequency and can be flagged even though the stem is common —
the server combines the table with the Voikko analyzer, which resolves the
base form, before deciding. 273 entries contain non-letter characters
(subtitle subtitle junk such as `subheaven.org`, `mr.`, `t.`); they are
kept as-is, same as the other tables.

License, bias, and regeneration follow the Dutch table: content CC BY-SA 4.0
with attribution and share-alike for this data file; spoken language, so
formal and technical vocabulary scores low.

    curl -sL -o fi_50k.txt https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/fi/fi_50k.txt
    # zipf = log10(count / sum(counts) * 1e9) per lowercased word, first occurrence kept
