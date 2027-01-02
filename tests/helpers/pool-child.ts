/** Child script for tests/isolate.test.ts: checks that misbehave on purpose. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { serveChecks, type CheckResult } from '../../src/isolate.js';

const text = (t: string): CheckResult => ({ content: [{ type: 'text', text: t }] });
const kept: Buffer[] = [];
serveChecks(new Map<string, (args: never) => Promise<CheckResult>>([
  ['echo', async (a: { text: string }) => text(a.text)],
  ['fail', async () => { throw new Error('plain error'); }],
  ['crash', async () => process.exit(3)],
  ['regex', async () => text(String(/^(a+)+$/.test('a'.repeat(60) + 'b')))],
  ['memory', async () => { const all: string[][] = []; for (;;) all.push(new Array(100_000).fill('x')); }],
  // Sends its answer twice; the second copy arrives while the next check runs.
  ['twice', async () => {
    const send = process.send!.bind(process);
    process.send = ((m: object) => { process.send = send as never; send(m); return send(m); }) as never;
    return text('twice');
  }],
  // Sends what is no answer to its job, and then the answer.
  ['odd', async () => {
    const wrong = { result: { content: [{ type: 'text', text: 'wrong' }] }, rss: 1 };
    for (const m of [null, 5, {}, wrong, { ...wrong, id: -1 }, { id: 1 }, { id: 1, result: {} }, { id: 1, result: { content: [null] } }]) process.send!(m);
    return text('right');
  }],
  ['keep', async (a: { mb: number }) => { kept.push(Buffer.alloc(a.mb << 20, 1)); return text(String(process.pid)); }],
  ['sleep', async (a: { ms: number }) => { await new Promise((r) => setTimeout(r, a.ms)); return text('slept'); }],
  ['pid', async () => text(String(process.pid))],
  // Starts a tool, leaves text in the temporary folder, and never comes back.
  ['hang', async (a: { file: string }) => {
    const tool = spawn('sleep', ['300'], { stdio: 'ignore' });
    fs.writeFileSync(`${os.tmpdir()}/input.txt`, 'secret');
    fs.writeFileSync(a.file, JSON.stringify({ pids: [process.pid, tool.pid], tmp: os.tmpdir() }));
    for (;;);
  }],
] as Array<[string, (args: never) => Promise<CheckResult>]>), process.env.POOL_CHILD_VERSION ?? '1');
