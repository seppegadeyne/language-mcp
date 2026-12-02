// The -L prepass (hunspellCheck) must give the same verdicts and suggestions
// as one plain -a run (ADR 001 parity), and cap suggestions on long inputs.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hunspellCheck, hunspellWords, SUGGESTION_LIMIT, type HunspellLang } from '../src/hunspell.js';

// Hyphenated words, em dashes, apostrophes, accents, and wrong words.
const SAMPLES: Record<HunspellLang, string[]> = {
  fr: ['aujourd’hui', "l'ancrage", 'garde-corps', 'c’est-à-dire', 'peut-être', 'Bruxelles', 'événement', 'evenement', 'anticute', 'sécurite', 'data-drivenn', 'œil', 'Haïti', 'grand-mère', 'grnd-mère'],
  nl: ['fietsenstalling', 'e-mail', 'zo’n', 'België', 'onmiddelijk', 'ingewikkeld', 'data-gedreven', 'verkeerdd', 'sinterklaas'],
  en_US: ['data-driven', 'real-time', 'color', 'colour', 'recieve', 'well—known', "don't", 'naïve', 'teh'],
};

describe('hunspellCheck prepass parity (ADR 001)', { timeout: 120000 }, () => {
  for (const lang of Object.keys(SAMPLES) as HunspellLang[]) {
    it(`${lang}: same verdicts and suggestions as a single -a run`, async () => {
      const words = SAMPLES[lang];
      const plain = await hunspellWords(words, lang);
      // prepassMin 0 forces the -L prepass on this short list.
      const { results, suggestionsOmitted } = await hunspellCheck(words, lang, 0);
      assert.equal(suggestionsOmitted, 0);
      for (const w of SAMPLES[lang]) {
        assert.equal(results.get(w)?.correct, plain.get(w)?.correct, w);
        // hunspell time-limits its suggestion search, so a loaded machine can drop
        // later suggestions in either run; the first one is stable.
        assert.equal(results.get(w)?.suggestions[0], plain.get(w)?.suggestions[0], w);
      }
      assert.equal([...results.values()].filter((r) => !r.correct).length, [...plain.values()].filter((r) => !r.correct).length);
    });
  }

  it('caps suggestions and reports the rest without them', async () => {
    const words = Array.from({ length: SUGGESTION_LIMIT + 30 }, (_, i) => `zqxw${i.toString(36)}vb`);
    const { results, suggestionsOmitted } = await hunspellCheck(words, 'en_US', 0);
    assert.equal(suggestionsOmitted, 30);
    assert.ok(words.every((w) => results.get(w)?.correct === false));
    assert.deepEqual(results.get(words[words.length - 1])?.suggestions, []);
  });
});
