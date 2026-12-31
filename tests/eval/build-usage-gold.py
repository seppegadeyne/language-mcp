#!/usr/bin/env python3
"""Build the first Dutch gold lists for tests/eval/usage-corpus.ts.

Reads the private data root (LANGUAGE_MCP_USAGE_EVAL or
~/.local/share/language-mcp-eval/usage-2026-12) and writes gold/nl-errors.tsv
and gold/nl-correct.tsv (columns: text, kind, source). Nothing is written into
the repository.

Errors: single words from the hand labels A (typos), G (misspelled names) and
Bn (hyphen errors) in out/C-ruis/labels.py; fragments from out/B-gemist/
sample-errors.json (nl rows) and reviewer-errors.json.

Correct: the unambiguous Dutch 'correct' classes Dh (correct hyphenated
compounds), Ds (correct compounds) and Dc (Een with accent) from labels.py.
Left out on purpose: N (name/brand) is the default class, not a list, and
names are legitimately flagged by the tool; E holds real errors; T, M, X and
V are tokenizer, markup, foreign-language and loanword classes, not
unambiguous correct Dutch words.
"""
import json
import os
import sys

DATA = os.environ.get('LANGUAGE_MCP_USAGE_EVAL') or os.path.expanduser(
    '~/.local/share/language-mcp-eval/usage-2026-12')

sys.path.insert(0, os.path.join(DATA, 'out', 'C-ruis'))
import labels  # noqa: E402

out_dir = os.path.join(DATA, 'gold')
os.makedirs(out_dir, exist_ok=True)

errors: list[tuple[str, str, str]] = []
seen: set[tuple[str, str]] = set()


def add(text: str, kind: str, source: str) -> None:
    text = text.strip()
    if not text or (text, kind) in seen:
        return
    seen.add((text, kind))
    errors.append((text, kind, source))


for name, s in (('A', labels.A), ('G', labels.G), ('B', labels.Bn)):
    for w in sorted(s):
        add(w, 'word', name)

sample = json.load(open(os.path.join(DATA, 'out', 'B-gemist', 'sample-errors.json')))
for e in sample:
    if e.get('lang') == 'nl':
        add(e['fragment'], 'fragment', 'sample-errors')

reviewer = json.load(open(os.path.join(DATA, 'out', 'B-gemist', 'reviewer-errors.json')))
for row in reviewer:
    add(row[2], 'fragment', 'reviewer-errors')

correct: list[tuple[str, str, str]] = []
seen_c: set[str] = set()
for name in ('Dh', 'Ds', 'Dc'):
    for w in sorted(labels.NL[name]):
        if w not in seen_c:
            seen_c.add(w)
            correct.append((w, 'word', name))


def write_tsv(path: str, rows: list[tuple[str, str, str]]) -> None:
    with open(path, 'w', encoding='utf8') as f:
        f.write('text\tkind\tsource\n')
        for text, kind, source in rows:
            f.write(f'{text}\t{kind}\t{source}\n')


write_tsv(os.path.join(out_dir, 'nl-errors.tsv'), errors)
write_tsv(os.path.join(out_dir, 'nl-correct.tsv'), correct)
n_word = sum(1 for r in errors if r[1] == 'word')
n_frag = sum(1 for r in errors if r[1] == 'fragment')
print(f'nl-errors.tsv: {len(errors)} rows ({n_word} word, {n_frag} fragment)')
print(f'nl-correct.tsv: {len(correct)} rows (Dh/Ds/Dc; N, E, T, M, X, V left out as not unambiguous)')