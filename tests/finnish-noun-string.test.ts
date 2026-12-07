// Keyword noun strings (src/noun-string-fi.ts). Voikko answers come from the
// recorded fixtures through the fake CLI; re-record with `npm run test:record`.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { findNounStrings, genitiveCandidate, verifiedGenitive } from '../src/noun-string-fi.js';
import { resetVoikkoStatusForTests, voikkoWords } from '../src/voikko.js';

const FAKE_DIR = path.join(__dirname, 'helpers', 'fake-voikko');
const KEYS = ['LANGUAGE_MCP_VOIKKO', 'LANGUAGE_MCP_VOIKKO_BIN_DIR', 'LANGUAGE_MCP_VOIKKO_DICT_DIR'];
const saved: Record<string, string | undefined> = {};
before(() => { for (const k of KEYS) saved[k] = process.env[k]; });
after(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });
beforeEach(() => {
  process.env.LANGUAGE_MCP_VOIKKO_BIN_DIR = FAKE_DIR;
  delete process.env.LANGUAGE_MCP_VOIKKO;
  delete process.env.LANGUAGE_MCP_VOIKKO_DICT_DIR;
  resetVoikkoStatusForTests();
});

async function run(text: string, protectedTerms: string[] = []) {
  const words = [...new Set(text.match(/\p{L}+/gu) ?? [])];
  const analyses = await voikkoWords(words, { morphology: true });
  const candidates = new Map(words.flatMap((w) => { const c = genitiveCandidate(w); return c ? [[w, c] as const] : []; }));
  const checked = await voikkoWords([...candidates.values()], { morphology: true });
  const genitives = new Map<string, string>();
  for (const [w, c] of candidates) { const g = verifiedGenitive(w, checked.get(c)); if (g) genitives.set(w.toLowerCase(), g); }
  return findNounStrings(text, analyses, { protectedTerms, genitives });
}

const FLAGGED: Array<[string, string]> = [
  ['Sushiravintola tilausjärjestelmä', 'Sushiravintolan tilausjärjestelmä'],
  ['Kebab tilausjärjestelmä', '(no automatic suggestion)'],
  ['Pizzeria verkkotilaus', 'Pizzerian verkkotilaus'],
  ['Leipomo verkkotilaus', 'Leipomon verkkotilaus'],
  ['Lihakauppa verkkotilaus', '(no automatic suggestion)'],
  // The adjective is no noun: the finding covers the pair ravintola verkkotilaus.
  ['Intialainen ravintola verkkotilaus', 'ravintolan verkkotilaus'],
  ['Kiinalainen ravintola verkkotilaus', 'ravintolan verkkotilaus'],
  ['Noutotilaus ravintola', '(no automatic suggestion)'],
];

test('fi-noun-string: every flagged heading gives one finding at the right offset', async () => {
  for (const [text, suggestion] of FLAGGED) {
    const prefixed = `Tervetuloa. ${text}`;
    const hits = await run(prefixed);
    const adjective = /^(Intialainen|Kiinalainen) /.test(text);
    const matched = adjective ? text.replace(/^\S+ /, '') : text;
    const index = prefixed.indexOf(matched);
    assert.equal(hits.length, 1, `${text}: ${JSON.stringify(hits.map((h) => h.matched))}`);
    assert.deepEqual([hits[0].ruleId, hits[0].matched, hits[0].index, hits[0].end, hits[0].confidence], ['fi-noun-string', matched, index, index + matched.length, 'medium']);
    assert.equal(hits[0].suggestion, suggestion, text);
  }
});

test('fi-noun-string: the corrected forms give no finding', async () => {
  for (const text of ['Sushiravintolan tilausjärjestelmä', 'Kebabravintolan tilausjärjestelmä', 'Pizzerian verkkotilaus', 'Leipomon verkkotilaus', 'Lihakaupan verkkotilaus', 'Intialaisen ravintolan verkkotilaus', 'Kiinalaisen ravintolan verkkotilaus', 'Ravintolan noutotilaukset', 'Pizzeriaverkkotilaus']) {
    assert.deepEqual((await run(text)).map((h) => h.matched), [], text);
  }
});

test('fi-noun-string: negatives (partitive, title and name, coordination, comma, adjective, line break)', async () => {
  for (const text of ['Join kuppi kahvia.', 'Presidentti Niinistö puhui.', 'presidentti Niinistö puhui.', 'Pizza ja kebab.', 'Pizza, kebab.', 'Pizza tai kebab', 'Se on hyvä ravintola.', 'Pizzeria\nverkkotilaus', 'Pizzeria Napoli', 'Kirja kirja', 'Pizzeria - verkkotilaus']) {
    assert.deepEqual((await run(text)).map((h) => h.matched), [], text);
  }
});

test('fi-noun-string: corpus false positives stay silent (determiners, possessives, participles, titles)', async () => {
  for (const text of [
    'Koko ravintola on myös varattavissa.', // determiner
    'Moni asiakas vertailee vaihtoehtoja.', // quantifier
    'Sama laatu, mutta oma tunnelma.', // determiner
    'Suunnittele huolellisesti yrityksesi rahoitus ennen kuin aloitat.', // possessive suffix
    'Kaikki hierojamme ovat koulutettuja.', // possessive suffix
    'Kelan maksama vanhuuseläke ja takuueläke.', // agent participle
    'Esikuntapäällikkö eversti Buschenhagen vieraili Suomessa.', // title before a capitalized name
    'Kipu on usein monitekijäinen ilmiö.', // -nen word
    'Se oli pidempiaikainen ilmiö läpi aikojen.', // läpi
    'Tulot ovat yhteenlaskettu kesto.', // past participle
  ]) assert.deepEqual((await run(text)).map((h) => h.matched), [], text);
});

test('fi-noun-string: protected terms, unknown brands, code, quotes, and digits are skipped', async () => {
  assert.deepEqual((await run('Ruokago verkkotilaus', ['Ruokago'])).map((h) => h.matched), []);
  assert.deepEqual((await run('Pizzeria verkkotilaus', ['Pizzeria verkkotilaus'])).map((h) => h.matched), []);
  assert.deepEqual((await run('Ruokago verkkotilaus')).map((h) => h.matched), []); // unknown word: no analyses
  assert.deepEqual((await run('Foobarx verkkotilaus')).map((h) => h.matched), []);
  assert.deepEqual((await run('`pizzeria` verkkotilaus')).map((h) => h.matched), []);
  assert.deepEqual((await run('"Pizzeria verkkotilaus"')).map((h) => h.matched), []);
  assert.deepEqual((await run('Pizzeria 2 verkkotilaus')).map((h) => h.matched), []);
});

test('fi-noun-string: words with other readings never qualify', async () => {
  // tilanne = tila + possessive reading, tehtävä = participle of tehdä, ole = imperative.
  for (const text of ['Tilanne ravintola', 'Tehtävä ravintola', 'Pizzeria tehtävä']) {
    assert.deepEqual((await run(text)).map((h) => h.matched), [], text);
  }
});

test('fi-noun-string: a long text keeps correct offsets after multibyte characters', async () => {
  const text = 'Ääkköset ✓ 😀 toimivat. Leipomo verkkotilaus alkaa.';
  const hits = await run(text);
  assert.equal(hits.length, 1);
  assert.equal(text.slice(hits[0].index, hits[0].end), 'Leipomo verkkotilaus');
});
