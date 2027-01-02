import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';

/**
 * Locale-safe spawn environment for hunspell.
 *
 * MCP clients (Python and TypeScript SDK StdioClientTransport) launch this
 * server with a sanitized environment (PATH, HOME, ...) that omits LANG and
 * LC_*. Without a UTF-8 locale hunspell converts our UTF-8 input through
 * ANSI_X3.4-1968 ("iconv: UTF-8 -> ANSI_X3.4-1968" on stderr): accented
 * letters are mangled, "wél" splits into two `-m` morphology blocks (breaking
 * the block-count contract), and "België" turns into a bogus unknown word with
 * garbage suggestions in `-a` mode. Force a UTF-8 locale unless the inherited
 * environment already announces one.
 */
export function utf8SpawnEnv(): NodeJS.ProcessEnv {
  const current = [process.env.LC_ALL, process.env.LC_CTYPE, process.env.LANG].find((v) => v) ?? '';
  if (/UTF-?8/i.test(current)) return process.env;
  return { ...process.env, LC_ALL: 'C.UTF-8' };
}

/** Output of one external tool: far above the answer for a 2 MiB word list, far below the longest string V8 allows. */
const MAX_OUTPUT_CHARS = 128 * 1024 * 1024;

/**
 * Collect the output of an external tool, with one limit for time and one for size (stdout and stderr together).
 * An abort of `signal` also stops the tool, but gives what it wrote so far.
 */
export function capture(proc: ChildProcess, name: string, timeoutMs: number, signal?: AbortSignal): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    const end = (): void => {
      clearTimeout(timer);
      proc.kill('SIGKILL');
      proc.stdout!.destroy();
      proc.stderr!.destroy();
    };
    const stop = (why: string): void => {
      end();
      reject(new Error(`${name} ${why}`));
    };
    signal?.addEventListener('abort', () => {
      end();
      resolve({ code: null, out, err });
    }, { once: true });
    const timer = setTimeout(() => stop(`timed out after ${timeoutMs} ms`), timeoutMs);
    const fits = (d: string): boolean => {
      if (out.length + err.length + d.length <= MAX_OUTPUT_CHARS) return true;
      stop('gave too much output; stopped');
      return false;
    };
    // Decode over chunk borders: a letter of two bytes can arrive in two parts.
    proc.stdout!.setEncoding('utf8').on('data', (d: string) => { if (fits(d)) out += d; });
    // Kept out of `out`: a warning line on stderr would parse as a response block.
    proc.stderr!.setEncoding('utf8').on('data', (d: string) => { if (fits(d)) err += d; });
    proc.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
  });
}

/** What a failed tool said, short enough for an error message. */
export const stderrNote = (err: string): string => (err.trim() ? `: ${err.trim().slice(0, 300)}` : '');

/**
 * Run hunspell on input lines. hunspell loads a personal word list
 * `.hunspell_<dictionary>` from its working directory, so it starts in the folder of
 * this file: a file in the caller's project must not change a report. The same list in
 * the home folder of the user still counts; that is the user's own choice.
 */
async function runHunspell(lines: string[], lang: HunspellLang, mode: '-a' | '-m' | '-L', signal?: AbortSignal): Promise<{ code: number | null; out: string; err: string }> {
  const proc = spawn('hunspell', ['-d', resolveDict(lang), mode], { stdio: ['pipe', 'pipe', 'pipe'], env: utf8SpawnEnv(), cwd: __dirname });
  const done = capture(proc, `hunspell ${mode}`, 20_000, signal);
  // A hunspell that exits early (missing dictionary) must reject via
  // 'close', not crash the whole server with an unhandled EPIPE.
  proc.stdin.on('error', () => {});
  proc.stdin.end(lines.join('\n') + '\n');
  return done;
}

/**
 * Hunspell pipe (-a / ispell protocol) wrapper for Dutch, US English, and French spell checking.
 *
 * Protocol notes (verified against hunspell 1.7.3):
 * - First output line is a banner starting with `@(#)`.
 * - Each input word yields a BLOCK of one or more non-empty response lines,
 *   always terminated by one empty separator line:
 *     `*`                       correct (word not repeated)
 *     `+ <stem>`                correct via affix stemming
 *     `# <word>`                unknown, no suggestions
 *     `& <word> <n> <off>: <suggestions>`  unknown with suggestions
 * - Words containing hyphens, em dashes or similar separators are checked per
 *   part and produce one response line per part ("data-driven" → two `*` lines).
 *   Blocks MUST be split on the empty separator lines; zipping single response
 *   lines 1:1 with input words breaks on the first compound word.
 */

export interface HunspellResult {
  word: string;
  correct: boolean;
  suggestions: string[];
}

export type HunspellLang = 'nl' | 'en_US' | 'fr';

/**
 * Run one hunspell batch (`-a` or `-m`) and return one response block per
 * input word, in input order. Shared by spell checks and morphology.
 */
export async function hunspellBlocks(words: string[], lang: HunspellLang, mode: '-a' | '-m'): Promise<string[][]> {
  return await answers(words, lang, mode) as string[][]; // a run that nobody stops has a block for every word or throws
}

/** After an abort of `signal`, the words that hunspell did not reach have no block. */
async function answers(words: string[], lang: HunspellLang, mode: '-a' | '-m', signal?: AbortSignal): Promise<Array<string[] | undefined>> {
  const name = mode === '-m' ? 'hunspell -m' : 'hunspell';
  const sent = words.filter(isSendable);
  // '^' makes hunspell check the rest of the line as text, never as a pipe
  // command: "*word" would add a word to the dictionary and "#" would save
  // that personal dictionary to disk for every later check.
  const run = await runHunspell(sent.map((w) => '^' + w.replace(/[\r\n]+/g, ' ')), lang, mode, signal);
  const stopped = signal?.aborted ?? false;
  const { code, err } = run;
  const out = stopped ? run.out.slice(0, run.out.lastIndexOf('\n\n') + 1) : run.out; // no half block
  if (!stopped && code !== 0 && out.trim() === '') throw new Error(`${name} exited with ${code}${stderrNote(err)}`);
  // Group into per-word blocks separated by empty lines: a compound word
  // (hyphen, em dash, ...) yields one response line per part, so a plain
  // 1:1 line zip misaligns on the first compound.
  const blocks: string[][] = [];
  let current: string[] = [];
  for (const raw of out.split('\n')) {
    const line = raw.replace(/\r$/, '');
    if (line.startsWith('@(#)')) continue;
    if (line.length > 0) {
      current.push(line);
    } else if (current.length > 0) {
      blocks.push(current);
      current = [];
    }
  }
  if (current.length > 0) blocks.push(current);
  if (!stopped && blocks.length !== sent.length) {
    throw new Error(`${name} response count mismatch: ${blocks.length} blocks for ${sent.length} words`);
  }
  let next = 0;
  // Shaped like the answer for an unknown word: `# word` with -a, no stem with -m.
  return words.map((w) => (isSendable(w) ? blocks[next++] : [mode === '-a' ? '# (too long)' : '(too long)']));
}

/**
 * hunspell takes quadratic time for one endless word, so a word past this length is not sent
 * and counts as unknown.
 */
const MAX_WORD_LENGTH = 1000;
const isSendable = (word: string): boolean => word.length <= MAX_WORD_LENGTH;

/** Unique words above which the `-L` prepass runs before `-a`. */
// One -a chunk: above it, the cost depends on unknown words, so always prepass.
const PREPASS_MIN = 25;
/** Unknown words that get suggestions; the rest is reported without them. */
export const SUGGESTION_LIMIT = 200;
const SUGGEST_CHUNK = 25;
const SUGGEST_PARALLEL = 4;
/** Time for all suggestions of one check: some words cost hunspell 0.3 s or more each. */
const SUGGEST_MS = 5000;

/**
 * Words hunspell rejects, without computing suggestions (`-L` prints each input
 * line that holds a misspelling). Same tokenizer as `-a`: a hyphenated word is
 * one line, rejected when any part is wrong.
 */
export async function hunspellRejected(words: string[], lang: HunspellLang, signal?: AbortSignal): Promise<Set<string>> {
  const { code, out, err } = await runHunspell(words.filter(isSendable), lang, '-L', signal);
  if (code !== 0) throw new Error(`hunspell -L exited with ${code}${stderrNote(err)}`);
  return new Set([...out.split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l.length > 0), ...words.filter((w) => !isSendable(w))]);
}

/**
 * `-a` results for many words: chunks run in a few parallel processes, all within one time budget. When the time is up
 * or a run fails, every run stops, and the words without an answer have no result.
 */
export async function hunspellSuggestions(words: string[], lang: HunspellLang, chunk = SUGGEST_CHUNK, parallel = SUGGEST_PARALLEL): Promise<Array<HunspellResult | undefined>> {
  const out = new Array<HunspellResult | undefined>(words.length).fill(undefined);
  const halt = new AbortController();
  const timer = setTimeout(() => halt.abort(), SUGGEST_MS);
  let next = 0;
  const worker = async () => {
    while (!halt.signal.aborted && next < words.length) {
      const from = next;
      next += chunk;
      try {
        (await answers(words.slice(from, next), lang, '-a', halt.signal)).forEach((block, i) => (out[from + i] = block && parseBlock(words[from + i], block)));
      } catch {
        halt.abort(); // the caller counts the words without a result
      }
    }
  };
  await Promise.all(Array.from({ length: parallel }, worker));
  clearTimeout(timer);
  return out;
}

export interface HunspellCheck {
  results: Map<string, HunspellResult>;
  /** Unknown words reported without suggestions because of SUGGESTION_LIMIT, the time budget, or a failed run. */
  suggestionsOmitted: number;
}

/**
 * Check many words. Small batches take one `-a` run. Above
 * PREPASS_MIN unique words, `-L` first finds the rejected words (fast, no
 * suggestions) and `-a` runs only on those, at most SUGGESTION_LIMIT of them in
 * input order: French suggestions cost about 0.14 s per unknown word. Suggestions
 * never cost the verdict: `-L` also judges the words that `-a` did not reach.
 */
export async function hunspellCheck(words: string[], lang: HunspellLang = 'nl', prepassMin = PREPASS_MIN): Promise<HunspellCheck> {
  const unique = [...new Set(words)];
  const results = new Map<string, HunspellResult>();
  if (unique.length === 0) return { results, suggestionsOmitted: 0 };
  /** Keep the known words in the results and return the others. */
  const judge = async (list: string[]): Promise<string[]> => {
    // -L reads plain lines (no pipe commands), so no '^' prefix; newlines would split a line.
    const safe = list.map((w) => w.replace(/[\r\n]+/g, ' '));
    const rejected = await hunspellRejected(safe, lang);
    return list.filter((w, i) => {
      if (rejected.has(safe[i])) return true;
      results.set(w, { word: w, correct: true, suggestions: [] });
      return false;
    });
  };
  const prepass = unique.length > prepassMin;
  const unknown = prepass ? await judge(unique) : unique;
  const answered = await hunspellSuggestions(unknown.slice(0, SUGGESTION_LIMIT), lang);
  let open = unknown.filter((w, i) => {
    const result = answered[i];
    if (result) results.set(w, result);
    return !result;
  });
  if (!prepass && open.length > 0) open = await judge(open);
  for (const w of open) results.set(w, { word: w, correct: false, suggestions: [] });
  return { results, suggestionsOmitted: open.length };
}

function parseBlock(word: string, block: string[]): HunspellResult {
  const suggestions: string[] = [];
  let correct = true;
  for (const line of block) {
    if (line.startsWith('*') || line.startsWith('+')) continue;
    correct = false;
    if (line.startsWith('&')) {
      const m = line.match(/^& (\S+) (\d+) \d+: (.*)$/);
      for (const s of (m?.[3] ?? '').split(', ')) {
        if (s && !suggestions.includes(s)) suggestions.push(s);
      }
    }
    // '#'-lines: unknown without suggestions, nothing to collect.
  }
  return { word, correct, suggestions: suggestions.slice(0, 8) };
}

export async function hunspellWords(words: string[], lang: HunspellLang = 'nl'): Promise<Map<string, HunspellResult>> {
  const results = new Map<string, HunspellResult>();
  if (words.length === 0) return results;

  const unique = [...new Set(words)];
  const blocks = await hunspellBlocks(unique, lang, '-a');
  for (let i = 0; i < unique.length; i++) {
    results.set(unique[i], parseBlock(unique[i], blocks[i]));
  }
  return results;
}

/** Dictionary base paths: bundled asset first, system dictionaries as fallbacks (ADR 001), never the working directory. */
function dictCandidates(lang: HunspellLang): string[] {
  const system = {
    nl: ['/usr/share/hunspell/nl_NL'],
    fr: ['/usr/share/hunspell/fr_FR', '/usr/share/hunspell/fr', '/usr/share/myspell/fr_FR'],
    en_US: ['/usr/share/hunspell/en_US'],
  };
  return [path.join(__dirname, '..', 'assets', lang), ...system[lang]];
}

/** Bundled asset path first, system dictionaries as fallbacks (ADR 001). */
export function resolveDict(lang: HunspellLang): string {
  for (const c of dictCandidates(lang)) {
    if (fs.existsSync(c + '.dic')) return c;
  }
  return lang;
}

/** True when a dictionary for the language exists at a bundled or system path. */
export function dictAvailable(lang: HunspellLang): boolean {
  return dictCandidates(lang).some((c) => fs.existsSync(c + '.dic') && fs.existsSync(c + '.aff'));
}
