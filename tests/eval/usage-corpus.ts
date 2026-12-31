/**
 * Measure the spelling and B1 tools on a private corpus of real tool input.
 * The corpus, gold lists, and held-out files live outside the repo (default
 * ~/.local/share/language-mcp-eval/usage-2026-12, override with
 * LANGUAGE_MCP_USAGE_EVAL). Nothing from the corpus is written into the repo.
 *
 * Usage: npx tsx tests/eval/usage-corpus.ts [--lang nl,en,fr,fi]
 *        [--dir <folder or .jsonl> --lang xx] [--calls] [--limit N]
 *        [--save f] [--compare f] [--hits rule-id] [--heldout]
 *
 * Drives the real MCP server (src/cli.ts) over stdio with at most six
 * parallel connections. Every result is stored by unit index, so two runs on
 * the same build give the same counts (report characters can differ slightly:
 * hunspell suggestions have a time limit). `npm test` covers
 * only the counting, on a small made-up corpus.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const ROOT = path.resolve(__dirname, '..', '..');
const DATA = process.env.LANGUAGE_MCP_USAGE_EVAL || path.join(os.homedir(), '.local/share/language-mcp-eval', 'usage-2026-12');
const MAX_WORKERS = 6;
const BUNDLE = 200;
const CALL_TIMEOUT_MS = 120_000;

const TOOLS: Record<string, { spell: string; b1: string }> = {
  nl: { spell: 'check_dutch_text', b1: 'check_dutch_b1_text' },
  en: { spell: 'check_us_english_text', b1: 'check_us_english_b1_text' },
  fr: { spell: 'check_french_text', b1: 'check_french_b1_text' },
  fi: { spell: 'check_finnish_text', b1: 'check_finnish_b1_text' },
};

interface Unit {
  tool: string;
  args: Record<string, unknown>;
  group: string;
  text: string;      // the text sent, for --hits context; '' for path units
  words?: string[];  // gold/heldout: words whose reporting is checked
}

interface Parsed {
  ok: boolean;
  errorHead: string;
  chars: number;
  words: number;
  unknown: number;
  british: number;
  unknownWords: string[];
  likelyWords: string[];
  rules: Array<{ id: string; matched: string; index: number; end: number }>;
  sections: Map<string, number>; // B1 report: finding lines per section heading
}

interface Agg {
  chars: number;
  errors: number;
  errorHeads: Map<string, number>;
  words: number;
  unknown: number;
  british: number;
  reports: number;
  reportsWithUnknown: number;
  unknownWords: Set<string>;
  likely: number;
  likelyWords: Set<string>;
  ruleMatched: Set<string>;
  rules: Map<string, number>;
  sections: Map<string, number>;
}

function fail(msg: string): never {
  process.stderr.write(`usage-corpus: ${msg}\n`);
  process.exit(2);
}

function parseArgs() {
  const argv = process.argv.slice(2);
  const known = new Set(['--lang', '--dir', '--calls', '--heldout', '--limit', '--save', '--compare', '--hits']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) fail(`unexpected argument: ${a}`);
    if (!known.has(a)) fail(`unknown option: ${a}`);
    if (a !== '--calls' && a !== '--heldout') {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) fail(`missing value for ${a}`);
      i++;
    }
  }
  const get = (name: string): string | undefined => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const langs = new Set<string>();
  for (const l of (get('--lang') ?? '').split(',').filter(Boolean)) {
    if (!TOOLS[l]) fail(`unknown language: ${l}`);
    langs.add(l);
  }
  const dir = get('--dir') ?? null;
  if (dir && langs.size !== 1) fail('--dir needs exactly one --lang');
  if (!dir && langs.size === 0) for (const l of Object.keys(TOOLS)) langs.add(l);
  let limit = Infinity;
  if (argv.includes('--limit')) {
    limit = Number(get('--limit'));
    if (!Number.isFinite(limit) || limit < 1) fail('--limit needs a positive number');
  }
  return {
    langs: [...langs].sort(), dir,
    calls: argv.includes('--calls'), heldout: argv.includes('--heldout'), limit,
    save: get('--save') ?? null, compare: get('--compare') ?? null, hitsRule: get('--hits') ?? null,
  };
}

// Headings of the compact Dutch B1 report (0.19.0) under the names of the older
// reports, so that saved counts stay comparable.
const SECTION_NAMES: Record<string, string> = {
  'Formal or vague wording': 'Jargon and vague wording',
  'Rare words': 'Word frequency',
};

export function parseReport(raw: string, isError: boolean): Parsed {
  const p: Parsed = { ok: !isError, errorHead: isError ? raw.slice(0, 120) : '', chars: raw.length, words: 0, unknown: 0, british: 0, unknownWords: [], likelyWords: [], rules: [], sections: new Map() };
  let section = '';
  if (isError) return p;
  p.words = Number(raw.match(/(\d+) words checked/)?.[1] ?? 0);
  p.unknown = Number(raw.match(/(\d+) unknown/)?.[1] ?? 0);
  p.british = Number(raw.match(/(\d+) British forms/)?.[1] ?? 0);
  // Both layouts: one heading for all unknown words (before 0.18.0, and the other
  // languages), or likely errors followed by one line per group (Dutch).
  let inUnknown = false;
  let inLikely = false;
  let inGroups = false;
  for (const line of raw.split('\n')) {
    if (/^(Potential spelling errors|Unknown words|Check first|Other unknown words)/.test(line)) {
      inUnknown = true;
      inLikely = line.startsWith('Check first');
      inGroups = line.startsWith('Other unknown words');
      continue;
    }
    if (line.startsWith('- ')) {
      // Longest sentences lines are '- 25 words @0: "..."'; all other finding lines start with a quote.
      if (section && (line.startsWith('- "') || (section === 'Longest sentences' && /^- \d+ words @/.test(line)))) {
        p.sections.set(section, (p.sections.get(section) ?? 0) + 1);
      }
      const rm = line.match(/^- \[([^\]]+)\] "([^"]*)" .* \(position (\d+), end (\d+)/);
      if (rm) { p.rules.push({ id: rm[1], matched: rm[2], index: Number(rm[3]), end: Number(rm[4]) }); inUnknown = false; continue; }
      const group = inUnknown && inGroups ? line.match(/^- (?:names|compounds|english|other): (.+)$/) : null;
      if (group) p.unknownWords.push(...group[1].split(', ').map((item) => item.split(' ')[0]));
      else if (inUnknown) {
        const uw = line.match(/^- (.+?)(?: \[\d+x\])? → /);
        if (uw) {
          p.unknownWords.push(uw[1]);
          if (inLikely) p.likelyWords.push(uw[1]);
        }
      }
      continue;
    }
    if (line.trim()) inUnknown = false;
    // The compact rare-word list is one line; its heading holds the total.
    const rare = line.match(/^Rare words \((\d+)/);
    if (rare) p.sections.set(SECTION_NAMES['Rare words'], (p.sections.get(SECTION_NAMES['Rare words']) ?? 0) + Number(rare[1]));
    const heading = line.match(/^([A-Z][^:(]*?)(?: \([^)]*\))?:/)?.[1];
    if (heading) section = SECTION_NAMES[heading] ?? heading;
  }
  return p;
}

interface Docs { files: number; texts: string[] }

function loadDocs(dir: string): Docs {
  const docs: string[] = [];
  if (dir.endsWith('.jsonl')) {
    for (const line of fs.readFileSync(dir, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      const d = JSON.parse(line) as { keep?: Array<{ raw?: string }> };
      docs.push((d.keep ?? []).map((k) => k.raw ?? '').join('\n\n'));
    }
  } else {
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.txt')).sort()) {
      docs.push(fs.readFileSync(path.join(dir, f), 'utf8'));
    }
  }
  // Deduplicate paragraphs (blank-line separated) across files in sorted file
  // order, after trimming and joining whitespace. Files that contribute
  // nothing do not count.
  const seen = new Set<string>();
  const texts: string[] = [];
  for (const text of docs) {
    const kept: string[] = [];
    for (const raw of text.split(/\n\s*\n/)) {
      const p = raw.trim();
      if (!p) continue;
      const key = p.replace(/\s+/g, ' ');
      if (seen.has(key)) continue;
      seen.add(key);
      kept.push(p);
    }
    if (kept.length) texts.push(kept.join('\n\n'));
  }
  return { files: texts.length, texts };
}

function readTsv(file: string): Array<[string, string]> {
  if (!fs.existsSync(file)) return [];
  const rows: Array<[string, string]> = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const parts = line.split('\t');
    if (parts.length < 2 || parts[0] === 'text') continue;
    rows.push([parts[0], parts[1]]);
  }
  return rows;
}

function bundleUnits(words: string[], tool: string, group: string): Unit[] {
  const units: Unit[] = [];
  for (let i = 0; i < words.length; i += BUNDLE) {
    const chunk = words.slice(i, i + BUNDLE);
    units.push({ tool, args: { text: chunk.join('\n') }, group: `${group}:${i / BUNDLE}`, text: chunk.join('\n'), words: chunk });
  }
  return units;
}

// A gold/heldout word counts as reported when the tool lists it as an unknown
// word or matches it in a rule finding, checked per bundle of that group.
function countReported(units: Unit[], aggs: Map<string, Agg>, group: string): [number, number, number] {
  let reported = 0, total = 0, likely = 0;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (!u.group.startsWith(`${group}:`)) continue;
    const agg = aggs.get(u.group);
    if (!agg) continue;
    for (const w of u.words ?? []) {
      total++;
      if (agg.unknownWords.has(w) || agg.ruleMatched.has(w)) reported++;
      if (agg.likelyWords.has(w)) likely++;
    }
  }
  return [reported, total, likely];
}

async function runUnits(units: Unit[], hitsRule: string | null): Promise<{ results: Parsed[]; hits: string[][]; server: { name?: string; version?: string } }> {
  const results: Parsed[] = new Array(units.length);
  const hits: string[][] = units.map(() => []);
  let server: { name?: string; version?: string } = {};
  const workers = Math.min(MAX_WORKERS, units.length);
  if (workers === 0) return { results, hits, server };
  await Promise.all(Array.from({ length: workers }, async (_, w) => {
    const client = new Client({ name: 'usage-corpus-eval', version: '1.0.0' });
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', path.join(ROOT, 'src', 'cli.ts')],
      cwd: ROOT,
      stderr: 'pipe',
    }));
    if (w === 0) server = client.getServerVersion() ?? {};
    for (let i = w; i < units.length; i += workers) {
      const u = units[i];
      let timer: NodeJS.Timeout | undefined;
      try {
        const res = await Promise.race([
          client.callTool({ name: u.tool, arguments: u.args }),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('call timeout')), CALL_TIMEOUT_MS); }),
        ]);
        const text = (res.content as Array<{ type: string; text?: string }>).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n');
        results[i] = parseReport(text, Boolean(res.isError));
      } catch (e) {
        results[i] = parseReport(e instanceof Error ? e.message : String(e), true);
      } finally {
        clearTimeout(timer);
      }
      if (hitsRule && results[i].ok) {
        const ctx = (s: string) => s.replace(/\s+/g, ' ');
        for (const r of results[i].rules.filter((r) => r.id === hitsRule)) {
          hits[i].push(ctx(u.text.slice(Math.max(0, r.index - 40), r.index)) + '«' + r.matched + '»' + ctx(u.text.slice(r.end, r.end + 40)));
        }
      }
    }
    await client.close();
  }));
  return { results, hits, server };
}

function newAgg(): Agg {
  return { chars: 0, errors: 0, errorHeads: new Map(), words: 0, unknown: 0, british: 0, reports: 0, reportsWithUnknown: 0, unknownWords: new Set(), likely: 0, likelyWords: new Set(), ruleMatched: new Set(), rules: new Map(), sections: new Map() };
}

function aggregate(units: Unit[], results: Parsed[]): Map<string, Agg> {
  const aggs = new Map<string, Agg>();
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    const p = results[i];
    const agg = aggs.get(u.group) ?? newAgg();
    aggs.set(u.group, agg);
    agg.chars += p.chars;
    agg.reports++;
    agg.words += p.words;
    agg.unknown += p.unknown;
    agg.british += p.british;
    if (p.unknown > 0) agg.reportsWithUnknown++;
    for (const [name, n] of p.sections) agg.sections.set(name, (agg.sections.get(name) ?? 0) + n);
    for (const w of p.unknownWords) agg.unknownWords.add(w);
    agg.likely += p.likelyWords.length;
    for (const w of p.likelyWords) agg.likelyWords.add(w);
    for (const r of p.rules) {
      agg.rules.set(r.id, (agg.rules.get(r.id) ?? 0) + 1);
      agg.ruleMatched.add(r.matched);
    }
    if (!p.ok) {
      agg.errors++;
      agg.errorHeads.set(p.errorHead, (agg.errorHeads.get(p.errorHead) ?? 0) + 1);
    }
  }
  return aggs;
}

function sortedRules(agg: Agg): Array<[string, number]> {
  return [...agg.rules.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

function sortedErrorHeads(agg: Agg): Array<[string, number]> {
  return [...agg.errorHeads.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

function numericLeaves(obj: unknown, prefix: string, out: Map<string, number>): void {
  if (typeof obj === 'number') out.set(prefix, obj);
  else if (Array.isArray(obj)) obj.forEach((v, i) => numericLeaves(v, `${prefix}[${i}]`, out));
  else if (obj && typeof obj === 'object') for (const [k, v] of Object.entries(obj)) numericLeaves(v, prefix ? `${prefix}.${k}` : k, out);
}

async function main() {
  const opts = parseArgs();
  const t0 = Date.now();
  const units: Unit[] = [];
  const corpusDocs = new Map<string, Docs>();
  const goldWords: Array<{ lang: string; kind: 'word' | 'correct'; group: string }> = [];
  const goldFrags: Array<{ lang: string; group: string }> = [];
  const heldout: Array<{ key: string; group: string }> = [];

  if (opts.calls) {
    const callsFile = path.join(DATA, 'data', 'calls.jsonl');
    if (!fs.existsSync(callsFile)) fail(`calls file not found: ${callsFile}`);
    const rl = readline.createInterface({ input: fs.createReadStream(callsFile, 'utf8') });
    let replayed = 0;
    for await (const line of rl) {
      if (replayed >= opts.limit) break;
      if (!line.trim()) continue;
      let d: { t?: string; a?: { text?: string; path?: string } };
      try { d = JSON.parse(line); } catch { continue; }
      const a = d.a ?? {};
      if (typeof d.t !== 'string') continue;
      let args: Record<string, unknown> | null = null;
      if (typeof a.text === 'string') args = a;
      else if (typeof a.path === 'string' && fs.existsSync(a.path)) args = { path: a.path };
      if (!args) continue;
      replayed++;
      units.push({ tool: d.t, args, group: `calls:${d.t}`, text: typeof a.text === 'string' ? a.text : '' });
    }
    rl.close();
  } else {
    const corpusRoot = opts.dir ?? path.join(DATA, 'data', 'corpus');
    if (!fs.existsSync(corpusRoot)) {
      console.log(`usage-corpus: no corpus directory at ${corpusRoot}`);
      return;
    }
    for (const lang of opts.langs) {
      const dir = opts.dir ?? path.join(corpusRoot, lang);
      if (!fs.existsSync(dir)) { corpusDocs.set(lang, { files: 0, texts: [] }); continue; }
      const docs = loadDocs(dir);
      docs.texts.length = Math.min(docs.texts.length, opts.limit);
      docs.files = docs.texts.length;
      corpusDocs.set(lang, docs);
      const tools = TOOLS[lang];
      for (const p of docs.texts) {
        units.push({ tool: tools.spell, args: { text: p }, group: `corpus:${lang}:spell`, text: p });
        units.push({ tool: tools.b1, args: { text: p }, group: `corpus:${lang}:b1`, text: p });
      }
    }
    // Gold lists and held-out files only exist under the default data root.
    if (!opts.dir) {
      for (const lang of opts.langs) {
        const errRows = readTsv(path.join(DATA, 'gold', `${lang}-errors.tsv`));
        const corRows = readTsv(path.join(DATA, 'gold', `${lang}-correct.tsv`));
        if (errRows.length || corRows.length) {
          const errWords = errRows.filter(([, kind]) => kind === 'word').map(([text]) => text);
          const frags = errRows.filter(([, kind]) => kind === 'fragment').map(([text]) => text);
          if (errWords.length) {
            units.push(...bundleUnits(errWords, TOOLS[lang].spell, `gold-word:${lang}`));
            goldWords.push({ lang, kind: 'word', group: `gold-word:${lang}` });
          }
          for (const f of frags) {
            const g = `gold-frag:${lang}:${goldFrags.length}`;
            units.push({ tool: TOOLS[lang].spell, args: { text: f }, group: g, text: f });
            goldFrags.push({ lang, group: g });
          }
          if (corRows.length) {
            units.push(...bundleUnits(corRows.map(([text]) => text), TOOLS[lang].spell, `gold-correct:${lang}`));
            goldWords.push({ lang, kind: 'correct', group: `gold-correct:${lang}` });
          }
        }
      }
      if (opts.heldout) {
        const corrections = path.join(DATA, 'data', 'heldout', 'corrections.tsv');
        if (fs.existsSync(corrections)) {
          const lettersOnly = /^\p{L}+$/u;
          const words: string[] = [];
          for (const line of fs.readFileSync(corrections, 'utf8').split('\n')) {
            const [wrong, right] = line.split('\t');
            if (wrong !== undefined && right !== undefined && lettersOnly.test(wrong) && lettersOnly.test(right)) words.push(wrong);
          }
          units.push(...bundleUnits(words, TOOLS.nl.spell, 'heldout:nl'));
          heldout.push({ key: 'nlCorrections', group: 'heldout:nl' });
        }
        const wp = path.join(DATA, 'data', 'heldout', 'wp-misspell.txt');
        if (fs.existsSync(wp)) {
          const words: string[] = [];
          for (const line of fs.readFileSync(wp, 'utf8').split('\n')) {
            const m = line.trim().match(/^(\S+)->(\S+)$/);
            if (m) words.push(m[1]);
          }
          units.push(...bundleUnits(words, TOOLS.en.spell, 'heldout:en'));
          heldout.push({ key: 'enMisspell', group: 'heldout:en' });
        }
      }
    }
  }

  const { results, hits, server } = await runUnits(units, opts.hitsRule);
  const aggs = aggregate(units, results);

  // ---- print -------------------------------------------------------------
  if (opts.calls) {
    for (const group of [...aggs.keys()].filter((g) => g.startsWith('calls:')).sort()) {
      const agg = aggs.get(group)!;
      const tool = group.slice('calls:'.length);
      console.log(`${tool}: ${agg.reports} calls, ${agg.words} words, ${agg.unknown} unknown, ${[...agg.rules.values()].reduce((a, b) => a + b, 0)} rule findings, ${agg.errors} errors, ${agg.chars} report chars`);
    }
  } else {
    for (const lang of opts.langs) {
      const docs = corpusDocs.get(lang) ?? { files: 0, texts: [] };
      const spell = aggs.get(`corpus:${lang}:spell`);
      const b1 = aggs.get(`corpus:${lang}:b1`);
      if (!spell || !b1) continue;
      const ruleTotal = sortedRules(spell).map(([id, n]) => `${id} ${n}`).join(', ') || 'none';
      console.log(`${lang}: ${docs.files} files, ${spell.words} words checked, ${spell.unknown} unknown-word lines, ${spell.reportsWithUnknown}/${spell.reports} reports with unknown words, ${spell.unknownWords.size} distinct unknown words`);
      console.log(`${lang}: ${spell.likely} likely errors`);
      console.log(`${lang}: rules: ${ruleTotal}`);
      if (lang === 'en') console.log(`${lang}: ${spell.british} British forms`);
      console.log(`${lang}: b1 finding lines: ${[...b1.sections.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}`);
      console.log(`${lang}: report chars: spell ${spell.chars}, b1 ${b1.chars}`);
      const errors = spell.errors + b1.errors;
      console.log(`${lang}: ${errors} errors${errors ? ` (${sortedErrorHeads(spell).concat(sortedErrorHeads(b1)).map(([h, n]) => `${h} [${n}x]`).join('; ')})` : ''}`);
    }
  }

  // Gold and held-out reporting is computed per group after the run.
  const goldReport: Record<string, Record<string, [number, number]>> = {};
  for (const { lang, kind, group } of goldWords) {
    const [reported, total, likely] = countReported(units, aggs, group);
    const bucket = (goldReport[lang] ??= {});
    const key = kind === 'word' ? 'errorWords' : 'correctWords';
    const [r0, t0] = bucket[key] ?? [0, 0];
    bucket[key] = [r0 + reported, t0 + total];
    const [l0, lt0] = bucket[`${key}Likely`] ?? [0, 0];
    bucket[`${key}Likely`] = [l0 + likely, lt0 + total];
  }
  for (const { lang, group } of goldFrags) {
    const agg = aggs.get(group);
    if (!agg) continue;
    const ruleCount = [...agg.rules.values()].reduce((a, b) => a + b, 0);
    const bucket = (goldReport[lang] ??= {});
    const [r0, t0] = bucket.errorFragments ?? [0, 0];
    bucket.errorFragments = [r0 + (agg.unknown + ruleCount > 0 ? 1 : 0), t0 + 1];
  }
  for (const lang of Object.keys(goldReport).sort()) {
    const parts = Object.entries(goldReport[lang]).sort().map(([k, [r, t]]) => `${k} ${r}/${t}`);
    console.log(`${lang} gold: ${parts.join(', ')}`);
  }

  const heldoutReport: Record<string, [number, number]> = {};
  for (const { key, group } of heldout) {
    const [reported, total, likely] = countReported(units, aggs, group);
    heldoutReport[key] = [reported, total];
    heldoutReport[`${key}Likely`] = [likely, total];
    console.log(`heldout ${key}: ${reported}/${total} reported, ${likely} likely errors`);
  }

  if (opts.hitsRule) {
    for (let i = 0; i < units.length; i++) {
      for (const h of hits[i]) console.log(`hit [${units[i].group}] ${h}`);
    }
  }

  // ---- save / compare ----------------------------------------------------
  // The saved JSON holds numbers, rule IDs and the server version only, never
  // corpus text.
  const json: Record<string, unknown> = { serverVersion: server.version ?? '' };
  if (!opts.calls) {
    const languages: Record<string, Record<string, unknown>> = {};
    for (const lang of opts.langs) {
      const spell = aggs.get(`corpus:${lang}:spell`);
      const b1 = aggs.get(`corpus:${lang}:b1`);
      if (!spell || !b1) continue;
      languages[lang] = {
        files: corpusDocs.get(lang)?.files ?? 0,
        words: spell.words,
        unknownWordLines: spell.unknown,
        reports: spell.reports,
        reportsWithUnknown: spell.reportsWithUnknown,
        distinctUnknownWords: spell.unknownWords.size,
        likelyErrorLines: spell.likely,
        rules: Object.fromEntries(sortedRules(spell)),
        britishForms: lang === 'en' ? spell.british : 0,
        b1Findings: Object.fromEntries([...b1.sections.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1))),
        reportChars: { spell: spell.chars, b1: b1.chars },
        errors: spell.errors + b1.errors,
      };
    }
    json.languages = languages;
  } else {
    const tools: Record<string, Record<string, unknown>> = {};
    for (const [g, agg] of [...aggs.entries()].sort()) {
      if (!g.startsWith('calls:')) continue;
      tools[g.slice(6)] = { calls: agg.reports, words: agg.words, unknown: agg.unknown, ruleFindings: [...agg.rules.values()].reduce((a, b) => a + b, 0), errors: agg.errors, reportChars: agg.chars };
    }
    json.tools = tools;
  }
  if (Object.keys(goldReport).length) json.gold = goldReport;
  if (Object.keys(heldoutReport).length) json.heldout = heldoutReport;

  if (opts.save) {
    fs.writeFileSync(opts.save, JSON.stringify(json, null, 2) + '\n');
    console.log(`saved ${opts.save}`);
  }
  if (opts.compare) {
    const old = JSON.parse(fs.readFileSync(opts.compare, 'utf8')) as unknown;
    const a = new Map<string, number>();
    const b = new Map<string, number>();
    numericLeaves(old, '', a);
    numericLeaves(json, '', b);
    let changed = 0;
    for (const k of [...new Set([...a.keys(), ...b.keys()])].sort()) {
      const ov = a.get(k);
      const nv = b.get(k);
      if (ov === nv) continue;
      const diff = nv !== undefined && ov !== undefined ? nv - ov : NaN;
      changed++;
      console.log(`${k}: ${ov ?? '-'} -> ${nv ?? '-'} (${Number.isNaN(diff) ? 'n/a' : `diff ${diff > 0 ? '+' : ''}${diff}`})`);
    }
    console.log(`compare: ${changed === 0 ? 'no differences' : `${changed} changed`}`);
  }
  console.log(`runtime: ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

if (require.main === module) void main().catch((e) => { console.error(e); process.exit(1); });