// Suggestions have one time budget per check, and they never cost the verdict of a word.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { triageDutch } from '../src/dutch-triage';
import { hunspellCheck } from '../src/hunspell';

describe('a slow or failing hunspell', { timeout: 120_000 }, () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'language-mcp-suggest-'));
  const pids = path.join(dir, 'pids');
  const PATH = process.env.PATH;
  before(() => {
    // Words with x are unknown. A suggestion takes 0.3 s; a run with "xfail" ends at once, and one with "xhang" never ends.
    writeFileSync(path.join(dir, 'hunspell'), `#!${process.execPath}
      const fs = require('node:fs');
      fs.appendFileSync(${JSON.stringify(pids)}, process.pid + '\\n');
      const mode = process.argv.at(-1);
      const words = fs.readFileSync(0, 'utf8').split('\\n').slice(0, -1).map((w) => w.replace(/^\\^/, ''));
      const wait = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
      if (words.some((w) => w.startsWith('xfail' + mode))) process.exit(1);
      if (words.some((w) => w.startsWith('xhang' + mode))) wait(60_000);
      if (mode === '-L') fs.writeSync(1, words.filter((w) => /x/i.test(w)).map((w) => w + '\\n').join(''));
      else for (const w of words) {
        if (!w.includes('x')) { fs.writeSync(1, '*\\n\\n'); continue; }
        wait(300);
        fs.writeSync(1, '& ' + w + ' 1 0: beter\\n\\n');
      }`);
    chmodSync(path.join(dir, 'hunspell'), 0o755);
    process.env.PATH = `${dir}${path.delimiter}${PATH}`;
  });
  after(() => {
    process.env.PATH = PATH;
    rmSync(dir, { recursive: true, force: true });
  });
  const timed = async <T>(ms: number, run: () => Promise<T>): Promise<T> => {
    writeFileSync(pids, '');
    const start = performance.now();
    const result = await run();
    const took = performance.now() - start;
    assert.ok(took < ms, `${Math.round(took)} ms`);
    await new Promise((resolve) => setTimeout(resolve, 200));
    for (const pid of readFileSync(pids, 'utf8').trim().split('\n')) assert.throws(() => process.kill(Number(pid), 0), /ESRCH/, 'a run is still busy');
    return result;
  };

  it('lists all 200 unknown words, and counts those without suggestions', async () => {
    const words = Array.from({ length: 200 }, (_, i) => `x${i}`);
    const { results, suggestionsOmitted } = await timed(10_000, () => hunspellCheck([...words, 'huis'], 'nl'));
    assert.equal(results.get('huis')!.correct, true);
    assert.ok(words.every((w) => results.get(w)!.correct === false));
    const answered = words.filter((w) => results.get(w)!.suggestions[0] === 'beter').length;
    assert.ok(answered > 4, `${answered} with suggestions`);
    assert.equal(answered + suggestionsOmitted, 200);
  });

  it('a small check that runs out of time still judges every word', async () => {
    const { results, suggestionsOmitted } = await timed(10_000, () => hunspellCheck(['huis', 'xa', 'xhang-a', 'tafel'], 'nl'));
    assert.deepEqual([...results.values()].map((r) => [r.word, r.correct]), [['huis', true], ['tafel', true], ['xa', false], ['xhang-a', false]]);
    assert.equal(suggestionsOmitted, 2);
  });

  it('a failed run stops the others at once', async () => {
    const words = Array.from({ length: 100 }, (_, i) => `${i === 99 ? 'xfail' : 'xhang'}-a${i}`);
    const { results, suggestionsOmitted } = await timed(4000, () => hunspellCheck(words, 'nl'));
    assert.equal([...results.values()].filter((r) => !r.correct).length, 100);
    assert.equal(suggestionsOmitted, 100);
    const unknown = Array.from({ length: 60 }, (_, i) => ({ word: `${i === 59 ? 'xfail' : 'xhang'}-L${i}`, suggestions: [], count: 1, first_index: i }));
    const long = Array.from({ length: 40 }, (_, i) => ({ ...unknown[0], word: `${String.fromCharCode(97 + (i % 26), 97 + (i >> 4))}bcdefghijklmnopqrstuvwxyz` }));
    await timed(4000, () => assert.rejects(triageDutch([...unknown, ...long], new Set()), /exited with 1/));
  });

  it('an error of the word check itself is still an error', async () => {
    await assert.rejects(hunspellCheck(['xfail-L', ...Array.from({ length: 30 }, (_, i) => `a${i}`)], 'nl'), /hunspell -L exited with 1/);
  });
});
