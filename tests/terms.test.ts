import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { protectText } from '../src/dutch-spelling';
import { nameCandidates } from '../src/name-compound-fi';
import { occurrences, protectedForms, type SpellLang } from '../src/protected-forms';
import { MAX_FILE_TERMS, MAX_TERM_LENGTH, parseTerms } from '../src/terms';
import { InputError } from '../src/source';
import * as loops from './helpers/term-loops';

const LANGS: SpellLang[] = ['nl', 'en_US', 'fr', 'fi'];
const starter = path.resolve(__dirname, '../templates/project-terms.txt');

describe('one scan for all protected terms', () => {
  const same = (text: string, terms: string[]) => {
    const context = JSON.stringify({ text, terms });
    assert.equal(protectText(text, terms), loops.maskTerms(text, terms), context);
    for (const lang of LANGS) assert.deepEqual(occurrences(text, terms, lang), loops.occurrences(text, terms, lang), `${lang} ${context}`);
    assert.deepEqual(nameCandidates(text, terms), loops.nameCandidates(text, terms), context);
  };

  it('keeps the outcome of the old loops where terms overlap', () => {
    const text = 'Acme Dak Systeem';
    same(text, ['Acme Dak', 'Dak Systeem']);
    // The spelling check covers both terms; the rule layer hides the first one of the list.
    assert.deepEqual(occurrences(text, ['Acme Dak', 'Dak Systeem'], 'nl'), [[0, 8], [5, 16]]);
    assert.equal(protectText(text, ['Acme Dak', 'Dak Systeem']), `${'\0'.repeat(8)} Systeem`);
    assert.equal(protectText(text, ['Dak Systeem', 'Acme Dak']), `Acme ${'\0'.repeat(11)}`);
    same(text, ['Acme', 'Acme Dak', 'Acme Dak Systeem']);
    same(text, ['Acme Dak Systeem', 'Acme Dak', 'Acme']);
    // An earlier term makes a word boundary for a later one.
    same('C++x Acme+ ++C', ['C', 'Acme', '+', '++', 'x']);
    same('a a a a', ['a a', 'a']);
    same('één e\u0301e\u0301n Vol\u00ADtiq Voltiq acme', ['één', 'Voltiq', 'Acme', 'Vol\u00ADtiq']);
  });

  it('gives the same result as the old loops on generated texts', () => {
    const pieces = ['Acme', 'Dak', 'Systeem', 'Volt', 'Voltiq', 'acme', 'dak', 'avain', 'a', 'A', 's', 'n', 'é', 'e\u0301', 'É', '-', '-', "'", '’', '‘', ' ', ' ', ' ', ' ',
      '  ', '\t', '\u00a0', '\u202f', '.', '+', '(', ')', '[', '*', '\\', '$', '^', '|', '?', '{2}', '\u00ad', '😀', '\n', '\r\n', '1', '_', ':', '\ufeff', "d'", 'in',
      ' avain', ' avain', ' dak', 'Acme avain', 'Acme Dak avain', 'Voltiq '];
    let seed = 21;
    const random = (n: number) => {
      seed = (seed * 48271) % 2147483647; // stays below 2^53, so the sequence does not collapse
      return Math.floor((seed / 2147483647) * n);
    };
    const make = (n: number) => Array.from({ length: 1 + random(n) }, () => pieces[random(pieces.length)]);
    let masked = 0;
    let names = 0;
    const seen = new Set<string>();
    for (let round = 0; round < 5_000; round++) {
      const parts = make(24);
      const text = parts.join('');
      const terms = Array.from({ length: 1 + random(8) }, () => {
        if (random(4) === 0) return make(3).join('');
        const from = random(parts.length);
        return parts.slice(from, from + 1 + random(5)).join('');
      });
      seen.add(text);
      same(text, terms);
      if (protectText(text, terms) !== protectText(text, [])) masked++;
      names += nameCandidates(text, terms).filter((c) => c.protectedTerm).length;
    }
    assert.ok(seen.size > 4500 && masked > 1000 && names > 100, `the generated texts hit too little: ${seen.size}, ${masked}, ${names}`);
  });

  it('scans 20,000 words for 2,000 terms, all of them in the text, in under a second per language', async () => {
    const terms = Array.from({ length: 2000 }, (_, i) => (i % 3 ? `Acme${i}` : `Acme Dak${i}`));
    const text = Array.from({ length: 10_000 }, (_, i) => (i % 5 ? 'gewone woorden' : terms[(i / 5) % 2000])).join(' ');
    for (const lang of LANGS) {
      const start = performance.now();
      await protectedForms(text, terms, lang);
      // The French rule layer masks twice; the Finnish one masks five times and looks for names.
      for (let i = 0; i < (lang === 'fi' ? 5 : 3); i++) protectText(text, terms);
      if (lang === 'fi') nameCandidates(text, terms);
      const ms = performance.now() - start;
      assert.ok(ms < 1000, `${lang}: ${Math.round(ms)} ms`);
    }
  });
});

describe('one scan on hostile texts', () => {
  it('refuses overlapping terms that match everywhere, before memory runs out', async () => {
    const signs = Array.from({ length: 100 }, (_, i) => '.'.repeat(i + 1));
    const start = performance.now();
    for (const [text, terms] of [
      ['.'.repeat(2_000_000), signs],
      ['. '.repeat(1_000_000), signs.map((s) => s.split('').join(' '))],
      ['.'.repeat(2_000_000), [`${'.'.repeat(199)}x`]],
      ['.'.repeat(1_000_000), signs.map(() => '.')],
    ] as Array<[string, string[]]>) {
      assert.throws(() => protectText(text, terms), InputError);
      for (const lang of LANGS) await assert.rejects(protectedForms(text, terms, lang), InputError);
    }
    assert.ok(performance.now() - start < 20_000, `${Math.round(performance.now() - start)} ms`);
  });

  it('stays linear on one endless word and survives very many hits', () => {
    const start = performance.now();
    const nested = Array.from({ length: 200 }, (_, i) => 'a'.repeat(i + 1));
    protectText('a'.repeat(1_000_000), nested);
    nameCandidates('A'.repeat(1_000_000), nested.map((t) => t.toUpperCase()));
    assert.equal(protectText('Acme '.repeat(200_000), ['Acme']).trimEnd().slice(-4), '\0'.repeat(4));
    assert.ok(performance.now() - start < 5000, `${Math.round(performance.now() - start)} ms`);
  });
});

describe('the terms file', () => {
  it('treats runs of spaces in a term as one term', () => {
    assert.deepEqual(parseTerms('Acme  Solar\nAcme\u00a0Solar\nAcme \t Solar'), ['Acme Solar']);
  });

  it('takes one term per line and skips comments, empty lines, and repeats', () => {
    assert.deepEqual(parseTerms('\ufeffVoltiq\r\n\r\n  Acme Solar \t\r\n# Voltqi\r\n  # Voltqi\r\nVoltiq\r\nC#'), ['Voltiq', 'Acme Solar', 'C#']);
    assert.deepEqual(parseTerms('\ufeff# Voltqi\nVoltiq'), ['Voltiq']);
    assert.deepEqual(parseTerms('\n# only a comment\n'), []);
  });

  it('accepts the limits themselves; a repeated term does not count', () => {
    const full = Array.from({ length: MAX_FILE_TERMS }, (_, i) => `Acme${i}`);
    assert.equal(parseTerms([...full, 'Acme1', '# x'].join('\n')).length, MAX_FILE_TERMS);
    assert.equal(parseTerms('a'.repeat(MAX_TERM_LENGTH))[0].length, MAX_TERM_LENGTH);
  });

  it('parses the starter file in templates/, which says who may add a word', () => {
    const text = readFileSync(starter, 'utf8');
    assert.deepEqual(parseTerms(text), ['Voltiq', 'Acme Solar', 'AcmeFlow', 'Voltiq Dakscan']);
    assert.match(text, /# Who may add a word: a person/);
  });
});

describe('terms_path through the real MCP server', { timeout: 60000 }, () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'language-mcp-terms-'));
  const root = path.join(dir, 'root');
  mkdirSync(root);
  const write = (name: string, content: string | Buffer, folder = root) => {
    const file = path.join(folder, name);
    writeFileSync(file, content);
    return file;
  };
  const TERMS = ['Voltiq', 'Acme Solar', 'Fetch Menu', 'btw nummer'];
  const list = write('terms.txt', `\ufeff# names\r\n${TERMS.join('\r\n')}\r\n\r\nVoltiq\r\n`);
  const TEXTS = {
    check_dutch_text: "Voltiq's dak van Acme Solar, Voltiq-dak en Voltqi. Fetch Menu avain. Het btw nummer en het keuken tafel.",
    check_us_english_text: "Voltiq's roof by Acme Solar, a Voltiq-bespoke roof, and Voltqi. Fetch Menu avain.",
    check_french_text: "Le toit d'Voltiq et Acme Solar, puis Voltqi. Fetch Menu avain, que il dit btw nummer.",
    check_finnish_text: 'Tässä on Voltiqin. Fetch Menu avain. Tässä on Voltqi.',
  };
  const tools = Object.keys(TEXTS) as Array<keyof typeof TEXTS>;
  const client = new Client({ name: 'terms-test', version: '1.0.0' });
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: { ...args, ...(name === 'check_french_text' ? { grammar: 'off' } : {}) } });
    const text = (result.content as Array<{ text?: string }>).map((c) => c.text).join('\n');
    return { text, lines: text.split('\n'), isError: Boolean(result.isError) };
  };

  before(async () => {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      env: {
        ...(process.env as Record<string, string>),
        LANGUAGE_MCP_ROOTS: root,
        LANGUAGE_MCP_VOIKKO_BIN_DIR: path.resolve(__dirname, 'helpers', 'fake-voikko'),
      },
      stderr: 'pipe',
    }));
  });
  after(async () => {
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const sha = createHash('sha256').update(readFileSync(list)).digest('hex');

  it('gives the report of protected_terms plus one Terms line, with text and with path', async () => {
    for (const name of tools) {
      const text = TEXTS[name];
      const none = await call(name, { text });
      const inline = await call(name, { text, protected_terms: TERMS });
      assert.notEqual(inline.text, none.text, name);
      assert.match(inline.text, /Voltqi/, name);
      const file = write(`${name}.txt`, text);
      for (const [args, plain] of [[{ text }, inline], [{ path: file }, await call(name, { path: file, protected_terms: TERMS })]] as const) {
        const r = await call(name, { ...args, terms_path: list });
        assert.ok(!r.isError, r.text);
        assert.match(r.lines[1], /^Input: /);
        assert.equal(r.lines[2], `Terms: file ${list}, 4 terms, sha256 ${sha}`, name);
        assert.deepEqual([...r.lines.slice(0, 2), ...r.lines.slice(3)], plain.lines, name);
      }
    }
  });

  it('adds up with protected_terms', async () => {
    const half = write('half.txt', TERMS.slice(2).join('\n'));
    for (const name of tools) {
      const text = TEXTS[name];
      const all = await call(name, { text, protected_terms: TERMS });
      const both = await call(name, { text, protected_terms: TERMS.slice(0, 2), terms_path: half });
      assert.deepEqual(both.lines.filter((l) => !l.startsWith('Terms: ')), all.lines, name);
    }
  });

  it('accepts a file without terms and says 0 terms', async () => {
    for (const [name, content] of [['empty.txt', ''], ['comments.txt', '# only this\n\n']]) {
      for (const tool of tools) {
        const r = await call(tool, { text: TEXTS[tool], terms_path: write(name, content) });
        assert.ok(!r.isError);
        assert.match(r.lines[2], /^Terms: file .*, 0 terms, sha256 [0-9a-f]{64}$/);
      }
    }
    assert.match((await call('check_dutch_text', { text: 'huis', terms_path: write('one.txt', 'Voltiq') })).lines[2], /, 1 term, /);
  });

  it('refuses a bad file in every tool, checks nothing, and shows nothing from the file', async () => {
    const secret = 'SECRETVALUE';
    const outside = write('outside.txt', secret, dir);
    const link = path.join(root, 'link.txt');
    symlinkSync(outside, link);
    const many = [...Array.from({ length: MAX_FILE_TERMS }, (_, i) => `${secret}${i}`), '', `${secret}x`];
    const cases: Array<[string, RegExp]> = [
      [path.join(root, 'none.txt'), /file not found or not readable/],
      ['terms.txt', /path must be absolute/],
      [root, /not a regular file/],
      [write('binary.txt', `${secret}\0`), /looks binary/],
      [write('latin1.txt', Buffer.from(`${secret} caf\xe9`, 'latin1')), /not valid UTF-8/],
      [write('big.txt', `# ${'x'.repeat(2 * 1024 * 1024)}`), /larger than/],
      [outside, /outside the folders allowed by LANGUAGE_MCP_ROOTS/],
      [link, /outside the folders allowed by LANGUAGE_MCP_ROOTS/],
      [write('many.txt', many.join('\n')), /line 2002 is past the limit of 2,000 terms per file; nothing was checked$/],
      [write('long.txt', `Voltiq\r\n${secret.repeat(20)}`), /line 2 is longer than 200 characters; nothing was checked$/],
    ];
    for (const name of tools) {
      for (const [file, message] of cases) {
        const r = await call(name, { text: TEXTS[name], terms_path: file });
        assert.ok(r.isError, `${name} ${file}`);
        assert.equal(r.lines.length, 1, r.text);
        assert.match(r.text, /^Input error: terms_path: /);
        assert.match(r.text, message);
        assert.doesNotMatch(r.text, /SECRET|words checked/);
      }
    }
  });

  it('puts Ignored parameters between the Input line and the Terms line', async () => {
    const r = await call('check_dutch_text', { text: 'huis', terms_path: list, extra: 1 });
    assert.deepEqual(r.lines.slice(1, 4).map((l) => l.split(':')[0]), ['Input', 'Ignored parameters', 'Terms']);
  });

  it('Dutch: warns about a term that looks like an error, but still skips it', async () => {
    const text = 'Het dak is kapott.';
    const r = await call('check_dutch_text', { text, terms_path: write('wrong.txt', 'Voltiq\nkapott\nAcme Solar kapott\nPASSWORD=kapott\nDakwerk\n') });
    assert.ok(!r.isError);
    assert.deepEqual(r.lines.filter((l) => l.startsWith('Check these terms')), ['Check these terms in the file: kapott → kapot.']);
    assert.match(r.text, /1 words skipped inside protected terms/);
    assert.match(r.text, /OK: no unknown words/);
    const inline = await call('check_dutch_text', { text, protected_terms: ['kapott'] });
    assert.doesNotMatch(inline.text, /Check these terms/);
    const many = ['kapott', 'gebruikk', 'woningg', 'huizenn', 'tafell', 'stoelenn', 'fietsenn', 'keukenn', 'straatt', 'winkell', 'schooll', 'kantoorr'];
    const capped = (await call('check_dutch_text', { text, terms_path: write('wrong12.txt', many.join('\n')) })).lines.find((l) => l.startsWith('Check these terms'))!;
    assert.equal(capped.match(/→/g)?.length, 10, capped);
    assert.match(capped, /, and 2 more\.$/);
    const long = Array.from({ length: 60 }, (_, i) => `voltq${String.fromCharCode(97 + (i % 26))}x${'ab'.repeat(1 + (i % 3))}`);
    const limited = await call('check_dutch_text', { text, terms_path: write('wrong60.txt', ['kapott', ...long].join('\n')) });
    assert.match(limited.text, /kapott → kapot.*\. Only the first 48 of 61 unknown lowercase terms in the file were compared with similar words\./);
  });

  it('gives terms_path to the four spelling tools only', async () => {
    const { tools: all } = await client.listTools();
    assert.equal(all.length, 16);
    assert.deepEqual(all.filter((t) => 'terms_path' in t.inputSchema.properties!).map((t) => t.name).sort(), [...tools].sort());
    const r = await call('check_dutch_b1_text', { text: 'huis', terms_path: list });
    assert.match(r.text, /Ignored parameters: terms_path/);
  });
});
