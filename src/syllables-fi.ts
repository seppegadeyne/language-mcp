/**
 * Finnish syllable counting heuristic (zero dependencies, deterministic),
 * following the Kielitoimisto rules ("Tavutus: yleisperiaatteet",
 * https://kielitoimistonohjepankki.fi/ohje/tavutus-yleisperiaatteet/).
 *
 * Definition: phonetic syllables of standard spoken Finnish prose. Finnish
 * spelling is phonemic, so a rule-based counter can be nearly exact.
 * - Letters: vowels a e i o u y ä ö å (é è ü also read as vowels); everything
 *   else is a consonant. The input is lowercased and NFC-normalized; hyphens
 *   and apostrophes are syllable boundaries, digits and other characters are
 *   ignored, and a colon ending (EU:n, 5:n) restricts the count to the part
 *   before the colon (minimum one syllable).
 * - A syllable boundary falls before every consonant directly followed by a
 *   vowel (ka-la, kis-sa, kurs-si, lap-si, tark-ka); an onset cluster at the
 *   start of a part is the first syllable's onset and never splits (tri, klo).
 * - Vowel pairs are read left to right, greedily. One nucleus per long vowel
 *   (aa, ee, ii, oo, uu, yy, ää, öö, åå) and per diphthong: ai, ei, oi, ui, yi,
 *   äi, öi; au, eu, iu, ou, ey, iy, äy, öy; and the opening diphthongs ie, uo,
 *   yö — but ie/uo/yö count as ONE nucleus only in the first syllable of a
 *   part (pie-ni, tuo-li, työ); later in the word they are two nuclei
 *   (pa-pe-ri-en, kaik-ki-en, ih-mi-si-en, hy-gi-e-ni-a).
 * - A vowel pair ending in a or ä is never a diphthong (hen-ki-lö-ä = 4,
 *   vä-es-tö-ä = 4). Pairs ending in u or y stay one nucleus everywhere
 *   (rak-kaut-ta). Any other vowel pair is two nuclei.
 *
 * Measured on the eval corpus (tests/eval/syllables-fi-voikko.ts): the rule
 * agrees with the compound-aware reference (Voikko's STRUCTURE split, each
 * part counted with these rules) on most words and differs on the 4+ syllable
 * line for a small share of known tokens (see the numbers in the report).
 * The reference itself cannot see the joint inside a compound either; the
 * rule shares that blind spot — yhteistyö counts 4 (yh-teis-ty-ö) instead of
 * 3. Accept that residue.
 *
 * the rules are typographic syllable counts, not line-break avoidance rules.
 * (The Kielitoimisto page covers syllable division; the same hyphen character
 * is used for line breaks, which is not what counts here.)
 */

const VOWELS = 'aeiouyäöåéèü';
const LONG_VOWELS = ['aa', 'ee', 'ii', 'oo', 'uu', 'yy', 'ää', 'öö', 'åå'];
const I_DIPHTHONGS = ['ai', 'ei', 'oi', 'ui', 'yi', 'äi', 'öi'];
const UY_DIPHTHONGS = ['au', 'eu', 'iu', 'ou', 'ey', 'iy', 'äy', 'öy'];
const OPENING_DIPHTHONGS = ['ie', 'uo', 'yö']; // first syllable only

/** Count the nuclei (syllables) of one letter-only part. */
function nucleiOf(letters: string): Array<{ s: number; e: number }> {
  const nuclei: Array<{ s: number; e: number }> = [];
  let i = 0;
  while (i < letters.length) {
    const ch = letters[i];
    if (!VOWELS.includes(ch)) { i++; continue; }
    const pair = letters.slice(i, i + 2);
    if (i + 1 < letters.length && ch === letters[i + 1] && LONG_VOWELS.includes(pair)) {
      nuclei.push({ s: i, e: i + 2 }); i += 2; continue;
    }
    if (I_DIPHTHONGS.includes(pair) || UY_DIPHTHONGS.includes(pair)) {
      nuclei.push({ s: i, e: i + 2 }); i += 2; continue;
    }
    // ie/uo/yö are one nucleus only in the part's first syllable; later they
    // split (pa-pe-ri-en, kaik-ki-en).
    if (nuclei.length === 0 && OPENING_DIPHTHONGS.includes(pair)) {
      nuclei.push({ s: i, e: i + 2 }); i += 2; continue;
    }
    nuclei.push({ s: i, e: i + 1 }); i += 1;
  }
  return nuclei;
}

/** Split one letter-only part into syllable strings. */
function splitSyllables(letters: string): string[] {
  if (!letters) return [];
  const nuclei = nucleiOf(letters);
  if (nuclei.length === 0) return [letters];

  const boundaries = new Set<number>([0]);
  for (let i = 0; i < letters.length;) {
    if (VOWELS.includes(letters[i])) { i++; continue; }
    let j = i;
    while (j < letters.length && !VOWELS.includes(letters[j])) j++;
    if (j < letters.length && i > 0) boundaries.add(j - 1);
    i = j;
  }
  for (let k = 1; k < nuclei.length; k++) {
    if (nuclei[k].s === nuclei[k - 1].e) boundaries.add(nuclei[k].s);
  }
  const marks = [...boundaries].sort((a, b) => a - b);
  const syllables: string[] = [];
  for (let k = 0; k < marks.length; k++) {
    const end = k + 1 < marks.length ? marks[k + 1] : letters.length;
    const part = letters.slice(marks[k], end);
    if (part) syllables.push(part);
  }
  return syllables;
}

export function syllabifyFi(word: string): string[] {
  const normalized = word.toLowerCase().normalize('NFC').replace(/[’‘]/g, "'").replace(/[‐‑‒–—]/g, '-');
  const syllables: string[] = [];
  for (const raw of normalized.split(/[-']/)) {
    if (!raw) continue;
    const colon = raw.indexOf(':');
    const beforeColon = colon >= 0 ? raw.slice(0, colon) : raw;
    const letters = beforeColon.replace(/[^a-zåäöéèü]/g, '');
    if (!letters) {
      // A part with no letters at all (e.g. digits only) counts as one syllable.
      if (/[a-zåäöéèü0-9]/.test(beforeColon)) syllables.push(beforeColon.replace(/[^a-zåäöéèü0-9]/g, '') || beforeColon);
      continue;
    }
    syllables.push(...splitSyllables(letters));
  }
  return syllables;
}

export function countSyllablesFi(word: string): number {
  const normalized = word.toLowerCase().normalize('NFC').trim();
  if (!normalized) return 0;
  return Math.max(1, syllabifyFi(word).length);
}
