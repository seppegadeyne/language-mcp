// Finnish layers take linear time, and the output of the external tools has a limit.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findPerFi } from '../src/b1wording-fi';
import { findFinnishSpellingIssues } from '../src/finnish-spelling';
import { analyzeProse } from '../src/prose';
import { voikkoGrammar } from '../src/voikko';
import { inTime } from './helpers/child';
import { startServer, writeFakeVoikko } from './helpers/mcp';

const dir = mkdtempSync(path.join(os.tmpdir(), 'language-mcp-bounded-fi-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const fakeDir = (name: string) => {
  const d = path.join(dir, name);
  mkdirSync(d);
  return d;
};

describe('the Finnish rules', () => {
  for (const [name, code] of [
    ['a weekday and a run of spaces', `'Tulen on Maanantai' + ' '.repeat(2_000_000) + '.'`],
    ['digit groups', `'111 '.repeat(500_000) + 'x'`],
    ['decimals before a percent sign', `'1.5% '.repeat(200_000)`],
  ]) {
    it(`1 to 2 MB of ${name}`, () => inTime(['finnish-spelling.ts'], `m.findFinnishSpellingIssues(${code});`, 5000));
  }

  it('1 MB of per after per in one sentence', () => inTime(['b1wording-fi.ts', 'prose.ts'],
    `m.findPerFi(m.analyzeProse('per talo '.repeat(110_000), 'fi').sentences);`, 5000));

  it('keeps the findings of ordinary text', () => {
    const found = (t: string) => findFinnishSpellingIssues(t).map((h) => `${h.matched} → ${h.suggestion}`);
    assert.deepEqual(found('Hinta on 1 000 000€ ja alennus 2.5%, eli 3.5 kg.'), ['1 000 000€ → 1 000 000 €', '2.5% → 2,5 %', '3.5 → 3,5']);
    assert.deepEqual(found('Tulemme taas Maanantaina   kotiin, kun työ on valmis.'), ['Maanantaina → maanantaina']);
    assert.deepEqual(found('Ravintola Maanantai   Helsinki on auki.'), []);
    const per = (t: string) => findPerFi(analyzeProse(t, 'fi').sentences).map((h) => h.matched);
    assert.deepEqual(per('Hinta on 10 euroa per henkilö ja 5 € per talo.'), ['per henkilö', 'per talo']);
    assert.deepEqual(per('Yksi henkilö per talo.'), []);
  });

  it('reports only the last six groups of a longer number, next to its sign', () => {
    assert.deepEqual(findFinnishSpellingIssues(`${'111 '.repeat(8)}111%`).map((h) => h.matched), [`${'111 '.repeat(5)}111%`]);
  });
});

describe('the output of the Voikko tools', { timeout: 120_000 }, () => {
  it('a tool that prints without end gives an error, and the next call is answered', async () => {
    const bin = writeFakeVoikko(fakeDir('flood'), {
      spell: `
        const words = lines();
        if (!words.includes('tulva')) process.stdout.write(words.map((w) => 'C: ' + w + '\\n').join(''));
        else { const block = Buffer.alloc(1 << 20, 'A(tulva):1:BASEFORM=tulva\\n'); const more = () => { while (process.stdout.write(block)); process.stdout.once('drain', more); }; process.stdout.on('error', () => process.exit(0)); more(); }`,
    });
    const server = await startServer({ LANGUAGE_MCP_VOIKKO_BIN_DIR: bin });
    try {
      const flood = await server.call('check_finnish_text', { text: 'Tässä tulva on.' });
      assert.equal(flood.isError, true);
      assert.match(flood.text, /voikkospell gave too much output; stopped/);
      const next = await server.call('check_finnish_text', { text: 'Kissa istuu.' });
      assert.equal(next.isError, false, next.text);
    } finally {
      await server.close();
    }
  });
});

it('voikkogc gets a run of one sign in pieces of at most 400, and positions after it stay right', async () => {
  const bin = writeFakeVoikko(fakeDir('run'), {});
  const gc = path.join(bin, 'voikkogc');
  writeFileSync(gc, readFileSync(gc, 'utf8').replace('map((p, i) => {', 'map((p, i) => {\n  if (/-{401}/.test(p)) process.exit(1);'));
  const previous = process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR;
  process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR = bin;
  try {
    const text = `Talo${'-'.repeat(200_000)}talo on on tässä.`;
    const [found] = await voikkoGrammar([text]);
    assert.deepEqual(found!.map((f) => text.slice(f.start, f.end)), ['on on']);
  } finally {
    if (previous === undefined) delete process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR;
    else process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR = previous;
  }
});

describe('grammar findings beside rule findings', { timeout: 120_000 }, () => {
  let server: Awaited<ReturnType<typeof startServer>>;
  before(async () => { server = await startServer({ LANGUAGE_MCP_VOIKKO_BIN_DIR: writeFakeVoikko(fakeDir('pairs')) }); });
  after(() => server.close());

  it('drops only the grammar findings that overlap a rule finding', async () => {
    const r = await server.call('check_finnish_text', { text: 'Se on on 20% 20% ja nyt nyt. Tule tule 5% 6%.' });
    assert.match(r.text, /"on on" → "on"/);
    assert.match(r.text, /"nyt nyt" → "nyt"/);
    assert.doesNotMatch(r.text, /"20% 20%" →/);
    assert.equal(r.text.match(/\[fi-grammar-/g)?.length, 2, r.text);
  });

  it('1 MB with very many of both takes seconds, not minutes', async () => {
    const start = performance.now();
    const r = await server.call('check_finnish_text', { text: 'on on on on 20% \n'.repeat(60_000) });
    const ms = performance.now() - start;
    assert.match(r.text, /^Finnish spell check/);
    assert.match(r.text, /\[fi-grammar-/);
    assert.ok(ms < 8000, `${Math.round(ms)} ms`);
  });
});
