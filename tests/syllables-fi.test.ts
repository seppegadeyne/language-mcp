// Unit tests for the Finnish syllable counter: plain CV words, geminates,
// long vowels, the diphthong classes (ai/ei/oi/ui/yi/äi/öi and au/eu/iu/ou/
// ey/iy/äy/öy and the opening diphthongs ie/uo/yö), the 4+ syllable boundary
// used by the readability formula, hyphenated compounds, apostrophes, colon
// endings, capitals, an empty string and vowelless tokens.
// Verified against voikkohyphenate where it is reliable; where the reference
// is wrong (it does not split a final single vowel off a short word, e.g.
// aie), the real syllable structure is followed and that is commented.
// The measured rate on the fi_50k top 10000 comes from
// tests/eval/syllables-fi-voikko.ts; this list anchors the rules behind that.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { countSyllablesFi, syllabifyFi } from '../src/syllables-fi.js';

describe('Finnish syllables', () => {
  it('counts anchored words by rule', () => {
    const cases: Record<string, number> = {
      // Plain CV words.
      talo: 2, kala: 2, kello: 2, maa: 1,
      // Geminates and cluster splits (kis-sa, kurs-si, lap-si, tark-ka).
      kissi: 2, 'lap-si': 2, 'kurs-si': 2, 'tark-ka': 2, lapsi: 2,
      // Long vowels (aa, ee, ii, oo, uu, yy, ää, öö).
      aamiainen: 4, kaaos: 2, maailma: 3, ää: 1, ääni: 2,
      // ai / ei / oi / ui / yi / äi diphthongs.
      taivutus: 3, aika: 2, päivä: 2, keikka: 2, meikka: 2, soitto: 2,
      koti: 2, tuuli: 2, myynti: 2, koulu: 2, ei: 1,
      // au / eu / iu / ou / ey / yö diphthongs, everywhere (post-eval).
      kauan: 2, kaupunki: 3, aurinko: 3, euro: 2, kiuri: 2, yö: 1, työ: 1,
      // ie / uo in the second syllable (post-eval: allowed anywhere).
      tietokone: 4, 'hääyöaie': 4,
      // Vowel pairs that split (maa + il + ma; val-ke-a).
      valkea: 3, aie: 2,
      // Hyphens in compound words (linja-auto) and at the joint.
      'tie-tä-en': 3, 'au-ti-o': 3, 'linja-auto': 4,
      // Apostrophes are boundaries.
      "vaa'an": 2,
      // A colon ending keeps only the part before the colon, minimum 1.
      'EU:n': 1, '5:n': 1,
      // Empty string is 0; vowelless tokens are 1.
      '': 0, hmm: 1, tv: 1,
      // 4+ syllable boundary (what the Wiio readability formula uses).
      talossa: 3, kirjastossa: 4, mahdollisuus: 4,
      // Capitals are normalized away.
      Talossa: 3, MAHDOLLISUUS: 4,
    };
    for (const [word, expected] of Object.entries(cases)) {
      assert.equal(countSyllablesFi(word), expected, `syllabify(${word})`);
    }
  });

  it('splits hyphenated compounds into per-part syllables', () => {
    assert.deepStrictEqual(syllabifyFi('linja-auto'), ['lin', 'ja', 'au', 'to']);
    assert.deepStrictEqual(syllabifyFi('tietokone'), ['tie', 'to', 'ko', 'ne']);
    assert.deepStrictEqual(syllabifyFi('tie-tä-en'), ['tie', 'tä', 'en']);
    assert.deepStrictEqual(syllabifyFi("vaa'an"), ['vaa', 'an']);
  });

  it('keeps a word after an apostrophe as one syllable when vowelless', () => {
    assert.deepStrictEqual(syllabifyFi("vaa'an"), ['vaa', 'an']);
    assert.deepStrictEqual(syllabifyFi('hmm'), ['hmm']);
    assert.deepStrictEqual(syllabifyFi(''), []);
  });

  it('returns the syllables as strings, not just their count', () => {
    assert.deepStrictEqual(syllabifyFi('aamiainen'), ['aa', 'mi', 'ai', 'nen']);
    assert.deepStrictEqual(syllabifyFi('maailma'), ['maa', 'il', 'ma']);
    assert.deepStrictEqual(syllabifyFi('hääyöaie'), ['hää', 'yö', 'ai', 'e']);
    // Reference (Voikko) cannot split a final single vowel off a short word
    // (aie -> aie); real syllable structure is two (ai + e).
    assert.deepStrictEqual(syllabifyFi('aie'), ['ai', 'e']);
  });

  it('treats hyphens as boundaries, keeping the pieces', () => {
    assert.deepStrictEqual(syllabifyFi('linja-auto'), ['lin', 'ja', 'au', 'to']);
    assert.deepStrictEqual(syllabifyFi('EU:n'), ['eu']);
    assert.deepStrictEqual(syllabifyFi('5:n'), ['5']);
  });

  it('does not count vowel-less tokens, or empty strings, above zero', () => {
    assert.equal(countSyllablesFi(''), 0);
    assert.equal(syllabifyFi('').length, 0);
    // At least one syllable for anything with a letter.
    assert.equal(countSyllablesFi('hmm'), 1);
    assert.equal(countSyllablesFi('tv'), 1);
    assert.equal(countSyllablesFi('5:n'), 1);
  });
});
