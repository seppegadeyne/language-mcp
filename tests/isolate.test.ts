import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fork, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CheckPool, type PoolOptions } from '../src/isolate.js';

const ROOT = path.join(__dirname, '..');
// The cache of tsx lives in the temporary folder and is written late: it would bring back a folder that a test removed.
process.env.TSX_DISABLE_CACHE = '1';
const entry = path.join(__dirname, 'helpers', 'pool-child.ts');
const pool = (t: { after(f: () => void): void }, options: Partial<PoolOptions> = {}) => {
  const p = new CheckPool({ entry, size: 1, version: '1', deadlineMs: 20_000, ...options });
  t.after(() => p.close());
  return p;
};
const textOf = (r: { content: Array<{ text: string }> }) => r.content[0].text;
const alive = (pid: number) => {
  try { // a zombie that nobody collected yet is dead too
    return !/^State:\s+Z/m.test(fs.readFileSync(`/proc/${pid}/status`, 'utf8'));
  } catch {
    return false;
  }
};
const until = async (ok: () => boolean, ms = 10_000) => {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 50));
  return ok();
};
const noteFile = (t: { after(f: () => void): void }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pool-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'note.json');
};
/** A temporary folder for the folders of one pool. */
const privateTmp = (t: { after(f: () => void): void }) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pool-base-'));
  const old = process.env.TMPDIR;
  process.env.TMPDIR = dir;
  t.after(() => {
    if (old === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = old;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
};
const hanging = async (file: string) => {
  assert.ok(await until(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8').endsWith('}')), 'the check started');
  return JSON.parse(fs.readFileSync(file, 'utf8')) as { pids: number[]; tmp: string };
};

test('a result and a thrown error come through, and the child is reused', async (t) => {
  const p = pool(t);
  assert.equal(textOf(await p.run('echo', { text: 'België' })), 'België');
  await assert.rejects(p.run('fail', {}), /^Error: plain error$/);
  assert.equal(textOf(await p.run('echo', { text: 'again' })), 'again');
});

test('a check past the time limit is an error, and its tool and temporary folder are gone', async (t) => {
  const p = pool(t, { deadlineMs: 3000 });
  const file = noteFile(t);
  const call = p.run('hang', { file });
  const { pids, tmp } = await hanging(file);
  const r = await call;
  assert.equal(r.isError, true);
  assert.match(textOf(r), /^Check stopped: it took longer than 3 seconds\. Nothing was checked/);
  assert.ok(await until(() => !pids.some(alive)), 'no process is left');
  assert.equal(fs.existsSync(tmp), false);
  assert.equal(textOf(await p.run('echo', { text: 'next' })), 'next');
});

test('a pattern that never ends is stopped too', async (t) => {
  const r = await pool(t, { deadlineMs: 2000 }).run('regex', {});
  assert.match(textOf(r), /longer than 2 seconds/);
});

test('a check that runs out of memory or exits is an error, and the next one works', async (t) => {
  const p = pool(t, { heapMb: 64 });
  for (const name of ['memory', 'crash']) {
    const r = await p.run(name, {});
    assert.equal(r.isError, true);
    assert.match(textOf(r), /ran out of memory or crashed/);
  }
  assert.equal(textOf(await p.run('echo', { text: 'next' })), 'next');
});

test('another call is answered while one hangs; a cancelled call gives its place back', async (t) => {
  const p = pool(t, { size: 2 });
  const files = [noteFile(t), noteFile(t)];
  const stop = new AbortController();
  const first = p.run('hang', { file: files[0] }, stop.signal);
  const { pids } = await hanging(files[0]);
  assert.equal(textOf(await p.run('echo', { text: 'other chat' })), 'other chat');
  const second = p.run('hang', { file: files[1] }, stop.signal);
  await hanging(files[1]);
  const queued = p.run('hang', { file: files[1] }, stop.signal);
  const waits = p.run('echo', { text: 'waited' });
  stop.abort();
  for (const r of await Promise.all([first, second, queued])) assert.match(textOf(r), /the call was cancelled/);
  assert.equal(textOf(await waits), 'waited');
  assert.ok(await until(() => !pids.some(alive)));
});

test('a check process cannot start other check processes', async (t) => {
  process.env.LANGUAGE_MCP_PARENT = '1';
  try {
    await assert.rejects(pool(t).run('echo', { text: 'x' }), /cannot start other check processes/);
  } finally {
    delete process.env.LANGUAGE_MCP_PARENT;
  }
});

test('a check process refuses to start without the server', async (t) => {
  const dir = privateTmp(t);
  const kept = path.join(dir, 'kept');
  fs.writeFileSync(kept, 'x');
  const own = fs.mkdtempSync(path.join(dir, 'language-mcp-'));
  for (const env of [{ TMPDIR: own }, { TMPDIR: dir, LANGUAGE_MCP_PARENT: '1' }]) {
    const child = fork(path.join(ROOT, 'src', 'cli.ts'), ['--run-checks'], { cwd: ROOT, execArgv: ['--import', 'tsx'], detached: true, env: { PATH: process.env.PATH, ...env }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
    t.after(() => child.kill('SIGKILL'));
    let err = '';
    child.stderr!.on('data', (d) => (err += d));
    assert.equal(await new Promise((r) => child.on('close', r)), 1);
    assert.match(err, /started by the server only/);
  }
  assert.ok(fs.existsSync(kept) && fs.existsSync(own));
});

test('a removed folder gives a new child with a new folder', async (t) => {
  const dir = privateTmp(t);
  const p = pool(t);
  await p.run('echo', { text: 'a' });
  const [old] = fs.readdirSync(dir);
  fs.rmSync(path.join(dir, old), { recursive: true });
  assert.equal(textOf(await p.run('echo', { text: 'b' })), 'b');
  const now = fs.readdirSync(dir);
  assert.equal(now.length, 1);
  assert.notEqual(now[0], old);
  assert.equal(fs.statSync(path.join(dir, now[0])).mode & 0o777, 0o700);
});

test('a folder that someone else made under the same name is not used and not removed', async (t) => {
  const dir = privateTmp(t);
  const p = pool(t);
  await p.run('echo', { text: 'a' });
  const old = path.join(dir, fs.readdirSync(dir)[0]);
  fs.rmSync(old, { recursive: true });
  fs.mkdirSync(old);
  fs.chmodSync(old, 0o777); // stands for another owner, which a test cannot make
  fs.writeFileSync(path.join(old, 'theirs'), 'x');
  assert.equal(textOf(await p.run('echo', { text: 'b' })), 'b');
  assert.equal(fs.readdirSync(dir).length, 2);
  assert.ok(fs.existsSync(path.join(old, 'theirs')));
});

test('a child that cannot start costs one call, and the next call works', async (t) => {
  const dir = privateTmp(t);
  const p = pool(t);
  fs.renameSync(dir, `${dir}-away`);
  for (let i = 0; i < 51; i++) await assert.rejects(p.run('echo', { text: 'x' }), /could not start a check: ENOENT/);
  fs.renameSync(`${dir}-away`, dir);
  assert.equal(textOf(await p.run('echo', { text: 'back' })), 'back');
});

test('a waiting call gets an answer when its child cannot start after a cancel', async (t) => {
  const file = noteFile(t);
  const dir = privateTmp(t);
  const p = pool(t);
  const stop = new AbortController();
  const first = p.run('hang', { file }, stop.signal);
  await hanging(file);
  const waits = assert.rejects(p.run('echo', { text: 'w' }), /could not start a check/);
  fs.renameSync(dir, `${dir}-away`);
  stop.abort();
  assert.match(textOf(await first), /cancelled/);
  await waits;
  fs.renameSync(`${dir}-away`, dir);
  assert.equal(textOf(await p.run('echo', { text: 'back' })), 'back');
});

test('a stop answers the waiting calls and starts no new child', async (t) => {
  const file = noteFile(t);
  const dir = privateTmp(t);
  const p = pool(t);
  const calls = [p.run('hang', { file }), p.run('echo', { text: 'a' }), p.run('echo', { text: 'b' })];
  await hanging(file);
  p.close();
  for (const r of await Promise.all(calls)) assert.match(textOf(r), /^Check stopped: the server stops/);
  assert.deepEqual(fs.readdirSync(dir), []);
});

test('an answer counts for its own job only, and only in the right shape', async (t) => {
  const p = pool(t);
  // First in the child, so its job has number 1.
  assert.equal(textOf(await p.run('odd', {})), 'right');
  const [twice, next] = await Promise.all([p.run('twice', {}), p.run('sleep', { ms: 200 })]);
  assert.equal(textOf(twice), 'twice');
  assert.equal(textOf(next), 'slept');
});

test('a child of another version refuses the job and says what to do', async (t) => {
  process.env.POOL_CHILD_VERSION = '2';
  t.after(() => delete process.env.POOL_CHILD_VERSION);
  await assert.rejects(pool(t).run('echo', { text: 'x' }), /was updated to 2 while the server ran; reload the MCP server\. Nothing was checked/);
});

test('a child that keeps too much memory is replaced after its answer', async (t) => {
  const p = pool(t, { maxKeptMb: 250 });
  const first = textOf(await p.run('keep', { mb: 1 }));
  assert.equal(textOf(await p.run('keep', { mb: 300 })), first, 'a small check leaves the child in place');
  const second = textOf(await p.run('pid', {}));
  assert.notEqual(second, first);
  assert.ok(await until(() => !alive(Number(first))));
  assert.equal(textOf(await p.run('pid', {})), second);
});

test('a new child can wait for a pause after the end of the last one', async (t) => {
  const p = pool(t, { restartPauseMs: 1500 });
  const stop = new AbortController();
  const file = noteFile(t);
  const first = p.run('hang', { file }, stop.signal); // the first child starts at once
  await hanging(file);
  const waits = p.run('echo', { text: 'next' });
  const at = Date.now();
  stop.abort();
  await first;
  assert.equal(textOf(await waits), 'next');
  assert.ok(Date.now() - at >= 1500, `${Date.now() - at} ms`);
});

test('the waiting line has an end', async (t) => {
  const p = pool(t, { deadlineMs: 3000, maxWaiting: 1 });
  const calls = [p.run('regex', {}), p.run('echo', { text: 'in line' }), p.run('echo', { text: 'too many' })];
  assert.match(textOf(await calls[2]), /too many checks are waiting/);
  assert.equal(textOf(await calls[1]), 'in line');
  await calls[0];
});

test('a waiting call has a time limit', async (t) => {
  const p = pool(t, { deadlineMs: 4000, maxWaitMs: 1000 });
  const first = p.run('regex', {});
  const at = Date.now();
  assert.match(textOf(await p.run('echo', { text: 'late' })), /^Check stopped: it waited longer than 1 seconds/);
  assert.ok(Date.now() - at < 3000);
  assert.match(textOf(await first), /longer than 4 seconds/);
  assert.equal(textOf(await p.run('echo', { text: 'next' })), 'next');
});

test('the limit on the wait does not stop a call that started', async (t) => {
  const p = pool(t, { deadlineMs: 3000, maxWaitMs: 1000 });
  assert.match(textOf(await p.run('regex', {})), /it took longer than 3 seconds/);
});

test('a check does not outlive a server that is killed', async (t) => {
  const file = noteFile(t);
  const server = spawn(process.execPath, ['--import', 'tsx', path.join(__dirname, 'helpers', 'pool-parent.ts'), file], { cwd: ROOT, stdio: 'ignore' });
  t.after(() => server.kill('SIGKILL'));
  const { pids, tmp } = await hanging(file);
  server.kill('SIGKILL');
  assert.ok(await until(() => !pids.some(alive)), 'the check and its tool end by themselves');
  assert.equal(fs.existsSync(tmp), false);
});

test('the server exits when its input closes, with idle children', async () => {
  const server = spawn(process.execPath, ['--import', 'tsx', 'src/cli.ts'], { cwd: ROOT, stdio: ['pipe', 'pipe', 'inherit'] });
  let out = '';
  server.stdout.on('data', (d) => (out += d));
  const send = (m: object) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
  send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
  send({ method: 'notifications/initialized' });
  send({ id: 2, method: 'tools/call', params: { name: 'validate_dutch_word', arguments: { word: 'huis' } } });
  assert.ok(await until(() => out.includes('"id":2'), 20_000), 'answered');
  const exited = new Promise((r) => server.on('exit', r));
  server.stdin.end();
  const late = setTimeout(() => server.kill('SIGKILL'), 10_000);
  assert.equal(await exited, 0);
  clearTimeout(late);
});

test('a one-word tool refuses a sentence, an endless word, and control characters', async (t) => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['--import', 'tsx', 'src/cli.ts'], cwd: ROOT }));
  t.after(() => client.close());
  for (const name of (await client.listTools()).tools.map((x) => x.name).filter((n) => /^(?:validate|get)_/.test(n))) {
    for (const word of ['my password is hunter two ok', 'a'.repeat(101), 'huis\0typpo', 'huis\ntuin']) {
      const r = await client.callTool({ name, arguments: { word } }) as never as { isError?: boolean; content: Array<{ text: string }> };
      assert.equal(r.isError, true, `${name}: ${JSON.stringify(word)}`);
      assert.match(textOf(r), /^Input error/);
    }
  }
});

test('a report says when most of the text was skipped, and ends a long list of findings', async (t) => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['--import', 'tsx', 'src/cli.ts'], cwd: ROOT }));
  t.after(() => client.close());
  const report = async (name: string, text: string) => textOf(await client.callTool({ name, arguments: { text } }) as never);
  const prose = 'Dit is een gewone zin over het huis en de tuin. ';
  assert.match(await report('check_dutch_text', `Kort.\n\`\`\`\n${prose.repeat(12)}`), /^Mostly skipped: \d+ of \d+ words are in code/m);
  assert.doesNotMatch(await report('check_dutch_text', `# Het huis\n\n${prose.repeat(12)}`), /Mostly skipped/);
  for (const name of ['check_dutch_text', 'check_us_english_text', 'check_french_text']) {
    assert.ok((await report(name, `Xx${'-'.repeat(50_000)}x ${'q'.repeat(50_000)}`)).length < 5000, `${name}: an endless word is cut`);
  }
  const long = await report('check_us_english_text', 'We saw the the cat. '.repeat(5000));
  assert.match(long, /^- \.\.\.and 4900 more findings/m);
  assert.ok(long.length < 100_000);
});
