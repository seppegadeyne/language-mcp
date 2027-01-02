// The bundled data is what its source notes say it is.
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const assets = path.resolve(__dirname, '..', 'assets');
const files = (readdirSync(assets, { recursive: true }) as string[]).sort();

it('records the SHA-256 of every bundled data file next to its name', () => {
  const notes = files.filter((f) => /(?:-SOURCE\.txt|README\.md)$/.test(f)).map((f) => readFileSync(path.join(assets, f), 'utf8')).join('\n');
  const data = files.filter((f) => /\.(?:dic|aff|tsv|csv|gz)$/.test(f));
  assert.ok(data.length >= 13, data.join());
  for (const file of data) {
    const sum = createHash('sha256').update(readFileSync(path.join(assets, file))).digest('hex');
    const name = path.basename(file).replaceAll('.', '\\.');
    assert.match(notes, new RegExp(`\\b${name}\\b[^\\n]*\\n?[^\\n]*\\b${sum}\\b`), file);
  }
});

it('has no invisible characters in the word tables', () => {
  for (const file of files.filter((f) => f.endsWith('.tsv'))) {
    assert.doesNotMatch(readFileSync(path.join(assets, file), 'utf8'), /[\u200b\u2060\ufeff]/, file);
  }
});

it('reads word lists from the package only, never from the working directory', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'language-mcp-assets-'));
  try {
    const root = path.resolve(assets, '..');
    const [pkg, project] = [path.join(dir, 'pkg'), path.join(dir, 'project')];
    for (const d of [pkg, project]) mkdirSync(d);
    cpSync(path.join(root, 'src'), path.join(pkg, 'src'), { recursive: true });
    symlinkSync(path.join(root, 'node_modules'), path.join(pkg, 'node_modules'), 'dir');
    cpSync(assets, path.join(project, 'assets'), { recursive: true });
    for (const name of ['nl', 'fr', 'en_US']) cpSync(path.join(assets, `${name}.dic`), path.join(project, `${name}.dic`));
    const code = `
      const m = Object.assign({}, ...['hunspell', 'frequency', 'synonyms', 'lexicon-fr'].map((f) => require(${JSON.stringify(path.join(pkg, 'src'))} + '/' + f + '.ts')));
      console.log(JSON.stringify([m.frequencyTableAvailable('nl'), m.synonymTableAvailable('fr'), m.frenchLexiconAvailable(), ['nl', 'fr', 'en_US'].map((l) => m.resolveDict(l))]));`;
    const run = (cwd: string) => JSON.parse(execFileSync(process.execPath, ['--import', require.resolve('tsx'), '-e', code], { cwd, encoding: 'utf8' }));
    const [zipf, synonyms, lexicon, dictionaries] = run(project);
    assert.deepEqual([zipf, synonyms, lexicon], [false, false, false]);
    for (const d of dictionaries) assert.ok(!path.resolve(project, d).startsWith(project) || /^\w+$/.test(d), d);
    symlinkSync(assets, path.join(pkg, 'assets'), 'dir');
    assert.deepEqual(run(project), [true, true, true, ['nl', 'fr', 'en_US'].map((l) => path.join(pkg, 'assets', l))]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
