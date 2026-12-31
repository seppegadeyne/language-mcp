// The compact default report of check_dutch_b1_text and its "full" variant.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { parseReport } from './eval/usage-corpus.js';

const client = new Client({ name: 'b1-report-test', version: '1.0.0' });

async function call(name: string, args: Record<string, unknown>): Promise<string> {
  const result = await client.callTool({ name, arguments: args });
  const body = (result.content as Array<{ type: string; text?: string }>).map((c) => c.text ?? '').join('\n');
  assert.ok(!result.isError, body);
  return body;
}
const check = (text: string, args: Record<string, unknown> = {}) => call('check_dutch_b1_text', { text, ...args });

/** The lines under a heading, up to the next line that is not a list item. */
function block(out: string, heading: string): string[] {
  const lines = out.split('\n');
  const at = lines.findIndex((l) => l.startsWith(heading));
  if (at < 0) return [];
  const end = lines.findIndex((l, i) => i > at && !l.startsWith('- '));
  return lines.slice(at + 1, end < 0 ? undefined : end);
}

/** Every `@n: "quote"` must point at the quoted text (line breaks read as spaces). */
function assertQuotes(out: string, text: string): number {
  const quotes = [...out.matchAll(/@(\d+): "(.*)"$/gm)];
  for (const [, at, quoted] of quotes) {
    const found = text.slice(Number(at)).replace(/\s+/g, ' ');
    assert.ok(found.startsWith(quoted.replace(/…$/, '')), `@${at} ${quoted} != ${found.slice(0, 100)}`);
  }
  return quotes.length;
}

const LONG = 'De klant die een aanvraag indient bij onze dienst krijgt na enkele weken een uitgebreid antwoord met alle voorwaarden en prijzen van het project.';
const SAMPLE = [
  'Wij helpen je graag verder.',
  'De nieuwe dakgoot wordt door onze ploeg geplaatst op de dag die je zelf kiest in overleg met de planner van het bedrijf.',
  'Thans is de offerte verzonden.',
  'Wellicht kunt u de splitsing onder de loep nemen.',
  LONG,
].join(' ');

describe('check_dutch_b1_text compact report', { timeout: 60000 }, () => {
  before(async () => {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      stderr: 'pipe',
    }));
  });
  after(async () => { await client.close(); });

  it('has the title, input, context, and figures lines, and no full-report blocks', async () => {
    const out = await check(SAMPLE, { context: 'demo' });
    const lines = out.split('\n');
    assert.equal(lines[0], 'Dutch B1 simplicity check (B1 proxies, not a validated B1 verdict)');
    assert.match(lines[1], /^Input: inline text, /);
    assert.equal(lines[2], 'Context: demo');
    assert.match(lines[3], /^Flesch-Douma: -?[\d.]+ \((?:easier than |harder than |much harder than )?B1; target 60-70\)$/);
    assert.match(lines[4], /^\d+ words, 5 sentences, avg [\d.]+; 2 over 15 words, 2 over 20; 0 of 1 paragraphs over 150 words \(@ = position in the input\)$/);
    assert.equal(lines.filter((l) => l === '').length, 0);
    for (const gone of [/ARI/, /LIX/, /Brouwer/, /Nominalization/, /Long words/, /Details:/, /Zipf/, /WordNet/, /try:/]) {
      assert.doesNotMatch(out, gone);
    }
  });

  it('lists the longest sentences, longest first, at the right positions', async () => {
    const out = await check(SAMPLE);
    assert.match(out, /^Longest sentences \(2 over 20 words; split first\):$/m);
    const items = block(out, 'Longest sentences');
    assert.deepEqual(items.map((l) => Number(l.match(/^- (\d+) words/)![1])), [24, 23]);
    assert.ok(items[0].startsWith(`- 24 words @${SAMPLE.indexOf('De klant')}: "De klant die`));
    assert.ok(items[1].startsWith(`- 23 words @${SAMPLE.indexOf('De nieuwe')}: "De nieuwe`));
    assert.ok(assertQuotes(out, SAMPLE) >= 4);
  });

  it('shows at most five long sentences and keeps the total in the heading', async () => {
    const text = Array.from({ length: 7 }, () => LONG).join(' ');
    const out = await check(text);
    assert.match(out, /^Longest sentences \(7 over 20 words/m);
    assert.equal(block(out, 'Longest sentences').length, 5);
  });

  it('sorts passive findings high first and quotes their sentence', async () => {
    const text = 'Gisteren was het droog. De offerte is verzonden. Daarna wordt de dakgoot geplaatst door onze ploeg.';
    const out = await check(text);
    assert.match(out, /^Passive voice \(2; high = worden, low = zijn, may be a state\):$/m);
    assert.deepEqual(block(out, 'Passive voice'), [
      `- "wordt geplaatst" [high] @${text.indexOf('Daarna')}: "Daarna wordt de dakgoot geplaatst door onze ploeg."`,
      `- "is verzonden" [low] @${text.indexOf('De offerte')}: "De offerte is verzonden."`,
    ]);
  });

  it('caps passive findings at 15', async () => {
    const out = await check(Array.from({ length: 18 }, () => 'De brief wordt verzonden.').join(' '));
    const items = block(out, 'Passive voice (18;');
    assert.equal(items.length, 16);
    assert.equal(items[15], '- ...and 3 more');
  });

  it('lists wording, filler words, and idioms with their own positions and caps', async () => {
    const out = await check(SAMPLE);
    assert.deepEqual(block(out, 'Formal or vague wording (1):'), [`- "Thans" → nu @${SAMPLE.indexOf('Thans')}`]);
    assert.deepEqual(block(out, 'Filler words (1):'), [`- "Wellicht" → misschien @${SAMPLE.indexOf('Wellicht')}`]);
    assert.deepEqual(block(out, 'Idioms (1):'), [`- "onder de loep nemen" → goed bekijken @${SAMPLE.indexOf('onder de loep')}`]);

    const many = await check(`${'Thans. '.repeat(22)}${'Wellicht. '.repeat(12)}${'Onder de loep nemen. '.repeat(11)}`);
    assert.equal(block(many, 'Formal or vague wording (22):').at(-1), '- ...and 2 more');
    assert.equal(block(many, 'Formal or vague wording (22):').length, 21);
    assert.equal(block(many, 'Filler words (12):').at(-1), '- ...and 2 more');
    assert.equal(block(many, 'Idioms (11):').at(-1), '- ...and 1 more');
  });

  it('keeps the note of a wording rule', async () => {
    assert.match(await check('Wij verstrekken het formulier.'), /^- "verstrekken" → geven, versturen @4 — keep /m);
  });

  it('shows rare words on one line, rarest first, without Zipf values', async () => {
    const text = 'Wij zagen de vergadering en de splitsing.';
    const out = await check(text, { rare_word_zipf_max: 5 });
    const line = out.split('\n').find((l) => l.startsWith('Rare words'))!;
    assert.equal(line, `Rare words (3): splitsing @${text.indexOf('splitsing')}, vergadering @${text.indexOf('vergadering')}, zagen @4`);
    assert.doesNotMatch(await check(text, { rare_word_zipf_max: 4 }), /vergadering/);
  });

  it('shows eight rare words and the total', async () => {
    const out = await check('De splitsing, trilling, natrium, audit, werkdagen, klantenservice, vergadering, ondersteuning, levering en betaling.', { rare_word_zipf_max: 7 });
    const [, total, list] = out.match(/^Rare words \((\d+), showing 8\): (.+)$/m)!;
    assert.ok(Number(total) > 8);
    assert.equal(list.split(', ').length, 8);
  });

  it('skips words with a capital in mid-sentence, also where they start a sentence', async () => {
    const text = 'Splitsing is nodig. Vraag het aan Splitsing. Vergadering begint.';
    const out = await check(text, { rare_word_zipf_max: 5 });
    assert.doesNotMatch(out, /Rare words[^\n]*splitsing/);
    // A capital at the start of a sentence alone does not make a name.
    assert.match(out, new RegExp(`Rare words[^\\n]*vergadering @${text.indexOf('Vergadering')}`));
    // The full list keeps every rare word.
    assert.match(await check(text, { rare_word_zipf_max: 5, detail: 'full' }), /- "splitsing" \(Zipf [\d.]+, 2x, @0\)/);
  });

  it('reports wrong u-forms with up to ten positions', async () => {
    const out = await check('Bel u ons. '.repeat(13));
    const at = Array.from({ length: 10 }, (_, i) => `@${i * 11 + 4}`).join(', ');
    assert.ok(out.includes(`Address: 13x u-form, expected je (${at}, and 3 more)`), out);
  });

  it('reports the address form for voice je, voice u, and mixed text', async () => {
    const text = 'Je kiest zelf. Daarna krijgt u uw bon.';
    assert.ok((await check(text)).includes(`Address: 2x u-form, expected je (@${text.indexOf('u uw')}, @${text.indexOf('uw')}); also 1x je-form`));
    assert.ok((await check(text, { voice: 'u' })).includes('Address: 1x je-form, expected u (@0); also 2x u-form'));
    assert.match(await check('Je krijgt je bon.'), /^Address: OK \(expected je; 0 u-forms, 2 je-forms\)$/m);
    assert.match(await check('U krijgt uw bon.', { voice: 'u' }), /^Address: OK \(expected u; 2 u-forms, 0 je-forms\)$/m);
  });

  it('drops empty sections and says when there are no findings', async () => {
    const out = await check('Ik heb een kat en een hond.');
    assert.deepEqual(out.split('\n').slice(2), [
      'Flesch-Douma: n/a (sample below 50 words / fewer than 3 sentences)',
      '7 words, 1 sentences, avg 7; 0 over 15 words, 0 over 20; 0 of 1 paragraphs over 150 words',
      'Address: OK (expected je; 0 u-forms, 0 je-forms)',
      'No findings.',
    ]);
  });

  it('applies every threshold to the figures and the sections', async () => {
    const out = await check(SAMPLE, { warn_sentence_words: 3, max_sentence_words: 4, max_para_words: 10, flesch_douma_min: 75 });
    assert.match(out, /target 75 or higher/);
    assert.match(out, /; 5 over 3 words, 5 over 4; 1 of 1 paragraphs over 10 words/);
    assert.match(out, /^Longest sentences \(5 over 4 words/m);
  });

  it('adds the details block with detail "full" and keeps the compact part', async () => {
    const compact = await check(SAMPLE);
    assert.equal(await check(SAMPLE, { detail: 'compact' }), compact);
    const full = await check(SAMPLE, { detail: 'full' });
    assert.ok(full.startsWith(`${compact}\n\nDetails:\n`));
    const details = full.slice(compact.length);
    for (const part of [/- ARI: /, /- LIX: /, /- Brouwer Leesindex: /, /- Long words \(>=4 syllables\): \d+%/,
      /- Rare words: \d+ \(\d+% of known words; \d+ in table\)/, /- "splitsing" \(Zipf [\d.]+, 1x, @\d+\)/, /Nominalization density: /, /  Top: /]) {
      assert.match(details, part);
    }
    assert.match(await check('Ik heb een kat.', { detail: 'full' }), /- No rare words below Zipf 3\./);
  });

  it('keeps positions exact after CRLF breaks, soft wraps, and a URL inside the sentence', async () => {
    const text = `Kort.\r\n\r\nDe gegevens worden via https://example.com/een/pad verzonden\nnaar de klant.\r\n${LONG}\r\n`;
    const out = await check(text);
    assert.ok(out.includes(`"worden verzonden" [high] @${text.indexOf('De gegevens')}: "De gegevens worden via https://example.com`), out);
    assert.ok(out.includes(`- 24 words @${text.indexOf('De klant')}: `), out);
    assert.ok(assertQuotes(out, text) >= 2);
  });

  it('keeps positions exact in NFD text', async () => {
    const text = `Eén café in Brussel. ${LONG} Thans wordt de coördinatie geregeld. Één vraag voor u.`.normalize('NFD');
    const out = await check(text);
    assert.ok(out.includes(`"Thans" → nu @${text.indexOf('Thans')}`), out);
    assert.ok(out.includes(`(@${text.indexOf(' u.') + 1})`), out);
    assert.ok(assertQuotes(out, text) >= 2);
  });

  it('usage-corpus reads the compact headings under the old section names', async () => {
    const parsed = parseReport(await check(SAMPLE), false);
    const sections = Object.fromEntries(parsed.sections);
    assert.equal(sections['Longest sentences'], 2);
    assert.equal(sections['Passive voice'], 2);
    assert.equal(sections['Jargon and vague wording'], 1);
    assert.equal(sections['Filler words'], 1);
    assert.equal(sections['Idioms'], 1);
    const total = Number((await check(SAMPLE)).match(/^Rare words \((\d+)/m)![1]);
    assert.equal(sections['Word frequency'], total);
  });

  it('leaves the US English B1 report unchanged', async () => {
    const text = 'The customer must receive the invoices before the end of the month. The payment is processed within five working days and the delivery follows. In order to help you, we utilize a new system each quarter.';
    assert.equal(await call('check_us_english_b1_text', { text }), ENGLISH_SNAPSHOT);
  });
});

const ENGLISH_SNAPSHOT = `US English B1 plain-language check (B1 proxies, not a validated B1 verdict)
Input: inline text, 203 code points, input_sha256 a130561a8031bd4d59538227506c91161c3fd6d61526ed257d9840e2899bc8a0

Readability:
- Flesch Reading Ease / Flesch-Kincaid: n/a (sample below 50 words / fewer than 3 sentences; formulas unstable on short samples)
- Words: 36, sentences: 3, avg 12 words/sentence
- Sentences over 20 words: 0 (0 over 25)
- Complex words (>=3 syllables): 11%
- Paragraphs: 1 (0 over 150 words)

Passive voice (review flags, not verdicts):
- "is processed" — "The payment is processed within five working days and the delivery follows." (position 68)

Jargon and buzzwords (plain alternatives):
- "utilize" → use (position 169)

Wordy phrases:
- "In order to" → to (position 144)

Nominalization density: 0 per 100 words

Reader address: third-person references to the reader 1x (first at position 0): the customer (1x) — address the reader as "you" where they are the audience; "you" used 1x.`;
