# ADR 002: Optional French grammar lane through an external Grammalecte

Status: accepted (2026-12-01, v0.12.0)

## Context

The French tools check spelling (C hunspell, ADR 001) and closed, source-backed rule
patterns. Agreement, participle agreement, conjugation, and homophone confusions
(a/à, ou/où) need a grammar engine. Open options: Grammalecte (GPL-3.0, Python, no
dependencies), LanguageTool (LGPL-2.1, Java, about 1 GB RAM), and very young projects.

## Decision

Use Grammalecte as an optional external process. The server never bundles, imports,
vendors, or downloads it; the user installs it, and `src/grammar-fr.ts` runs its
command-line tool on a temporary file and parses the JSON. Programs that only
communicate through pipes and command-line arguments are separate works under the
GPL FAQ, so the MIT code stays MIT. Only the grammar families are enabled; typography,
spacing, elision, and capitals stay with our own rules.

## Consequences

- Grammar findings exist only where Grammalecte is installed; every report says
  whether grammar was checked. Tests use a fake CLI with recorded JSON, run by Node
  through `LANGUAGE_MCP_GRAMMALECTE_PYTHON`, so they run everywhere without skips and
  without python3.
- Grammalecte findings are review hints (medium confidence): about one false hit per
  6,000 characters of correct prose in our measurement, mostly titles, lists, names,
  and English fragments.
- Each call spawns Python (about 0.5 s). If this becomes a bottleneck, run
  `grammalecte-server.py` on 127.0.0.1 and call it over HTTP instead.
- LanguageTool can be added later behind the same interface.
