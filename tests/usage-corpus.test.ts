import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(__dirname, '..');
const run = (data: string, ...args: string[]) =>
  spawnSync(process.execPath, ['--import', 'tsx', 'tests/eval/usage-corpus.ts', ...args], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, LANGUAGE_MCP_USAGE_EVAL: data },
  });

test('usage corpus: a missing corpus gives one line and exit 0', () => {
  const r = run(join(tmpdir(), 'no-such-usage-corpus'));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^usage-corpus: no corpus directory at .*\n$/);
});

test('usage corpus: an unknown option fails with exit 2', () => {
  const r = run(tmpdir(), '--nope');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown option: --nope/);
});

test('usage corpus: removes repeated paragraphs, counts, saves, and compares', () => {
  const data = mkdtempSync(join(tmpdir(), 'usage-corpus-'));
  try {
    const nl = join(data, 'data', 'corpus', 'nl');
    mkdirSync(nl, { recursive: true });
    mkdirSync(join(data, 'gold'));
    writeFileSync(join(nl, 'a.txt'), 'Op Maandag is er een fietz.\n\nWij helpen u graag.');
    writeFileSync(join(nl, 'b.txt'), 'Wij  helpen u\ngraag.\n\nDe klanten service is open.');
    writeFileSync(join(nl, 'c.txt'), 'Wij helpen u graag.');
    writeFileSync(join(data, 'gold', 'nl-errors.tsv'), 'text\tkind\tsource\nfietz\tword\tx\nfiets\tword\tx\nop Maandag komt hij\tfragment\tx\n');
    writeFileSync(join(data, 'gold', 'nl-correct.tsv'), 'text\tkind\tsource\nfiets\tword\tx\n');
    const save = join(data, 'out.json');
    const first = run(data, '--lang', 'nl', '--save', save, '--hits', 'nl-calendar-lowercase');
    assert.equal(first.status, 0, first.stderr);
    const j = JSON.parse(readFileSync(save, 'utf8'));
    assert.equal(j.languages.nl.files, 2, 'c.txt holds only a repeated paragraph');
    // One-letter words are not checked: 6 + 4 words in a.txt, 5 in b.txt.
    assert.equal(j.languages.nl.words, 14);
    assert.equal(j.languages.nl.unknownWordLines, 1);
    assert.equal(j.languages.nl.likelyErrorLines, 1);
    assert.equal(j.languages.nl.rules['nl-calendar-lowercase'], 1);
    assert.equal(j.languages.nl.errors, 0);
    assert.deepEqual(j.gold.nl, { errorWords: [1, 2], errorWordsLikely: [1, 2], correctWords: [0, 1], correctWordsLikely: [0, 1], errorFragments: [1, 1] });
    assert.match(first.stdout, /«Maandag» is er een fietz/, 'the hit points at the word');
    const second = run(data, '--lang', 'nl', '--compare', save);
    assert.match(second.stdout, /compare: no differences/);
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
});
