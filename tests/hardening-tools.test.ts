// Limits and isolation of the external tools.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findFrenchGrammarIssues, setGrammalecteCommandForTests } from '../src/grammar-fr';
import { hunspellBlocks, hunspellCheck, hunspellRejected } from '../src/hunspell';
import { voikkoGrammar, voikkoWords } from '../src/voikko';

const dir = mkdtempSync(path.join(os.tmpdir(), 'language-mcp-tools-'));
after(() => rmSync(dir, { recursive: true, force: true }));

/** A folder with one fake tool: a Node script. */
function fakeTool(name: string, script: string): string {
  const bin = mkdtempSync(path.join(dir, 'bin-'));
  writeFileSync(path.join(bin, name), `#!${process.execPath}\n${script}`);
  chmodSync(path.join(bin, name), 0o755);
  return bin;
}
async function withEnv<T>(name: string, value: string, run: () => Promise<T>): Promise<T> {
  const previous = process.env[name];
  process.env[name] = value;
  try {
    return await run();
  } finally {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  }
}
const withHunspell = <T>(script: string, run: () => Promise<T>) =>
  withEnv('PATH', `${fakeTool('hunspell', script)}${path.delimiter}${process.env.PATH}`, run);
async function grammar(script: string, timeoutMs?: number) {
  setGrammalecteCommandForTests([path.join(fakeTool('gram', script), 'gram')]);
  try {
    return await findFrenchGrammarIssues('Les enfant sont partis.', { timeoutMs });
  } finally {
    setGrammalecteCommandForTests(null);
  }
}
/** Writes a text in two parts, cut inside its first two-byte letter. */
const twoParts = (text: string) => `
const b = Buffer.from(${JSON.stringify(text)}); const at = b.indexOf(0xc3) + 1;
process.stdout.write(b.subarray(0, at)); setTimeout(() => process.stdout.write(b.subarray(at)), 200);`;
/** Writes 200 MB. */
const flood = (stream: string) => `
const block = Buffer.alloc(1 << 20, 'x'); let n = 0;
const more = () => { if (n++ < 200) process.${stream}.write(block, more); }; more();`;

describe('working directory of hunspell', () => {
  const cwd = process.cwd();
  before(() => {
    const project = path.join(dir, 'project');
    mkdirSync(project);
    for (const d of ['nl', 'en_US', 'fr']) writeFileSync(path.join(project, `.hunspell_${d}`), 'woordd\n');
    process.chdir(project);
  });
  after(() => process.chdir(cwd));

  it('ignores a personal word list in the folder of the caller', async () => {
    for (const lang of ['nl', 'en_US', 'fr'] as const) {
      assert.equal((await hunspellCheck(['woordd'], lang)).results.get('woordd')!.correct, false, lang);
      assert.deepEqual([...await hunspellRejected(['woordd'], lang)], ['woordd'], lang);
    }
  });
});

describe('output of external tools', () => {
  it('keeps a letter whole when it arrives in two parts', async () => {
    assert.deepEqual(await withHunspell(twoParts('@(#) x\n# caféé 0\n\n'), () => hunspellBlocks(['caféé'], 'fr', '-a')), [['# caféé 0']]);
    assert.deepEqual([...await withHunspell(twoParts('caféé\n'), () => hunspellRejected(['caféé'], 'fr'))], ['caféé']);
    const error = { nStart: 4, nEnd: 10, sRuleId: 'g3__gn_x__b3_a1_1', sType: 'gn', sMessage: 'Erroné.', aSuggestions: ['enfants'] };
    const r = await grammar(twoParts(JSON.stringify({ grammalecte: '1', data: [{ iParagraph: 1, lGrammarErrors: [error] }] })));
    assert.equal(r.issues[0].explanation, 'Grammalecte: Erroné.');
  });

  for (const stream of ['stdout', 'stderr']) {
    it(`stops a tool that keeps writing to ${stream}`, { timeout: 60_000 }, async () => {
      await assert.rejects(withHunspell(flood(stream), () => hunspellBlocks(['a'], 'nl', '-a')), /too much output/);
      await assert.rejects(withHunspell(flood(stream), () => hunspellRejected(['a'], 'nl')), /too much output/);
      assert.match((await grammar(flood(stream))).detail ?? '', /too much output/);
      const bin = fakeTool('voikkospell', flood(stream));
      await assert.rejects(withEnv('LANGUAGE_MCP_VOIKKO_BIN_DIR', bin, () => voikkoWords(['kissa'])), /too much output/);
    });
  }

  it('collects the grammar findings of one very long paragraph in linear time', { timeout: 30_000 }, async () => {
    const bin = fakeTool('voikkogc', `
const lines = require('fs').readFileSync(0, 'utf8').split('\\n').slice(0, -1);
process.stdout.write(lines.map((_, i) => ((i + 1) + ' [code=8, level=0, descr="", stpos=0, len=1, suggs={}] (x)\\n').repeat(50) + (i + 1) + ' -\\n').join(''));`);
    const start = performance.now();
    const [found] = await withEnv('LANGUAGE_MCP_VOIKKO_BIN_DIR', bin, () => voikkoGrammar(['a. '.repeat(470_000)]));
    assert.equal(found!.length, 4700 * 50);
    assert.ok(performance.now() - start < 3000);
  });

  it('gives Grammalecte a private input file and ends it at the time limit', async () => {
    const seen = path.join(dir, 'seen.json');
    const r = await grammar(`
process.on('SIGTERM', () => {});
const fs = require('fs'); const file = process.argv[process.argv.indexOf('-f') + 1];
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ pid: process.pid, mode: fs.statSync(file).mode & 0o777 }));
setInterval(() => {}, 1000);`, 2000);
    assert.match(r.detail ?? '', /timed out/);
    const { pid, mode } = JSON.parse(readFileSync(seen, 'utf8'));
    assert.equal(mode, 0o600);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.throws(() => process.kill(pid, 0), /ESRCH/);
  });
});
