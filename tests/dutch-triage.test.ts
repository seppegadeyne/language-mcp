// The Dutch report puts likely errors first and groups the other unknown words.
// Sorting only: no unknown word may get lost on the way.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { reviewDutchWords } from '../src/dutch-accept';
import { editDistance, lineStartWords, triageDutch, triageLines, type UnknownWord } from '../src/dutch-triage';
import { hunspellCheck } from '../src/hunspell';
import { extractWords, MAX_SPELL_WORDS } from '../src/tokenize';
import { reportedWords } from './helpers/dutch-report';

const client = new Client({ name: 'dutch-triage-test', version: '1.0.0' });

async function check(text: string): Promise<string> {
  const result = await client.callTool({ name: 'check_dutch_text', arguments: { text } });
  const out = (result.content as Array<{ text?: string }>).map((item) => item.text).join('\n');
  assert.ok(!result.isError, out);
  return out;
}

/** Each word once, in the middle of its own sentence. */
async function groupsOf(words: string[]): Promise<Record<string, string>> {
  const out = await check(words.map((w) => `Wij zien hier ${w} staan.`).join(' '));
  return Object.fromEntries(reportedWords(out).map((r) => [r.word, r.group]));
}

async function signal(wrong: string[], right: string[]) {
  const groups = await groupsOf([...wrong, ...right]);
  assert.deepEqual(wrong.map((w) => [w, groups[w]]), wrong.map((w) => [w, 'likely']));
  assert.deepEqual(right.filter((w) => groups[w] === 'likely'), []);
}

/** What the report must hold: every word the dictionary check rejects, with its count and first position. */
async function expected(text: string): Promise<string[]> {
  const { unknown } = await reviewDutchWords(text, extractWords(text, MAX_SPELL_WORDS));
  const { results } = await hunspellCheck(unknown.map((t) => t.clean), 'nl');
  const found = new Map<string, { count: number; first: number }>();
  for (const t of unknown) {
    if (results.get(t.clean)?.correct !== false) continue;
    const entry = found.get(t.clean) ?? { count: 0, first: t.index };
    entry.count++;
    found.set(t.clean, entry);
  }
  return [...found].map(([word, e]) => `${word} ${e.count} ${e.first}`).sort();
}

const got = (out: string) => reportedWords(out).map((r) => `${r.word} ${r.count} ${r.position}`).sort();

const entry = (word: string, first_index = 0, suggestions: string[] = [], count = 1): UnknownWord => ({ word, suggestions, count, first_index });

describe('Dutch triage', { timeout: 180000 }, () => {
  before(async () => {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      stderr: 'pipe',
    }));
  });
  after(async () => { await client.close(); });

  // Names, valid compounds the dictionary may lack, and English web words.
  const RIGHT = ['Voltiq', 'Zorvano', 'dakkapelmontage', 'zonnepaneelreiniger', 'deployment'];

  it('one edit from a common word', async () => {
    await signal(['vergaderign', 'gemeentte', 'offrete', 'afsrpaak', 'werkzamheden'], RIGHT);
  });

  it('missing or wrong accent and trema', async () => {
    await signal(['belgie', 'geinteresseerd', 'categorieen', 'beinvloeden', 'cooperatie'], ['Quorvex', 'Brenndal', 'dakrandafwerking', 'webhooks', 'frontend']);
  });

  it('wrong or missing linking letter', async () => {
    await signal(['stadcentrum', 'pannekoeken', 'arbeidmarkt', 'bedrijfleider', 'gezondheidzorg'], ['Kestrano', 'gevelreinigingsbedrijf', 'dakgootbeschermer', 'onboarding', 'repository']);
  });

  it('IJ and a capital the dictionary wants or refuses', async () => {
    await signal(['Ijsland', 'Ijsberg', 'nederland', 'vlaanderen', 'Oktober'], ['Plorvik', 'Xandria', 'tuinhuisfundering', 'dashboard', 'workflow']);
  });

  it('hyphen where the joined form exists, a prefix, or a wrong part', async () => {
    await signal(['anti-slip', 'multi-functioneel', 'super-snel', 'web-pagina', 'klanten-bestandd'],
      ['Voltiq-dak', 'Noord-Zorvano', 'open-source', 'drag-and-drop', 'Quorvex-software']);
  });

  it('keeps names, compounds, English, and other words in their own groups', async () => {
    const groups = await groupsOf(['Zorvano', 'iQzorp', 'deployment', 'qzxvbn']);
    assert.deepEqual(groups, { Zorvano: 'names', iQzorp: 'names', deployment: 'english', qzxvbn: 'other' });
  });

  it('puts likely errors first, strongest signal first, with three suggestions and the position in a later sentence', async () => {
    const text = 'Zorvano helpt. Daarna volgt de vergaderign met Zorvano. In belgie ook.';
    const out = await check(text);
    const lines = out.split('\n');
    const from = lines.findIndex((l) => l.startsWith('Check first (2 possible errors):'));
    assert.ok(from > 0, out);
    assert.match(lines[from + 1], new RegExp(`^- belgie → .* \\(position ${text.indexOf('belgie')}\\)$`), out);
    assert.match(lines[from + 2], new RegExp(`^- vergaderign → vergadering.* \\(position ${text.indexOf('vergaderign')}\\)$`), out);
    assert.ok(lines[from + 2].split('→')[1].split(', ').length <= 3, out);
    assert.match(lines[from + 3], /^Other unknown words \(1, mostly correct; check quickly, do not rewrite a correct word; .*\):$/);
    assert.equal(lines[from + 4], '- names: Zorvano [2x] @0');
  });

  it('gives one close suggestion in the other group only', () => {
    const word = entry('qzfi', 4, ['qz fi', 'qzfit']);
    const lines = triageLines({ likely: [], names: [word], compounds: [], english: [], other: [word] });
    assert.deepEqual(lines.slice(1), ['- names: qzfi @4', '- other: qzfi @4 (qzfit)']);
  });

  it('counts a swap as one edit', () => {
    assert.equal(editDistance('afsrpaak', 'afspraak'), 1);
    assert.equal(editDistance('dak', 'dakkapel'), 9);
  });

  it('knows which words only open a line or a sentence', () => {
    const text = 'Zorvano helpt. Quorvex ook, met Brenndal.\n- Zorvano';
    assert.deepEqual([...lineStartWords(text, extractWords(text).map((t) => ({ clean: t.clean, index: t.index })))].filter((w) => /[A-Z]/.test(w)).sort(), ['Quorvex', 'Zorvano']);
  });

  it('loses no word over many generated inputs', async () => {
    const parts = ['dak', 'goot', 'zonne', 'paneel', 'klant', 'bedrijf', 'stad', 'werk', 'fiets', 'huis'];
    const odd = ['Voltiq', 'iQzorp', 'deployment', 'Webhooks', 'belgie', 'Ijsland', 'anti-slip', 'AI-agnet', '3D-ilustratie', 'Zorvano-dak',
      'vergaderign', 'geïnteresserd'.normalize('NFD'), 'gemeen\u00adtte', 'Oktober', 'nederland', 'x'.repeat(60), "d'Voltqi", 'Kestrano’s'];
    let seed = 7;
    const pick = <T>(list: T[]) => list[(seed = (seed * 48271) % 2147483647) % list.length];
    const mangle = (w: string) => w.slice(0, 2) + w.slice(3) + pick(['', 'q', 's']);
    for (let round = 0; round < 3; round++) {
      const words = Array.from({ length: 80 }, () => pick([
        () => pick(odd), () => pick(parts) + pick(['', 's', 'en']) + pick(parts), () => mangle(pick(parts) + pick(parts)),
        () => `${pick(parts)}-${mangle(pick(parts) + pick(parts))}`, () => pick(parts),
      ])());
      const text = words.map((w, i) => (i % 7 === 0 ? `${w}.\n` : `${w} `)).join('');
      assert.deepEqual(got(await check(text)), await expected(text), text);
    }
  });

  it('lists 300 of 5,000 unique unknown words and counts the rest', async () => {
    const letters = 'bdfgklmnprstvz';
    const word = (i: number) => `qz${[0, 1, 2, 3].map((p) => letters[Math.floor(i / 14 ** p) % 14]).join('a')}`;
    const text = Array.from({ length: 5000 }, (_, i) => word(i)).join(' ');
    const out = await check(text);
    assert.match(out, /, 5000 unknown words\.$/m);
    assert.equal(reportedWords(out).length, 300);
    assert.match(out, /^- \.\.\.and 4700 more unknown words; check the text in parts$/m);
    const all = new Set(await expected(text));
    assert.ok(got(out).every((entry) => all.has(entry)));
  });

  it('adds little time for 100 unknown words', async () => {
    const words = Array.from({ length: 100 }, (_, i) => entry(`dakgootreiniging${'bdfgklmnpr'[i % 10]}${'aeiou'[i % 5]}${'stvz'[i % 4]}werk${i % 3 ? 'en' : ''}${'bdfgklmnpr'[Math.floor(i / 10)]}`, i));
    const started = performance.now();
    const groups = await triageDutch(words, new Set());
    assert.ok(performance.now() - started < 2000, // 0.2 s here; a server can be three times slower
      `${performance.now() - started} ms`);
    assert.equal(Object.values(groups).flat().length, 100);
  });

  // One hunspell process hit its 20 s time limit on this input.
  it('stays within its limits on hundreds of long compounds', async () => {
    const parts = ['stenen', 'kanten', 'planten', 'banden', 'wanden', 'honden', 'tanden', 'handen', 'randen', 'manden'];
    const words = Array.from({ length: 1000 }, (_, i) =>
      entry([0, 1, 2].map((p) => parts[Math.floor(i / 10 ** p) % 10]).join('') + parts[i % 7] + parts[i % 3] + 'q', i));
    const started = performance.now();
    const groups = await triageDutch(words, new Set());
    assert.ok(performance.now() - started < 60_000, `${performance.now() - started} ms`);
    assert.equal(Object.values(groups).flat().length, 1000);
  });

  it('stays fast and complete on 20,000 unique unknown words', async () => {
    const words = Array.from({ length: 20000 }, (_, i) => entry(`qzxv${i}`, i));
    const started = performance.now();
    const groups = await triageDutch(words, new Set());
    assert.ok(performance.now() - started < 3000, `${performance.now() - started} ms`);
    assert.equal(groups.other.length, 20000);
  });
});
