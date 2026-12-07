'use strict';
// Fake voikkospell, voikkogc, and voikkohyphenate: replays recorded output of a real
// Voikko (tests/fixtures/voikko/recorded.json) so the suite needs no install.
// FAKE_VOIKKO_MODE: unset or 4.3.3 (voikkospell with a PIPE as stdin corrupts the second word and
// prints the last block twice, like the real 4.3.3; with a regular file the output is clean),
// dup-last (last spell block twice for any stdin), reversed (the readings of every word in reverse order), limit-suggest:<N> (every word without a recording is a
// generated unknown word; a -s run with more than N words fails), master, no-dictionary, garbage, hang, stderr-error. LANGUAGE_MCP_VOIKKO_RECORD=1 records missing items from
// the real tools found on PATH (this directory is skipped). voikkogc splits a line longer than 99,999
// characters into extra paragraphs, like the real 4.3.3.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const RECORDED = path.join(__dirname, '..', '..', 'fixtures', 'voikko', 'recorded.json');
const NO_DICT = 'E: Initialization of Voikko failed: No valid dictionaries were found';

function load() {
  return JSON.parse(fs.readFileSync(RECORDED, 'utf8'));
}

function sortedObject(o) {
  return Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
}

function save(data) {
  const out = { meta: data.meta, spell: sortedObject(data.spell), hyphenate: sortedObject(data.hyphenate), grammar: sortedObject(data.grammar) };
  const tmp = `${RECORDED}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(out, null, 2) + '\n');
  fs.renameSync(tmp, RECORDED);
}

function realTool(tool) {
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir || path.resolve(dir) === __dirname) continue;
    const file = path.join(dir, tool);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      return file;
    } catch {
      continue; // not in this directory; try the next PATH entry
    }
  }
  return null;
}

function runReal(tool, args, input) {
  const file = realTool(tool);
  if (!file) fail(`E: fake ${tool}: LANGUAGE_MCP_VOIKKO_RECORD=1 but no real ${tool} on PATH`, 4);
  const r = spawnSync(file, args, { input, encoding: 'utf8' });
  if (r.status !== 0 || /^E:/m.test(r.stderr)) fail(`E: fake ${tool}: real tool failed: ${r.stderr.trim()}`, 4);
  return r.stdout.split('\n');
}

function fail(message, code) {
  process.stderr.write(message + '\n');
  process.exit(code);
}

function recordMeta(data) {
  const version = spawnSync(realTool('voikkospell'), ['--version'], { encoding: 'utf8' }).stdout;
  const list = spawnSync(realTool('voikkospell'), ['-l'], { encoding: 'utf8' }).stdout;
  data.meta = {
    libvoikko: (/libvoikko version (\S+)/.exec(version) || [])[1] || 'unknown',
    dictionary: list.split('\n').find((l) => l.startsWith('fi')) || 'unknown',
    recorded: new Date().toISOString().slice(0, 10),
  };
}

function readStdin() {
  const text = fs.readFileSync(0, 'utf8');
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function missing(tool, item) {
  fail(`E: fake ${tool}: no recording for "${item}"; run \`npm run test:record\` on a machine with Voikko`, 3);
}

function requireUtf8() {
  const current = [process.env.LC_ALL, process.env.LC_CTYPE, process.env.LANG].find((v) => v) || '';
  if (!/UTF-?8/i.test(current)) fail('E: Error while reading from stdin', 0);
}

function hang() {
  setInterval(() => {}, 1000);
}

function recording() {
  return process.env.LANGUAGE_MCP_VOIKKO_RECORD === '1';
}

function parseSpellBlocks(lines) {
  const blocks = new Map();
  let cur = null;
  for (const line of lines) {
    const head = /^([CW]): (.*)$/.exec(line);
    if (head) {
      cur = blocks.has(head[2]) ? null : { c: head[1] === 'C', s: [], a: [] };
      if (cur) blocks.set(head[2], cur);
    } else if (cur && line.startsWith('S: ')) {
      cur.s.push(line.slice(3));
    } else if (cur && line.startsWith('A(')) {
      const m = /^A\(.*\):(\d+):(.*)$/.exec(line);
      if (!m) continue;
      const i = Number(m[1]) - 1;
      (cur.a[i] = cur.a[i] || []).push(m[2]);
    }
  }
  return blocks;
}

function spell(args) {
  if (args.includes('--version')) {
    const meta = load().meta;
    process.stdout.write(`voikkospell version ${meta.libvoikko}\nlibvoikko version ${meta.libvoikko}\n`);
    return;
  }
  const mode = process.env.FAKE_VOIKKO_MODE || '4.3.3';
  if (args.includes('-l')) {
    if (mode !== 'no-dictionary') process.stdout.write(load().meta.dictionary + '\n');
    return;
  }
  if (mode === 'no-dictionary') fail(NO_DICT, 1);
  requireUtf8();
  if (mode === 'hang') return hang();
  const lines = readStdin();
  const data = load();
  const limit = /^limit-suggest:(\d+)$/.exec(mode);
  if (limit && args.includes('-s') && lines.length - 1 > Number(limit[1])) {
    fail(`E: fake voikkospell: ${lines.length - 1} words with -s, more than ${limit[1]}`, 5);
  }
  const absent = limit ? [] : [...new Set(lines.filter((w) => w !== '' && !(w in data.spell)))];
  if (absent.length > 0) {
    if (!recording()) missing('voikkospell', absent[0]);
    // Always record both suggestions and morphology, whatever the caller asked for.
    const opts = args.filter((a) => a.includes('=') && !a.startsWith('-'));
    const real = parseSpellBlocks(runReal('voikkospell', ['-s', '-m', ...opts], absent.join('\n') + '\n'));
    for (const w of absent) {
      if (!real.has(w)) fail(`E: fake voikkospell: real tool gave no result for "${w}"`, 4);
      data.spell[w] = real.get(w);
    }
    recordMeta(data);
    save(data);
  }
  const wantS = args.includes('-s');
  const wantM = args.includes('-m');
  const blocks = lines.map((w, i) => {
    const r = data.spell[w] ?? { c: false, s: [], a: [] };
    const out = [`${r.c ? 'C' : 'W'}: ${mode === 'garbage' && i === 1 ? 'garbage' : w}`];
    if (!r.c && wantS) out.push(...r.s.map((s) => `S: ${s}`));
    if (r.c && wantM) (mode === 'reversed' ? [...r.a].reverse() : r.a).forEach((kvs, n) => kvs.forEach((kv) => out.push(`A(${w}):${n + 1}:${kv}`)));
    return out;
  });
  // Node gives a child a socket pair, not a FIFO, so anything but a regular file counts as a pipe.
  // Real 4.3.3 with a pipe as stdin: the word at a 4096-byte boundary is corrupted (the part before
  // it plus the whole word) and the last block is printed twice. Mirrored for the second block.
  if (mode === '4.3.3' && !fs.fstatSync(0).isFile() && blocks.length >= 2) {
    const w = lines[1];
    blocks[1][0] = blocks[1][0].slice(0, 3) + w.slice(0, Math.ceil(w.length / 2)) + w;
    blocks.push(blocks[blocks.length - 1]);
  }
  if (mode === 'dup-last' && blocks.length >= 2) blocks.push(blocks[blocks.length - 1]);
  process.stdout.write(blocks.flat().map((l) => l + '\n').join(''));
  if (mode === 'stderr-error') process.stderr.write('E: fake error after normal output\n');
}

function hyphenate(args) {
  const mode = process.env.FAKE_VOIKKO_MODE || '4.3.3';
  if (mode === 'no-dictionary') fail(NO_DICT, 1);
  requireUtf8();
  if (mode === 'hang') return hang();
  const lines = readStdin();
  const data = load();
  const absent = [...new Set(lines.filter((w) => w !== '' && !(w in data.hyphenate)))];
  if (absent.length > 0) {
    if (!recording()) missing('voikkohyphenate', absent[0]);
    const real = runReal('voikkohyphenate', args, absent.join('\n') + '\n');
    absent.forEach((w, i) => (data.hyphenate[w] = real[i]));
    recordMeta(data);
    save(data);
  }
  const out = lines.map((w, i) => (mode === 'garbage' && i === 1 ? 'garbage' : w === '' ? '' : data.hyphenate[w]));
  process.stdout.write(out.map((l) => l + '\n').join(''));
  if (mode === 'stderr-error') process.stderr.write('E: fake error after normal output\n');
}

function grammar() {
  const mode = process.env.FAKE_VOIKKO_MODE || '4.3.3';
  if (mode === 'no-dictionary') fail(NO_DICT, 1);
  requireUtf8();
  if (mode === 'hang') return hang();
  const lines = readStdin();
  const data = load();
  const MAX_LINE = 99999;
  const isLong = (p) => [...p].length > MAX_LINE;
  const absent = [...new Set(lines.filter((p) => !isLong(p) && !(p in data.grammar)))];
  if (absent.length > 0) {
    if (!recording()) missing('voikkogc', absent[0]);
    const real = runReal('voikkogc', ['-n', 'explanation_language=en', 'accept_titles=1', 'accept_unfinished_paragraphs=1', 'accept_bulleted_lists=1'], absent.join('\n') + '\n');
    for (const p of absent) data.grammar[p] = [];
    for (const line of real) {
      const m = /^(\d+) (.*)$/.exec(line);
      if (m && m[2] !== '-') data.grammar[absent[Number(m[1]) - 1]].push(m[2]);
    }
    recordMeta(data);
    save(data);
  }
  const out = [];
  let n = 0;
  for (const p of lines) {
    if (isLong(p)) {
      // Real 4.3.3 reads 99,999 characters per line; the rest becomes extra paragraphs without findings.
      for (let k = Math.ceil([...p].length / MAX_LINE); k > 0; k--) out.push(`${++n} -`);
      continue;
    }
    n++;
    for (const f of data.grammar[p]) out.push(`${n} ${f}`);
    out.push(`${n} -`);
  }
  process.stdout.write(out.map((l) => l + '\n').join(''));
  if (mode === 'stderr-error') process.stderr.write('E: fake error after normal output\n');
}

function main(tool) {
  const args = process.argv.slice(2);
  if (tool === 'voikkospell') spell(args);
  else if (tool === 'voikkohyphenate') hyphenate(args);
  else grammar();
}

module.exports = { main };
