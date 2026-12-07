// Unit tests for the Finnish syllable counter, anchored on the Kielitoimisto
// rules ("Tavutus: yleisperiaatteet", https://kielitoimistonohjepankki.fi/ohje/tavutus-yleisperiaatteet/):
// - long vowels and the 18 diphthongs are one nucleus,
// - ie/uo/yö are diphthongs in the FIRST syllable of a part only; later they
//   are two nuclei (pa-pe-ri-en, kaik-ki-en, ih-mi-si-en, hy-gi-e-ni-a),
// - a pair ending in a or ä is never a diphthong (hen-ki-lö-ä, vä-es-tö-ä),
// - pairs ending in u or y stay one nucleus everywhere (rak-kaut-ta),
// - a boundary falls before a consonant directly followed by a vowel.
// The measured rate comes from tests/eval/syllables-fi-voikko.ts; this list
// anchors the rules behind it.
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
      // ai / ei / oi / ui / yi / äi / öi diphthongs.
      taivutus: 3, aika: 2, päivä: 2, keikka: 2, meikka: 2, soitto: 2,
      koti: 2, tuuli: 2, myynti: 2, koulu: 2, ei: 1,
      // au / eu / iu / ou / ey / iy / äy / öy diphthongs (u/y-endings, everywhere).
      kauan: 2, kaupunki: 3, aurinko: 3, euro: 2, kiuri: 2,
      // ie / uo / yö in the first syllable only.
      'pie-ni': 2, 'tuo-li': 2, työ: 1, yö: 1,
      // Later in the word ie splits into two nuclei (4, 3, 4, 5).
      'paperien': 4, kaikkien: 3, ihmisien: 4, hygienia: 5,
      // Pairs ending in a or ä are never diphthongs (hen-ki-lö-ä, vä-es-tö-ä).
      henkiloä: 4, väestöä: 4,
      // Pairs ending in u or y stay one nucleus everywhere (rak-kaut-ta).
      rakkautta: 3,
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

  it('splits syllables at consonant runs followed by a vowel', () => {
    assert.deepStrictEqual(syllabifyFi('pa-pe-ri-en'), ['pa', 'pe', 'ri', 'en']);
    assert.deepStrictEqual(syllabifyFi('kaikkien'), ['kaik', 'ki', 'en']);
    assert.deepStrictEqual(syllabifyFi('ih-mi-si-en'), ['ih', 'mi', 'si', 'en']);
    // ie later in the word: hy-gi-e-ni-a.
    assert.deepStrictEqual(syllabifyFi('hygienia'), ['hy', 'gi', 'e', 'ni', 'a']);
    assert.deepStrictEqual(syllabifyFi('hen-ki-lö-ä'), ['hen', 'ki', 'lö', 'ä']);
    assert.deepStrictEqual(syllabifyFi('väliä'), ['vä', 'li', 'ä']);
  });

  it('keeps a word after an apostrophe as one syllable when vowelless', () => {
    assert.deepStrictEqual(syllabifyFi("vaa'an"), ['vaa', 'an']);
    assert.deepStrictEqual(syllabifyFi('hmm'), ['hmm']);
    assert.deepStrictEqual(syllabifyFi(''), []);
  });

  it('returns the syllables as strings, not just their count', () => {
    assert.deepStrictEqual(syllabifyFi('aamiainen'), ['aa', 'mi', 'ai', 'nen']);
    assert.deepStrictEqual(syllabifyFi('maailma'), ['maa', 'il', 'ma']);
    // Reference (Voikko) cannot split a final single vowel off a short word
    // (aie -> aie); real syllable structure is two (ai + e).
    assert.deepStrictEqual(syllabifyFi('aie'), ['ai', 'e']);
  });

  it('treats hyphens as boundaries, keeping the pieces', () => {
    assert.deepStrictEqual(syllabifyFi('linja-auto'), ['lin', 'ja', 'au', 'to']);
    assert.deepStrictEqual(syllabifyFi('EU:n'), ['eu']);
    assert.deepStrictEqual(syllabifyFi('5:n'), ['5']);
  });

  it('counts one very long word without overflowing the stack', () => {
    const start = Date.now();
    assert.equal(countSyllablesFi('kissa'.repeat(100000)), 200000);
    assert.ok(Date.now() - start < 2000, 'must finish under 2 seconds');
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
