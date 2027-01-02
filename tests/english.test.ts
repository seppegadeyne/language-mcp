import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hunspellRejected, hunspellWords } from '../src/hunspell.js';
import { ENGLISH_WEB_WORDS, acceptedEnglish, isEnglishWebWord } from '../src/english-words.js';
import { findB1HitsEn } from '../src/b1rules-en.js';
import { findBritticisms } from '../src/britticisms.js';

describe('hunspell en_US wrapper', () => {
  it('marks correct US words as correct', async () => {
    const r = await hunspellWords(['color', 'center', 'organize', 'analyze', 'favorite'], 'en_US');
    for (const w of ['color', 'center', 'organize', 'analyze', 'favorite']) {
      assert.equal(r.get(w)?.correct, true, w);
    }
  });

  it('flags British spellings as unknown', async () => {
    const r = await hunspellWords(['colour', 'centre', 'organise', 'programme', 'enrolment'], 'en_US');
    for (const w of ['colour', 'centre', 'organise', 'programme', 'enrolment']) {
      assert.equal(r.get(w)?.correct, false, w);
    }
  });

  it('detects actual typos', async () => {
    const r = await hunspellWords(['recieve', 'seperate'], 'en_US');
    assert.equal(r.get('recieve')?.correct, false);
    assert.equal(r.get('seperate')?.correct, false);
  });

  it('handles hyphenated compounds without response-block misalignment', async () => {
    // hunspell -a returns one response line per hyphen-separated part, so a
    // plain 1:1 line zip used to throw "response count mismatch" here.
    const r = await hunspellWords(
      ['data-driven', 'non-overlapping', 'long-tail', 'foobared-bazqux', 'guesswork'],
      'en_US'
    );
    assert.equal(r.size, 5);
    assert.equal(r.get('data-driven')?.correct, true);
    assert.equal(r.get('non-overlapping')?.correct, true);
    assert.equal(r.get('long-tail')?.correct, true);
    assert.equal(r.get('foobared-bazqux')?.correct, false);
    assert.ok((r.get('foobared-bazqux')?.suggestions.length ?? 0) > 0);
    assert.equal(r.get('guesswork')?.correct, true);
  });
});

describe('britticism detector', () => {
  it('flags British vocabulary that US website copy avoids', () => {
    const hits = findBritticisms(
      'We build bespoke webshops for sole traders, improving findability. Add to basket to check out.'
    );
    const matched = hits.map((h) => h.matched.toLowerCase());
    assert.ok(matched.includes('bespoke'));
    assert.ok(matched.includes('webshops'));
    assert.ok(matched.includes('sole traders'));
    assert.ok(matched.includes('findability'));
    assert.ok(matched.includes('add to basket'));
  });

  it('flags grammar words that hunspell accepts', () => {
    const hits = findBritticisms('Whilst moving towards the center, we organized everything.');
    const matched = hits.map((h) => h.matched.toLowerCase());
    assert.ok(matched.includes('whilst'), 'whilst should be flagged');
    assert.ok(matched.includes('towards'), 'towards should be flagged');
  });

  it('does not flag clean US English', () => {
    const hits = findBritticisms(
      'We build custom online stores for self-employed professionals, improving search visibility. Add to cart to check out.'
    );
    assert.equal(hits.length, 0);
  });

  it('flags common British spellings with correct US replacement', () => {
    const hits = findBritticisms('The colours of our favourite behaviour catalogue were marvellous.');
    const map = new Map(hits.map((h) => [h.matched.toLowerCase(), h.american]));
    assert.equal(map.get('colours'), 'color' + 's');
    assert.equal(map.get('favourite'), 'favorite');
    assert.equal(map.get('behaviour'), 'behavior');
    assert.equal(map.get('catalogue'), 'catalog');
    assert.equal(map.get('marvellous'), 'marvelous');
  });

  it('is case-insensitive and counts repeats', () => {
    const hits = findBritticisms('Whilst we waited. Whilst we worked.');
    const whilst = hits.find((h) => h.matched.toLowerCase() === 'whilst');
    assert.ok(whilst);
  });

  it('builds correct US forms for fulfil, nappies, and mobile phones', () => {
    const map = new Map(findBritticisms('We fulfil and fulfils; fulfilment. Nappies, mobile phones.').map((h) => [h.matched, h.american]));
    assert.equal(map.get('fulfil'), 'fulfill');
    assert.equal(map.get('fulfils'), 'fulfills');
    assert.equal(map.get('fulfilment'), 'fulfillment');
    assert.equal(map.get('Nappies'), 'Diapers'); // sentence-initial capital kept
    assert.equal(map.get('mobile phones'), 'cell phones');
    // fulfilled/fulfilling are already US spellings
    assert.deepEqual(findBritticisms('Orders fulfilled, fulfilling more.'), []);
  });

  it('leaves words alone that are ordinary US English in another sense', () => {
    const text = 'The new checkout lifts conversion. Read our blog post about local SEO. We hired staff and brought up the issue. '
      + 'Requests are queued. A crisp look, tax brackets, before the holiday season, open dialogue with clients. '
      + 'Two analyses were run. Boot from an SD card. A flat roof on the building. It came to a full stop. Jumper cables.';
    assert.deepEqual(findBritticisms(text).map((h) => h.matched), []);
  });

  it('builds real US words for inflected and phrase forms', () => {
    const text = 'She catalogued it, manoeuvred the van into the car park, added to basket, two storeys, a flat to rent, car hire, the dialogue box, the telly.';
    assert.deepEqual(findBritticisms(text).map((h) => `${h.matched}→${h.american}`), [
      'catalogued→cataloged', 'dialogue box→dialog box', 'manoeuvred→maneuvered', 'storeys→stories', 'added to basket→added to cart',
      'flat to rent→apartment for rent', 'car park→parking lot', 'car hire→car rental', 'telly→TV',
    ]);
  });

  it('keeps a sentence-initial capital and counts repeats', () => {
    const hits = findBritticisms('Whilst we wait, the colour fades whilst drying.');
    assert.deepEqual(hits.map((h) => [h.matched, h.american, h.count]), [['colour', 'color', 1], ['Whilst', 'While', 2]]);
    // CV is ordinary US English (academic and job CVs), not a British form.
    assert.deepEqual(findBritticisms('Your CV.'), []);
  });

  it('skips matches inside a protected span before counting', () => {
    const hits = findBritticisms('Whilst Labs opens whilst we wait.', (start) => start === 0);
    assert.deepEqual(hits.map((h) => h.index), [18]);
  });

  it('does not false-positive on US words containing British substrings', () => {
    const hits = findBritticisms('The historian analyzed the center of the organization.');
    assert.equal(hits.length, 0);
  });
});

describe('web word list', () => {
  it("accepts 's after a known word, but not after a pronoun or a typo", async () => {
    const right = ["profile's", 'framework’s', "Stripe's", "analysis's", "chatbot's"];
    const wrong = ["your's", 'their’s', "her's", "proflie's", "Qzxva's", "colour's", 'proflie'];
    assert.deepEqual([...await acceptedEnglish([...right, ...wrong])].sort(), [...right].sort());
  });

  const words = [...ENGLISH_WEB_WORDS];

  it('accepts every entry, also with a possessive', () => {
    for (const w of words) {
      for (const form of [w, `${w}'s`, `${w}’s`]) assert.equal(isEnglishWebWord(form), true, form);
    }
  });

  it('holds only words the dictionary rejects', async () => {
    const rejected = await hunspellRejected(words, 'en_US');
    for (const w of words) assert.ok(rejected.has(w), `${w} is in the dictionary: remove it`);
  });

  it('follows dictionary casing', () => {
    for (const w of ['Chatbot', 'CHATBOT', 'Frontend’s']) assert.equal(isEnglishWebWord(w), true, w);
    for (const w of ['chatBot', 'Typescript', 'typescript', 'TYPESCRIPT', 'Linkedin', 'Apis', 'integratoins', 'chatbott']) {
      assert.equal(isEnglishWebWord(w), false, w);
    }
  });

  it('leaves mistakes unknown to the dictionary', async () => {
    // Not `Typescript`: "typescript" (a typed manuscript) is a dictionary word.
    const wrong = ['integratoins', 'chatbott', 'chatGPT'];
    const r = await hunspellWords(wrong, 'en_US');
    for (const w of wrong) assert.ok(!r.get(w)?.correct && !isEnglishWebWord(w), w);
  });

  it('keeps the first suggestion for common typos', async () => {
    const r = await hunspellWords(['recieve', 'seperate', 'teh'], 'en_US');
    assert.deepEqual([...r.values()].map((x) => x.suggestions[0]), ['receive', 'separate', 'the']);
  });

  it('reads straight and typographic apostrophes', async () => {
    const r = await hunspellWords(["can't", 'can’t'], 'en_US');
    for (const [w, result] of r) assert.equal(result.correct, true, w);
  });
});

describe('quiet rules', () => {
  it('does not treat forms of require as jargon', () => {
    assert.deepEqual(findB1HitsEn('We require it. It requires care, as required, requiring one requirement and more requirements.'), []);
  });

  it('reads a capitalized Centre in a name as a name', () => {
    for (const text of ['Visit Voltiq Centre.', 'Centre Voltiq is open.', 'The Centre for Voltiq opens.', 'At the Voltiq Centre’s door.']) {
      assert.deepEqual(findBritticisms(text), [], text);
    }
  });

  it('still flags centre as an ordinary word', () => {
    for (const text of ['Go to the centre.', 'The Centre of the room.', 'Our Centre is new.', 'Ask Voltiq.\nCentre it.', 'the Voltiq centre']) {
      assert.equal(findBritticisms(text).length, 1, text);
    }
  });
});
