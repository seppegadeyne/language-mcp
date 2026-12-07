// Unit tests for the Finnish prose layer: the "with period" abbreviations,
// the n/s/v-before-a-digit rule, Finnish ordinals and dates, and the zero-word
// sentence drop (French-style). Source: Kielitoimiston ohjepankki, Kotus:
// https://kielitoimistonohjepankki.fi/ohje/lyhenteet-pisteelliset/
// The corpus check (median words per sentence per genre) is reported in the
// build report, not asserted here.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeProse, wordTokens } from '../src/prose.js';

const sents = (text: string) => analyzeProse(text, 'fi').sentences.map((s) => s.text);

describe('Finnish prose', () => {
  it('keeps "with period" abbreviations inside a sentence', () => {
    // Protected: the dot does not end the sentence.
    assert.deepEqual(sents('Tämä on esim. tärkeää asiaa. Seuraava lause.'), ['Tämä on esim. tärkeää asiaa.', 'Seuraava lause.']);
    assert.equal(sents('Tässä on päättynyt ks. vastaava osa toisessa yhteydessä.').length, 1);
    // Real end: an ordinary word that is not a listed abbreviation.
    assert.equal(sents('Esimerkiksi oli tärkeää. Seuraava lause.').length, 2);
  });

  it('keeps n. / s. / v. inside a sentence only before a digit', () => {
    // Protected: a digit follows.
    assert.equal(sents('Kirja on s. 3. Muuten hyvää.').length, 2);
    assert.equal(sents('Päivämäärä on v. 2026 heinäkuun. Myös tässä on 2.')[0], 'Päivämäärä on v. 2026 heinäkuun.');
    assert.equal(sents('Esimerkiksi n. 3 sivua. Seuraava.').length, 2);
    // Real end: no digit follows the dot — the sentence breaks there.
    assert.equal(sents('Kirja on s. kolmesta. Seuraava.').length, 3);
    assert.equal(sents('Se oli n. varma. Jatka.').length, 3);
  });

  it('treats a number + period + space + lowercase letter as an ordinal, not a sentence end', () => {
    assert.equal(sents('3. kerros aukeaa tänään. Seuraava lause.').length, 2);
    assert.equal(sents('7. joulukuuta 2026 oli hyvä päivä.').length, 1);
    assert.equal(sents('2. kerros oli valoisa. 3. kerros oli tumma. Seuraava.').length, 3);
    // A capital letter after the dot ends the sentence; the bare "3." is a
    // wordless fragment, so it is dropped (French behavior for fi).
    assert.deepEqual(sents('3. Kerros aukeaa tänään.'), ['Kerros aukeaa tänään.']);
    assert.equal(sents('3. Kerros aukeaa tänään. Seuraava lause.').length, 2);
    // A lowercase letter outside the ASCII range (ä/ö/å) still counts as an
    // ordinal continuation, not a sentence end.
    assert.equal(sents('3. äänestys on tärkeä. Seuraava.').length, 2);
  });

  it('treats a number + period + space + digit as a date, not a sentence end', () => {
    assert.equal(sents('24.12. klo 18 alkava esitys. Seuraava.').length, 2);
    assert.equal(sents('24.12. klo 18 alkava esitys.').length, 1);
    assert.equal(sents('24.12. kello 18 alkava esitys.').length, 1);
  });

  it('treats a date range as one sentence', () => {
    assert.equal(sents('2.–7. marraskuuta oli juhlallista. Seuraava.').length, 2);
    assert.equal(sents('2.–7. marraskuuta oli juhlallista.').length, 1);
    // A capital after the dot ends the sentence; the bare range fragment is dropped.
    assert.equal(sents('2.–7. Maaliskuuta oli heinäkuussa.').length, 1);
  });

  it('drops sentences with no words for fi', () => {
    const { sentences } = analyzeProse('Tämä lause on hyvä. !!!. Seuraava lause.', 'fi');
    assert.equal(sentences.length, 2);
    assert.equal(sentences[0].text, 'Tämä lause on hyvä.');
    assert.equal(sentences[1].text, 'Seuraava lause.');
  });

  it('keeps Finnish list abbreviations (jne/yms/ym/tms) inside a sentence only before a lowercase letter or a digit', () => {
    assert.equal(sents('Myymme kirjoja, lehtiä jne. Tervetuloa ostoksille.').length, 2);
    assert.equal(sents('Myymme kirjoja, lehtiä jne. tervetuloa ostoksille.').length, 1);
    assert.equal(sents('Tuo mukaan juomapullon yms. Pukuhuoneet ovat alakerrassa.').length, 2);
    assert.equal(sents('Tuo mukaan juomapullon yms. puolikypsää siihen.').length, 1);
    assert.equal(sents('Tässä on asioita ym. seuraava lause.').length, 1);
    assert.equal(sents('Tässä on asioita ym. Seuraava lause.').length, 2);
    assert.equal(sents('Siellä oli asioita tms. seuraava lause.').length, 1);
    assert.equal(sents('Siellä oli asioita tms. Seuraava lause.').length, 2);
    assert.equal(sents('Lista jne. 2 tärkeää asiaa.').length, 1);
  });

  it('does not protect mm right after a digit', () => {
    assert.deepEqual(sents('Paksuus on 12 mm. Leveys on 30 cm.'), ['Paksuus on 12 mm.', 'Leveys on 30 cm.']);
    assert.deepEqual(sents('Tarjoamme mm. hierontaa.'), ['Tarjoamme mm. hierontaa.']);
  });

  it('keeps ao. inside a sentence', () => {
    assert.deepEqual(sents('Lähetä hakemus ao. viranomaiselle.'), ['Lähetä hakemus ao. viranomaiselle.']);
    assert.deepEqual(sents('Lähetä hakemus ao.'), ['Lähetä hakemus ao.']);
  });

  it('treats a colon + ending as part of a word (fi only)', () => {
    const { sentences } = analyzeProse('EU:ssa on monta maata.', 'fi');
    assert.equal(sentences[0].words.length, 4);
    assert.equal(sentences[0].words[0].raw, 'EU:ssa');
    assert.equal(sentences[0].words[0].clean, 'eu:ssa');
    const tokens = wordTokens('YK:n ja SDP:n kanta.', 'fi');
    assert.deepEqual(tokens.map((t) => t.raw), ['YK:n', 'ja', 'SDP:n', 'kanta']);
    assert.deepEqual(tokens.map((t) => t.clean), ['yk:n', 'ja', 'sdp:n', 'kanta']);
    assert.deepEqual(wordTokens('5:een', 'fi').map((t) => t.raw), ['5:een']);
    assert.deepEqual(wordTokens('USA:han', 'fi').map((t) => t.raw), ['USA:han']);
    // Unchanged cases: clock times, lowercase-before-the-colon, and non-fi languages.
    assert.deepEqual(wordTokens('Kello on 14:30 nyt.', 'fi').map((t) => t.raw), ['Kello', 'on', 'nyt']);
    assert.deepEqual(wordTokens('Huom:tämä on testi.', 'fi').map((t) => t.raw), ['Huom', 'tämä', 'on', 'testi']);
    assert.equal(analyzeProse('EU:ssa on monta maata.', 'nl').sentences[0].words.length, 5);
    assert.equal(wordTokens('EU:ssa on monta maata.').length, 5);
    // Only the colon ending differs from the other languages: every other token is the same.
    for (const sample of ['Uusi 3D-tulostin ja 5G-verkko toimivat 24h.', 'A4-paperi, mp3-soitin ja covid-19 x_y.', 'Hän sanoi: "tule" – ja lähti.']) {
      assert.deepEqual(wordTokens(sample, 'fi').map((t) => [t.raw, t.start, t.end]), wordTokens(sample).map((t) => [t.raw, t.start, t.end]), sample);
    }
    assert.deepEqual(wordTokens('Liite A:n ja kohta B:ssä.', 'fi').map((t) => t.raw), ['Liite', 'A:n', 'ja', 'kohta', 'B:ssä']);
    assert.deepEqual(wordTokens('Tulos oli 3:1 ja suhde 1:n.', 'fi').map((t) => t.raw), ['Tulos', 'oli', 'ja', 'suhde', '1:n']);
  });

  it('does not report zero-word sentences of the stray-abbreviation kind for fi', () => {
    const { sentences } = analyzeProse('Esim. . Siitä tuli pieni osa.', 'fi');
    assert.ok(sentences.every((s) => s.words.length > 0));
  });
});

// --- Wiio (Finnish readability index) ---------------------------------------
import { computeReadability, wiioBand } from '../src/readability.js';
import type { Sentence, WordToken } from '../src/prose.js';

function sentence(words: string[]): Sentence {
  let pos = 0;
  const tokens: WordToken[] = words.map((w) => {
    const t = { raw: w, clean: w.toLowerCase(), start: pos, end: pos + w.length };
    pos += w.length + 1;
    return t;
  });
  return { text: words.join(' '), start: 0, end: pos, words: tokens };
}

const FILLER = ['talo', 'kala', 'kello', 'lapsi', 'ää', 'päivä', 'aika', 'keikka', 'koti', 'myynti', 'euro', 'työ', 'yö', 'maa', 'kaupunki'];
const BASE_FIXTURE = [
  ['aamiainen', 'kirjastossa', 'mahdollisuus', 'tietokone', ...FILLER],
  ['aamiainen', 'kirjastossa', 'mahdollisuus', 'tietokone', ...FILLER],
  ['aamiainen', 'kirjastossa', 'mahdollisuus', 'tietokone', ...FILLER],
];

// 57 words (3 sentences of 19): surface long words aamiainen, kirjastossa,
// mahdollisuus, tietokone (4 per sentence = 12). The base-form function maps
// kirjastossa -> kirjasto (4 -> 3 syllables), leaving 3 per sentence = 9.
function fixture(): Sentence[] {
  return BASE_FIXTURE.map((words) => sentence(words));
}

describe('Finnish Wiio', () => {
  it('hand-computed Wiio with a base-form function', () => {
    const stats = computeReadability(fixture(), [60], {}, 'fi', (w) => (w === 'kirjastossa' ? 'kirjasto' : undefined));
    // 9 long base forms of 57 words: PS = 100 * 9 / 57 = 15.79%, Wiio = 2.7 + 0.3 * 15.79 = 7.44 -> 7.4.
    assert.equal(stats.wiio, 7.4);
    // Surface long words, identity lookup, 12 of 57: PS = 21.05%, Wiio = 9.02 -> 9.0.
    const statsIdentity = computeReadability(fixture(), [60], {}, 'fi', () => undefined);
    assert.equal(statsIdentity.wiio, 9.0);
  });

  it('is null without the base-form function', () => {
    assert.equal(computeReadability(fixture(), [60], {}, 'fi').wiio, null);
  });

  it('is null under 50 words', () => {
    const short = BASE_FIXTURE.slice(0, 2).map((w) => sentence(w.slice(0, 14))); // 2 sentences x 14 = 28 words
    assert.equal(computeReadability(short, [28], {}, 'fi', () => 'mahdollisuus').wiio, null);
  });

  it('keeps Flesch fields null for fi', () => {
    const stats = computeReadability(fixture(), [60], {}, 'fi', (w) => (w === 'kirjastossa' ? 'kirjasto' : undefined));
    assert.equal(stats.fleschReadingEase, null);
    assert.equal(stats.fleschKincaidGrade, null);
    assert.equal(stats.wiio, 7.4);
    // ARI (language-neutral) is still computed.
    assert.equal(typeof stats.ari, 'number');
  });

  it('always counts longWordShare from the surface forms', () => {
    const stats = computeReadability(fixture(), [60], {}, 'fi', (w) => (w === 'kirjastossa' ? 'kirjasto' : undefined));
    assert.equal(stats.longWordShare, 0.211);
  });
});

describe('wiioBand', () => {
  it('moves every edge with the maximum', () => {
    for (const max of [10, 12]) {
      assert.equal(wiioBand(max - 3.1, max), 'easier than B1');
      assert.equal(wiioBand(max - 3, max), 'B1');
      assert.equal(wiioBand(max, max), 'B1');
      assert.equal(wiioBand(max + 0.1, max), 'harder than B1');
      assert.equal(wiioBand(max + 3, max), 'harder than B1');
      assert.equal(wiioBand(max + 3.1, max), 'much harder than B1');
    }
    assert.equal(wiioBand(8), 'B1');
  });
});
