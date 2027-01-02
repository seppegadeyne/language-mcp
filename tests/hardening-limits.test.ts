// Time and size stay bounded for unusual input.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { findB1HitsFr } from '../src/b1rules-fr';
import { hunspellCheck, hunspellRejected } from '../src/hunspell';
import { hunspellMorph } from '../src/passive';
import { InputError } from '../src/source';
import { scanTerms } from '../src/terms';
import { checkTranslation, GlossaryError, MAX_FINDINGS, MAX_ROWS, MAX_VARIANT_LENGTH, MAX_VARIANTS, parseGlossary } from '../src/translation';

/** The time limits are far above a normal run: they only catch growth that is not linear. */
function within<T>(ms: number, run: () => T): T {
  const start = performance.now();
  const result = run();
  const took = performance.now() - start;
  assert.ok(took < ms, `took ${Math.round(took)} ms`);
  return result;
}
/** A different five-letter word for every number. */
const word = (i: number): string => {
  let s = '';
  for (let k = 0; k < 5; k++, i = Math.floor(i / 26)) s += String.fromCharCode(97 + (i % 26));
  return s;
};

describe('protected terms', () => {
  it('count skipped spaces as work', () => {
    const terms = Array.from({ length: 100 }, (_, i) => `${'a'.repeat(i + 1)} b`);
    const spaces = ' '.repeat(400_000);
    assert.throws(() => scanTerms(`${'a'.repeat(100)}${spaces}c`, terms, ' ', () => undefined), InputError);
    let hits = 0;
    scanTerms(`a${spaces}b`, terms, ' ', () => hits++);
    assert.equal(hits, 1);
  });
});

describe('French B1 rules', () => {
  it('stay linear with one endless word after a phrase', () => {
    const text = `procéder à la ${'a'.repeat(1_000_000)} ${'afin de '.repeat(60_000)}`;
    assert.equal(within(3000, () => findB1HitsFr(text)).length, 60_001);
    assert.equal(findB1HitsFr('Il faut procéder à la vérification.').length, 1);
  });

  it('take more phrases than a call takes arguments', () => {
    assert.equal(findB1HitsFr('afin de '.repeat(250_000)).length, 250_000);
  });
});

describe('morphology', () => {
  it('compares a word as text, also when it is very long', async () => {
    assert.equal((await hunspellMorph(['gemaakt'])).get('gemaakt')!.ownSt, true);
    assert.equal((await hunspellMorph(['gebruikte'])).get('gebruikte')!.ownSt, false);
    const long = 'a'.repeat(1_000_000);
    assert.deepEqual((await hunspellMorph([long])).get(long), { tags: new Set(), flags: new Set(), ownSt: false, stems: [] });
  });
});

describe('very long words', () => {
  it('count as unknown in every hunspell run, and the other words keep their own answer', { timeout: 15_000 }, async () => {
    const long = `a${'’'.repeat(400_000)}a`;
    const words = ['huis', long, 'woordd', 'tafel'];
    for (const prepassMin of [25, 0]) {
      const { results } = await hunspellCheck(words, 'nl', prepassMin);
      assert.deepEqual(words.map((w) => results.get(w)!.correct), [true, false, false, true]);
    }
    assert.deepEqual([...await hunspellRejected(words, 'nl')].sort(), [long, 'woordd'].sort());
    const morph = await hunspellMorph(['huis', long, 'gebruikte']);
    assert.deepEqual(morph.get(long)!.stems, []);
    assert.deepEqual(morph.get('gebruikte')!.stems, (await hunspellMorph(['gebruikte'])).get('gebruikte')!.stems);
  });
});

describe('large glossaries', () => {
  const variants = (i: number) => [`${word(i * 7)} ${word(i * 3)}`, `${word(i * 11)}k`];
  const rows = Array.from({ length: MAX_ROWS }, (_, i) => `${variants(i).join(' | ')}\t${word(i)}q\tz${word(i)}`);
  const text = (f: (i: number) => string) => rows.map((_, i) => `${f(i)}.${i % 10 === 9 ? '\n\n' : ' '}`).join('');

  it('are fast when every row occurs in the text', () => {
    const source = text((i) => variants(i)[0]);
    const target = text((i) => (i % 2 ? `${word(i)}q` : `z${word(i)}`));
    const report = within(3000, () => checkTranslation(source, target, parseGlossary(rows.join('\n'))));
    assert.ok(report.aligned);
    assert.equal(report.termOccurrences, MAX_ROWS);
    assert.deepEqual(report.counts, { 'tr-term-missing': MAX_ROWS / 2, 'tr-term-avoid': MAX_ROWS / 2, 'tr-number-mismatch': 0, 'tr-sentence-count': 0 });
  });

  it('keep the first findings in text order and count the rest', () => {
    const blocks = 22_000;
    const source = Array.from({ length: blocks }, (_, i) => variants(i % MAX_ROWS)[0]).join('\n\n');
    const target = Array.from({ length: blocks }, (_, i) => `z${word(i % MAX_ROWS)}`).join('\n\n');
    const report = within(8000, () => checkTranslation(source, target, parseGlossary(rows.join('\n'))));
    assert.equal(report.counts['tr-term-missing'], blocks);
    assert.equal(report.counts['tr-term-avoid'], blocks);
    assert.equal(report.findings.length, MAX_FINDINGS);
    assert.deepEqual(report.findings.map((f) => f.block), Array.from({ length: MAX_FINDINGS }, (_, i) => Math.floor(i / 2) + 1));
  });

  it('stop with a clear error when the variants nest in each other', () => {
    const nested = Array.from({ length: 50 }, (_, i) => `${Array(i + 2).fill('a').join(' ')}\tbb`).join('\n');
    assert.throws(() => checkTranslation('a '.repeat(500_000), 'b', parseGlossary(nested)), /too many overlapping places/);
  });

  it('have limits, and every error names the line and never the content', () => {
    const secret = 'SECRETVALUE';
    const bad: Array<[string, RegExp]> = [
      [[...rows, `${secret}\tx1`].join('\n'), new RegExp(`^glossary line ${MAX_ROWS + 1}: past the limit of ${MAX_ROWS} rows$`)],
      [`dak\t${Array.from({ length: MAX_VARIANTS + 1 }, (_, i) => `${secret}${i}`).join('|')}`, /^glossary line 1: a cell has more than/],
      [`dak\ttoit\n${secret.repeat(MAX_VARIANT_LENGTH)}\ttoit`, /^glossary line 2: a variant is longer than/],
      [`${secret}\tb`, /^glossary line 1: a variant is shorter/],
      [`${secret}\tb1\n${secret}\tb2`, /^glossary line 2: a source variant is already on line 1/],
      [`dak\t${secret}\t${secret}`, /^glossary line 1: the same form is both/],
      [secret, /^glossary line 1: a row needs/],
    ];
    for (const [tsv, message] of bad) {
      assert.throws(() => parseGlossary(tsv), (e: Error) => {
        assert.ok(e instanceof GlossaryError);
        assert.match(e.message, message);
        assert.doesNotMatch(e.message, /SECRET/i);
        return true;
      });
    }
  });
});
