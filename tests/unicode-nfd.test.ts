// Tests for decomposed Unicode (NFD, common from macOS): both tokenizers must
// keep a word whole when a combining mark follows a letter, NFC-normalize
// `clean`, and leave `word`/`raw`, `index`/`start` and lengths untouched.
// NFD text is built in code with .normalize('NFD'), never written as raw escapes.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { extractWords } from '../src/tokenize.js';
import { analyzeProse } from '../src/prose.js';

describe('extractWords in NFD', () => {
  it('keeps NFD words whole and NFC-normalizes clean, keeping offsets of the original', () => {
    const nfc = 'Hyvää päivää. Tänään on kaunis sää.';
    const text = nfc.normalize('NFD');
    const nfcToks = extractWords(nfc);
    const toks = extractWords(text);
    assert.equal(toks.length, nfcToks.length);
    for (let i = 0; i < toks.length; i++) {
      assert.equal(toks[i].clean, nfcToks[i].clean, toks[i].clean);
      assert.equal(text.slice(toks[i].index, toks[i].index + toks[i].word.length), toks[i].word);
      assert.equal(toks[i].word.normalize('NFC'), toks[i].clean);
    }
    assert.deepEqual(toks.map((t) => t.clean), ['Hyvää', 'päivää', 'Tänään', 'on', 'kaunis', 'sää']);
  });

  it('gives the same tokens as before for text without combining marks (hand-written)', () => {
    assert.deepEqual(extractWords('De kat zit op de mat.'), [
      { word: 'De', clean: 'De', index: 0 },
      { word: 'kat', clean: 'kat', index: 3 },
      { word: 'zit', clean: 'zit', index: 7 },
      { word: 'op', clean: 'op', index: 11 },
      { word: 'de', clean: 'de', index: 14 },
      { word: 'mat', clean: 'mat', index: 17 },
    ]);
  });
});

describe('analyzeProse in NFD', () => {
  for (const lang of ['fi', 'nl'] as const) {
    it(`keeps NFD words whole (${lang})`, () => {
      const nfc = lang === 'fi' ? 'Hyvää päivää. Tänään on kaunis sää.' : 'Dat is één goed idee.';
      const text = nfc.normalize('NFD');
      const nfcResult = analyzeProse(nfc, lang);
      const result = analyzeProse(text, lang);
      assert.equal(result.sentences.length, nfcResult.sentences.length);
      for (let s = 0; s < result.sentences.length; s++) {
        const sent = result.sentences[s];
        const nfcWords = nfcResult.sentences[s].words.map((w) => w.clean);
        const words = sent.words;
        assert.deepEqual(words.map((w) => w.clean), nfcWords);
        for (let i = 0; i < words.length; i++) {
          const w = words[i];
          assert.equal(text.slice(sent.start + w.start, sent.start + w.end), w.raw);
          assert.equal(w.raw.normalize('NFC').toLowerCase(), w.clean);
        }
      }
    });
  }

  it('gives the same sentences and words as before for text without combining marks (hand-written)', () => {
    const fi = analyzeProse('Tämä on hyvä päivä.', 'fi');
    assert.deepEqual(fi.sentences.map((s) => s.text), ['Tämä on hyvä päivä.']);
    assert.deepEqual(fi.sentences[0].words.map((w) => w.clean), ['tämä', 'on', 'hyvä', 'päivä']);
    assert.deepEqual(fi.sentences[0].words.map((w) => w.start), [0, 5, 8, 13]);
    const nl = analyzeProse('De kat zit op de mat.', 'nl');
    assert.deepEqual(nl.sentences.map((s) => s.text), ['De kat zit op de mat.']);
    assert.deepEqual(nl.sentences[0].words.map((w) => w.clean), ['de', 'kat', 'zit', 'op', 'de', 'mat']);
    assert.deepEqual(nl.sentences[0].words.map((w) => w.start), [0, 3, 7, 11, 14, 17]);
  });
});

describe('NFD through the MCP server', { timeout: 120000 }, () => {
  const dutch = new Client({ name: 'nfd-dutch-test', version: '1.0.0' });
  const fi = new Client({ name: 'nfd-fi-test', version: '1.0.0' });

  before(async () => {
    const fiEnv: Record<string, string> = {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      LANGUAGE_MCP_VOIKKO_BIN_DIR: path.resolve(__dirname, 'helpers', 'fake-voikko'),
      LANGUAGE_MCP_GRAMMALECTE: 'off',
    };
    if (process.env.LANGUAGE_MCP_VOIKKO_RECORD) fiEnv.LANGUAGE_MCP_VOIKKO_RECORD = process.env.LANGUAGE_MCP_VOIKKO_RECORD;
    await Promise.all([
      dutch.connect(new StdioClientTransport({
        command: process.execPath,
        args: ['--import', 'tsx', 'src/cli.ts'],
        cwd: path.resolve(__dirname, '..'),
        stderr: 'pipe',
      })),
      fi.connect(new StdioClientTransport({
        command: process.execPath,
        args: ['--import', 'tsx', 'src/cli.ts'],
        cwd: path.resolve(__dirname, '..'),
        stderr: 'pipe',
        env: fiEnv,
      })),
    ]);
  });
  after(async () => {
    await Promise.all([dutch.close(), fi.close()]);
  });

  it('check_dutch_text reports no unknown words for NFD text', async () => {
    const result = await dutch.callTool({ name: 'check_dutch_text', arguments: { text: 'Dat is één goed idee.'.normalize('NFD') } });
    const text = (result.content as Array<{ type: string; text?: string }>).filter((i) => i.type === 'text').map((i) => i.text).join('\n');
    assert.match(text, /0 unknown words/);
  });

  it('check_finnish_text reports 0 unknown words for NFD text', async () => {
    const result = await fi.callTool({ name: 'check_finnish_text', arguments: { text: 'Hyvää päivää. Tänään on kaunis sää.'.normalize('NFD'), grammar: 'off' } });
    const text = (result.content as Array<{ type: string; text?: string }>).filter((i) => i.type === 'text').map((i) => i.text).join('\n');
    assert.match(text, /0 unknown words/);
  });

  it('reports the UTF-16 offset of a misspelling after an NFD word', async () => {
    const text = 'Hyvää päivää. Tänään on kisssa kaunis sää.'.normalize('NFD');
    const result = await fi.callTool({ name: 'check_finnish_text', arguments: { text, grammar: 'off' } });
    const out = (result.content as Array<{ type: string; text?: string }>).filter((i) => i.type === 'text').map((i) => i.text).join('\n');
    const expected = text.indexOf('kisssa');
    assert.ok(expected > 0);
    assert.match(out, new RegExp(`- kisssa → [^\\n]*\\(position ${expected}\\)`));
  });
});
