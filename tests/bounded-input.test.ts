// A file is read up to the limit, whatever size the file system reports.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MAX_FILE_BYTES, resolveInput } from '../src/source';
import { loadTerms } from '../src/terms';

describe('the size limit of a file', () => {
  it('stops at the limit when the file reports size 0 and never ends', () => {
    if (!existsSync('/proc/self/pagemap')) return; // Linux only
    // ulimit: a read without a limit ends here instead of taking the memory of the machine. tsx needs over 10 GB of
    // address space on Node 22 (Wasm), which is not memory in use.
    const script = `
      const { resolveInput } = require('./src/source.ts');
      const { loadTerms } = require('./src/terms.ts');
      const file = '/proc/self/pagemap';
      Promise.allSettled([resolveInput({ path: file }), loadTerms(file)]).then((r) => console.log(JSON.stringify(r.map((x) => x.reason?.message))));`;
    const r = spawnSync('sh', ['-c', 'ulimit -c 0; ulimit -v 40000000; exec "$0" "$@"', process.execPath, '--import', 'tsx', '-e', script],
      { cwd: path.resolve(__dirname, '..'), encoding: 'utf8', timeout: 20_000, killSignal: 'SIGKILL' });
    assert.equal(r.status, 0, r.stderr.slice(-500));
    const messages = JSON.parse(r.stdout) as string[];
    assert.equal(messages.length, 2);
    for (const message of messages) assert.match(message, /larger than 2097152 bytes/);
  });

  it('accepts a file of exactly the limit and refuses one byte more', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'language-mcp-limit-'));
    try {
      const file = path.join(dir, 'a.txt');
      writeFileSync(file, 'é'.repeat(MAX_FILE_BYTES / 2));
      const r = await resolveInput({ path: file });
      assert.equal(r.codePoints, MAX_FILE_BYTES / 2);
      writeFileSync(file, 'a'.repeat(MAX_FILE_BYTES + 1));
      await assert.rejects(resolveInput({ path: file }), /larger than/);
      await assert.rejects(loadTerms(file), /larger than/);
      writeFileSync(file, '');
      assert.equal((await resolveInput({ path: file })).text, '');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
