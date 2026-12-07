/**
 * Finnish checks through an externally installed Voikko (libvoikko with the
 * voikko-fi dictionary, GPL). The command-line tools run as separate
 * processes over stdin/stdout; nothing is imported or bundled (ADR 003).
 *
 * Protocol notes (verified against libvoikko 4.3.3):
 * - voikkospell reads one word per line. Per line it prints `C: <word>` or
 *   `W: <word>`; with `-s` an unknown word is followed by `S: <suggestion>`
 *   lines, with `-m` a known word by `A(<word>):<n>:<KEY>=<VALUE>` lines
 *   (n = 1-based analysis index). There are no separator lines: a block
 *   starts at each `C: `/`W: ` line. `-M` prints nothing for unknown words,
 *   so it is never used.
 * - Measured with libvoikko 4.3.3 (Arch build, glibc 2.44): voikkospell reading
 *   stdin from a PIPE corrupts the word that straddles each 4096-byte boundary
 *   of the input (`Asiantuntevaa` -> `C: AsiantuntevaAsiantuntevaa`) and prints
 *   the last block twice. From a regular FILE neither happens. So every tool
 *   gets its stdin from a temp file, never a pipe. voikkohyphenate and voikkogc
 *   gave identical output for pipe and file. Upstream master does not print the
 *   last block twice. The sentinel word is sent last, extra sentinel blocks are
 *   accepted, and block i must be for word i: that is the fail-closed guard for
 *   other builds.
 * - Without a UTF-8 locale all tools print `E: Error while reading from
 *   stdin`, nothing on stdout, and exit 0. Every spawn uses utf8SpawnEnv().
 * - A line over 255 characters gives `E: Too long word` and no stdout line.
 * - `ignore_dot=1` accepts `kissa.` and `ns.` (abbreviations keep their dot).
 * - voikkohyphenate prints one line per word; `-s.` keeps every original
 *   character (`linja-auto` -> `lin.ja.-au.to`).
 * - voikkogc reads one paragraph per line (at most 99,999 characters; more becomes an extra paragraph)
 *   and prints, per finding,
 *   `<line> [code=8, level=0, descr="", stpos=5, len=9, suggs={"olen"}] (text)`
 *   and `<line> -` after each paragraph. stpos/len count code points.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { utf8SpawnEnv } from './hunspell.js';

export interface VoikkoStatus {
  available: boolean;
  version?: string;
  dictionary?: string;
  reason?: string;
}

export type VoikkoAnalysis = Record<string, string>;

export interface VoikkoWord {
  word: string;
  correct: boolean;
  suggestions: string[];
  analyses: VoikkoAnalysis[];
}

export interface VoikkoGrammarError {
  code: number;
  /** UTF-16 offsets into the paragraph as the caller passed it. */
  start: number;
  end: number;
  suggestions: string[];
  message: string;
}

const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_WORD_CODE_POINTS = 255;
const MAX_SUGGESTIONS = 8;
const SENTINEL = 'ja';
// Whitespace and C0/C1 control characters.
const UNSENDABLE = /[\s\u0000-\u001f\u007f-\u009f]/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

function dictArgs(): string[] {
  const dir = process.env.LANGUAGE_MCP_VOIKKO_DICT_DIR;
  return dir ? ['-p', dir] : [];
}

function codePointLength(s: string): number {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

/** Run one Voikko tool; resolve with stdout, reject on anything but a clean run. */
function run(tool: string, args: string[], stdin: string | null, timeoutMs: number): Promise<string> {
  if (process.env.LANGUAGE_MCP_VOIKKO === 'off') {
    return Promise.reject(new Error('Voikko is disabled by LANGUAGE_MCP_VOIKKO=off'));
  }
  const binDir = process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR;
  const command = binDir ? path.join(binDir, tool) : tool;
  let tmp: string | undefined;
  let fd: number | undefined;
  const cleanup = (): void => {
    if (fd !== undefined) fs.closeSync(fd);
    fd = undefined;
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
    tmp = undefined;
  };
  return new Promise<string>((resolve, reject) => {
    let proc: ReturnType<typeof spawn>;
    try {
      if (stdin !== null) {
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'language-mcp-voikko-'));
        const file = path.join(tmp, 'input.txt');
        fs.writeFileSync(file, stdin, { encoding: 'utf8', mode: 0o600 });
        fd = fs.openSync(file, 'r');
      }
      // stdin is a regular file, never a pipe (see the protocol notes).
      proc = spawn(command, args, { stdio: [fd ?? 'ignore', 'pipe', 'pipe'], env: utf8SpawnEnv() });
    } catch (e) {
      cleanup();
      reject(e);
      return;
    }
    if (fd !== undefined) {
      fs.closeSync(fd);
      fd = undefined;
    }
    let out = '';
    let err = '';
    let settled = false;
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      fn();
    };
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      finish(() => reject(new Error(`${tool} timed out after ${timeoutMs} ms`)));
    }, timeoutMs);
    proc.stdout!.setEncoding('utf8');
    proc.stderr!.setEncoding('utf8');
    proc.stdout!.on('data', (d: string) => (out += d));
    proc.stderr!.on('data', (d: string) => (err += d));
    proc.on('error', (e: NodeJS.ErrnoException) => {
      finish(() => reject(new Error(e.code === 'ENOENT' ? `${tool} not found (install libvoikko)` : `${tool} failed to start: ${e.message}`)));
    });
    proc.on('close', (code) => {
      finish(() => {
        // Exit 0 is not proof of success: a missing UTF-8 locale prints `E:` and exits 0.
        const errLines = err.split('\n').filter((l) => l.startsWith('E:'));
        if (code !== 0) reject(new Error(`${tool} exited with code ${code}${err.trim() ? `: ${err.trim()}` : ''}`));
        else if (errLines.length > 0) reject(new Error(`${tool} reported an error: ${errLines.join(' ')}`));
        else resolve(out);
      });
    });
  });
}

type StatusKey = string;
let positiveStatus: { key: StatusKey; status: VoikkoStatus } | null = null;

export function resetVoikkoStatusForTests(): void {
  positiveStatus = null;
}

/** Is Voikko usable? Only a positive answer is cached, so a later install works without a restart. */
export async function voikkoStatus(): Promise<VoikkoStatus> {
  if (process.env.LANGUAGE_MCP_VOIKKO === 'off') {
    return { available: false, reason: 'disabled by LANGUAGE_MCP_VOIKKO=off' };
  }
  const key = JSON.stringify([process.env.LANGUAGE_MCP_VOIKKO, process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR, process.env.LANGUAGE_MCP_VOIKKO_DICT_DIR]);
  if (positiveStatus && positiveStatus.key === key) return positiveStatus.status;
  try {
    const list = await run('voikkospell', [...dictArgs(), '-l'], null, DEFAULT_TIMEOUT_MS);
    const dictLine = list.split('\n').find((l) => l.startsWith('fi'));
    if (!dictLine) {
      return { available: false, reason: 'no Finnish Voikko dictionary found (install voikko-fi, or unpack a dictionary under ~/.voikko)' };
    }
    const dictionary = dictLine.split(':')[0].trim();
    const ver = await run('voikkospell', ['--version'], null, DEFAULT_TIMEOUT_MS);
    const version = /libvoikko version (\S+)/.exec(ver)?.[1];
    const status: VoikkoStatus = { available: true, dictionary, ...(version ? { version } : {}) };
    positiveStatus = { key, status };
    return status;
  } catch (e) {
    // The failure is the answer: it is returned as the actionable reason, not swallowed.
    return { available: false, reason: (e as Error).message };
  }
}

export const NAME_CLASSES = new Set(['etunimi', 'sukunimi', 'nimi', 'paikannimi']);
const cpLength = (s: string) => [...s].length;
const cpCompare = (a: string, b: string) => {
  const x = [...a], y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i].codePointAt(0)! - y[i].codePointAt(0)!;
  return x.length - y.length;
};
const stableJson = (a: VoikkoAnalysis) => JSON.stringify(Object.fromEntries(Object.entries(a).sort(([k], [l]) => cpCompare(k, l))));

/**
 * Canonical order of a word's readings: name readings last, shorter base form first, then base form by
 * code point, then the full analysis as text. Two builds of the same dictionary return the same readings
 * in a different order (39 of 742 recorded words), so Voikko's own numbering must not decide anything.
 */
export function compareAnalyses(a: VoikkoAnalysis, b: VoikkoAnalysis): number {
  const name = (x: VoikkoAnalysis) => (NAME_CLASSES.has(x.CLASS ?? '') ? 1 : 0);
  const base = (x: VoikkoAnalysis) => (x.BASEFORM ?? '').toLowerCase();
  return name(a) - name(b) || cpLength(base(a)) - cpLength(base(b)) || cpCompare(base(a), base(b)) || cpCompare(stableJson(a), stableJson(b));
}

function sendable(word: string): boolean {
  return word.length > 0 && !UNSENDABLE.test(word) && codePointLength(word) <= MAX_WORD_CODE_POINTS;
}

/** Can voikkospell take this word? (The wrapper answers `unknown` without asking when it cannot.) */
export function canSendToVoikko(word: string): boolean {
  return sendable(word.normalize('NFC'));
}

/** Split stdout into lines, dropping the final empty piece after the last newline. */
function outputLines(out: string): string[] {
  const lines = out.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

interface SpellBlock {
  word: string;
  correct: boolean;
  suggestions: string[];
  analyses: Map<number, VoikkoAnalysis>;
}

function parseSpell(out: string, sent: string[]): SpellBlock[] {
  const blocks: SpellBlock[] = [];
  for (const line of outputLines(out)) {
    const head = /^([CW]): (.*)$/.exec(line);
    if (head) {
      blocks.push({ word: head[2], correct: head[1] === 'C', suggestions: [], analyses: new Map() });
      continue;
    }
    const cur = blocks[blocks.length - 1];
    if (!cur) throw new Error(`voikkospell output starts with an unexpected line: ${line}`);
    if (line.startsWith('S: ')) {
      const s = line.slice(3);
      if (s && !cur.suggestions.includes(s) && cur.suggestions.length < MAX_SUGGESTIONS) cur.suggestions.push(s);
      continue;
    }
    // The word itself can contain ':' and ')', so match the known prefix, not a pattern.
    const prefix = `A(${cur.word}):`;
    const m = line.startsWith(prefix) ? /^(\d+):([^=]+)=(.*)$/.exec(line.slice(prefix.length)) : null;
    if (!m) throw new Error(`voikkospell output has an unexpected line: ${line}`);
    const n = Number(m[1]);
    const analysis = cur.analyses.get(n) ?? {};
    analysis[m[2]] = m[3];
    cur.analyses.set(n, analysis);
  }
  if (blocks.length < sent.length) throw new Error(`voikkospell returned ${blocks.length} results for ${sent.length} words (sentinel missing)`);
  for (let i = 0; i < blocks.length; i++) {
    const expected = i < sent.length ? sent[i] : SENTINEL;
    if (blocks[i].word !== expected) {
      throw new Error(`voikkospell result ${i + 1} is for "${blocks[i].word}", expected "${expected}"`);
    }
  }
  return blocks.slice(0, sent.length - 1);
}

/** Spelling (and optionally suggestions and morphology) for each word, keyed by the caller's string. */
export async function voikkoWords(
  words: string[],
  opts: { suggestions?: boolean; morphology?: boolean; timeoutMs?: number } = {},
): Promise<Map<string, VoikkoWord>> {
  const result = new Map<string, VoikkoWord>();
  const toSend: string[] = [];
  const seen = new Set<string>();
  for (const word of new Set(words)) {
    const nfc = word.normalize('NFC');
    if (!sendable(nfc)) {
      result.set(word, { word, correct: false, suggestions: [], analyses: [] });
    } else if (!seen.has(nfc)) {
      seen.add(nfc);
      toSend.push(nfc);
    }
  }
  if (toSend.length > 0) {
    const sent = [...toSend, SENTINEL];
    const args = [...dictArgs(), 'ignore_dot=1', ...(opts.suggestions ? ['-s'] : []), ...(opts.morphology ? ['-m'] : [])];
    const out = await run('voikkospell', args, sent.join('\n') + '\n', opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const blocks = parseSpell(out, sent);
    const byWord = new Map(toSend.map((w, i) => [w, blocks[i]]));
    for (const word of new Set(words)) {
      const b = byWord.get(word.normalize('NFC'));
      if (!b) continue;
      const analyses = [...b.analyses.entries()].map(([, a]) => a).sort(compareAnalyses);
      result.set(word, { word, correct: b.correct, suggestions: b.suggestions, analyses });
    }
  }
  return result;
}

/** Hyphenation parts per word (`linja-auto` -> `['lin', 'ja', '-au', 'to']`). */
export async function voikkoHyphenate(words: string[], opts: { timeoutMs?: number } = {}): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>();
  const toSend: string[] = [];
  const seen = new Set<string>();
  for (const word of new Set(words)) {
    const nfc = word.normalize('NFC');
    if (!sendable(nfc) || nfc.includes('.')) {
      result.set(word, [word]);
    } else if (!seen.has(nfc)) {
      seen.add(nfc);
      toSend.push(nfc);
    }
  }
  if (toSend.length > 0) {
    const sent = [...toSend, SENTINEL];
    const out = await run('voikkohyphenate', [...dictArgs(), '-s.', 'no_ugly_hyphenation=0'], sent.join('\n') + '\n', opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const lines = outputLines(out);
    if (lines.length !== sent.length) throw new Error(`voikkohyphenate returned ${lines.length} lines for ${sent.length} words`);
    sent.forEach((w, i) => {
      if (lines[i].replaceAll('.', '') !== w) throw new Error(`voikkohyphenate line ${i + 1} is "${lines[i]}", expected a hyphenation of "${w}"`);
    });
    const byWord = new Map(toSend.map((w, i) => [w, lines[i].split('.')]));
    for (const word of new Set(words)) {
      const parts = byWord.get(word.normalize('NFC'));
      if (parts) result.set(word, parts);
    }
  }
  return result;
}

/** Code-point offset in a string to a UTF-16 offset. */
function toUtf16(text: string, codePoints: number): number {
  let u = 0;
  let n = 0;
  for (const ch of text) {
    if (n++ === codePoints) break;
    u += ch.length;
  }
  return u;
}

const FINDING = /^(\d+) \[code=(\d+), level=\d+, descr="[^"]*", stpos=(\d+), len=(\d+), suggs=\{(.*)\}\] \((.*)\)$/;

// Measured with libvoikko 4.3.3 (system library, again on 2026-12-07):
// - voikkogc checks only the first 200 sentences of a paragraph; nothing after them is checked, and
//   it reports code 9 (terminating punctuation missing) at the cut.
// - A paragraph with a sentence of more than 250 words gets no findings at all (250 words: checked;
//   251: nothing).
// - voikkogc reads at most 99,999 characters per line and turns the rest into an extra paragraph, which
//   the parser rejects.
// So a chunk ends after 100 sentence ends (every run of `.!?…`, with or without whitespace after it),
// after 150 words without one, or before it would pass 50,000 characters; a piece without whitespace
// and a run of whitespace are cut at 8,000 characters.
// Known limit: a problem that spans a cut made inside a stretch of 150 words without a sentence end
// (for example a duplicated word on both sides of the cut) is not found.
const CHUNK_SENTENCES = 100;
const CHUNK_WORDS = 150;
const CHUNK_CHARS = 50_000;
const PIECE_CHARS = 8_000;

/** Split a paragraph into chunks that concatenate back to the paragraph exactly. */
function chunkParagraph(p: string): string[] {
  const chunks: string[] = [];
  let cur = '';
  let sentences = 0;
  let words = 0;
  for (const m of p.matchAll(/[^\s.!?…]+|[.!?…]+|\s+/g)) {
    const atom = m[0];
    const blank = /^\s/.test(atom);
    // A full chunk closes before the next word or punctuation run, so it keeps its trailing whitespace.
    if (!blank && (sentences >= CHUNK_SENTENCES || words >= CHUNK_WORDS)) {
      chunks.push(cur);
      cur = '';
      sentences = 0;
      words = 0;
    }
    if (!blank) {
      if (/^[.!?…]/.test(atom)) {
        sentences++;
        words = 0;
      } else words++;
    }
    for (let i = 0; i < atom.length; ) {
      let end = Math.min(i + PIECE_CHARS, atom.length);
      // Do not cut a surrogate pair in half.
      if (end < atom.length && /[\ud800-\udbff]/.test(atom[end - 1])) end--;
      const piece = atom.slice(i, end);
      if (cur && cur.length + piece.length > CHUNK_CHARS) {
        chunks.push(cur);
        cur = '';
        sentences = 0;
        words = 0;
      }
      cur += piece;
      i = end;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

/** Grammar findings per paragraph, in input order; `null` = not checked (blank paragraph). */
export async function voikkoGrammar(paragraphs: string[], opts: { timeoutMs?: number } = {}): Promise<Array<VoikkoGrammarError[] | null>> {
  const results: Array<VoikkoGrammarError[] | null> = paragraphs.map(() => null);
  const sentIndex: number[] = []; // original paragraph per sent line
  const sentOffset: number[] = []; // UTF-16 start of the chunk in its paragraph
  const sentText: string[] = [];
  paragraphs.forEach((p, i) => {
    if (p.trim() === '') return;
    let start = 0;
    for (const chunk of chunkParagraph(p.replace(CONTROL, ' '))) {
      // A blank chunk (inside a huge run of whitespace) has nothing to check, like a blank paragraph.
      if (chunk.trim() === '') {
        start += chunk.length;
        continue;
      }
      sentIndex.push(i);
      sentOffset.push(start);
      sentText.push(chunk);
      start += chunk.length;
    }
  });
  if (sentText.length === 0) return results;
  const args = [...dictArgs(), '-n', 'explanation_language=en', 'accept_titles=1', 'accept_unfinished_paragraphs=1', 'accept_bulleted_lists=1'];
  const out = await run('voikkogc', args, sentText.join('\n') + '\n', opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const found: VoikkoGrammarError[][] = sentText.map(() => []);
  const done = new Set<number>();
  for (const line of outputLines(out)) {
    const term = /^(\d+) -$/.exec(line);
    if (term) {
      const n = Number(term[1]);
      if (n < 1 || n > sentText.length || done.has(n)) throw new Error(`voikkogc returned an unexpected paragraph terminator: ${line}`);
      done.add(n);
      continue;
    }
    const m = FINDING.exec(line);
    const n = m ? Number(m[1]) : 0;
    if (!m || n < 1 || n > sentText.length || done.has(n)) throw new Error(`voikkogc returned an unexpected line: ${line}`);
    const text = sentText[n - 1];
    const base = sentOffset[n - 1];
    const start = base + toUtf16(text, Number(m[3]));
    const end = base + toUtf16(text, Number(m[3]) + Number(m[4]));
    // suggs is a comma-separated list of double-quoted strings without escaping.
    const suggestions = m[5] === '' ? [] : m[5].replace(/^"|"$/g, '').split('","');
    found[n - 1].push({ code: Number(m[2]), start, end, suggestions, message: m[6] });
  }
  if (done.size !== sentText.length) throw new Error(`voikkogc finished ${done.size} of ${sentText.length} paragraphs`);
  sentIndex.forEach((orig, k) => (results[orig] = [...(results[orig] ?? []), ...found[k]]));
  return results;
}
