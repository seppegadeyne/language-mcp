// Finnish plain-language rule matcher (src/b1rules-fi.ts) over the recorded Voikko output.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { analyzeProse } from '../src/prose.js';
import { voikkoWords, resetVoikkoStatusForTests } from '../src/voikko.js';
import { findB1RuleHitsFi, type B1HitFi } from '../src/b1rules-fi.js';
import { B1_RULES_FI, type B1RuleFi } from '../src/b1rules-fi-data.js';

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

async function hits(text: string, rules?: B1RuleFi[]): Promise<B1HitFi[]> {
  const { sentences } = analyzeProse(text, 'fi');
  const words = [...new Set(sentences.flatMap((s) => s.words.map((w) => w.clean)))];
  const analyses = await voikkoWords(words, { morphology: true });
  return findB1RuleHitsFi(text, sentences, analyses, rules);
}
const ids = (hs: B1HitFi[]) => hs.map((h) => h.ruleId);
const rule = (id: string) => B1_RULES_FI.filter((r) => r.id === id);

test('data integrity: unique IDs, source URLs, parsable patterns', () => {
  assert.equal(new Set(B1_RULES_FI.map((r) => r.id)).size, B1_RULES_FI.length);
  for (const r of B1_RULES_FI) {
    assert.match(r.id, /^fi-[a-z-]+$/, r.id);
    if (r.basis === 'source') assert.match(r.source ?? '', /^https:\/\//, r.id);
    const tokens = r.pattern.split(/\s+/);
    assert.ok(tokens.every((t) => /^(=[^\s=@!]+|[^\s=@!]+!?(@(any|[a-z]+(\|[a-z]+)*))?)$/.test(t)), `${r.id}: ${r.pattern}`);
    if (r.loose) assert.ok(tokens.length >= 2, r.id);
  }
});

test('every rule: example hits, counter-example does not', async () => {
  const failures: string[] = [];
  for (const r of B1_RULES_FI) {
    if (!ids(await hits(r.example)).includes(r.id)) failures.push(`${r.id}: example has no hit`);
    if (r.counterExample && ids(await hits(r.counterExample)).includes(r.id)) failures.push(`${r.id}: counter-example hits`);
  }
  assert.deepEqual(failures, []);
});

test('exact offsets with ä/ö and an emoji before the hit', async () => {
  const at = (text: string, ruleId: string) => {
    return hits(text).then((hs) => {
      const h = hs.find((x) => x.ruleId === ruleId);
      assert.ok(h, `${ruleId} in "${text}"`);
      return h;
    });
  };
  const pre = 'Hei äiti, tämä on työ 😀. ';
  const check = (h: B1HitFi, text: string, snippet: string) => {
    const i = text.indexOf(snippet);
    assert.equal(h.index, i);
    assert.equal(h.end, i + snippet.length);
    assert.equal(h.matched, snippet);
  };
  let t = `${pre}Mikäli et pääse paikalle, peru aika.`; // lemma
  check(await at(t, 'fi-jargon-mikali'), t, 'Mikäli');
  t = `${pre}Hakijan on liitettävä todistus.`; // lemma in genitive
  check(await at(t, 'fi-reader-reference-hakija'), t, 'Hakijan');
  t = `${pre}Hakijan tulee omata hyvä kielitaito.`; // `!`
  check(await at(t, 'fi-jargon-omata'), t, 'omata');
  t = `${pre}Myymälä on suljettu remontista johtuen.`; // `=`
  check(await at(t, 'fi-jargon-johtuen'), t, 'johtuen');
  t = `${pre}Lähetä hakemus ao. viranomaiselle.`; // `=` with a dot
  check(await at(t, 'fi-jargon-ao'), t, 'ao');
  t = `${pre}Teemme päätöksen pian.`; // loose, in order
  check(await at(t, 'fi-hidden-verb-tehda-paatos'), t, 'Teemme päätöksen');
  t = `${pre}Päätöksen teemme pian.`; // loose, reversed
  check(await at(t, 'fi-hidden-verb-tehda-paatos'), t, 'Päätöksen teemme');
  t = `${pre}Maksu suoritetaan laskulla.`; // participle-based verb form, loose
  check(await at(t, 'fi-hidden-verb-suorittaa-maksu'), t, 'Maksu suoritetaan');
  t = `${pre}Hyväksytty suoritettu tarkastus on voimassa.`; // participle `suoritettu` -> suorittaa
  check(await at(t, 'fi-hidden-verb-suorittaa-tarkastus'), t, 'suoritettu tarkastus');
});

test('loose rules: object-case default and distance limit', async () => {
  assert.deepEqual(ids(await hits('Teemme päätöksen pian.')), ['fi-hidden-verb-tehda-paatos']);
  assert.deepEqual(ids(await hits('Teemme päätöksen hakemuksestasi.')).filter((i) => i === 'fi-hidden-verb-tehda-hakemus'), []);
  assert.deepEqual(ids(await hits('Teemme kaupungissa kahden viikon kuluessa päätöksen.')), []); // too far apart
});

test('reader-reference needs nimento or omanto', async () => {
  assert.deepEqual(ids(await hits('Asiakas voi perua tilauksen.')), ['fi-reader-reference-asiakas']);
  assert.deepEqual(ids(await hits('Kerro asiakkaalle hinta.')).filter((i) => i.includes('reader')), []);
});

test('case suffix and @any in a custom rule', async () => {
  const mk = (pattern: string): B1RuleFi[] => [{ id: 'fi-jargon-x', category: 'jargon', pattern, plain: 'x', basis: 'editorial', example: '' }];
  assert.equal((await hits('Hakemus on kesken.', mk('hakemus@nimento'))).length, 1);
  assert.equal((await hits('Hakemus on kesken.', mk('hakemus@omanto|osanto'))).length, 0);
  assert.equal((await hits('Hakemus on kesken.', mk('hakemus@any'))).length, 1);
});

test('overlap: more tokens win, then the earlier rule', async () => {
  const mk = (id: string, pattern: string): B1RuleFi => ({ id, category: 'jargon', pattern, plain: 'x', basis: 'editorial', example: '' });
  const rs = [mk('fi-jargon-short', '=siinä =tapauksessa'), mk('fi-jargon-long', '=siinä =tapauksessa =että'), mk('fi-jargon-same', '=tapauksessa =että')];
  const hs = await hits('Maksa siinä tapauksessa, että tulet.', rs);
  assert.deepEqual(ids(hs), ['fi-jargon-long']);
  const hs2 = await hits('Maksa siinä tapauksessa.', rs);
  assert.deepEqual(ids(hs2), ['fi-jargon-short']);
});

test('a hit never spans two sentences', async () => {
  assert.deepEqual(ids(await hits('Tämä tapahtuu itse. Asiassa se on selvä.')), []);
  assert.deepEqual(ids(await hits('Tee ilmoitus. Teemme päätöksen.')), ['fi-hidden-verb-tehda-ilmoitus', 'fi-hidden-verb-tehda-paatos']);
});

test('an unknown word matches only = tokens', async () => {
  const hs = await hits('Qxzv mikäli kyseinen.');
  assert.deepEqual(ids(hs), ['fi-jargon-mikali', 'fi-jargon-kyseinen']);
  const { sentences } = analyzeProse('Ilmoitamme täten asiasta.', 'fi');
  assert.deepEqual(findB1RuleHitsFi('Ilmoitamme täten asiasta.', sentences, new Map()).map((h) => h.ruleId), []);
});

test('speed: 20,000 words in under 2 seconds', async () => {
  const text = 'Mikäli et pääse paikalle, peru aikasi ajoissa. Teemme päätöksen pian. Itse asiassa se on selvä. '.repeat(1400);
  const { sentences } = analyzeProse(text, 'fi');
  const analyses = await voikkoWords([...new Set(sentences.flatMap((s) => s.words.map((w) => w.clean)))], { morphology: true });
  const n = sentences.reduce((a, s) => a + s.words.length, 0);
  assert.ok(n >= 20000, `${n} words`);
  const t0 = Date.now();
  const hs = findB1RuleHitsFi(text, sentences, analyses);
  const ms = Date.now() - t0;
  assert.equal(hs.length, 4200);
  assert.ok(ms < 2000, `${ms} ms`);
});

const looseIds = new Set(B1_RULES_FI.filter((r) => r.loose).map((r) => r.id));
const looseHits = async (text: string) => ids(await hits(text)).filter((i) => looseIds.has(i));

async function timed(text: string): Promise<number> {
  const { sentences } = analyzeProse(text, 'fi');
  const analyses = await voikkoWords([...new Set(sentences.flatMap((s) => s.words.map((w) => w.clean)))], { morphology: true });
  const t0 = Date.now();
  findB1RuleHitsFi(text, sentences, analyses);
  return Date.now() - t0;
}

test('speed: one very long sentence stays linear', async () => {
  const a = await timed('hän on velvollinen, '.repeat(6000));
  assert.ok(a < 2000, `${a} ms`);
  const b = await timed('teemme päätöksen ja '.repeat(4000));
  assert.ok(b < 2000, `${b} ms`);
});

test('loose match does not cross a clause border', async () => {
  for (const t of ['Voit tehdä, jos saat kielteisen päätöksen.', 'Päätös – teemme.', 'Hän suoritti tutkinnon ja maksoi maksun.', 'Sain vastauksen ja annoin palautetta.', 'Ilmoittautuminen päättyy, kun tapahtuu jotain.']) {
    assert.deepEqual(await looseHits(t), [], t);
  }
  assert.deepEqual(ids(await hits('Teemme tänään päätöksen.')), ['fi-hidden-verb-tehda-paatos']);
  assert.deepEqual(ids(await hits('Päätöksen teemme huomenna.')), ['fi-hidden-verb-tehda-paatos']);
});

test('the noun tehtävä is not the verb tehdä; past passive still is its verb', async () => {
  assert.deepEqual(await looseHits('Haluan päätöksen myös, jos haet tehtävään.'), []);
  assert.deepEqual(await looseHits('Muutokset työajoissa tai tehtävissä päätöksen.'), []);
  // No comma or conjunction here, so only the noun reading keeps this from matching `tehdä päätös`.
  assert.deepEqual(await looseHits('Haet tehtävään päätöksen jälkeen.'), []);
  // A present passive without a noun reading is still its verb.
  assert.ok(ids(await hits('Viranomaisen on ryhdyttävä toimenpiteisiin.')).includes('fi-wordy-ryhtya-toimenpiteisiin'));
  assert.ok(ids(await hits('Suoritettu maksu on voimassa.')).includes('fi-hidden-verb-suorittaa-maksu'));
  assert.ok(ids(await hits('Suoritetun maksun summa.')).includes('fi-hidden-verb-suorittaa-maksu'));
});

test('a loose hit does not hide a one-word hit between its words', async () => {
  assert.deepEqual(ids(await hits('Teemme ainoastaan päätöksen.')), ['fi-hidden-verb-tehda-paatos', 'fi-jargon-ainoastaan']);
  assert.deepEqual(ids(await hits('Teemme mikäli mahdollista päätöksen.')), ['fi-hidden-verb-tehda-paatos', 'fi-jargon-mikali']);
});
