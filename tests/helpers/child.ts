import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');

/**
 * Run a few lines of code in a child process that is killed after `limitMs`, so
 * that heavy input cannot hang the suite. The code sees the exports of the given
 * source modules as `m`; only the code is timed. Returns what the code returns.
 */
export async function inTime(modules: string[], code: string, limitMs = 2000): Promise<any> {
  const script = `
    const m = Object.assign({}, ...${JSON.stringify(modules)}.map((f) => require(${JSON.stringify(path.join(ROOT, 'src'))} + '/' + f)));
    (async () => {
      const start = performance.now();
      const value = await (async () => { ${code} })();
      process.stdout.write(JSON.stringify({ ms: Math.round(performance.now() - start), value }));
    })().catch((e) => { console.error(e); process.exit(1); });`;
  const startup = 15_000; // loading tsx on a busy machine
  const out = await new Promise<string>((resolve, reject) => execFile(
    process.execPath, ['--max-old-space-size=2048', '--import', 'tsx', '-e', script],
    { cwd: ROOT, timeout: limitMs + startup, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024 },
    (e, stdout, stderr) => (e ? reject(new Error(`${e.killed ? `no answer within ${limitMs + startup} ms` : stderr.slice(-800) || e.message}: ${code.trim().slice(0, 200)}`)) : resolve(stdout)),
  ));
  const { ms, value } = JSON.parse(out) as { ms: number; value: unknown };
  assert.ok(ms < limitMs, `${ms} ms, limit ${limitMs}: ${code.trim().slice(0, 200)}`);
  return value;
}
