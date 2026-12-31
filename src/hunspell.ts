import { spawn } from 'node:child_process';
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
export function hunspellBlocks(words: string[], lang: HunspellLang, mode: '-a' | '-m'): Promise<string[][]> {
  const name = mode === '-m' ? 'hunspell -m' : 'hunspell';
  return new Promise((resolve, reject) => {
    const proc = spawn('hunspell', ['-d', resolveDict(lang), mode], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: utf8SpawnEnv(),
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error(`${name} timed out after 20s`));
    }, 20_000);

    proc.stdout.on('data', (d: Buffer) => (out += d.toString()));
    // Kept out of `out`: a warning line on stderr would parse as a response block.
    proc.stderr.on('data', (d: Buffer) => (err += d.toString()));
    proc.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && out.trim() === '') {
        reject(new Error(`${name} exited with ${code}${err.trim() ? `: ${err.trim()}` : ''}`));
        return;
      }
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
      if (blocks.length !== words.length) {
        reject(new Error(`${name} response count mismatch: ${blocks.length} blocks for ${words.length} words`));
        return;
      }
      resolve(blocks);
    });
    // A hunspell that exits early (missing dictionary) must reject via
    // 'close', not crash the whole server with an unhandled EPIPE.
    proc.stdin.on('error', () => {});
    // '^' makes hunspell check the rest of the line as text, never as a pipe
    // command: "*word" would add a word to the dictionary and "#" would save
    // that personal dictionary to disk for every later check.
    proc.stdin.end(words.map((w) => '^' + w.replace(/[\r\n]+/g, ' ')).join('\n') + '\n');
  });
}

/** Unique words above which the `-L` prepass runs before `-a`. */
// One -a chunk: above it, the cost depends on unknown words, so always prepass.
const PREPASS_MIN = 25;
/** Unknown words that get suggestions; the rest is reported without them. */
export const SUGGESTION_LIMIT = 200;
const SUGGEST_CHUNK = 25;
const SUGGEST_PARALLEL = 4;

/**
 * Words hunspell rejects, without computing suggestions (`-L` prints each input
 * line that holds a misspelling). Same tokenizer as `-a`: a hyphenated word is
 * one line, rejected when any part is wrong.
 */
export function hunspellRejected(words: string[], lang: HunspellLang): Promise<Set<string>> {
  return new Promise((resolve, reject) => {
    const proc = spawn('hunspell', ['-d', resolveDict(lang), '-L'], { stdio: ['pipe', 'pipe', 'pipe'], env: utf8SpawnEnv() });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      proc.kill();
      reject(new Error('hunspell -L timed out after 20s'));
    }, 20_000);
    proc.stdout.on('data', (d: Buffer) => (out += d.toString()));
    proc.stderr.on('data', (d: Buffer) => (err += d.toString()));
    proc.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    proc.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new Error(`hunspell -L exited with ${code}${err.trim() ? `: ${err.trim()}` : ''}`));
        return;
      }
      resolve(new Set(out.split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l.length > 0)));
    });
    // An early exit (missing dictionary) must reject via 'close', not crash on EPIPE.
    proc.stdin.on('error', () => {});
    proc.stdin.end(words.join('\n') + '\n');
  });
}

/** `-a` blocks for many words: chunks run in a few parallel processes. */
async function suggestionBlocks(words: string[], lang: HunspellLang): Promise<string[][]> {
  const chunks: string[][] = [];
  for (let i = 0; i < words.length; i += SUGGEST_CHUNK) chunks.push(words.slice(i, i + SUGGEST_CHUNK));
  const out: string[][][] = new Array(chunks.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < chunks.length) {
      const k = next++;
      try {
        out[k] = await hunspellBlocks(chunks[k], lang, '-a');
      } catch (e) {
        failed = true; // stop the other workers; Promise.all rejects with this error
        throw e;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(SUGGEST_PARALLEL, chunks.length) }, worker));
  return out.flat();
}

export interface HunspellCheck {
  results: Map<string, HunspellResult>;
  /** Unknown words reported without suggestions because of SUGGESTION_LIMIT. */
  suggestionsOmitted: number;
}

/**
 * Check many words. Small batches take one `-a` run, as before. Above
 * PREPASS_MIN unique words, `-L` first finds the rejected words (fast, no
 * suggestions) and `-a` runs only on those, at most SUGGESTION_LIMIT of them in
 * input order: French suggestions cost about 0.14 s per unknown word, so a long
 * text with many names would otherwise hit the timeout.
 */
export async function hunspellCheck(words: string[], lang: HunspellLang = 'nl', prepassMin = PREPASS_MIN): Promise<HunspellCheck> {
  const unique = [...new Set(words)];
  if (unique.length === 0 || unique.length <= prepassMin) return { results: await hunspellWords(unique, lang), suggestionsOmitted: 0 };
  // -L reads plain lines (no pipe commands), so no '^' prefix; newlines would split a line.
  const safe = unique.map((w) => w.replace(/[\r\n]+/g, ' '));
  const rejected = await hunspellRejected(safe, lang);
  const results = new Map<string, HunspellResult>();
  const unknown: string[] = [];
  unique.forEach((w, i) => {
    if (rejected.has(safe[i])) unknown.push(w);
    else results.set(w, { word: w, correct: true, suggestions: [] });
  });
  const suggested = unknown.slice(0, SUGGESTION_LIMIT);
  const blocks = await suggestionBlocks(suggested, lang);
  suggested.forEach((w, i) => results.set(w, parseBlock(w, blocks[i])));
  for (const w of unknown.slice(SUGGESTION_LIMIT)) results.set(w, { word: w, correct: false, suggestions: [] });
  return { results, suggestionsOmitted: Math.max(0, unknown.length - SUGGESTION_LIMIT) };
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

/** Candidate dictionary base paths: bundled asset first, system dictionaries as fallbacks (ADR 001). */
function dictCandidates(lang: HunspellLang): string[] {
  const candidates = [
    path.join(__dirname, '..', 'assets', lang),
    path.join(process.cwd(), 'assets', lang),
  ];
  if (lang === 'nl') candidates.push('/usr/share/hunspell/nl_NL', 'nl_NL');
  else if (lang === 'fr') {
    candidates.push('/usr/share/hunspell/fr_FR', '/usr/share/hunspell/fr', '/usr/share/myspell/fr_FR', 'fr_FR');
  } else candidates.push('/usr/share/hunspell/en_US', 'en_US');
  return candidates;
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
