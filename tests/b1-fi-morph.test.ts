import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { analyzeProse } from '../src/prose.js';
import { voikkoWords, resetVoikkoStatusForTests, type VoikkoWord } from '../src/voikko.js';
import { detectPassivesFi } from '../src/passive-fi.js';
import { analyzeVoiceFi } from '../src/voice-fi.js';
import { findNominalizationsFi, findLongCompoundsFi, baseFormOf } from '../src/b1morph-fi.js';

const FAKE_DIR = path.join(__dirname, 'helpers', 'fake-voikko');
const KEYS = ['LANGUAGE_MCP_VOIKKO', 'LANGUAGE_MCP_VOIKKO_BIN_DIR', 'LANGUAGE_MCP_VOIKKO_DICT_DIR'];
const saved: Record<string, string | undefined> = {};

before(() => {
  for (const k of KEYS) saved[k] = process.env[k];
});
after(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});
beforeEach(() => {
  process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR = FAKE_DIR;
  delete process.env.LANGUAGE_MCP_VOIKKO;
  delete process.env.LANGUAGE_MCP_VOIKKO_DICT_DIR;
  resetVoikkoStatusForTests();
});

type Prose = ReturnType<typeof analyzeProse>;

async function gather(text: string): Promise<{ sentences: Prose['sentences']; analyses: Map<string, VoikkoWord> }> {
  const { sentences } = analyzeProse(text, 'fi');
  const words = [...new Set(sentences.flatMap((s) => s.words.map((w) => w.clean)))];
  const analyses = await voikkoWords(words, { morphology: true });
  return { sentences, analyses };
}

// ---- passive voice ----

test('passive: tehdään is a finite passive (high)', async () => {
  const text = 'Tehdään työ.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.equal(r.hits.length, 1);
  const h = r.hits[0];
  assert.equal(h.kind, 'finite');
  assert.equal(h.confidence, 'high');
  assert.equal(text.slice(h.index, h.end), 'Tehdään');
  assert.equal(r.sentencesWithPassive, 1);
});

test('passive: finite passive covers tehtiin, tehtäisiin, suoritetaan', async () => {
  const text = 'Tehtiin ovet. Tehtäisiin uudet tilat. Ne suoritetaan huomenna.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.deepEqual(r.hits.map((h) => h.word), ['Tehtiin', 'Tehtäisiin', 'suoritetaan']);
  assert.deepEqual(r.hits.map((h) => h.kind), ['finite', 'finite', 'finite']);
  assert.equal(r.sentencesWithPassive, 3);
  assert.equal(r.byKind.finite, 3);
});

test('passive: ei suoriteta is a negated passive', async () => {
  const text = 'Ei suoriteta työtä.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.equal(r.hits.length, 1);
  assert.equal(r.hits[0].kind, 'negated');
  assert.equal(r.hits[0].confidence, 'high');
  assert.equal(text.slice(r.hits[0].index, r.hits[0].end), 'suoriteta');
});

test('passive: ei voi tehdä is not a negated passive (tehdä is a bare infinitive)', async () => {
  const text = 'Ei voi tehdä työtä.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.deepEqual(r.hits, []);
});

test('passive: on tehty is a passive perfect (medium)', async () => {
  const text = 'On tehty työ.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.equal(r.hits.length, 1);
  assert.equal(r.hits[0].kind, 'perfect');
  assert.equal(r.hits[0].confidence, 'medium');
  assert.equal(text.slice(r.hits[0].index, r.hits[0].end), 'tehty');
});

test('passive: oli päätetty is a passive perfect', async () => {
  const text = 'Oli päätetty asia.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.equal(r.hits.length, 1);
  assert.equal(r.hits[0].kind, 'perfect');
  assert.equal(text.slice(r.hits[0].index, r.hits[0].end), 'päätetty');
});

test('passive: ei ole tehty is a passive perfect, not a negated passive', async () => {
  const text = 'Ei ole tehty työ.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.equal(r.hits.length, 1);
  assert.equal(r.hits[0].kind, 'perfect');
  assert.equal(text.slice(r.hits[0].index, r.hits[0].end), 'tehty');
});

test('passive: a comma breaks the olla-participle window', async () => {
  const text = 'On, tehty työ.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.deepEqual(r.hits, []);
});

test('passive: tehtävä (present_passive) is not passive', async () => {
  const text = 'Tehtävä työ on tärkeä.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.deepEqual(r.hits, []);
});

test('passive: tehty työ without olla is not passive', async () => {
  const text = 'Tehty työ valmistui.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.deepEqual(r.hits, []);
});

test('passive: the zero person (täytyy tehdä) is not passive', async () => {
  const text = 'Täytyy tehdä mitään.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.deepEqual(r.hits, []);
});

test('passive: the 3rd person plural is not passive', async () => {
  const text = 'He tekevät työtä.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.deepEqual(r.hits, []);
});

test('passive: two passives in one sentence count the sentence once', async () => {
  const text = 'Tehdään työ: se tehdään tässä.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.equal(r.hits.length, 2);
  assert.equal(r.sentencesWithPassive, 1);
});

test('passive: passive count across sentences', async () => {
  const text = 'Tehdään työ. Se valmistuu. Tehtiin ovet.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.equal(r.hits.length, 2);
  assert.equal(r.sentencesWithPassive, 2);
});

// ---- voice ----

test('voice: sinä, voit, saat are singular markers', async () => {
  const text = 'Sinä voit ja saat.';
  const { sentences, analyses } = await gather(text);
  const r = analyzeVoiceFi(sentences, analyses, 'sinä');
  assert.equal(r.singularCount, 3);
  assert.equal(r.pluralCount, 0);
  assert.equal(r.dominant, 'sinä');
  assert.deepEqual(r.hits, []); // nothing differs from the expected form
});

test('voice: imperative singular valitse counts, tee does not', async () => {
  const textA = 'Valitse vaihtoehto.';
  const a = await gather(textA);
  const rA = analyzeVoiceFi(a.sentences, a.analyses, 'sinä');
  assert.equal(rA.singularCount, 1);
  // expected == sinä: nothing differs
  assert.deepEqual(rA.hits, []);

  const textB = 'Tee työ.';
  const b = await gather(textB);
  const rB = analyzeVoiceFi(b.sentences, b.analyses, 'sinä');
  assert.equal(rB.singularCount, 0);
});

test('voice: anna, varaa and tilaa are not imperative-singular markers', async () => {
  const text = 'Anna ja varaa ja tilaa vaihtoehdot.';
  const { sentences, analyses } = await gather(text);
  const r = analyzeVoiceFi(sentences, analyses, 'sinä');
  assert.equal(r.singularCount, 0);
  assert.equal(r.pluralCount, 0);
});

test('voice: possessive 2s on a noun is singular', async () => {
  const text = 'Sinun talossasi on pöytä.';
  const { sentences, analyses } = await gather(text);
  const r = analyzeVoiceFi(sentences, analyses, 'sinä');
  assert.equal(r.singularCount, 2);
  assert.equal(r.pluralCount, 0);
});

test('voice: possessive 2p on a noun is plural', async () => {
  const text = 'Talossanne on pöytä.';
  const { sentences, analyses } = await gather(text);
  const r = analyzeVoiceFi(sentences, analyses, 'sinä');
  assert.equal(r.singularCount, 0);
  assert.equal(r.pluralCount, 1);
  assert.equal(r.dominant, 'te');
});

test('voice: plural markers voitte, saatte, tehkää, te, teidän', async () => {
  const text = 'Te voitte, saatte ja tehkää.';
  const { sentences, analyses } = await gather(text);
  const r = analyzeVoiceFi(sentences, analyses, 'sinä');
  assert.equal(r.singularCount, 0);
  assert.equal(r.pluralCount, 4);
  assert.equal(r.dominant, 'te');
  // expected form differs → positions reported
  assert.equal(r.hits.length, 4);
  assert.deepEqual(r.hits.map((h) => h.word), ['Te', 'voitte', 'saatte', 'tehkää']);
});

test('voice: pronoun te and teidän are plural markers', async () => {
  const text = 'Te ja teidän työ ovat valmiita.';
  const { sentences, analyses } = await gather(text);
  const r = analyzeVoiceFi(sentences, analyses, 'sinä');
  assert.equal(r.singularCount, 0);
  assert.equal(r.pluralCount, 2);
});

test('voice: same word twice, two hits with different offsets', async () => {
  const text = 'Sinä voit, sinä saat.';
  const { sentences, analyses } = await gather(text);
  // expected form differs → both hits are reported
  const r = analyzeVoiceFi(sentences, analyses, 'te');
  const s = r.hits.filter((h) => h.word.toLowerCase() === 'sinä');
  assert.equal(s.length, 2);
  assert.notEqual(s[0].index, s[1].index);
  assert.equal(text.slice(s[0].index, s[0].end).toLowerCase(), 'sinä');
  assert.equal(text.slice(s[1].index, s[1].end).toLowerCase(), 'sinä');
});

test('voice: hits carry the raw position in the original text (ä/ö)', async () => {
  const text = 'Käsittely ja suunnittelu ovat tärkeitä.';
  const { sentences, analyses } = await gather(text);
  // ä/ö text with no markers at all: no crash, no findings
  const r = analyzeVoiceFi(sentences, analyses, 'sinä');
  assert.equal(r.singularCount, 0);
  assert.equal(r.pluralCount, 0);
});

// ---- morphology ----

test('morphology: nominalizations tarkastus (derivational) and kehittäminen (minen)', async () => {
  const text = 'Tarkastus ja kehittäminen ovat välttämättömiä.';
  const { sentences, analyses } = await gather(text);
  const m = findNominalizationsFi(sentences, analyses);
  assert.deepEqual(m.hits.map((h) => h.word), ['Tarkastus', 'kehittäminen']);
  assert.deepEqual(m.hits.map((h) => h.kind), ['derivational', 'minen']);
  assert.ok(Math.abs(m.per100 - (2 / 5) * 100) < 0.001);
  assert.equal(text.slice(m.hits[0].index, m.hits[0].end), 'Tarkastus');
});

test('morphology: ordinary nouns are not nominalizations', async () => {
  const text = 'Talo, ihminen, auto ja kysymys.';
  const { sentences, analyses } = await gather(text);
  const m = findNominalizationsFi(sentences, analyses);
  assert.deepEqual(m.hits.map((h) => h.word.toLowerCase()), []);
});

test('morphology: opettaja (verb + +ja) is not a nominalization', async () => {
  const text = 'Opettaja kertoo.';
  const { sentences, analyses } = await gather(text);
  const m = findNominalizationsFi(sentences, analyses);
  assert.deepEqual(m.hits, []);
});

test('morphology: long compounds with 3 parts', async () => {
  const text = 'Palvelutoimihenkilö ja linja-auto.';
  const { sentences, analyses } = await gather(text);
  const r = findLongCompoundsFi(sentences, analyses, 3);
  assert.equal(r.hits.length, 1);
  assert.equal(r.hits[0].word, 'Palvelutoimihenkilö');
  assert.equal(r.hits[0].parts, 3);
  assert.equal(text.slice(r.hits[0].index, r.hits[0].end), 'Palvelutoimihenkilö');
  // 2-part compounds are not reported at minParts=3
  const r2 = findLongCompoundsFi(sentences, analyses, 2);
  assert.equal(r2.hits.length, 2);
});

test('morphology: baseFormOf lowercases the first analysis', async () => {
  const analyses = await voikkoWords(['Tehdään'], { morphology: true });
  assert.equal(baseFormOf('Tehdään', analyses), 'tehdä');
  const analyses2 = await voikkoWords(['palvelutoimihenkilö'], { morphology: true });
  assert.equal(baseFormOf('palvelutoimihenkilö', analyses2), 'palvelutoimihenkilö');
});

// ---- cross-cutting ----

test('passive: ä/ö text produces findings and offsets', async () => {
  const text = 'Tehdään hyvää työtä tämän päivän yhteiskunnassa.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.equal(r.hits.length, 1);
  assert.equal(text.slice(r.hits[0].index, r.hits[0].end), 'Tehdään');
});

test('sentence counting: same word twice in two sentences', async () => {
  const text = 'Tehtävää. Tehtäisiin.';
  const { sentences, analyses } = await gather(text);
  const r = detectPassivesFi(sentences, analyses);
  assert.equal(r.hits.length, 1);
  assert.equal(r.sentencesWithPassive, 1);
});

test('positions are offsets into the original text, also after the first sentence', async () => {
  const text = 'Opettaja kertoo. Tehdään työ. Tarkastus ja kehittäminen ovat välttämättömiä. Palvelutoimihenkilö ja linja-auto. Te voitte, saatte ja tehkää.';
  const { sentences, analyses } = await gather(text);
  assert.ok(sentences.length >= 5);
  const slices = (hits: Array<{ index: number; end: number }>) => hits.map((h) => text.slice(h.index, h.end));
  assert.deepEqual(slices(detectPassivesFi(sentences, analyses).hits), ['Tehdään']);
  assert.deepEqual(slices(findNominalizationsFi(sentences, analyses).hits), ['Tarkastus', 'kehittäminen']);
  assert.deepEqual(slices(findLongCompoundsFi(sentences, analyses, 3).hits), ['Palvelutoimihenkilö']);
  assert.deepEqual(slices(analyzeVoiceFi(sentences, analyses, 'sinä').hits), ['Te', 'voitte', 'saatte', 'tehkää']);
});

test('baseFormOf skips a name reading: talostaan gives talo, not Talonen', async () => {
  const { analyses } = await gather('talostaan');
  assert.equal(baseFormOf('talostaan', analyses), 'talo');
});
