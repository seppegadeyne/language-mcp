import { chmodSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

export interface Report { text: string; lines: string[]; isError: boolean }

/** The real server over stdio, without the Voikko and Grammalecte of this machine unless `env` names one. */
export async function startServer(env: Record<string, string> = {}, nodeArgs: string[] = []) {
  const client = new Client({ name: 'bounded-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [...nodeArgs, '--import', 'tsx', 'src/cli.ts'],
    cwd: path.resolve(__dirname, '../..'),
    env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', LANGUAGE_MCP_VOIKKO: env.LANGUAGE_MCP_VOIKKO_BIN_DIR ? 'on' : 'off', LANGUAGE_MCP_GRAMMALECTE: 'off', ...env },
    stderr: 'pipe',
  }));
  const call = async (name: string, args: Record<string, unknown>, timeout = 60_000): Promise<Report> => {
    const r = await client.callTool({ name, arguments: args }, undefined, { timeout });
    const text = (r.content as Array<{ text?: string }>).map((c) => c.text).join('\n');
    return { text, lines: text.split('\n'), isError: r.isError === true };
  };
  return { call, close: () => client.close() };
}

/**
 * Fake Voikko tools that know every word, for texts without a recording. `reading`
 * holds the analysis of each word, `spell` replaces the answer for the words, and
 * voikkogc reports each doubled word, like the real one.
 */
export function writeFakeVoikko(dir: string, { reading = ['CLASS=seikkasana'], spell = '' } = {}): string {
  const tool = (name: string, body: string) => {
    const file = path.join(dir, name);
    writeFileSync(file, `#!/usr/bin/env node\nconst lines = () => require('node:fs').readFileSync(0, 'utf8').split('\\n').slice(0, -1);\nconst args = process.argv.slice(2);\n${body}\n`);
    chmodSync(file, 0o755);
  };
  tool('voikkospell', `
if (args.includes('-l')) console.log('fi-x-standard: suomi (perussanasto)');
else if (args.includes('--version')) console.log('libvoikko version 4.3.3');
else { ${spell || `process.stdout.write(lines().map((w) => ['C: ' + w, ...(args.includes('-m') ? ['BASEFORM=' + w.toLowerCase(), ...${JSON.stringify(reading)}].map((kv) => 'A(' + w + '):1:' + kv) : [])].join('\\n') + '\\n').join(''));`} }`);
  tool('voikkohyphenate', `process.stdout.write(lines().map((w) => w + '\\n').join(''));`);
  tool('voikkogc', `
process.stdout.write(lines().map((p, i) => {
  const out = [...p.matchAll(/(?<![^ ])(\\S+) +\\1(?![^ .])/g)].map((m) => (i + 1) + ' [code=8, level=0, descr="", stpos=' + [...p.slice(0, m.index)].length + ', len=' + [...m[0]].length + ', suggs={"' + m[1] + '"}] (Remove duplicate word.)');
  return [...out, (i + 1) + ' -'].join('\\n') + '\\n';
}).join(''));`);
  return dir;
}
