/**
 * Dutch passive voice detection: hunspell -m morphology batch + auxiliary
 * window, offline and deterministic, using the same binary and bundled
 * OpenTaal assets as src/hunspell.ts (ADR 001 pattern).
 *
 * Verified protocol (hunspell 1.7.4, assets/nl):
 * - `hunspell -d <dict> -m` reads one word per line on stdin and prints for
 *   each input word a BLOCK of one or more "word  st:<stem> ts:<tag>" lines,
 *   terminated by an empty line (same ispell block protocol as -a).
 * - Known words: one or more analyses (e.g. "gebruikt  st:gebruik ts:VB3").
 * - Unknown words: bare echo without morphology ("pizze").
 * - ts:VBpe marks past-participle word forms in nl.aff. Hunspell tags are
 *   context-free, so wordform ambiguity stays; hits are review flags, not
 *   verdicts.
 *
 * Detection, per auxiliary in a sentence:
 *   first the word before it ("gebruikt wordt", "die geleverd zijn"), or two
 *   back across a modal ("geplaatst kan worden"); else the words after it.
 *   wordt/worden/word/werd/werden look to the end of the clause (high
 *   confidence); is/zijn/ben/bent/was/waren look 3 tokens ahead (low: a state
 *   and a perfect tense look the same). A comma, semicolon, colon, or new
 *   conjunction ends the clause. A following "door"/"van" agent is noted.
 *   Hits are review flags, not verdicts.
 */

import { hunspellBlocks, type HunspellLang } from './hunspell.js';
import { isStrongParticiple, SEPARABLE_PREFIX_RE } from './dutch-participles.js';
import type { Sentence } from './prose.js';

export interface PassiveHit {
  index: number; // sentence start offset in original text
  sentenceText: string;
  aux: string;
  participle: string;
  withDoor: boolean;
  kind: 'word-passive' | 'zijn-passive';
  confidence: 'high' | 'low';
}

const WORD_AUX = new Set(['wordt', 'worden', 'word', 'werd', 'werden']);
const ZIJN_AUX = new Set(['is', 'zijn', 'ben', 'bent', 'was', 'waren']);
const ZIJN_WINDOW = 3;

// Participles of verbs that have no passive and form their perfect tense
// with zijn ("is gebleven", "zijn gestegen", "is aangekomen"): after a zijn
// form they are an active perfect, never a passive. Also matched as the tail
// of a separable compound (aangekomen, toegenomen, uitgegroeid). Verbs that
// are also transitive (veranderd, gestopt, gebroken, afgenomen) stay flagged,
// and so do transitive compounds of these tails (nagekomen, aangevallen).
const ZIJN_PERFECT_RE =
  /(?:(?<!na|tegemoet)gekomen|gegaan|gebleven|geweest|geworden|gebeurd|begonnen|gestegen|gedaald|gegroeid|gekrompen|gestorven|overleden|(?<!aan)gevallen|bevallen|geland|ontsnapt|geslaagd|gelukt|mislukt|verdwenen|verschenen|ontstaan|gebleken|toegenomen|vertrokken|verhuisd|gezakt|verbleven|verrezen|gerezen|geslonken|opgestaan|geëindigd|verstreken|verlopen|gevlucht|geschied)$/;

/**
 * Morphological analysis for unique words via one `hunspell -m` batch.
 * Returns a map word -> info: ts: tags, fl: affix flags, all st: stems, and
 * whether hunspell echoed the word as its own stem (bare lemma, e.g.
 * "gemaakt  st:gemaakt").
 *
 * Words that hunspell splits on BREAK characters (en_US splits
 * "data-driven" into one block per part) would break the block count, so
 * callers must pass hyphen-free words; such words are skipped here.
 */
export interface MorphInfo {
  tags: Set<string>;
  flags: Set<string>; // fl: affix flags (en_US: D = regular -ed form)
  ownSt: boolean;
  stems: string[]; // all st: stems in the analysis block
}

export async function hunspellMorph(words: string[], lang: HunspellLang = 'nl'): Promise<Map<string, MorphInfo>> {
  const result = new Map<string, MorphInfo>();
  // Letters and apostrophes only: hunspell prints no block for a symbol or a
  // dotted abbreviation, which would break the block count for the whole batch.
  const unique = [...new Set(words.filter((w) => /^\p{L}[\p{L}\p{M}'’]*$/u.test(w)))];
  if (unique.length === 0) return result;
  const blocks = await hunspellBlocks(unique, lang, '-m');
  for (let i = 0; i < unique.length; i++) {
    const word = unique[i];
    const tags = new Set<string>();
    const flags = new Set<string>();
    const stems: string[] = [];
    let ownSt = false;
    for (const line of blocks[i]) {
      for (const tag of line.match(/ts:(\w+)/g) ?? []) tags.add(tag.slice(3));
      for (const f of line.match(/fl:(\w+)/g) ?? []) flags.add(f.slice(3));
      for (const st of line.match(/st:([^\s]+)/g) ?? []) stems.push(st.slice(3));
      // Bare lemma echo: "gemaakt  st:gemaakt" (no ts: tag).
      if (new RegExp(`^${escapeRe(word)}\\s+st:${escapeRe(word)}\\s*$`).test(line)) {
        ownSt = true;
      }
    }
    result.set(word, { tags, flags, ownSt, stems });
  }
  return result;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Participles without a usable -e form in nl.aff ("gezette" is only an adjective there), also after a separable prefix.
const EXTRA = new Set(['aanvaard', 'verwoest', 'gezet', 'geschud', 'gemaild', 'gecheckt', 'gekondigd', 'gelogd', 'gebruikgemaakt', 'verdergezet']);
// ts:VBpe entries (or -eerd shapes) that are far more often a noun.
const NOUN_HOMOGRAPH = new Set(['bericht', 'geluid', 'geslacht', 'geweld', 'gevallen', 'beroepen', 'gerecht', 'gedicht', 'geduld', 'beeld', 'voorbeeld', 'beest', 'verlet', 'onderscheid', 'verband', 'verbond', 'verstand', 'verkeerd']);
const INSEPARABLE = /^(?:be|ver|ont|her|er|over|onder)/;

/** The -e forms of a word: gemaakte, gezette (doubled consonant), vergrote (single vowel). */
function inflections(w: string): string[] {
  const forms = [`${w}e`, `${w}${w.slice(-1)}e`];
  if (/(aa|ee|oo|uu)[dt]$/.test(w)) forms.push(`${w.slice(0, -2)}${w.slice(-1)}e`);
  return forms;
}

/** Past tense of an inseparable verb whose stem ends in d/t: vergroot -> vergrootte, besteed -> besteedde. */
function pastForms(w: string): string[] {
  return INSEPARABLE.test(w) ? [`${w}te`, `${w}de`] : [];
}

/** The part after separable prefixes, when it starts like a participle: omgezet -> gezet. */
function separableRest(w: string): string | null {
  const rest = w.replace(SEPARABLE_PREFIX_RE, '');
  return rest !== w && /^(?:ge|be|ver|ont|her)\p{L}{2,}$/u.test(rest) ? rest : null;
}

/** Words that isPastParticiple needs analyzed for a candidate: add them to the morphology batch. */
export function participleForms(word: string): string[] {
  if (!/[dt]$/.test(word)) return [];
  const rest = separableRest(word);
  return [word, ...inflections(word), ...pastForms(word), ...(rest ? [...inflections(rest), ...pastForms(rest)] : [])];
}

/**
 * ts:VBpe marks only the inflected form (geplaatste st:geplaatst), which is
 * attributive; so a bare word counts when its -e form has that tag with the
 * word as stem. "agente" and "ontbijte" have none.
 */
function isWeakBase(w: string, morph: Map<string, MorphInfo>): boolean {
  if (pastForms(w).some((form) => morph.get(form)?.tags.has('VBh1') && morph.get(form)?.stems.includes(w))) return true;
  return inflections(w).some((form) => {
    const info = morph.get(form);
    if (!info) return false;
    if (info.tags.has('VBpe') && info.stems.some((st) => w.endsWith(st))) return true;
    // "veroordeelde st:veroordeel ts:VBh1" (past tense): stem + d/t of an inseparable weak verb.
    return INSEPARABLE.test(w) && info.tags.has('VBh1') && info.stems.includes(w.slice(0, -1));
  });
}

/**
 * Past participle in its bare (predicative) form. Strong ones in -n come from
 * the closed list, weak ones in -d/-t from the dictionary (see participleForms).
 */
export function isPastParticiple(word: string, morph: Map<string, MorphInfo>): boolean {
  const w = word.toLowerCase();
  if (NOUN_HOMOGRAPH.has(w)) return false;
  if (w.endsWith('n')) return isStrongParticiple(w);
  if (!/[dt]$/.test(w)) return false;
  // Regular -eren loans (gecontacteerd) have a fixed shape.
  const base = w.replace(SEPARABLE_PREFIX_RE, '');
  if (/^ge\p{L}+eerd$/u.test(base) || EXTRA.has(w) || EXTRA.has(base)) return true;
  if (isWeakBase(w, morph)) return true;
  const rest = separableRest(w);
  return rest !== null && !NOUN_HOMOGRAPH.has(rest) && isWeakBase(rest, morph);
}

// Lexicalized adjectives: "is geschikt" is plain Dutch, not a passive to rewrite.
// "gesloten" stays out: "de deur is gesloten" is reported.
const ADJECTIVE = new Set([
  'geschikt', 'bekend', 'verplicht', 'gewend', 'bereid', 'beperkt', 'bevoegd', 'gericht', 'gelegen', 'gevestigd',
  'gehuwd', 'getrouwd', 'geïnteresseerd', 'geinteresseerd', 'verantwoord', 'bewust', 'benieuwd', 'vertrouwd',
  'verliefd', 'gespecialiseerd', 'gerechtigd', 'verschuldigd', 'gemotiveerd', 'gepassioneerd', 'gediplomeerd',
  'gehandicapt', 'geneigd', 'gewenst', 'gemiddeld', 'gematigd', 'omgekeerd', 'ingewikkeld', 'ervaren', 'verouderd',
  'betrokken', 'verboden', 'toegestaan', 'vereist', 'inbegrepen', 'uitgebreid', 'opgewonden',
]);
// After wordt/worden most of these are a real passive ("u wordt verplicht").
const ADJECTIVE_AFTER_WORDEN = new Set(['geschikt', 'bekend', 'gewend', 'benieuwd', 'verliefd']);

const PREPOSITION = new Set(['in', 'op', 'van', 'voor', 'met', 'aan', 'bij', 'door', 'naar', 'uit', 'over', 'na', 'tot', 'tegen', 'zonder', 'om', 'onder', 'tussen', 'volgens', 'binnen', 'tijdens', 'sinds']);
const MODAL = new Set(['kan', 'kunnen', 'kon', 'konden', 'moet', 'moeten', 'moest', 'moesten', 'mag', 'mogen', 'mocht', 'mochten', 'zal', 'zullen', 'zou', 'zouden', 'hoeft', 'hoeven', 'te']);
const HEBBEN = new Set(['heb', 'hebt', 'heeft', 'hebben', 'had', 'hadden']);
const DETERMINER = new Set(['de', 'een', 'geen', 'elk', 'elke', 'ieder', 'iedere', 'welk', 'mijn', 'jouw', 'uw', 'onze']);
// Also pronouns ("wordt het besproken"): attributive only before a noun.
const DETERMINER_OR_PRONOUN = new Set(['het', 'zijn', 'haar', 'ons', 'hun', 'je']);
const CONJUNCTION = new Set(['en', 'of', 'dat', 'die', 'maar', 'want', 'omdat', 'zodat', 'terwijl', 'hoewel', 'doordat', 'nadat', 'voordat', 'totdat', 'zodra', 'toen', 'wanneer', 'tenzij', 'indien', 'mits', 'aangezien']);
// "en"/"of"/"dat"/"die" also join noun phrases, so they end only the short zijn window.
const ZIJN_ONLY_CONJUNCTION = new Set(['en', 'of', 'dat', 'die']);
const SUBJECT = new Set(['je', 'jij', 'we', 'wij', 'ze', 'zij', 'hij', 'ik', 'er', 'het', 'de']);
const CLAUSE_PUNCTUATION = /[,;:](?=\s|$)|[–—|]/;

/** Detect passive constructions sentence by sentence. */
export async function detectPassives(sentences: Sentence[]): Promise<PassiveHit[]> {
  // One batch for the whole text, including the -e forms.
  const morph = await hunspellMorph(sentences.flatMap((s) => s.words.flatMap((w) => participleForms(w.clean))));
  const hits: PassiveHit[] = [];

  for (const s of sentences) {
    // One-letter words (u, à) must not use up the short zijn window: "is u al gemeld".
    const words = s.words.filter((x) => x.clean.length > 1);
    const clean = (k: number): string => words[k]?.clean ?? '';
    const boundary = (k: number): boolean => CLAUSE_PUNCTUATION.test(s.text.slice(words[k - 1].end, words[k].start));
    let lastParticiple = -1;
    for (let i = 0; i < words.length; i++) {
      const w = words[i].clean;
      const isWordAux = WORD_AUX.has(w);
      const isZijnAux = ZIJN_AUX.has(w);
      if (!isWordAux && !isZijnAux) continue;
      const adjectives = isWordAux ? ADJECTIVE_AFTER_WORDEN : ADJECTIVE;

      // A participle that can belong to this auxiliary.
      const candidate = (k: number): boolean => {
        const next = clean(k);
        if (adjectives.has(next) || (isZijnAux && ZIJN_PERFECT_RE.test(next))) return false;
        // "te vervangen" is an infinitive.
        if (next.endsWith('n') && clean(k - 1) === 'te') return false;
        if (!isPastParticiple(next, morph)) return false;
        // Attributive: "een geregistreerd bureau", "met zijn gebroken arm".
        if (k - 1 === i) return !(w === 'zijn' && PREPOSITION.has(clean(i - 1)) && next.endsWith('n') && beforeNoun(k));
        if (DETERMINER.has(clean(k - 1))) return false;
        return !(DETERMINER_OR_PRONOUN.has(clean(k - 1)) && next.endsWith('n') && beforeNoun(k));
      };
      const beforeNoun = (k: number): boolean => {
        const after = clean(k + 1);
        return after !== '' && !boundary(k + 1) && !PREPOSITION.has(after) && !CONJUNCTION.has(after) &&
          !MODAL.has(after) && !WORD_AUX.has(after) && !ZIJN_AUX.has(after);
      };

      let pIndex = -1;
      // Subordinate order: "gecontroleerd worden", "geplaatst kan worden".
      const b = MODAL.has(clean(i - 1)) ? i - 2 : i - 1;
      if (b >= 0 && b > lastParticiple && !HEBBEN.has(clean(b - 1)) && candidate(b) && !words.slice(b + 1, i + 1).some((_, n) => boundary(b + 1 + n))) {
        pIndex = b;
      }
      const behind = pIndex !== -1;

      // "zijn" after a preposition ("met zijn gewicht") or "heeft" is possessive,
      // unless a participle follows directly ("waar de haken voor zijn gemaakt").
      const possessive = w === 'zijn' && (HEBBEN.has(clean(i - 1)) || (PREPOSITION.has(clean(i - 1)) && !boundary(i)));
      const win = isWordAux ? words.length - 1 : possessive ? 1 : ZIJN_WINDOW;
      for (let j = i + 1; pIndex === -1 && j <= Math.min(i + win, words.length - 1); j++) {
        const next = words[j].clean;
        if (boundary(j)) break;
        // A new clause starts; directly after the auxiliary these are other words ("is dat gedaan").
        if (j > i + 1 && CONJUNCTION.has(next) && (isZijnAux || !ZIJN_ONLY_CONJUNCTION.has(next))) break;
        if (j > i + 1 && next === 'als' && SUBJECT.has(clean(j + 1))) break;
        if (WORD_AUX.has(next) && isZijnAux) break; // its own hit
        if (WORD_AUX.has(next) || ZIJN_AUX.has(next)) continue; // chained aux
        if (isZijnAux && ZIJN_PERFECT_RE.test(next)) break; // active perfect
        if (candidate(j)) pIndex = j;
      }
      if (pIndex === -1) continue;

      const from = behind ? Math.max(0, pIndex - 3) : i + 1;
      const rest = words.slice(from, Math.min(i + (isWordAux ? words.length : ZIJN_WINDOW + 4), words.length));
      const withDoor = rest.some((w2) => w2.clean === 'door' || w2.clean === 'van');
      hits.push({
        index: s.start,
        sentenceText: s.text,
        aux: words[i].raw,
        participle: words[pIndex].raw,
        withDoor,
        kind: isWordAux ? 'word-passive' : 'zijn-passive',
        confidence: isWordAux ? 'high' : 'low',
      });
      lastParticiple = pIndex;
      if (!behind) i = pIndex; // skip past the participle to avoid double flags
    }
  }
  return hits;
}
