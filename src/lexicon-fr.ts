/**
 * French word details from the bundled LeXiK 1.0 lexicon (assets/lexicon/fr-lexik.tsv.gz,
 * CC BY-SA 4.0; see assets/lexicon/README.md), plus an optional Wiktionnaire fallback.
 *
 * The gzip file is a TSV sorted by lowercase form, so all rows of a form are contiguous.
 * It is gunzipped once per process (lazy singleton); an index maps each form to the offset
 * of its first line. Asset resolution mirrors src/frequency.ts: install-relative path first,
 * then process.cwd(). A missing asset never throws: lookups return [] and
 * `frenchLexiconAvailable()` is false.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';

export interface FrenchLexEntry {
  form: string;
  lemma: string;
  upos: string;
  /** Distinct Universal Dependencies analyses of the form, e.g. "Mood=Ind|Number=Plur|Person=1". */
  feats: string[];
  gender?: string;
  number?: string;
  aux?: string;
  group?: string;
  feminine?: string;
  plural?: string;
  /** Citation pronunciation: no h marker, no latent consonants, first variant, no syllable dots. */
  ipa: string;
  syllables: string[];
  /** Latent (liaison) consonant that surfaces before a vowel, e.g. "z" in "héros". */
  liaisonConsonant?: string;
  hAspire: boolean;
  zipf: number | null;
  /** LeXiK pronunciation confidence (A, B, ... G, M, N, P, R, S; see LeXiK's documentation); G is model-predicted. */
  confidence: string;
}

interface Table {
  /** Gunzipped UTF-8 bytes: about 50 MB, half of a decoded JavaScript string. */
  buf: Buffer;
  /** Byte offset of the first row of each form. */
  first: Map<string, number>;
}

let pathOverride: string | null = null;
let table: Table | null | undefined;

/** Test hook: point the loader at another file (or null to restore the defaults) and reset the cache. */
export function setFrenchLexiconPathForTests(p: string | null): void {
  pathOverride = p;
  table = undefined;
}

let loadError: string | undefined;

/** Why the last load failed (missing file, corrupt gzip), for the tool message. */
export function frenchLexiconError(): string | undefined {
  return table ? undefined : loadError;
}

function load(): Table | null {
  if (table !== undefined) return table;
  const candidates = pathOverride
    ? [pathOverride]
    : [
        join(__dirname, '..', 'assets', 'lexicon', 'fr-lexik.tsv.gz'),
        join(process.cwd(), 'assets', 'lexicon', 'fr-lexik.tsv.gz'),
      ];
  table = null;
  for (const file of candidates) {
    try {
      const buf = gunzipSync(readFileSync(file));
      const first = new Map<string, number>();
      for (let pos = buf.indexOf(10) + 1; pos > 0 && pos < buf.length; ) {
        const form = buf.toString('utf8', pos, buf.indexOf(9, pos));
        if (!first.has(form)) first.set(form, pos);
        pos = buf.indexOf(10, pos) + 1;
      }
      table = { buf, first };
      break;
    } catch (err) {
      // Try the next candidate; a missing or corrupt asset degrades the tool, never crashes it.
      loadError = err instanceof Error ? err.message : String(err);
    }
  }
  return table;
}

/** True when the bundled lexicon was found and parsed. */
export function frenchLexiconAvailable(): boolean {
  return load() !== null;
}

function featValue(feats: string[], key: string): string | undefined {
  for (const f of feats) {
    for (const kv of f.split('|')) if (kv.startsWith(`${key}=`)) return kv.slice(key.length + 1);
  }
  return undefined;
}

function toEntry(c: string[]): FrenchLexEntry {
  const [form, lemma, upos, featStr, gender, aux, group, fem, plur, phone, zipf, conf] = c;
  const feats = featStr ? featStr.split(';') : [];
  const hAspire = phone.startsWith('*h*');
  const bracket = /\[([^\]>]*)\]/.exec(phone);
  const cleaned = phone
    .replace('*h*', '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\{([^|}]*)\|[^}]*\}/g, '$1');
  const entry: FrenchLexEntry = {
    form,
    lemma,
    upos,
    feats,
    ipa: cleaned.replace(/\./g, ''),
    syllables: cleaned ? cleaned.split('.') : [],
    hAspire,
    zipf: zipf ? Number.parseFloat(zipf) : null,
    confidence: conf,
  };
  const g = featValue(feats, 'Gender') ?? (gender || undefined);
  if (g) entry.gender = g;
  const n = featValue(feats, 'Number');
  if (n) entry.number = n;
  if (aux) entry.aux = aux;
  if (group) entry.group = group;
  if (fem) entry.feminine = fem;
  if (plur) entry.plural = plur;
  if (bracket?.[1]) entry.liaisonConsonant = bracket[1];
  return entry;
}

/** All analyses of a word form (trimmed, lowercased, curly apostrophe normalized); [] when unknown or no asset. */
export function lookupFrenchWord(word: string): FrenchLexEntry[] {
  const key = word.trim().normalize('NFC').toLowerCase().replace(/[’ʼ]/g, "'");
  const t = key ? load() : null;
  const start = t?.first.get(key);
  if (!t || start === undefined) return [];
  const out: FrenchLexEntry[] = [];
  for (let pos = start; pos < t.buf.length; ) {
    const end = t.buf.indexOf(10, pos);
    const cols = t.buf.toString('utf8', pos, end < 0 ? t.buf.length : end).split('\t');
    if (cols[0] !== key) break;
    out.push(toEntry(cols));
    if (end < 0) break;
    pos = end + 1;
  }
  return out;
}

const ATTRIBUTION = 'Source: LeXiK 1.0 (Carrière 2026, Lectura), CC BY-SA 4.0.';
const MAX_BLOCKS = 8;

/** Compact English report for one word, mirroring the Dutch word-details layout. */
export function formatFrenchWordDetails(word: string, entries: FrenchLexEntry[]): string {
  if (entries.length === 0) return `No entry for "${word}" in the bundled French lexicon (LeXiK 1.0).`;
  const groups = new Map<string, FrenchLexEntry[]>();
  for (const e of entries) {
    const k = `${e.lemma}\t${e.upos}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const blocks = [...groups.values()].slice(0, MAX_BLOCKS).map((g) => {
    const e = g[0];
    const feats = [...new Set(g.flatMap((x) => x.feats))];
    const lines = [`${e.lemma} — ${e.upos}`, `Form: ${e.form}`];
    if (e.ipa) lines.push(`Pronunciation (IPA): /${e.ipa}/`);
    if (e.syllables.length) lines.push(`Syllables: ${e.syllables.join('·')} (${e.syllables.length})`);
    if (e.liaisonConsonant) lines.push(`Liaison consonant: ${e.liaisonConsonant}`);
    if (e.hAspire || /^[hH]/.test(e.form)) lines.push(`h aspiré: ${e.hAspire ? 'yes' : 'no'}`);
    // All analyses of the group: héros is singular and plural, été (VERB) has four forms.
    const values = (key: string, extra: (x: FrenchLexEntry) => string | undefined) => [...new Set(g.flatMap((x) => [
      ...x.feats.flatMap((f) => f.split('|')).filter((kv) => kv.startsWith(`${key}=`)).map((kv) => kv.slice(key.length + 1)),
      ...(extra(x) ?? '').split(',').filter(Boolean),
    ]))];
    const name: Record<string, string> = { Masc: 'masculine', m: 'masculine', Fem: 'feminine', f: 'feminine', Sing: 'singular', Plur: 'plural' };
    const label = (v: string[]) => [...new Set(v.map((x) => name[x] ?? x))].join('/');
    const genders = values('Gender', (x) => (x.feats.some((f) => f.includes('Gender=')) ? undefined : x.gender));
    const numbers = values('Number', () => undefined);
    const gn = [label(genders), label(numbers)].filter(Boolean).join(', ');
    if (gn) lines.push(`Gender/number: ${gn}`);
    if (e.aux) lines.push(`Auxiliary: ${e.aux}`);
    if (e.group) lines.push(`Verb group: ${e.group}`);
    if (e.feminine) lines.push(`Feminine: ${e.feminine}`);
    if (e.plural) lines.push(`Plural: ${e.plural}`);
    if (feats.length) lines.push(`Features: ${feats.join(' / ')}`);
    if (e.zipf !== null) lines.push(`Frequency: Zipf ${e.zipf.toFixed(1)}`);
    lines.push(
      `Pronunciation confidence: ${e.confidence}${e.confidence === 'G' ? ' (model-predicted pronunciation)' : ''}`,
    );
    return lines.join('\n');
  });
  const more = groups.size > MAX_BLOCKS ? `\n\n(${groups.size - MAX_BLOCKS} more analyses not shown)` : '';
  return `${blocks.join('\n\n')}${more}\n\n${ATTRIBUTION}`;
}

export interface WiktionaryFrResult {
  found: boolean;
  ipa?: string;
  hAspire?: boolean;
  genders?: string[];
  pos?: string[];
  url: string;
  error?: string;
}

/** Fallback for words missing from the bundled lexicon: parses the French section of fr.wiktionary.org. Never throws. */
export async function lookupWiktionaryFr(
  word: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 8000,
): Promise<WiktionaryFrResult> {
  // Wiktionnaire titles use ’; redirects=1 follows the ' redirect pages.
  const page = word.trim().normalize('NFC');
  const url = `https://fr.wiktionary.org/wiki/${encodeURIComponent(page)}`;
  const api =
    `https://fr.wiktionary.org/w/api.php?action=parse&page=${encodeURIComponent(page)}` +
    '&prop=wikitext&format=json&formatversion=2&redirects=1';
  try {
    const res = await fetchImpl(api, {
      headers: { 'User-Agent': 'language-mcp/0.12 (https://github.com/seppegadeyne/language-mcp)' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return { found: false, url, error: `HTTP ${res.status}` };
    const body = (await res.json()) as { parse?: { wikitext?: string }; error?: { code?: string; info?: string } };
    const wikitext = body.parse?.wikitext;
    if (typeof wikitext !== 'string') return { found: false, url, error: body.error?.code ?? 'no wikitext in response' };
    // The French section runs from its langue header to the next language header.
    const start = wikitext.search(/^==\s*\{\{langue\|fr\}\}\s*==/m);
    if (start < 0) return { found: false, url };
    const rest = wikitext.slice(start + 1);
    const nextLang = rest.search(/^==\s*\{\{langue\|/m);
    const section = nextLang < 0 ? rest : rest.slice(0, nextLang);
    const pos = [...new Set([...section.matchAll(/\{\{S\|([^|}]+)\|fr[|}]/g)].map((m) => m[1]))];
    if (pos.length === 0) return { found: false, url };
    // Pronunciations in the etymology (e.g. "-in-") precede the first part-of-speech header; skip them.
    const body2 = section.slice(section.search(/\{\{S\|[^|}]+\|fr[|}]/));
    const ipa = /\{\{pron\|([^|}]+)\|fr\}\}/.exec(body2)?.[1];
    const hAspire = /\{\{h aspiré/.test(body2) ? true : /\{\{h muet/.test(body2) ? false : undefined;
    // Genders only on headword lines ('''word''' ...), not in translation lists.
    const genders = [
      ...new Set(
        body2
          .split('\n')
          .filter((l) => l.startsWith("'''"))
          .flatMap((l) => [...l.matchAll(/\{\{(m|f|mf|n)\}\}/g)].map((m) => m[1])),
      ),
    ];
    return { found: true, ipa, hAspire, genders, pos, url };
  } catch (err) {
    return { found: false, url, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Compact English report for a Wiktionnaire result. */
export function formatWiktionaryFr(word: string, r: WiktionaryFrResult): string {
  const src = `Source: Wiktionnaire (${r.url}), CC BY-SA 4.0.`;
  if (!r.found) {
    return `No French Wiktionnaire entry for "${word}"${r.error ? ` (${r.error})` : ''}.`;
  }
  const lines = [`${word} — ${(r.pos ?? []).join(', ')}`];
  if (r.ipa) lines.push(`Pronunciation (IPA): /${r.ipa}/`);
  if (r.hAspire !== undefined) lines.push(`h aspiré: ${r.hAspire ? 'yes' : 'no'}`);
  if (r.genders?.length) lines.push(`Gender: ${r.genders.join(', ')}`);
  return `${lines.join('\n')}\n\n${src}`;
}
