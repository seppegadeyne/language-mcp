// A name left uninflected before a noun (src/name-compound-fi.ts). Voikko answers
// come from the recorded fixtures through the fake CLI; re-record with `npm run test:record`.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { findNameCompounds, isCamelName, looksInflected, nameCandidates } from '../src/name-compound-fi.js';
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
  const cands = nameCandidates(text, protectedTerms);
  const words = [...new Set(cands.flatMap((c) => [c.protectedTerm ? (c.inflectedTerm ? [c.inflectedTerm] : []) : [c.name], [c.noun], c.next ? [c.next] : []].flat()))];
  const analyses = words.length ? await voikkoWords(words, { morphology: true }) : new Map();
  return findNameCompounds(text, analyses, { protectedTerms });
}

// From a native Finnish review of machine-translated website copy (2026-12-14):
// the reviewer could not understand a title built on "GloriaFood tietojen vienti".
const FLAGGED: Array<[string, string[], string, string]> = [
  ['GloriaFood tietojen vienti kannattaa tehdä nyt.', [], 'GloriaFood tietojen', 'GloriaFood-tietojen'],
  ['GloriaFood tietojen vienti kannattaa tehdä nyt.', ['GloriaFood'], 'GloriaFood tietojen', 'GloriaFood-tietojen'],
  ['Tee se nyt: GloriaFood tietojen vienti.', [], 'GloriaFood tietojen', 'GloriaFood-tietojen'],
  ['Lataa GloriaFood asiakaslista ennen vaihtoa.', [], 'GloriaFood asiakaslista', 'GloriaFood-asiakaslista'],
  ['Ota Fetch Menu avain talteen.', ['Fetch Menu'], 'Fetch Menu avain', 'Fetch Menu -avain'],
  ['Lataa Stripe asiakaslista ennen vaihtoa.', ['Stripe'], 'Stripe asiakaslista', 'Stripe-asiakaslista'],
  // Base forms that end like a case form: Voikko knows Amazon, and -ia is no reason to skip.
  ['Lataa Amazon asiakaslista ennen vaihtoa.', ['Amazon'], 'Amazon asiakaslista', 'Amazon-asiakaslista'],
  ['Lataa Telia asiakaslista ennen vaihtoa.', ['Telia'], 'Telia asiakaslista', 'Telia-asiakaslista'],
  ['Uusi Zorvano tilaussivu on valmis.', ['Zorvano'], 'Zorvano tilaussivu', 'Zorvano-tilaussivu'],
];

test('fi-name-compound-hyphen: flagged sentences give one finding at the right offset', async () => {
  for (const [text, terms, matched, suggestion] of FLAGGED) {
    const hits = await run(text, terms);
    assert.equal(hits.length, 1, `${text}: ${JSON.stringify(hits.map((h) => h.matched))}`);
    const index = text.indexOf(matched);
    assert.deepEqual([hits[0].ruleId, hits[0].matched, hits[0].index, hits[0].end, hits[0].confidence, hits[0].suggestion],
      ['fi-name-compound-hyphen', matched, index, index + matched.length, 'medium', suggestion], text);
  }
});

test('fi-name-compound-hyphen: the corrected forms give no finding', async () => {
  for (const [text, terms] of [
    ['GloriaFood-tietojen vienti kannattaa tehdä nyt.', ['GloriaFood']],
    ['Lataa GloriaFoodin asiakaslista ennen vaihtoa.', ['GloriaFood']],
    ['Lataa GloriaFood-asiakaslista ennen vaihtoa.', []],
    ['Ota Fetch Menu -avain talteen.', ['Fetch Menu']],
    ['Näin tallennat tietosi GloriaFoodista.', ['GloriaFood']],
    // Callers list inflected forms as protected terms: a genitive before a noun is correct.
    ['Lataa Stripen asiakaslista ennen vaihtoa.', ['Stripen']],
    ['Lataa Stripen asiakaslista ennen vaihtoa.', ['Stripe', 'Stripen']],
    ['Lataa GloriaFoodin asiakaslista ennen vaihtoa.', ['GloriaFoodin']],
    ['Ota Fetch Menun avain talteen.', ['Fetch Menun']],
    ['Lataa Nissan asiakaslista ennen vaihtoa.', ['Nissan']], // known limit: a base form that Voikko does not know and that looks inflected
    ['Lataa GloriaFoodin asiakaslista ennen vaihtoa.', []], // inflected camel-case name without protected terms
    ['ScaleOpsin hinta on 39 euroa.', []],
    // Corpus false positives: inflected camel-case service names (official texts).
    ['Tiedot näkyvät OmaVerossa veroilmoituksen vaiheessa.', []],
    ['Hae korotusta OmaKelassa lapsilisän hakemuksella.', []],
  ] as Array<[string, string[]]>) assert.deepEqual((await run(text, terms)).map((h) => h.matched), [], text);
});

test('fi-name-compound-hyphen: a name before a verb, adverb, or other case stays silent', async () => {
  for (const [text, terms] of [
    ['GloriaFood loppuu 30. huhtikuuta 2027.', []],
    ['Ota Zorvano käyttöön.', ['Zorvano']],
    ['Kokeile Zorvano ilmaiseksi.', ['Zorvano']],
    ['Kun GloriaFood lopettaa, tiedot katoavat.', []],
    ['Sitten GloriaFood, asiakaslista ja tilaukset.', []],
    ['GloriaFood tietojen mukaan palvelu loppuu.', []], // postposition after the genitive
    ['GloriaFood ravintoloille', []], // allative: not a compound head
    ['Katso Pizzeria Napoli ruokalista', []], // part of a longer name (mid-sentence)
    ['NATO jäsenyys', []], // all-caps acronym
    ['`GloriaFood` asiakaslista', []], // code
    ['"GloriaFood asiakaslista"', []], // quotation
    ['Foobarx asiakaslista', []], // unknown word without a name shape: a typo for the spelling lane
  ] as Array<[string, string[]]>) assert.deepEqual((await run(text, terms)).map((h) => h.matched), [], text);
});

test('fi-name-compound-hyphen: camel-case detection', () => {
  assert.equal(isCamelName('GloriaFood'), true);
  assert.equal(isCamelName('ScaleOps'), true);
  assert.equal(isCamelName('Gloriafood'), false);
  assert.equal(isCamelName('NATO'), false);
  assert.equal(isCamelName('Ravintola'), false);
  assert.equal(looksInflected('GloriaFoodin'), true);
  assert.equal(looksInflected('YouTuben'), true);
  assert.equal(looksInflected('OmaVerossa'), true);
  assert.equal(looksInflected('GloriaFood'), false);
  assert.equal(looksInflected('LinkedIn'), false);
  assert.equal(looksInflected('ScaleOps'), false);
});

test('fi-name-compound-hyphen: offsets stay correct after multibyte characters', async () => {
  const text = 'Ääkköset ✓ 😀 toimivat. Lataa GloriaFood asiakaslista nyt.';
  const hits = await run(text);
  assert.equal(hits.length, 1);
  assert.equal(text.slice(hits[0].index, hits[0].end), 'GloriaFood asiakaslista');
});
