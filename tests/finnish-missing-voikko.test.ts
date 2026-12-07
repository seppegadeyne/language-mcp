// Without Voikko the three Finnish tools must return a clear error (no Input: line,
// no partial report) while the other languages keep working in the same server.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const empty = mkdtempSync(path.join(tmpdir(), 'langmcp-novoikko-'));
// Both blocks share `empty`: remove it once, after the last block.
after(() => rmSync(empty, { recursive: true, force: true }));

for (const [label, extra] of [
  ['LANGUAGE_MCP_VOIKKO=off', { LANGUAGE_MCP_VOIKKO: 'off' }],
  ['a bin dir without the tools', { LANGUAGE_MCP_VOIKKO_BIN_DIR: empty }],
] as const) {
  describe(`missing Voikko (${label})`, { timeout: 60000 }, () => {
    const client = new Client({ name: 'novoikko-test', version: '1.0.0' });
    before(async () => {
      await client.connect(new StdioClientTransport({
        command: process.execPath,
        args: ['--import', 'tsx', 'src/cli.ts'],
        cwd: path.resolve(__dirname, '..'),
        stderr: 'pipe',
        env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', LANGUAGE_MCP_GRAMMALECTE: 'off', ...extra },
      }));
    });
    after(async () => {
      await client.close();
    });
    const run = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args });
      return { text: (r.content as Array<{ text?: string }>).map((i) => i.text).join('\n'), isError: r.isError === true };
    };

    it('all three tools return the unavailable error without an Input line', async () => {
      assert.ok(existsSync(empty), 'the empty bin dir must exist');
      const calls: Array<[string, Record<string, unknown>]> = [
        ['check_finnish_text', { text: 'Kissa istuu.' }],
        ['validate_finnish_word', { word: 'kissa' }],
        ['get_finnish_word_details', { word: 'kissa' }],
      ];
      for (const [name, args] of calls) {
        const r = await run(name, args);
        assert.equal(r.isError, true, name);
        assert.match(r.text, /^Finnish spell check unavailable: Voikko not found/, name);
        assert.match(r.text, /libvoikko and the voikko-fi dictionary/, name);
        assert.doesNotMatch(r.text, /Input:/, name);
      }
    });

    it('a Dutch tool still works in the same server', async () => {
      const r = await run('check_dutch_text', { text: 'Dit is een zin.' });
      assert.equal(r.isError, false);
      assert.match(r.text, /0 unknown words/);
    });
  });
}
