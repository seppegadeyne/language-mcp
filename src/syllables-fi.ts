/**
 * Finnish syllable counting heuristic (zero dependencies, deterministic).
 *
 * Definition: phonetic syllables of standard spoken Finnish prose. Finnish
 * spelling is phonemic, so a rule-based counter can be nearly exact. Rules:
 * - Letters: vowels a e i o u y ä ö å (é è ü also read as vowels); everything
 *   else is a consonant. The input is lowercased and NFC-normalized; hyphens
 *   and apostrophes are syllable boundaries, digits and other characters are
 *   ignored, and a colon ending (EU:n, 5:n) restricts the count to the part
 *   before the colon (minimum one syllable).
 * - A syllable boundary falls before every consonant that is directly
 *   followed by a vowel (ka-la, kis-sa, kurs-si, lap-si, tark-ka).
 * - Vowel sequences are read left to right, greedily: a long vowel (same
 *   vowel twice: aa, ee, ii, oo, uu, yy, ää, öö, åå) is one nucleus; diphthongs
 *   ending in i (ai, ei, oi, ui, yi, äi, öi), diphthongs ending in u or y
 *   (au, eu, iu, ou, ey, iy, äy, öy) and the opening diphthongs ie, uo, yö
 *   are one nucleus in any syllable; the pairs öä (töä, löä, pöä) also count
 *   as one nucleus. Any other vowel pair is two nuclei.
 *
 * The evaluation (tests/eval/syllables-fi-voikko.ts, vs voikkohyphenate)
 * decided the diphthong rules: the strict "ie/uo/yö only in the first
 * syllable" and "u/y-diphthong split before final/clustered consonants"
 * conventions were replaced by "diphthongs anywhere" — that is what Voikko's
 * dictionary actually does (kaikkien -> kaik.kien, yhteyttä -> yh.teyt.tä,
 * yhteistyötä -> yh.teis.työ.tä).
 *
 * Compounds have a boundary at the joint, which rules cannot see; only the
 * vowel clusters across a joint can go wrong. Accept that residue.
 *
 * Accuracy: 99.9% exact agreement over word types and 99.98% frequency-weighted
 * (top 10 000 fi_50k words, Voikko knows 9070; measured 2026-12-07) with
 * tests/eval/syllables-fi-voikko.ts. Re-measure before changing a rule.
 * Known class where the reference is wrong for syllabic counting (not bending
 * the rules for it): it does not split a final single vowel off a short word
 * (aie stays aie although it has 2 syllables, hääyöaie -> hää.yö.aie), and it
 * gives autoon -> au.toon and hauista -> hauis.ta. tests/syllables-fi.test.ts
 * anchors the rules, with the aie class documented.
 */

const VOWELS = 'aeiouyäöåéèü';
const ASCII_LETTERS = /[a-zåäöéèü]/;
const LONG_VOWEL = ['aa', 'ee', 'ii', 'oo', 'uu', 'yy', 'ää', 'öö', 'åå'];
const I_DIPHTHONGS = ['ai', 'ei', 'oi', 'ui', 'yi', 'äi', 'öi'];
const UY_DIPHTHONGS = ['au', 'eu', 'iu', 'ou', 'ey', 'iy', 'äy', 'öy'];
const OPENING_DIPHTHONGS = ['ie', 'uo', 'yö'];
const MID_DIPHTHONGS = ['öä'];

/** Syllables of one part (no hyphens, no apostrophes). */
function splitSyllables(letters: string): string[] {
  if (!letters) return [];
  const nuclei: Array<{ s: number; e: number }> = [];
  let i = 0;
  while (i < letters.length) {
    const ch = letters[i];
    if (!VOWELS.includes(ch)) { i++; continue; }
    const pair = letters.slice(i, i + 2);
    if (i + 1 < letters.length && letters[i + 1] === ch && LONG_VOWEL.includes(pair)) {
      nuclei.push({ s: i, e: i + 2 }); i += 2; continue;
    }
    if (I_DIPHTHONGS.includes(pair)) {
      nuclei.push({ s: i, e: i + 2 }); i += 2; continue;
    }
    if (UY_DIPHTHONGS.includes(pair)) {
      nuclei.push({ s: i, e: i + 2 }); i += 2; continue;
    }
    if (OPENING_DIPHTHONGS.includes(pair) || MID_DIPHTHONGS.includes(pair)) {
      nuclei.push({ s: i, e: i + 2 }); i += 2; continue;
    }
    nuclei.push({ s: i, e: i + 1 }); i += 1;
  }
  if (nuclei.length === 0) return [letters];

  // Boundaries: before every consonant directly followed by a vowel, i.e. at
  // the LAST consonant of a consonant run that precedes a vowel (kis-sa, kurs-si,
  // tark-ka); an onset cluster at the start of the word is the first syllable's
  // onset and never splits (tri, klo). Plus boundaries inside a vowel sequence
  // where a nucleus starts right after the previous nucleus ended (maa-il-ma).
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

/** Count the syllables of one part of a word (after hyphen/apostrophe split). */
function partSyllables(part: string): { syllables: string[] } {
  // Only letters are kept; digits and other characters are ignored.
  const letters = part.toLowerCase().normalize('NFC').replace(/[^a-zåäöéèü]/g, '');
  if (!letters) return { syllables: [] };
  const syllables = splitSyllables(letters);
  return { syllables };
}

export function syllabifyFi(word: string): string[] {
  const normalized = word.toLowerCase().normalize('NFC').replace(/[’‘]/g, "'").replace(/‐‑‒–—/g, '-');
  const raw = normalized.split(/[-']/);
  const syllables: string[] = [];
  for (const part of raw) {
    if (!part) continue;
    const colon = part.indexOf(':');
    const beforeColon = colon >= 0 ? part.slice(0, colon) : part;
    const { syllables: partSqueezed } = partSyllables(beforeColon);
    if (partSqueezed.length > 0) {
      syllables.push(...partSqueezed);
    } else if (/[a-zåäöéèü0-9]/.test(beforeColon)) {
      // A part with no letters at all (e.g. digits only) is one syllable.
      syllables.push(beforeColon.replace(/[^a-zåäöéèü0-9]/g, '') || beforeColon);
    }
  }
  return syllables;
}

export function countSyllablesFi(word: string): number {
  const normalized = word.toLowerCase().normalize('NFC').trim();
  if (!normalized) return 0;
  return Math.max(1, syllabifyFi(word).length);
}
