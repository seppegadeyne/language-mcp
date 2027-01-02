import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compareAnalyses, voikkoStatus, voikkoWords, voikkoHyphenate, voikkoGrammar, resetVoikkoStatusForTests } from '../src/voikko.js';

const FAKE_DIR = path.join(__dirname, 'helpers', 'fake-voikko');
const KEYS = ['LANGUAGE_MCP_VOIKKO', 'LANGUAGE_MCP_VOIKKO_BIN_DIR', 'LANGUAGE_MCP_VOIKKO_DICT_DIR', 'FAKE_VOIKKO_MODE', 'LANG', 'LC_ALL', 'LC_CTYPE'];
const saved: Record<string, string | undefined> = {};

before(() => {
  for (const k of KEYS) saved[k] = process.env[k];
});
after(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});
beforeEach(() => {
  process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR = FAKE_DIR;
  delete process.env.LANGUAGE_MCP_VOIKKO;
  delete process.env.FAKE_VOIKKO_MODE;
  resetVoikkoStatusForTests();
});

async function inMode<T>(mode: string, fn: () => Promise<T>): Promise<T> {
  process.env.FAKE_VOIKKO_MODE = mode;
  try {
    return await fn();
  } finally {
    delete process.env.FAKE_VOIKKO_MODE;
  }
}

const SPELL_WORDS = ['kissa', 'kisssa', 'enään', 'EU:n', 'tehdään', 'voit', 'talossasi', 'ja', 'linja-auto', 'Helsingissä'];

test('voikkoStatus reports version and dictionary', async () => {
  assert.deepEqual(await voikkoStatus(), { available: true, dictionary: 'fi-x-standard', version: '4.3.3' });
});

test('voikkoStatus is unavailable when the tool is missing', async () => {
  process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR = path.join(FAKE_DIR, 'empty');
  const s = await voikkoStatus();
  assert.equal(s.available, false);
  assert.match(s.reason ?? '', /voikkospell not found/);
});

test('voikkoStatus is unavailable when disabled by the environment', async () => {
  process.env.LANGUAGE_MCP_VOIKKO = 'off';
  const s = await voikkoStatus();
  assert.equal(s.available, false);
  assert.match(s.reason ?? '', /LANGUAGE_MCP_VOIKKO=off/);
});

test('voikkoStatus is unavailable without a Finnish dictionary', async () => {
  const s = await inMode('no-dictionary', voikkoStatus);
  assert.equal(s.available, false);
  assert.match(s.reason ?? '', /no Finnish Voikko dictionary found/);
});

test('a negative status is not cached', async () => {
  assert.equal((await inMode('no-dictionary', voikkoStatus)).available, false);
  assert.equal((await voikkoStatus()).available, true);
});

test('a positive status is cached per environment', async () => {
  assert.equal((await voikkoStatus()).available, true);
  // Same key: the broken mode is never consulted.
  assert.equal((await inMode('no-dictionary', voikkoStatus)).available, true);
  // A different key is looked up again.
  process.env.LANGUAGE_MCP_VOIKKO_DICT_DIR = '/nonexistent';
  try {
    assert.equal((await inMode('no-dictionary', voikkoStatus)).available, false);
  } finally {
    delete process.env.LANGUAGE_MCP_VOIKKO_DICT_DIR;
  }
});

test('voikkoWords separates correct and unknown words with ordered suggestions', async () => {
  const r = await voikkoWords(['kissa', 'kisssa', 'enään', 'Helsingissä', 'linja-auto'], { suggestions: true });
  assert.equal(r.get('kissa')?.correct, true);
  assert.deepEqual(r.get('kissa')?.suggestions, []);
  assert.equal(r.get('kisssa')?.correct, false);
  assert.deepEqual(r.get('kisssa')?.suggestions, ['kissa', 'kissaa', 'kisassa', 'kisussa', 'Kiassa']);
  assert.equal(r.get('enään')?.suggestions[0], 'enää');
  assert.equal(r.get('Helsingissä')?.correct, true);
  assert.equal(r.get('linja-auto')?.correct, true);
});

test('voikkoWords returns suggestions only when asked', async () => {
  const r = await voikkoWords(['kisssa']);
  assert.equal(r.get('kisssa')?.correct, false);
  assert.deepEqual(r.get('kisssa')?.suggestions, []);
});

test('voikkoWords parses morphology', async () => {
  const r = await voikkoWords(['tehdään', 'voit', 'talossasi', 'EU:n'], { morphology: true });
  const tehdaan = r.get('tehdään')?.analyses ?? [];
  assert.equal(tehdaan[0].BASEFORM, 'tehdä');
  assert.equal(tehdaan[0].PERSON, '4');
  assert.equal(tehdaan[0].MOOD, 'indicative');
  const voit = r.get('voit')?.analyses ?? [];
  assert.equal(voit.length, 3);
  assert.ok(voit.some((a) => a.PERSON === '2' && a.NUMBER === 'singular'));
  assert.equal(r.get('talossasi')?.analyses[0].POSSESSIVE, '2s');
  const eu = r.get('EU:n');
  assert.equal(eu?.correct, true);
  assert.equal(eu?.analyses[0].BASEFORM, 'EU');
  assert.equal(eu?.analyses[0].SIJAMUOTO, 'omanto');
});

test('voikkoWords without morphology returns no analyses', async () => {
  const r = await voikkoWords(['tehdään']);
  assert.deepEqual(r.get('tehdään')?.analyses, []);
});

test('voikkoWords gives identical results for 4.3.3 and master behavior', async () => {
  const opts = { suggestions: true, morphology: true };
  const old = await inMode('4.3.3', () => voikkoWords(SPELL_WORDS, opts));
  const master = await inMode('master', () => voikkoWords(SPELL_WORDS, opts));
  assert.deepEqual([...old], [...master]);
});

test('voikkoWords handles a single word', async () => {
  const r = await voikkoWords(['kisssa'], { suggestions: true });
  assert.deepEqual(r.get('kisssa')?.suggestions.slice(0, 2), ['kissa', 'kissaa']);
});

test('the duplicated last block does not double the suggestions', async () => {
  const r = await voikkoWords(['kissa', 'kisssa'], { suggestions: true });
  assert.deepEqual(r.get('kisssa')?.suggestions, ['kissa', 'kissaa', 'kisassa', 'kisussa', 'Kiassa']);
});

test('the sentinel word works as first, middle, last, and only word', async () => {
  for (const words of [['ja', 'kissa', 'voit'], ['kissa', 'ja', 'voit'], ['kissa', 'voit', 'ja'], ['ja']]) {
    const r = await voikkoWords(words, { morphology: true });
    assert.equal(r.size, words.length);
    for (const w of words) assert.equal(r.get(w)?.correct, true, w);
  }
});

test('voikkoWords de-duplicates the input', async () => {
  const r = await voikkoWords(['kissa', 'kissa', 'kisssa', 'kissa']);
  assert.equal(r.size, 2);
});

test('voikkoWords accepts abbreviations with a dot', async () => {
  const r = await voikkoWords(['ns.', 'ns', 'kissa.']);
  assert.equal(r.get('ns.')?.correct, true);
  assert.equal(r.get('ns')?.correct, false);
  assert.equal(r.get('kissa.')?.correct, true);
});

test('words that cannot be sent come back incorrect without breaking the others', async () => {
  const long = 'a'.repeat(300);
  const r = await voikkoWords([long, 'kis sa', '', 'ka\tssa', 'kissa'], { suggestions: true, morphology: true });
  for (const w of [long, 'kis sa', '', 'ka\tssa']) {
    assert.deepEqual(r.get(w), { word: w, correct: false, suggestions: [], analyses: [] });
  }
  assert.equal(r.get('kissa')?.correct, true);
});

test('only unsendable words never spawn a process', async () => {
  process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR = path.join(FAKE_DIR, 'empty');
  assert.equal((await voikkoWords([])).size, 0);
  assert.equal((await voikkoWords(['a b'])).get('a b')?.correct, false);
});

test('voikkoWords keys NFD input by the original string', async () => {
  const nfd = 'Helsingissä'.normalize('NFD');
  assert.notEqual(nfd, 'Helsingissä');
  const r = await voikkoWords([nfd, 'Helsingissä']);
  assert.equal(r.get(nfd)?.correct, true);
  assert.equal(r.get('Helsingissä')?.correct, true);
  assert.equal(r.get(nfd)?.word, nfd);
});

test('voikkoWords works from a scrubbed environment because the wrapper forces UTF-8', async () => {
  for (const k of ['LANG', 'LC_ALL', 'LC_CTYPE']) delete process.env[k];
  assert.equal((await voikkoWords(['Helsingissä'])).get('Helsingissä')?.correct, true);
  process.env.LC_ALL = 'C';
  assert.equal((await voikkoWords(['Helsingissä'])).get('Helsingissä')?.correct, true);
});

test('the fake tools print only an error and exit 0 without a UTF-8 locale', () => {
  const env: NodeJS.ProcessEnv = { ...process.env, LC_ALL: 'C' };
  delete env.LANG;
  delete env.LC_CTYPE;
  const r = spawnSync(path.join(FAKE_DIR, 'voikkospell'), [], { input: 'kissa\nja\n', encoding: 'utf8', env });
  assert.equal(r.stdout, '');
  assert.equal(r.status, 0);
  assert.match(r.stderr, /^E: Error while reading from stdin/);
});

test('voikkoWords rejects when the tool reports an error on stderr', async () => {
  await assert.rejects(inMode('stderr-error', () => voikkoWords(['kissa'])), /voikkospell reported an error: E: fake error/);
  await assert.rejects(inMode('stderr-error', () => voikkoHyphenate(['kissa'])), /voikkohyphenate/);
  await assert.rejects(inMode('stderr-error', () => voikkoGrammar(['Kissa istuu pöydällä.'])), /voikkogc/);
});

test('voikkoWords rejects when a result is for another word', async () => {
  await assert.rejects(inMode('garbage', () => voikkoWords(['kissa', 'voit', 'ja'])), /result 2 is for "garbage", expected "voit"/);
});

test('voikkoWords rejects when the tool exits non-zero', async () => {
  await assert.rejects(inMode('no-dictionary', () => voikkoWords(['kissa'])), /exited with code 1.*No valid dictionaries/);
});

test('voikkoWords rejects when the tool is not installed', async () => {
  process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR = path.join(FAKE_DIR, 'empty');
  await assert.rejects(voikkoWords(['kissa']), /voikkospell not found/);
});

test('voikkoWords rejects when disabled', async () => {
  process.env.LANGUAGE_MCP_VOIKKO = 'off';
  await assert.rejects(voikkoWords(['kissa']), /disabled/);
});

test('voikkoWords times out and kills a hanging tool', async () => {
  const started = Date.now();
  await assert.rejects(inMode('hang', () => voikkoWords(['kissa'], { timeoutMs: 300 })), /voikkospell timed out after 300 ms/);
  assert.ok(Date.now() - started < 2000);
});

test('a missing recording surfaces the fake message', async () => {
  const saveRecord = process.env.LANGUAGE_MCP_VOIKKO_RECORD;
  delete process.env.LANGUAGE_MCP_VOIKKO_RECORD;
  try {
    await assert.rejects(voikkoWords(['zzzvoikkoeiole']), /exited with code 3.*no recording for "zzzvoikkoeiole"/);
  } finally {
    if (saveRecord !== undefined) process.env.LANGUAGE_MCP_VOIKKO_RECORD = saveRecord;
  }
});

test('voikkoHyphenate splits plain, compound, unknown, and dotted words', async () => {
  const r = await voikkoHyphenate(['tietokoneohjelmointikurssi', 'linja-auto', 'kisssa', 'ns.']);
  assert.deepEqual(r.get('tietokoneohjelmointikurssi'), ['tie', 'to', 'ko', 'ne', 'oh', 'jel', 'moin', 'ti', 'kurs', 'si']);
  assert.deepEqual(r.get('linja-auto'), ['lin', 'ja', '-au', 'to']);
  assert.deepEqual(r.get('kisssa'), ['kiss', 'sa']);
  assert.deepEqual(r.get('ns.'), ['ns.']);
});

test('voikkoHyphenate rejects a result for another word', async () => {
  await assert.rejects(inMode('garbage', () => voikkoHyphenate(['kissa', 'linja-auto'])), /expected a hyphenation of "linja-auto"/);
});

test('voikkoGrammar reports a duplicate word with UTF-16 offsets and a suggestion', async () => {
  const [r] = await voikkoGrammar(['Minä olen olen kotona.']);
  assert.deepEqual(r, [{ code: 8, start: 5, end: 14, suggestions: ['olen'], message: 'Remove duplicate word.' }]);
});

test('voikkoGrammar converts code-point offsets after an emoji', async () => {
  const text = '\u{1F600} Minä olen olen kotona.';
  const [r] = await voikkoGrammar([text]);
  assert.equal(r?.length, 1);
  // The emoji is two UTF-16 units but one code point.
  assert.equal(r?.[0].start, 7 + 1);
  assert.equal(text.slice(r?.[0].start, r?.[0].end), 'olen olen');
});

test('voikkoGrammar replaces newlines and tabs without moving offsets', async () => {
  const text = 'Kissa\tistuu\nistuu pöydällä.';
  const [r] = await voikkoGrammar([text]);
  assert.equal(r?.length, 1);
  assert.equal(text.slice(r?.[0].start, r?.[0].end), 'istuu\nistuu');
  assert.deepEqual(r?.[0].suggestions, ['istuu']);
});

test('voikkoGrammar returns null for blank paragraphs and [] for clean ones', async () => {
  assert.deepEqual(await voikkoGrammar(['', '  \t ', 'Kissa istuu pöydällä.']), [null, null, []]);
  assert.deepEqual(await voikkoGrammar(['']), [null]);
});

test('voikkoGrammar matches findings to the right paragraph', async () => {
  const r = await voikkoGrammar(['Kissa istuu pöydällä.', 'Minä olen olen kotona.', '', 'Kissa istuu pöydällä.', 'Hän lähti , ja tuli.']);
  assert.deepEqual(r[0], []);
  assert.equal(r[1]?.[0].code, 8);
  assert.equal(r[2], null);
  assert.deepEqual(r[3], []);
  assert.equal(r[4]?.[0].code, 3);
  assert.deepEqual(r[4]?.[0].suggestions, [',']);
});

test('voikkoGrammar keeps a finding with no suggestion', async () => {
  const [r] = await voikkoGrammar(['Minä tulla.']);
  assert.deepEqual(r, [{ code: 17, start: 0, end: 11, suggestions: [], message: 'Sentence should contain one or more main verbs.' }]);
});

test('the fake voikkospell mirrors the real pipe defect and is clean from a file', () => {
  const input = 'kissa\nvoit\nja\n';
  const piped = spawnSync(path.join(FAKE_DIR, 'voikkospell'), [], { input, encoding: 'utf8', env: { ...process.env, FAKE_VOIKKO_MODE: '4.3.3', LC_ALL: 'C.UTF-8' } });
  const blocks = piped.stdout.split('\n').filter((l) => /^[CW]: /.test(l));
  assert.equal(blocks[1], 'C: vovoit');
  assert.equal(blocks.length, 4);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fake-voikko-test-'));
  try {
    fs.writeFileSync(path.join(tmp, 'in.txt'), input);
    const fd = fs.openSync(path.join(tmp, 'in.txt'), 'r');
    const filed = spawnSync(path.join(FAKE_DIR, 'voikkospell'), [], { stdio: [fd, 'pipe', 'pipe'], encoding: 'utf8', env: { ...process.env, FAKE_VOIKKO_MODE: '4.3.3', LC_ALL: 'C.UTF-8' } });
    fs.closeSync(fd);
    assert.deepEqual(filed.stdout.split('\n').filter((l) => /^[CW]: /.test(l)), ['C: kissa', 'C: voit', 'C: ja']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('voikkoWords is correct in the default mode for three or more words (stdin is a file)', async () => {
  const r = await voikkoWords(['kissa', 'voit', 'tehdään'], { morphology: true });
  assert.equal(r.get('voit')?.correct, true);
  assert.equal(r.get('voit')?.analyses.length, 3);
  assert.equal(r.get('tehdään')?.analyses[0].BASEFORM, 'tehdä');
});

test('voikkoWords still parses a duplicated last block (dup-last)', async () => {
  const r = await inMode('dup-last', () => voikkoWords(['kissa', 'kisssa', 'voit'], { suggestions: true }));
  assert.deepEqual(r.get('kisssa')?.suggestions, ['kissa', 'kissaa', 'kisassa', 'kisussa', 'Kiassa']);
  assert.equal(r.get('voit')?.correct, true);
});

test('voikkoGrammar finds a duplicate in the last of 250 short sentences at the exact offset', async () => {
  const text = 'Kissa istuu. '.repeat(249) + 'Minä olen olen kotona.';
  const [r] = await voikkoGrammar([text]);
  const dup = (r ?? []).filter((f) => f.code === 8);
  assert.equal(dup.length, 1);
  assert.equal(dup[0].start, text.indexOf('olen olen'));
  assert.equal(text.slice(dup[0].start, dup[0].end), 'olen olen');
});

test('voikkoGrammar finds a duplicate at the end of a 400-word sentence without a period', async () => {
  const text = 'kissa istuu '.repeat(199) + 'olen olen';
  const [r] = await voikkoGrammar([text]);
  const dup = (r ?? []).filter((f) => f.code === 8);
  assert.equal(dup.length, 1);
  assert.equal(text.slice(dup[0].start, dup[0].end), 'olen olen');
  assert.equal(dup[0].start, text.length - 'olen olen'.length);
});

test('voikkoGrammar finds an error before and after a long sentence of signs, dates, or foreign letters', async () => {
  const bad = 'Talossa asuu kissa kissa.';
  for (const [unit, n] of [['(talo), ', 100], ['talo/koira/', 300], ['?!', 150], ['(a),(b)… ', 99], ['3. toukokuuta konsertti talossa, ', 70], ['漢字', 300], ['\u00b2', 600], ['\u0301', 600], ['\u00c0', 600], ['\ufeff', 600]] as const) {
    const text = `${bad} Listassa on ${unit.repeat(n)}loppu. ${bad}`;
    const [r] = await voikkoGrammar([text]);
    const at = (r ?? []).filter((f) => f.code === 8).map((f) => f.start);
    assert.deepEqual(at, [text.indexOf('kissa kissa'), text.lastIndexOf('kissa kissa')], unit);
  }
});

test('the fake voikkogc splits a line over 99,999 characters into extra paragraphs, like the real tool', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'voikko-longline-'));
  try {
    const file = path.join(tmp, 'in.txt');
    fs.writeFileSync(file, 'a'.repeat(200_000) + '\nKissa istuu pöydällä.\n');
    const fd = fs.openSync(file, 'r');
    const r = spawnSync(path.join(FAKE_DIR, 'voikkogc'), [], { stdio: [fd, 'pipe', 'pipe'], encoding: 'utf8', env: { ...process.env, LC_ALL: 'C.UTF-8' } });
    fs.closeSync(fd);
    assert.deepEqual(r.stdout.split('\n').filter(Boolean), ['1 -', '2 -', '3 -', '4 -']);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('voikkoGrammar survives a 200,000-character line and still finds a later duplicate at its offset', async () => {
  const text = 'a'.repeat(200_000) + ' Minä olen olen kotona.';
  const [r] = await voikkoGrammar([text]);
  const dup = (r ?? []).filter((f) => f.code === 8);
  assert.equal(dup.length, 1);
  assert.equal(dup[0].start, text.indexOf('olen olen'));
  assert.equal(text.slice(dup[0].start, dup[0].end), 'olen olen');
});

test('voikkoGrammar survives 500,000 repeats of "a." and a million spaces after "1."', async () => {
  // Checked (an array, not null) and no parser error; the real checker does report the spaces.
  const [dots] = await voikkoGrammar(['a.'.repeat(500_000)]);
  assert.ok(Array.isArray(dots));
  const [spaces] = await voikkoGrammar(['1.' + ' '.repeat(1_000_000) + 'Kissa istuu.']);
  assert.ok(Array.isArray(spaces));
});

test('voikkoGrammar counts sentence ends that are not followed by whitespace', async () => {
  const text = 'Tämä on on hyvä. ' + 'Hei!'.repeat(300);
  const [r] = await voikkoGrammar([text]);
  const dup = (r ?? []).filter((f) => f.code === 8);
  assert.equal(dup.length, 1);
  assert.equal(text.slice(dup[0].start, dup[0].end), 'on on');
});

test('the temp directory is removed after success, failure, and timeout', async () => {
  const priv = fs.mkdtempSync(path.join(os.tmpdir(), 'voikko-tmpdir-test-'));
  const savedTmp = process.env.TMPDIR;
  process.env.TMPDIR = priv;
  const leftovers = (): string[] => fs.readdirSync(priv).filter((n) => n.startsWith('language-mcp-voikko-'));
  try {
    await voikkoWords(['kissa', 'voit']);
    assert.deepEqual(leftovers(), []);
    await assert.rejects(inMode('stderr-error', () => voikkoWords(['kissa'])));
    assert.deepEqual(leftovers(), []);
    await assert.rejects(inMode('hang', () => voikkoWords(['kissa'], { timeoutMs: 300 })), /timed out/);
    assert.deepEqual(leftovers(), []);
  } finally {
    if (savedTmp === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = savedTmp;
    fs.rmSync(priv, { recursive: true, force: true });
  }
});

const an = (BASEFORM: string, CLASS = 'nimisana', extra: Record<string, string> = {}) => ({ BASEFORM, CLASS, ...extra });

test('compareAnalyses puts name readings last', () => {
  const list = [an('Talonen', 'sukunimi'), an('talo'), an('a', 'etunimi')];
  assert.deepEqual(list.sort(compareAnalyses).map((x) => x.BASEFORM), ['talo', 'a', 'Talonen']);
});

test('compareAnalyses puts the shorter base form first and counts code points', () => {
  assert.deepEqual([an('vastata'), an('vasta')].sort(compareAnalyses).map((x) => x.BASEFORM), ['vasta', 'vastata']);
  assert.deepEqual([an('ab'), an('😀')].sort(compareAnalyses).map((x) => x.BASEFORM), ['😀', 'ab']);
});

test('compareAnalyses breaks a length tie by lowercase code points, not by locale', () => {
  // localeCompare would put "ä" before "z"; code points put it after.
  assert.deepEqual([an('ä'), an('z')].sort(compareAnalyses).map((x) => x.BASEFORM), ['z', 'ä']);
  assert.deepEqual([an('B'), an('a')].sort(compareAnalyses).map((x) => x.BASEFORM), ['a', 'B']);
});

test('compareAnalyses is a total order: any permutation sorts to the same list', () => {
  const four = [an('se'), an('se', 'asemosana', { SIJAMUOTO: 'osanto' }), an('se', 'asemosana', { SIJAMUOTO: 'nimento' }), an('si')];
  const perms = (a: typeof four): (typeof four)[] => (a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));
  const sorted = JSON.stringify(four.slice().sort(compareAnalyses));
  const all = perms(four);
  assert.equal(all.length, 24);
  for (const p of all) assert.equal(JSON.stringify(p.sort(compareAnalyses)), sorted);
});

test('voikkoWords returns the same analyses when the tool prints the readings in reverse order', async () => {
  const words = ['vastaa', 'voi', 'siitä', 'talossasi', 'kissa'];
  const normal = await voikkoWords(words, { morphology: true });
  const reversed = await inMode('reversed', () => voikkoWords(words, { morphology: true }));
  for (const w of words) assert.deepEqual(reversed.get(w)?.analyses, normal.get(w)?.analyses, w);
  assert.ok((normal.get('vastaa')?.analyses.length ?? 0) > 1);
});
