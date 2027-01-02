// One guard for every pattern: no exported analysis function may be slow on a long run of any shape.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';

const TIMEOUT_MS = 600_000; // 30 s on a desktop, over 3 minutes on a busy server
// Newer V8 versions find the first letter of a pattern before they try it, which hides quadratic patterns that Node 22
// does run into. Without that step every version shows them.
const FLAGS = ['--no-regexp-optimization', '--max-old-space-size=2048'];

describe('every exported analysis function stays linear on long runs, mixes, and word lists', { concurrency: true, timeout: TIMEOUT_MS + 10_000 }, () => {
  for (const part of ['0/4', '1/4', '2/4', '3/4']) {
    it(`part ${part}`, async () => {
      const child = spawn(process.execPath, [...FLAGS, '--import', 'tsx', 'tests/helpers/slow-shapes.ts', part],
        { cwd: path.resolve(__dirname, '..'), stdio: ['ignore', 'pipe', 'pipe'], timeout: TIMEOUT_MS, killSignal: 'SIGKILL' });
      let out = '';
      let progress = '';
      child.stdout.setEncoding('utf8').on('data', (d: string) => (out += d));
      child.stderr.setEncoding('utf8').on('data', (d: string) => (progress = (progress + d).slice(-600)));
      await new Promise((resolve) => child.on('close', resolve));
      const lines = out.split('\n').filter(Boolean).map((l) => JSON.parse(l));
      assert.deepEqual(lines.filter((l) => !l.done), [],
        'slow: make the pattern linear. missing: add the new function to CALLS or NOT_TIMED in tests/helpers/slow-shapes.ts');
      const done = lines.at(-1);
      assert.ok(done?.done, `stopped at: ${progress}`);
      assert.ok(done.timed > 5000, `only ${done.timed} calls`);
    });
  }
});
