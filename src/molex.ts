import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { DOMParser } from '@xmldom/xmldom';
import { shown } from './source.js';

/**
 * Client for woordenlijst.org's internal MolexServe XML service.
 * Unofficial & undocumented; be gentle: cache + rate-limit.
 */

export interface WordDetails {
  lemma: string;
  lemmaId: string;
  label: string; // Upstream Dutch part-of-speech label, preserved as returned.
  pronunciation: string;
  hyphenation: string; // e.g. "piz|za"
  entryType: string;
  partOfSpeech: string; // e.g. NOU-C(gender=m/f,number=sg)
  taalvariant: string;
  keurmerk: boolean;
  paradigm: Array<{ label: string; wordform: string; hyphenation: string }>;
}

const BASE = 'https://woordenlijst.org/MolexServe';
const DB = 'gig_pro_wrdlst';
const MAX_ANSWER_CHARS = 256 * 1024;
const MAX_DEPTH = 50; // a real answer nests a few levels
const MAX_CACHED_WORDS = 1000;

export class MolexClient {
  private cache = new Map<string, { ts: number; data: unknown }>();
  private minIntervalMs: number;
  private lastCall = 0;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(minIntervalMs = 1200) {
    this.minIntervalMs = minIntervalMs;
  }

  /** Serialize calls + enforce spacing so we never hammer the service. */
  private schedule<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const wait = this.lastCall + this.minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastCall = Date.now();
      return fn();
    });
    this.queue = run.catch(() => undefined);
    return run as Promise<T>;
  }

  async findWordform(rawWord: string): Promise<WordDetails | null> {
    const word = rawWord.trim();
    // Lower case is enough: the site gives the same lemmas for Turk and turk (checked 2027-01-02).
    const key = `wf:${word.toLowerCase()}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.ts < 24 * 3600_000) return hit.data as WordDetails | null;
    const data = await this.schedule(() => this.#fetchWordform(word));
    this.cache.delete(key); // a renewed entry becomes the newest
    this.cache.set(key, { ts: Date.now(), data });
    if (this.cache.size > MAX_CACHED_WORDS) this.cache.delete(this.cache.keys().next().value!);
    return data;
  }

  async #fetchWordform(word: string): Promise<WordDetails | null> {
    const url =
      `${BASE}/lexicon/find_wordform?database=${DB}&wordform=${encodeURIComponent(word)}` +
      `&part_of_speech=&paradigm=true&diminutive=true&onlyvalid=true&regex=false&dummy=${Date.now()}`;
    const xml = await httpGet(url, 15_000);
    const parsed = parseFindWordform(xml);
    if (!parsed) return null;
    return parsed;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function httpGet(url: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    
    const req = (url.startsWith('https') ? httpsRequest : httpRequest)(
      url,
      { method: 'GET', timeout: timeoutMs, signal: AbortSignal.timeout(timeoutMs) },
      (res: import('node:http').IncomingMessage) => {
        if (res.statusCode !== 200) {
          req.destroy();
          reject(new Error(`MolexServe HTTP ${res.statusCode}`));
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('error', reject); // a cut connection: without this listener Node reports nothing
        res.on('data', (d: string) => {
          body += d;
          if (body.length > MAX_ANSWER_CHARS) req.destroy(new Error('MolexServe answer too large'));
        });
        res.on('end', () => resolve(body));
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('MolexServe timeout'));
    });
    req.on('error', reject);
    req.end();
  });
}

function text(parent: XMLElement, tag: string): string {
  const el = parent.getElementsByTagName(tag)[0] as XMLElement | undefined;
  return shown(el?.textContent?.trim() ?? '');
}
type XMLElement = { textContent: string | null; getElementsByTagName(t: string): { [i: number]: XMLElement; length: number } };

/** Deep nesting makes the parser and the tag lookups slow long before the size limit. */
function checkDepth(xml: string): void {
  // A real answer has neither, and the tags inside would upset the count.
  if (xml.includes('<!') || xml.lastIndexOf('<?') > xml.indexOf('<')) throw new Error('MolexServe answer has a comment, CDATA, or a second declaration');
  let depth = 0;
  for (const [tag] of xml.matchAll(/<[^<>]*>/g)) {
    if (tag.startsWith('</')) depth = Math.max(0, depth - 1);
    else if (!tag.endsWith('/>') && !/^<[?!]/.test(tag) && ++depth > MAX_DEPTH) throw new Error('MolexServe answer nests too deep');
  }
}

function parseFindWordform(xml: string): WordDetails | null {
  checkDepth(xml);
  // Without a handler the parser writes its warnings, with text of the answer, to stderr. A fatal error still throws.
  const doc = new DOMParser({ onError: () => undefined }).parseFromString(xml, 'text/xml');
  const lemmata = doc.getElementsByTagName('found_lemmata') as unknown as { [i: number]: XMLElement; length: number };
  if (lemmata.length === 0) {
    // "Not found" is <root> with <message>OK</message> and no lemma. A web page or an error is no answer, and would
    // otherwise count as "not found" for a day.
    const message = doc.getElementsByTagName('message')[0]?.textContent?.trim();
    if (doc.documentElement?.nodeName !== 'root' || message !== 'OK') throw new Error('MolexServe gave no answer for this word');
    return null;
  }
  const node = lemmata[0];
  const paradigmRows: Array<{ label: string; wordform: string; hyphenation: string }> = [];
  const paradigms = node.getElementsByTagName('paradigm');
  const seen = new Set<string>();
  for (let i = 0; i < paradigms.length; i++) {
    const p = paradigms[i] as XMLElement;
    // Skip the wrapper <paradigm> element that nests the rows.
    if (p.getElementsByTagName('paradigm').length > 0) continue;
    const row = {
      label: text(p, 'label'),
      wordform: text(p, 'wordform'),
      hyphenation: text(p, 'hyphenation'),
    };
    const key = `${row.label}|${row.wordform}`;
    if (!row.wordform || seen.has(key)) continue;
    seen.add(key);
    paradigmRows.push(row);
  }
  return {
    lemma: text(node, 'lemma'),
    lemmaId: text(node, 'lemma_id'),
    label: text(node, 'label'),
    pronunciation: text(node, 'pronunciation'),
    hyphenation: text(node, 'hyphenation'),
    entryType: text(node, 'entry_type'),
    partOfSpeech: text(node, 'lemma_part_of_speech'),
    taalvariant: text(node, 'taalvariant'),
    keurmerk: text(node, 'keurmerk') === 'true',
    paradigm: paradigmRows,
  };
}
