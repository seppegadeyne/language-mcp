import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const SPELLING = ['check_dutch_text', 'check_us_english_text', 'check_french_text', 'check_finnish_text'];
const FILE_ONLY = ['check_dutch_b1_text', 'check_us_english_b1_text', 'check_french_b1_text', 'check_finnish_b1_text', 'check_french_translation'];
const NETWORK = ['get_dutch_word_details', 'get_french_word_details'];
const WORD_TOOLS = ['validate_dutch_word', 'validate_us_english_word', 'validate_french_word', 'validate_finnish_word', 'get_finnish_word_details', ...NETWORK];

describe('input contract through the real MCP server', { timeout: 30000 }, () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'language-mcp-contract-'));
  const file = path.join(dir, 'tekst.txt');
  const content = 'Dit huis is groot. Dat huis is klein.';
  writeFileSync(file, content, 'utf8');

  const client = new Client({ name: 'input-contract-test', version: '1.0.0' });
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as Array<{ text?: string }>).map((c) => c.text).join('\n');
    return { text, lines: text.split('\n'), isError: Boolean(result.isError) };
  };

  before(async () => {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      stderr: 'pipe',
    }));
  });
  after(async () => {
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('says that both text and path are missing, in every check tool', async () => {
    for (const name of [...SPELLING, ...FILE_ONLY.slice(0, 4)]) {
      const r = await call(name, {});
      assert.ok(r.isError, name);
      assert.equal(r.text, 'Input error: no text and no path were passed; pass one of them.', name);
    }
  });

  it('says that both text and path were passed, also when the text is empty', async () => {
    for (const text of ['huis', '']) {
      const r = await call('check_dutch_text', { text, path: file });
      assert.ok(r.isError);
      assert.equal(r.text, 'Input error: both text and path were passed; pass exactly one.');
    }
    assert.ok(!(await call('check_dutch_text', { text: '' })).isError, 'an empty text alone is still a valid input');
  });

  it('recognizes the hash of the whole file on a range, gives the right one, and checks nothing', async () => {
    const range = { path: file, start: 0, end: 18 };
    const right = sha(content.slice(0, 18));
    const r = await call('check_dutch_text', { ...range, expected_sha256: sha(content).toUpperCase() });
    assert.ok(r.isError);
    assert.equal(r.text, `Input error: expected_sha256 ${sha(content)} is the hash of the whole file, but the call asks for range [0, 18), which has input_sha256 ${right}; pass that hash, or leave out start and end; nothing was checked`);
    assert.ok(!(await call('check_dutch_text', { ...range, expected_sha256: right })).isError);
    // The whole file as an explicit range has the hash of the file.
    assert.ok(!(await call('check_dutch_text', { path: file, start: 0, end: content.length, expected_sha256: sha(content) })).isError);
  });

  it('keeps the general message, with the actual hash, for any other mismatch', async () => {
    const wrong = 'f'.repeat(64);
    for (const [args, actual] of [
      [{ path: file }, sha(content)],
      [{ path: file, start: 0, end: 18 }, sha(content.slice(0, 18))],
      [{ text: 'huis' }, sha('huis')],
    ] as const) {
      const r = await call('check_dutch_text', { ...args, expected_sha256: wrong });
      assert.ok(r.isError);
      assert.equal(r.text, `Input error: expected_sha256 ${wrong} does not match input_sha256 ${actual}; nothing was checked`);
    }
  });

  it('names an ignored parameter under the Input line and leaves the rest of the report unchanged', async () => {
    const text = 'Het huis is kapott.';
    for (const [name, base] of [
      ['check_dutch_b1_text', { text }],
      ['check_us_english_b1_text', { text }],
      ['check_french_b1_text', { text }],
      ['check_french_translation', { source_text: 'Een zin.\n\nNog een.', text: 'Une phrase.' }],
    ] as const) {
      const plain = await call(name, base);
      const r = await call(name, { ...base, protected_terms: ['SECRETVALUE'] });
      assert.match(r.lines[1], /^Input: /, name);
      assert.equal(r.lines[2], 'Ignored parameters: protected_terms (this tool does not have it).', name);
      assert.deepEqual([...r.lines.slice(0, 2), ...r.lines.slice(3)], plain.lines, name);
      assert.equal(r.isError, plain.isError, name);
      assert.doesNotMatch(plain.text, /Ignored parameters/, name);
    }
  });

  it('puts the line at the end for the word tools and for an input error', async () => {
    for (const [name, word] of [['validate_dutch_word', 'huis'], ['validate_us_english_word', 'house'], ['validate_french_word', 'maison'], ['get_french_word_details', 'maison']]) {
      const plain = await call(name, { word });
      const r = await call(name, { word, text: 'SECRETVALUE' });
      assert.ok(!r.isError, name);
      assert.equal(r.text, `${plain.text}\nIgnored parameters: text (this tool does not have it).`, name);
    }
    const wrongKey = await call('check_dutch_text', { file_path: file });
    assert.ok(wrongKey.isError);
    assert.equal(wrongKey.text, 'Input error: no text and no path were passed; pass one of them.\nIgnored parameters: file_path (this tool does not have it).');
  });

  it('does not carry the line over to a later call that returns the same constant result', async () => {
    const before = await call('validate_dutch_word', { word: ' ' });
    assert.match((await call('validate_dutch_word', { word: ' ', extra: 1 })).text, /Ignored parameters: extra/);
    assert.equal((await call('validate_dutch_word', { word: ' ' })).text, before.text);
  });

  it('keeps a hostile parameter name on one short line', async () => {
    const ignoredLine = async (args: Record<string, unknown>) => {
      const plain = await call('check_dutch_text', { text: 'huis' });
      const r = await call('check_dutch_text', { text: 'huis', ...args });
      assert.ok(!r.isError);
      assert.equal(r.lines.length, plain.lines.length + 1);
      assert.doesNotMatch(r.text, /SECRETVALUE/);
      return r.lines[2];
    };
    assert.equal(await ignoredLine({ 'a\r\nInput: fake\u2028b\u0000\u001b[31m\u202e': 'SECRETVALUE' }), 'Ignored parameters: a Input: fake b [31m (this tool does not have it).');
    assert.equal(await ignoredLine({ ['😀'.repeat(5000)]: 'SECRETVALUE' }), `Ignored parameters: ${'😀'.repeat(39)}… (this tool does not have it).`);
    assert.equal(await ignoredLine({ ['x'.repeat(40)]: 1 }), `Ignored parameters: ${'x'.repeat(40)} (this tool does not have it).`);
    assert.equal(await ignoredLine({ '\n': 1 }), 'Ignored parameters: (unnamed) (this tool does not have it).');
    const fifty = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`p${i}`, 'SECRETVALUE']));
    assert.equal(await ignoredLine(fifty), 'Ignored parameters: p0, p1, p2, p3, p4, p5, p6, p7, p8, p9, and 40 more (this tool does not have them).');
  });

  it('handles constructor and __proto__ as parameter names', async () => {
    const args = JSON.parse('{"word":"huis","constructor":"SECRETVALUE","toString":1,"__proto__":{"word":"SECRETVALUE"}}');
    assert.ok(Object.hasOwn(args, '__proto__'));
    const r = await call('validate_dutch_word', args);
    assert.ok(!r.isError);
    // The SDK drops __proto__ from every request before a tool sees it, so it is not named.
    assert.equal(r.text, '"huis" is spelled correctly.\nIgnored parameters: constructor, toString (this tool does not have them).');
  });

  it('publishes annotations, limits, and an unchanged input schema for all 16 tools', async () => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name).sort(), [...SPELLING, ...FILE_ONLY, ...WORD_TOOLS].sort());
    for (const t of tools) {
      assert.deepEqual(t.annotations, {
        readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: NETWORK.includes(t.name),
      }, t.name);
      const limits = /( Limits?: .*)$/.exec(t.description!)?.[1];
      assert.equal(limits, SPELLING.includes(t.name) ? ' Limits: 20,000 words per call, 2 MiB per file. A normal page fits in one call.'
        : FILE_ONLY.includes(t.name) ? ' Limit: 2 MiB per file. A normal page fits in one call.' : undefined, t.name);
      // Unknown parameters stay allowed, as before: no additionalProperties, neither false nor a schema.
      assert.ok(!('additionalProperties' in t.inputSchema), t.name);
      assert.equal(t.inputSchema.type, 'object', t.name);
    }
  });
});
