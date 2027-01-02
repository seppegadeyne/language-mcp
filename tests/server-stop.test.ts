// How the server ends: after its input, and after a message it cannot read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.join(__dirname, '..');
type Hooks = { after(f: () => void): void };

/** A server with its own temporary folder; `slow` makes each hunspell run sleep that many seconds. */
function start(t: Hooks, slow = 0) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'server-stop-'));
  const tmp = path.join(dir, 'tmp');
  mkdirSync(tmp);
  if (slow) {
    writeFileSync(path.join(dir, 'hunspell'), `#!/bin/sh\nexec sleep ${slow}\n`);
    chmodSync(path.join(dir, 'hunspell'), 0o755);
  }
  const server = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts'], {
    cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, TMPDIR: tmp, PATH: slow ? `${dir}${path.delimiter}${process.env.PATH}` : process.env.PATH },
  });
  const timer = setTimeout(() => server.kill('SIGKILL'), 40_000);
  t.after(() => {
    clearTimeout(timer);
    server.kill('SIGKILL');
    rmSync(dir, { recursive: true, force: true });
  });
  let out = '';
  let err = '';
  server.stdout.on('data', (d) => (out += d));
  server.stderr.on('data', (d) => (err += d));
  server.stdin.on('error', () => {}); // the server stops reading in the last test
  const send = (m: object) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
  send({ id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  send({ method: 'notifications/initialized' });
  return {
    server,
    call: (id: number, name: string, args: object) => send({ id, method: 'tools/call', params: { name, arguments: args } }),
    ended: new Promise<number | null>((resolve) => server.on('close', resolve)),
    answers: () => new Map(out.split('\n').filter(Boolean).map((l) => JSON.parse(l)).map((m) => [m.id, m.result?.content?.[0].text as string])),
    err: () => err,
    left: () => readdirSync(tmp).filter((f) => f.startsWith('language-mcp-')),
  };
}

test('a client that closes the input right after its calls gets every answer', { timeout: 45_000 }, async (t) => {
  const s = start(t);
  for (let id = 1; id <= 8; id++) s.call(id, 'validate_dutch_word', { word: 'huis' });
  s.server.stdin.end();
  assert.equal(await s.ended, 0);
  for (let id = 1; id <= 8; id++) assert.equal(s.answers().get(id), '"huis" is spelled correctly.');
  assert.deepEqual(s.left(), []);
});

test('checks that still run or wait some seconds after the end of the input are stopped and answered', { timeout: 45_000 }, async (t) => {
  const s = start(t, 300);
  for (let id = 1; id <= 6; id++) s.call(id, 'validate_dutch_word', { word: 'huis' });
  const at = Date.now();
  s.server.stdin.end();
  assert.equal(await s.ended, 0);
  assert.ok(Date.now() - at < 15_000, `${Date.now() - at} ms`);
  for (let id = 1; id <= 6; id++) assert.match(s.answers().get(id)!, /^Check stopped: the server stops\. Nothing was checked/);
  assert.deepEqual(s.left(), []);
});

test('a message above the limit of the transport ends the server with an error that says why', { timeout: 45_000 }, async (t) => {
  const s = start(t);
  s.call(1, 'check_dutch_text', { text: 'a'.repeat(11 * 1024 * 1024) });
  assert.equal(await s.ended, 1);
  assert.match(s.err(), /^language-mcp: the server stops, because a message was larger than 10 MiB\. Pass a long text with path\.$/m);
});

test('a text above the limit is refused at once while every check process is busy', { timeout: 45_000 }, async (t) => {
  const s = start(t, 300);
  for (let id = 1; id <= 4; id++) s.call(id, 'validate_dutch_word', { word: 'huis' });
  const big = 'a'.repeat(2 * 1024 * 1024 + 1);
  s.call(5, 'check_dutch_text', { text: big });
  s.call(6, 'check_french_translation', { source_text: big, text: 'Un mot.' });
  s.call(7, 'validate_dutch_word', { word: big });
  const end = Date.now() + 20_000;
  while (s.answers().size < 4 && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  assert.equal(s.answers().get(5), 'Input error: text is larger than 2097152 bytes; split it, or pass smaller files with path; nothing was checked');
  assert.match(s.answers().get(6)!, /^Input error: source_text is larger than .* with source_path/);
  assert.match(s.answers().get(7)!, /^Input error: word is longer than 100 characters/);
  assert.equal(s.answers().has(1), false, 'the slow checks still run');
});
