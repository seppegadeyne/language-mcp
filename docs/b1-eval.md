# B1 evaluation baseline (Amsterdam complex–simple corpus)

`check_dutch_b1_text` reports deterministic B1 proxies, but nothing measures
whether those proxies actually separate difficult Dutch from simple Dutch.
This document describes the evaluation baseline used to ground future B1
changes in evidence.

## Corpus

- Source: [Amsterdam-AI-Team/dutch-municipal-text-simplification](https://github.com/Amsterdam-AI-Team/dutch-municipal-text-simplification)
- File: `complex-simple-sentences/complex-simple-v1-anonymized.csv` — 1311
  automatically aligned sentence pairs (complex, simplified) from ~50 municipal
  documents rewritten by communications experts of the City of Amsterdam.
- License: EUPL-1.2 (City of Amsterdam). Bundled under
  `assets/eval/amsterdam-complex-simple/` with its own license and attribution
  file, kept separate from the MIT server code — same pattern as the bundled
  hunspell dictionaries.

## Harness

- `tests/eval/b1-amsterdam.ts` (run with `npx tsx tests/eval/b1-amsterdam.ts`):
  loads the corpus, runs `check_dutch_b1_text` over the complex and the simple
  side of every pair, and reports per-rule flag rates plus aggregate measures
  for both sides.
- Key metric per rule: **separation** = flag rate on complex sentences minus
  flag rate on simple sentences. A useful proxy flags complex text clearly
  more often than its simplified counterpart.
  It calls the tool with `detail: "full"`, so the figures stay comparable with
  reports from before the compact default (v0.19.0).
- Baseline output: `tests/eval/baseline-v1.json` (committed), produced on the
  exact commit recorded inside the file. Future B1 changes (word frequency,
  extra formulas, new rules) must re-run the harness and compare against this
  baseline in their PR.

## Passive voice, v0.18.1

Share of sentences with a passive finding, complex versus simple side, before
and after the Dutch passive rework (fresh runs of the harness):

| Version | Complex | Simple | Separation |
|---|---|---|---|
| 0.18.0 | 19.85% | 5.19% | 14.7 points |
| 0.18.1 | 22.37% | 5.42% | 17.0 points |

## Formal words, v0.20.0

Share of sentences with a finding under formal wording, filler, or idioms:

| Version | Complex | Simple | Separation |
|---|---|---|---|
| 0.19.2 | 4.89% | 1.22% | 3.7 points |
| 0.20.0 | 10.08% | 1.37% | 8.7 points |

The new entries (`src/formal-words-nl.ts`) come from public word lists by Team
Taaladvies, Onze Taal, and the Taalunie, and were chosen without looking at this
corpus. They hit 71 of 1,310 complex sentences and 2 of the simple ones. Left out on
purpose: `echter` and `slechts` (no alternative fits the same position), `tijdig` and
`momenteel` (well known), and contract terms such as `aanvang`.

## Rules of engagement

- The corpus is evaluation data, never runtime input: no corpus sentence may
  end up in rule lists or word lists.
- Automatic alignment means the pairs are noisy; treat metrics as trend
  indicators, not ground truth. Report raw numbers, do not tune thresholds to
  maximize separation on this set alone.
- Dutch sentences in the corpus are language data, not prose to translate.

## Positioning

The harness measures proxy behavior only. It does not turn the tool into a
validated B1 verdict; that positioning (documented in the tool description)
is unchanged.
