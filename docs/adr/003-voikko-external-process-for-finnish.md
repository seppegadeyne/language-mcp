# ADR 003: Finnish through an external Voikko, not hunspell

Status: accepted (2026-12-07, v0.14.0)

## Context

Dutch, US English, and French use the C hunspell binary with bundled dictionaries
(ADR 001). Finnish does not fit that model:

- Finnish is agglutinative: fifteen cases, possessive suffixes, clitics, and free
  compounding. Hunspell's affix model covers this poorly, and no maintained Finnish
  hunspell dictionary exists. The old Hunspell-fi, ispell-fi, and myspell-fi word
  lists were merged into Voikko years ago.
- Voikko (libvoikko with the voikko-fi dictionary) is the standard Finnish checker:
  it is the Finnish engine in LibreOffice and is packaged by Arch, Debian, Ubuntu,
  Fedora, and Homebrew. It is maintained (libvoikko 4.3.3 in 2025, voikko-fi 2.6 in
  2026). It ships command-line tools: `voikkospell` (spelling, suggestions, and
  morphological analysis), `voikkogc` (grammar checks), and `voikkohyphenate`.
- The voikko-fi dictionary is GPL-2.0-or-later. libvoikko's core is tri-licensed
  (MPL 1.1, GPL 2+, LGPL 2.1+), and distributions tag the package GPL-2.0-or-later.
  This repository is MIT and bundles only permissive or weak-copyleft data.

Alternatives considered: Omorfi (GPL-3.0, larger install), the GiellaLT `lang-fin`
HFST speller (GPL, less common in distributions), a WebAssembly build of libvoikko
(would still need the GPL dictionary inside the package), and a hunspell conversion
(none maintained).

## Decision

Finnish uses Voikko as an external process that the user installs. The server never
bundles, imports, vendors, or downloads libvoikko or its dictionary. `src/voikko.ts`
runs `voikkospell` (and `voikkogc`, `voikkohyphenate`) over stdin and stdout, the same
way ADR 002 runs Grammalecte. Programs that only communicate through pipes and
command-line arguments are separate works under the GPL FAQ, so the MIT code stays MIT.

ADR 001 is unchanged for Dutch, US English, and French. The British-form detector and
the hunspell wrapper are not touched.

## Consequences

- Finnish spelling exists only where Voikko is installed. Without it the Finnish
  spelling tools return a clear `Finnish spell checker not found` error, and the
  Finnish B1 tool skips only the sections that need morphology. Other languages are
  unaffected.
- One engine gives spelling, suggestions, and morphology. The morphology (base form,
  word class, case, person, participle, possessive suffix, derivation) drives the
  Finnish B1 layer: passive (`PERSON=4`), address form, deverbal nouns, and
  lemma-aware frequency and jargon lookups.
- Voikko is fast: about 8,000 unique words take 0.07 s to check, 0.13 s to analyze,
  and 0.2 s for the suggestions of 300 unknown words. No `-L` style prepass or
  chunking is needed.
- The wrapper must not trust the tool's exit code or line count. Measured with
  voikkospell 4.3.3: without a UTF-8 locale it prints nothing and exits 0; with two or
  more input lines it prints the last line's result twice; a word over 255 characters
  gives no output line; `-M` prints nothing for an unknown word. The wrapper forces a
  UTF-8 locale, sends a sentinel word, matches every result block to its input word by
  the echoed word, and fails closed on any mismatch.
- Tests do not depend on a real install: a fake `voikkospell` replays recorded
  output for the words the tests use (`LANGUAGE_MCP_VOIKKO_BIN_DIR`), so the suite runs
  everywhere without skips. `tests/eval/voikko-live.ts` compares the recordings with
  an installed Voikko and is run by hand after an upgrade.
- Voikko accepts any well-formed compound (`kissatalo`) and rejects names, new
  loanwords, and colloquial forms. Reports say so, and `protected_terms` works as in
  the other languages.
- Install notes (the tools and the standard dictionary): Arch `libvoikko` plus the
  dictionary from the AUR `voikko-fi` or unpacked under `~/.voikko`; Debian and Ubuntu
  `libvoikko-dev voikko-fi`; Fedora `voikko-tools voikko-fi`. `docs/finnish.md` has the
  details.
- Revisit when a permissively licensed Finnish morphology with comparable coverage
  exists, or when a target cannot run external processes.
