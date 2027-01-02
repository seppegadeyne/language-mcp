/**
 * Optional French grammar lane backed by an externally installed Grammalecte
 * (GPL-3.0). It runs as a separate process only; no Grammalecte code is
 * imported or bundled. Only grammar families are enabled; spelling, typography,
 * and spacing stay with hunspell and src/french-spelling.ts.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { capture, stderrNote, utf8SpawnEnv } from './hunspell.js';
import { protectText } from './dutch-spelling.js';
import type { FrenchSpellingIssue } from './french-spelling.js';

const CLI = 'grammalecte-cli.py';
const ON = ['gn', 'ppas', 'conj', 'conf', 'infi', 'vmode', 'imp', 'inte'];
const OFF = ['apos', 'bs', 'chim', 'date', 'eepi', 'eleu', 'esp', 'html', 'latex', 'liga', 'loc', 'maj', 'mapos', 'mc', 'md', 'minis', 'nbsp', 'neg', 'nf', 'num', 'ocr', 'pleo', 'poncfin', 'redon1', 'redon2', 'tab', 'tu', 'typo', 'unit', 'virg'];

let testCommand: string[] | null = null;
/** Replace the CLI command prefix (e.g. ['node', 'fake.js']); null restores discovery. */
export function setGrammalecteCommandForTests(cmd: string[] | null): void {
  testCommand = cmd;
}

function versionKey(v: string): number[] {
  return v.split('.').map((n) => parseInt(n, 10) || 0);
}

function findDir(): { dir?: string; reason?: string } {
  if (process.env.LANGUAGE_MCP_GRAMMALECTE === 'off') return { reason: 'disabled by LANGUAGE_MCP_GRAMMALECTE=off' };
  const explicit = process.env.LANGUAGE_MCP_GRAMMALECTE_DIR;
  if (explicit) {
    return fs.existsSync(path.join(explicit, CLI)) ? { dir: explicit } : { reason: `no ${CLI} in LANGUAGE_MCP_GRAMMALECTE_DIR (${explicit})` };
  }
  const root = path.join(os.homedir(), '.local', 'share', 'grammalecte');
  let names: string[] = [];
  try {
    names = fs.readdirSync(root);
  } catch {
    return { reason: `Grammalecte not found (${root} is missing)` };
  }
  const best = names
    .filter((n) => fs.existsSync(path.join(root, n, CLI)))
    .sort((a, b) => {
      const [x, y] = [versionKey(a), versionKey(b)];
      for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
      return 0;
    })[0];
  return best ? { dir: path.join(root, best) } : { reason: `no Grammalecte install with ${CLI} under ${root}` };
}

export function grammalecteStatus(): { available: boolean; dir?: string; version?: string; reason?: string } {
  const { dir, reason } = findDir();
  if (!dir) return { available: false, reason };
  return { available: true, dir, version: path.basename(dir) };
}

// Grammalecte 2.3.0 checks a sentence only below 3,000 characters and says nothing about a longer one. It looks for
// the sentence ends after it has blanked parts of the line ("M.", URLs), so only the length of the line is a safe test.
const MAX_LINE = 2900;

/** Offsets where a line must be cut so that Grammalecte checks all of it; none for a line up to MAX_LINE. */
function cuts(line: string): number[] {
  const at: number[] = [];
  let from = 0;
  while (line.length - from > MAX_LINE) {
    const part = line.slice(from, from + MAX_LINE);
    const last = (re: RegExp) => { let n = 0; for (const m of part.matchAll(re)) n = m.index + m[0].length; return n; };
    // At a sentence end (not after an initial: "M. Martin"), else after a comma, else at a space.
    let size = last(/(?<!\b[A-Z])[.?!…][»”"’)]?(?=[\s<])/g) || last(/,\s/g) || last(/\s/g) || MAX_LINE;
    if (/[\ud800-\udbff]/.test(line[from + size - 1])) size--;
    at.push(from += size);
  }
  return at;
}

interface GError {
  nStart: number;
  nEnd: number;
  sRuleId: string;
  sType: string;
  sMessage: string;
  aSuggestions?: string[];
}

async function run(cmd: string[], timeoutMs: number): Promise<string> {
  const proc = spawn(cmd[0], cmd.slice(1), { stdio: ['ignore', 'pipe', 'pipe'], env: utf8SpawnEnv() });
  const { code, out, err } = await capture(proc, 'Grammalecte', timeoutMs);
  if (code !== 0) throw new Error(`Grammalecte exited with code ${code}${stderrNote(err)}`);
  return out;
}

export async function findFrenchGrammarIssues(
  text: string,
  options: { protectedTerms?: string[]; timeoutMs?: number } = {},
): Promise<{ status: 'ok' | 'unavailable' | 'error'; version?: string; detail?: string; issues: FrenchSpellingIssue[] }> {
  const st = grammalecteStatus();
  if (!testCommand && !st.available) return { status: 'unavailable', detail: st.reason, issues: [] };
  let tmp: string | undefined;
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'language-mcp-gram-'));
    const file = path.join(tmp, 'input.txt');
    const lines: { start: number; text: string; skip: boolean }[] = [];
    const addLine = (start: number, line: string) => {
      let from = 0;
      for (const to of [...cuts(line), line.length]) {
        lines.push({ start: start + from, text: line.slice(from, to), skip: /^(?:#|\|)/.test(line) });
        from = to;
      }
    };
    let pos = 0;
    for (const m of text.matchAll(/\r\n|\n|\r/g)) {
      addLine(pos, text.slice(pos, m.index));
      pos = m.index + m[0].length;
    }
    addLine(pos, text.slice(pos));
    fs.writeFileSync(file, lines.map((l) => l.text).join('\n'), { encoding: 'utf8', mode: 0o600 });
    // LANGUAGE_MCP_GRAMMALECTE_PYTHON replaces the interpreter (tests use Node with a fake CLI).
    const python = process.env.LANGUAGE_MCP_GRAMMALECTE_PYTHON;
    const prefix = testCommand ?? (python ? [python, path.join(st.dir as string, CLI)] : ['python3', '-E', '-s', path.join(st.dir as string, CLI)]);
    const raw = await run([...prefix, '-f', file, '-j', '-owe', '-off', ...OFF, '-on', ...ON], options.timeoutMs ?? 15000);
    const json = JSON.parse(raw) as { grammalecte?: string; data?: { iParagraph: number; lGrammarErrors?: GError[] }[] };
    if (!Array.isArray(json.data)) throw new Error('unexpected Grammalecte JSON (no data array)');
    const version = json.grammalecte ?? st.version ?? 'unknown';

    const masked = protectText(text, options.protectedTerms ?? []);
    // Code-point offset in a line -> UTF-16 offset in the original text.
    const offsetTable = (line: string): Uint32Array => {
      const table = new Uint32Array(line.length + 1);
      let n = 0;
      let u = 0;
      for (const ch of line) { table[n++] = u; u += ch.length; }
      table.fill(u, n); // offsets past the end give the end of the line
      return table;
    };

    const found: FrenchSpellingIssue[] = [];
    for (const para of json.data) {
      const line = lines[para.iParagraph - 1];
      if (!line || line.skip) continue;
      if (!para.lGrammarErrors?.length) continue;
      const table = offsetTable(line.text);
      const utf16 = (cp: number): number => line.start + table[Math.min(cp, table.length - 1)];
      for (const e of para.lGrammarErrors) {
        const index = utf16(e.nStart);
        const end = utf16(e.nEnd);
        // Only the enabled grammar families; Grammalecte also emits other types (notype).
        if (!ON.includes(e.sType) || end <= index || masked.slice(index, end).includes('\0')) continue;
        const distant = /_[23]m__|dès/.test(e.sRuleId);
        found.push({
          ruleId: `fr-grammar-${e.sType}`,
          matched: text.slice(index, end),
          suggestion: e.aSuggestions?.length ? e.aSuggestions.join(' / ') : '(no suggestion)',
          index,
          end,
          explanation: `Grammalecte: ${e.sMessage}${distant ? ' (distant agreement; review)' : ''}`,
          confidence: 'medium',
          source: {
            name: `Grammalecte ${version} (GPL-3.0, external process)`,
            url: 'https://grammalecte.net/',
            rule: e.sRuleId.replace(/__b\d+_a\d+_\d+$/, ''),
            checked: '2026-12-01',
          },
        });
      }
    }
    found.sort((a, b) => a.index - b.index);
    const issues: FrenchSpellingIssue[] = [];
    for (const f of found) if (!issues.length || f.index >= issues[issues.length - 1].end) issues.push(f);
    return { status: 'ok', version, issues };
  } catch (e) {
    return { status: 'error', detail: e instanceof Error ? e.message : String(e), issues: [] };
  } finally {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }
}
