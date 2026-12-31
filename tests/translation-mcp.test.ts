import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const SOURCE = 'Sandwichpanelen plat dak nodig?\n\nWij plaatsen ze op bedrijfsdaken in heel België, van plaatsbezoek tot afgewerkte dakrand.\n';
const REJECTED = 'Besoin de panneaux sandwich en toiture plate ?\n\nNous les posons sur des toits d’entreprise partout en Belgique, de la visite à la rive finie.\n';
const ACCEPTED = 'Besoin de panneaux sandwich en toiture plate ?\n\nNous les posons partout en Belgique, de la visite sur place à la rive de toiture.\n';
const GLOSSARY = '# test glossary\nsource\ttarget\tavoid\tnote\nplaatsbezoek\tvisite sur place\ndakrand | dakranden\trive de toiture\n\t\ttoit-terrasse\tuse toiture plate\n';

describe('check_french_translation through the real MCP server', { timeout: 30000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'language-mcp-translation-'));
  const file = (name: string, content: string) => {
    const p = path.join(dir, name);
    fs.writeFileSync(p, content);
    return p;
  };
  const sourceFile = file('page.nl.txt', SOURCE);
  const rejectedFile = file('page.fr.txt', REJECTED);
  const glossaryFile = file('glossary.tsv', GLOSSARY);
  const sha = (content: string) => createHash('sha256').update(content, 'utf8').digest('hex');

  const client = new Client({ name: 'translation-test', version: '1.0.0' });
  const call = async (args: Record<string, unknown>) => {
    const result = await client.callTool({ name: 'check_french_translation', arguments: args });
    const text = (result.content as Array<{ type: string; text?: string }>)
      .filter((item) => item.type === 'text').map((item) => item.text).join('\n');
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
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('reports the rejected translation from files, with provenance for all three inputs', async () => {
    const r = await call({ source_path: sourceFile, path: rejectedFile, glossary_path: glossaryFile });
    assert.ok(!r.isError);
    assert.match(r.lines[0], /^French translation check/);
    assert.match(r.lines[1], new RegExp(`^Input: file .*page\\.fr\\.txt.* input_sha256 ${sha(REJECTED)}`));
    assert.match(r.lines[2], new RegExp(`^Source input: file .*page\\.nl\\.txt.* input_sha256 ${sha(SOURCE)}`));
    assert.match(r.lines[3], new RegExp(`^Glossary: .*glossary\\.tsv, 3 entries, file_sha256 ${sha(GLOSSARY)}`));
    assert.equal(r.lines[4], '2 blocks compared, 2 glossary term occurrences checked, 2 findings (2 term-missing, 0 avoid, 0 number, 0 sentence-count).');
    assert.match(r.text, /- \[tr-term-missing\] block 2 \(position \d+, end \d+; medium confidence, glossary line 3\)/);
    assert.match(r.text, /The source has "plaatsbezoek", but the translation has none of the glossary renderings: "visite sur place"/);
    assert.match(r.text, /glossary line 4\)\n {2}The source has "dakrand"/);
    assert.match(r.text, /Dutch: ".*van plaatsbezoek tot afgewerkte dakrand\."/);
    assert.equal(r.text.match(/ {2}French: /g)?.length, 1, 'the French excerpt is printed once per block');
    assert.match(r.lines.at(-1)!, /does not judge whether the French is idiomatic/);
  });

  it('gives the same findings for inline text, and none for the accepted translation', async () => {
    const inline = await call({ source_text: SOURCE, text: REJECTED, glossary_path: glossaryFile });
    assert.match(inline.lines[1], /^Input: inline text/);
    assert.match(inline.lines[2], /^Source input: inline text/);
    assert.equal(inline.text.match(/\[tr-term-missing\]/g)?.length, 2);
    const ok = await call({ source_text: SOURCE, text: ACCEPTED, glossary_path: glossaryFile });
    assert.ok(!ok.isError);
    assert.match(ok.text, /\n2 blocks compared, 2 glossary term occurrences checked, 0 findings .*\nOK: no findings\.\n/);
  });

  it('reports an avoid form with its exact position', async () => {
    const translation = 'Un toit-terrasse ?\n\nNous posons, de la visite sur place à la rive de toiture.\n';
    const r = await call({ source_text: SOURCE, text: translation, glossary_path: glossaryFile });
    const at = translation.indexOf('toit-terrasse');
    assert.match(r.text, new RegExp(`- \\[tr-term-avoid\\] block 1 \\(position ${at}, end ${at + 13}; high confidence, glossary line 5\\)`));
    assert.match(r.text, /"toit-terrasse" is listed as a wording to avoid\. Note: use toiture plate/);
  });

  it('runs without a glossary and says the glossary checks were skipped', async () => {
    const r = await call({ source_text: 'Een dak van 2.500 m² volgens EN 13374.', text: 'Une toiture de 2 500 m² selon EN 13374.' });
    assert.ok(!r.isError);
    assert.equal(r.lines[3], 'Glossary: none (glossary checks skipped)');
    assert.match(r.text, /OK: no findings\./);
    const wrong = await call({ source_text: 'Een dak van 2.500 m².', text: 'Une toiture de 2 000 m².' });
    assert.match(wrong.text, /\[tr-number-mismatch\] block 1 .*\n {2}Numbers differ: missing in the translation: 2500; only in the translation: 2000\./);
  });

  it('fails closed when the block counts differ, and still checks the whole text', async () => {
    const r = await call({ source_text: SOURCE, text: REJECTED.replace('\n\n', '\n'), glossary_path: glossaryFile });
    assert.ok(r.isError);
    assert.match(r.lines[1], /^Input: /);
    assert.match(r.lines[2], /^INCOMPLETE: the source has 2 blocks and the translation has 1; sentence counts were skipped/);
    assert.equal(r.text.match(/\[tr-term-missing\] block 1 /g)?.length, 2);
    const clean = await call({ source_text: 'Een zin.\n\nNog een zin.', text: 'Une phrase.' });
    assert.ok(clean.isError);
    assert.match(clean.text, /\nNo findings in the whole-text comparison\.\n/);
    assert.doesNotMatch(clean.text, /OK:/);
  });

  it('returns an error and checks nothing on a hash mismatch', async () => {
    const r = await call({ source_path: sourceFile, path: rejectedFile, glossary_path: glossaryFile, expected_sha256: 'f'.repeat(64) });
    assert.ok(r.isError);
    assert.match(r.text, /^Input error: translation \(text or path\): expected_sha256 .* does not match/);
    assert.doesNotMatch(r.text, /tr-term-missing/);
  });

  it('names the input that is wrong', async () => {
    const both = await call({ source_text: SOURCE, source_path: sourceFile, text: REJECTED });
    assert.ok(both.isError);
    assert.match(both.text, /^Input error: source \(source_text or source_path\): both source_text and source_path were passed; pass exactly one\.$/);
    const none = await call({ source_text: SOURCE });
    assert.match(none.text, /^Input error: translation \(text or path\): no text and no path were passed; pass one of them\.$/);
    const noSource = await call({ text: REJECTED });
    assert.match(noSource.text, /^Input error: source \(source_text or source_path\): no source_text and no source_path were passed; pass one of them\.$/);
    const bothTranslations = await call({ source_text: SOURCE, text: REJECTED, path: rejectedFile });
    assert.match(bothTranslations.text, /^Input error: translation \(text or path\): both text and path were passed; pass exactly one\.$/);
    const missing = await call({ source_text: SOURCE, text: REJECTED, glossary_path: path.join(dir, 'nope.tsv') });
    assert.ok(missing.isError);
    assert.match(missing.text, /^Input error: glossary_path: file not found/);
    const relative = await call({ source_text: SOURCE, text: REJECTED, glossary_path: 'glossary.tsv' });
    assert.match(relative.text, /^Input error: glossary_path: path must be absolute/);
    const empty = await call({ source_text: ' \n', text: REJECTED });
    assert.ok(empty.isError);
    assert.match(empty.text, /^Input error: the source or the translation has no text blocks/);
  });

  it('returns a glossary error with the line number', async () => {
    const bad = file('bad.tsv', 'source\ttarget\nplaatsbezoek\tvisite sur place\nPlaatsbezoek\tvisite\n');
    const r = await call({ source_text: SOURCE, text: REJECTED, glossary_path: bad });
    assert.ok(r.isError);
    assert.match(r.text, /^Glossary error: glossary line 3: source variant "Plaatsbezoek" is already on line 2; merge the rows/);
  });

  it('advertises its parameters, all optional, without a range', async () => {
    const tools = await client.listTools();
    const schema = tools.tools.find((t) => t.name === 'check_french_translation')!.inputSchema as {
      properties: Record<string, unknown>; required?: string[];
    };
    assert.deepEqual(Object.keys(schema.properties).sort(), ['expected_sha256', 'glossary_path', 'path', 'source_path', 'source_text', 'text']);
    assert.deepEqual(schema.required ?? [], []);
  });
});

describe('check_french_translation and LANGUAGE_MCP_ROOTS', { timeout: 30000 }, () => {
  it('applies the folder restriction to the source and the glossary too', async () => {
    const allowed = fs.mkdtempSync(path.join(os.tmpdir(), 'language-mcp-roots-in-'));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'language-mcp-roots-out-'));
    const client = new Client({ name: 'translation-roots-test', version: '1.0.0' });
    try {
      for (const d of [allowed, outside]) {
        fs.writeFileSync(path.join(d, 'nl.txt'), SOURCE);
        fs.writeFileSync(path.join(d, 'fr.txt'), REJECTED);
        fs.writeFileSync(path.join(d, 'glossary.tsv'), GLOSSARY);
      }
      await client.connect(new StdioClientTransport({
        command: process.execPath,
        args: ['--import', 'tsx', 'src/cli.ts'],
        cwd: path.resolve(__dirname, '..'),
        env: { ...process.env as Record<string, string>, LANGUAGE_MCP_ROOTS: allowed },
        stderr: 'pipe',
      }));
      const call = async (args: Record<string, string>) => {
        const result = await client.callTool({ name: 'check_french_translation', arguments: args });
        return { text: (result.content as Array<{ text?: string }>).map((c) => c.text).join('\n'), isError: Boolean(result.isError) };
      };
      const inside = { source_path: path.join(allowed, 'nl.txt'), path: path.join(allowed, 'fr.txt'), glossary_path: path.join(allowed, 'glossary.tsv') };
      assert.ok(!(await call(inside)).isError);
      for (const key of ['source_path', 'path', 'glossary_path'] as const) {
        const r = await call({ ...inside, [key]: inside[key].replace(allowed, outside) });
        assert.ok(r.isError, key);
        assert.match(r.text, /outside the folders allowed by LANGUAGE_MCP_ROOTS/, key);
      }
    } finally {
      await client.close();
      fs.rmSync(allowed, { recursive: true, force: true });
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});
