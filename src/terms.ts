/**
 * Protected terms: the reviewed word list a caller names with terms_path, and
 * one scan that finds every term in a text. The list is only read, never written.
 */
import { InputError, resolveInput } from './source.js';

/** Longest term, in protected_terms and in a file. */
export const MAX_TERM_LENGTH = 200;
export const MAX_FILE_TERMS = 2000;
// One scan stops here. Ordinary text stays far below: 2 MiB of "Acme " with the term
// "Acme" takes 2.1 million steps and gives 419,430 hits. Nested terms made of signs
// can give billions, and every hit is kept in memory.
const MAX_SCAN_STEPS = 20_000_000;
const MAX_SCAN_HITS = 2_000_000;

/** One term per line. The errors name a line, never its content: the path can point at any file. */
export function parseTerms(text: string): string[] {
  const terms = new Set<string>();
  text.split(/\r\n?|\n/).forEach((raw, i) => {
    const term = raw.trim().replace(/[ \t\u00a0]+/g, ' '); // trim also drops a BOM
    if (!term || term.startsWith('#')) return;
    if (term.length > MAX_TERM_LENGTH) throw new InputError(`line ${i + 1} is longer than ${MAX_TERM_LENGTH} characters; nothing was checked`);
    terms.add(term);
    if (terms.size > MAX_FILE_TERMS) throw new InputError(`line ${i + 1} is past the limit of ${MAX_FILE_TERMS.toLocaleString('en-US')} terms per file; nothing was checked`);
  });
  return [...terms];
}

export async function loadTerms(path: string): Promise<{ terms: string[]; summary: string }> {
  const { text, file } = await resolveInput({ path });
  const terms = parseTerms(text);
  return { terms, summary: `Terms: file ${file!.path}, ${terms.length} ${terms.length === 1 ? 'term' : 'terms'}, sha256 ${file!.sha256}` };
}

interface Node { next: Map<string, Node>; ids: number[] }

/**
 * Call `onHit` for every place where a term stands, overlaps included, in text
 * order. One walk over the text for all terms together. A run of `spaces` in a
 * term matches any run of them in the text; everything else is compared as written.
 * `canStart` skips a position before the walk: one endless word stays cheap.
 */
export function scanTerms(text: string, terms: string[], spaces: string, onHit: (id: number, start: number, end: number) => void, canStart?: (index: number) => boolean): void {
  const root: Node = { next: new Map(), ids: [] };
  terms.forEach((term, id) => {
    let node = root;
    let before = '';
    for (const unit of term.trim().split('')) {
      const c = spaces.includes(unit) ? ' ' : unit;
      if (c === ' ' && before === ' ') continue;
      before = c;
      let next = node.next.get(c);
      if (!next) node.next.set(c, next = { next: new Map(), ids: [] });
      node = next;
    }
    if (node !== root) node.ids.push(id);
  });
  let steps = 0;
  let hits = 0;
  for (let start = 0; start < text.length; start++) {
    let node = root.next.get(text[start]);
    if (!node || (canStart && !canStart(start))) continue;
    let end = start + 1;
    while (node) {
      hits += node.ids.length;
      if (++steps > MAX_SCAN_STEPS || hits > MAX_SCAN_HITS) {
        throw new InputError('the protected terms match too many overlapping places in this text; pass fewer terms or a shorter text; nothing was checked');
      }
      for (const id of node.ids) onHit(id, start, end);
      if (end >= text.length || node.next.size === 0) break;
      const space = spaces.includes(text[end]);
      node = node.next.get(space ? ' ' : text[end]);
      end++;
      if (space && node) while (end < text.length && spaces.includes(text[end])) { end++; steps++; }
    }
  }
}
