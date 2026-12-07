// Soft hyphens (U+00AD) inside words. News sites (Yle) put them inside long
// words; both tokenizers must keep the span as one word: the token's `word`
// and `raw` carry the original characters (so offsets and lengths describe
// the text exactly), and `clean` drops every soft hyphen. Written as escapes
// in source, never as the invisible character.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractWords } from '../src/tokenize.js';
import { analyzeProse, wordTokens } from '../src/prose.js';

describe('soft hyphens in the spelling tokenizer (extractWords)', () => {
  it('keeps a word with two soft hyphens as one token with the right clean/index/length', () => {
    const text = 'Tämä on yh\u00ADteis\u00ADtyö.';
    const tok = extractWords(text).find((t) => t.clean === 'yhteistyö');
    assert.ok(tok);
    assert.equal(tok.word, 'yh\u00ADteis\u00ADtyö');
    assert.equal(tok.index, 8);
    assert.equal(tok.word.length, 'yh\u00ADteis\u00ADtyö'.length);
  });

  it('keeps a word ending with a soft hyphen', () => {
    const tok = extractWords('Tämä on yhte\u00AD.').find((t) => t.clean === 'yhte');
    assert.ok(tok);
    assert.equal(tok.word, 'yhte\u00AD');
    assert.equal(tok.index, 8);
  });

  it('keeps a word that is only two letters around a soft hyphen as one token', () => {
    const toks = extractWords('a\u00ADb');
    assert.equal(toks.length, 1);
    assert.equal(toks[0].clean, 'ab');
    assert.equal(toks[0].word, 'a\u00ADb');
    assert.equal(toks[0].index, 0);
  });

  it('gives the same tokens as before for text without soft hyphens', () => {
    assert.deepEqual(extractWords('De kat zit op de mat.'), [
      { word: 'De', clean: 'De', index: 0 },
      { word: 'kat', clean: 'kat', index: 3 },
      { word: 'zit', clean: 'zit', index: 7 },
      { word: 'op', clean: 'op', index: 11 },
      { word: 'de', clean: 'de', index: 14 },
      { word: 'mat', clean: 'mat', index: 17 },
    ]);
  });
});

describe('soft hyphens in the prose tokenizer (analyzeProse)', () => {
  for (const lang of ['nl', 'fi'] as const) {
    it(`keeps a word with two soft hyphens as one word (${lang})`, () => {
      const { sentences } = analyzeProse('Tämä on yh\u00ADteis\u00ADtyö.', lang);
      assert.equal(sentences.length, 1);
      const words = sentences[0].words;
      const tok = words.find((w) => w.clean === 'yhteistyö');
      assert.ok(tok);
      assert.equal(tok.raw, 'yh\u00ADteis\u00ADtyö');
      assert.equal(tok.start, 8);
      assert.equal(tok.end - tok.start, 'yh\u00ADteis\u00ADtyö'.length);
    });
  }

  it('keeps a word ending with a soft hyphen (nl)', () => {
    const toks = wordTokens('Tämä on yhte\u00AD.');
    assert.equal(toks.length, 3);
    assert.deepEqual(toks[2], { raw: 'yhte\u00AD', clean: 'yhte', start: 8, end: 13 });
  });

  it('keeps a word that is only two letters around a soft hyphen (fi)', () => {
    assert.deepEqual(wordTokens('a\u00ADb'), [
      { raw: 'a\u00ADb', clean: 'ab', start: 0, end: 3 },
    ]);
  });

  it('gives the same sentences and words as before for text without soft hyphens', () => {
    const nl = analyzeProse('De kat zit op de mat.', 'nl');
    assert.deepEqual(nl.sentences.map((s) => s.text), ['De kat zit op de mat.']);
    assert.deepEqual(
      nl.sentences[0].words.map((w) => w.clean),
      ['de', 'kat', 'zit', 'op', 'de', 'mat']
    );
    assert.deepEqual(
      nl.sentences[0].words.map((w) => w.start),
      [0, 3, 7, 11, 14, 17]
    );
    const fi = analyzeProse('Tämä on hyvä päivä.', 'fi');
    assert.deepEqual(fi.sentences.map((s) => s.text), ['Tämä on hyvä päivä.']);
    assert.deepEqual(
      fi.sentences[0].words.map((w) => w.clean),
      ['tämä', 'on', 'hyvä', 'päivä']
    );
    assert.deepEqual(
      fi.sentences[0].words.map((w) => w.start),
      [0, 5, 8, 13]
    );
  });
});
