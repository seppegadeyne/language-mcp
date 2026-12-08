// Finnish B1 additions from a native review of website copy (2026-12-07): sopimusaika, juomaraha,
// arvonlisävero (data rules), passive -ttaessa, `per`, and stacked possessive suffixes.
// Voikko is the fake CLI replaying tests/fixtures/voikko/recorded.json.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { analyzeProse } from '../src/prose.js';
import { voikkoWords, resetVoikkoStatusForTests, type VoikkoWord } from '../src/voikko.js';
import { findB1RuleHitsFi } from '../src/b1rules-fi.js';
import { findPassiveTemporalFi, findPerFi, analyzePossessiveStackFi } from '../src/b1wording-fi.js';

const FAKE_DIR = path.join(__dirname, 'helpers', 'fake-voikko');
const KEYS = ['LANGUAGE_MCP_VOIKKO', 'LANGUAGE_MCP_VOIKKO_BIN_DIR', 'FAKE_VOIKKO_MODE'];
const saved: Record<string, string | undefined> = {};
before(() => { for (const k of KEYS) saved[k] = process.env[k]; });
after(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });
beforeEach(() => {
  process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR = FAKE_DIR;
  delete process.env.LANGUAGE_MCP_VOIKKO;
  delete process.env.FAKE_VOIKKO_MODE;
  resetVoikkoStatusForTests();
});

async function prep(text: string) {
  const { sentences } = analyzeProse(text, 'fi');
  const words = [...new Set(sentences.flatMap((s) => s.words.map((w) => w.clean)))];
  const analyses: Map<string, VoikkoWord> = await voikkoWords(words, { morphology: true });
  return { text, sentences, analyses };
}
const ruleIds = async (text: string) => { const p = await prep(text); return findB1RuleHitsFi(p.text, p.sentences, p.analyses).map((h) => h.ruleId); };
const temporal = async (text: string) => { const p = await prep(text); return findPassiveTemporalFi(p.sentences, p.analyses); };
const perHits = async (text: string) => findPerFi((await prep(text)).sentences);

test('officialese rules: the reviewed phrase hits, the plain alternative does not', async () => {
  const cases: Array<[string, string, string]> = [
    ['fi-jargon-sopimusaika', 'Ei kuukausimaksua eikä sopimusaikaa.', 'Ei kuukausimaksua eikä sitoutumista.'],
    ['fi-jargon-juomaraha', 'Summa sisältää toimitusmaksun ja juomarahan.', 'Summa sisältää toimitusmaksun ja tipin.'],
    ['fi-wordy-arvonlisavero', 'Hinnat ilman arvonlisäveroa.', 'Hinnat alv 0 %.'],
  ];
  for (const [id, flagged, plain] of cases) {
    assert.ok((await ruleIds(flagged)).includes(id), `${id} on "${flagged}"`);
    assert.ok(!(await ruleIds(plain)).includes(id), `${id} on "${plain}"`);
  }
});

test('officialese rules: ordinary prose with similar words is not flagged', async () => {
  assert.ok(!(await ruleIds('Sopimus on voimassa vuoden ajan.')).includes('fi-jargon-sopimusaika'));
  assert.ok(!(await ruleIds('Hän joi kupin kahvia ja maksoi hinnan.')).includes('fi-jargon-juomaraha'));
  assert.ok(!(await ruleIds('Maksoin verot ajoissa.')).includes('fi-wordy-arvonlisavero'));
});

test('passive temporal: reviewed noudettaessa and other -ttaessa passives are flagged with exact offsets', async () => {
  const text = 'Asiakkaat maksavat käteisellä noudettaessa tai ovella.';
  const hs = await temporal(text);
  assert.equal(hs.length, 1);
  assert.equal(hs[0].ruleId, 'fi-wordy-passive-temporal');
  assert.equal(text.slice(hs[0].index, hs[0].end), 'noudettaessa');
  assert.equal((await temporal('Skannattaessa koodi avautuu. Tätä käytettäessä ole varovainen.')).length, 2);
});

test('passive temporal: accepted alternatives and active or fixed forms are not flagged', async () => {
  for (const ok of [
    'Asiakkaat maksavat käteisellä noudon yhteydessä tai ovella.',
    'Asiakkaat maksavat käteisellä, kun he noutavat tilauksen.',
    'Ota mukaan henkilöllisyystodistus tarvittaessa.',
    'Hän lukee lehteä ottaessaan kahvia.',
    'Matkustaessa kannattaa pakata kevyesti.',
  ]) assert.deepEqual(await temporal(ok), [], ok);
});

test('per: reviewed amount + per is flagged, case forms and units are not', async () => {
  const text = 'Verkkomaksu maksaa 2 % per tilaus.';
  const hs = await perHits(text);
  assert.equal(hs.length, 1);
  assert.equal(hs[0].ruleId, 'fi-wordy-per');
  assert.equal(text.slice(hs[0].index, hs[0].end), 'per tilaus');
  assert.equal((await perHits('Menu maksaa 59 € per henkilö.')).length, 1);
  for (const ok of [
    'Verkkomaksu maksaa 2 % tilauksesta.',
    'Menu maksaa 59 € hengeltä.',
    'Tilausta kohden veloitamme 2 %.',
    'Pitoisuus on 7 mmol/l (millimoolia per litra).',
    'Tämä on per se hyvä idea.',
    'Per Gessle esiintyy kesällä.',
  ]) assert.deepEqual(await perHits(ok), [], ok);
});

test('possessive stacking: reviewed stack is reported, with the default and a custom threshold', async () => {
  const stacked = 'Asiakkaasi näkevät tilaussivustollasi sinun nimesi, sinun kuvasi ja ravintolasi.';
  const p = await prep(stacked);
  const r = analyzePossessiveStackFi(p.sentences, p.analyses);
  assert.equal(r.min, 3);
  assert.equal(r.stacks.length, 1);
  assert.ok(r.stacks[0].count >= 3);
  assert.equal(r.stacks[0].index, 0);
  assert.equal(analyzePossessiveStackFi(p.sentences, p.analyses, 6).stacks.length, 0);
  assert.equal(r.redundant.length, 2);
  assert.deepEqual(r.redundant.map((h) => stacked.slice(h.index, h.end)), ['sinun nimesi', 'sinun kuvasi']);
});

test('possessive stacking: the accepted alternative and ordinary prose are not reported', async () => {
  for (const ok of [
    'Asiakas näkee tilaussivustolla nimen, kuvan ja ravintolan.',
    'Kerro nimesi ja osoitteesi.',
    'Hän nimesi kissansa Mirriksi.',
    'Tilaus tulee suoraan ravintolaan.',
  ]) {
    const p = await prep(ok);
    const r = analyzePossessiveStackFi(p.sentences, p.analyses);
    assert.equal(r.stacks.length, 0, ok);
    assert.equal(r.redundant.length, 0, ok);
  }
});
