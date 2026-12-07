// Unit tests for the Finnish prose layer: the "with period" abbreviations,
// the n/s/v-before-a-digit rule, Finnish ordinals and dates, and the zero-word
// sentence drop (French-style). Kielitoimisto source: lane2-orthography-rules.md
// section (g).
// The corpus check (median words per sentence per genre) is reported in the
// build report, not asserted here.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeProse } from '../src/prose.js';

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

  it('does not report zero-word sentences of the stray-abbreviation kind for fi', () => {
    const { sentences } = analyzeProse('Esim. . Siitä tuli pieni osa.', 'fi');
    assert.ok(sentences.every((s) => s.words.length > 0));
  });
});
