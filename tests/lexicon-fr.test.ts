import { describe, it, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFrenchWordDetails,
  formatWiktionaryFr,
  frenchLexiconAvailable,
  lookupFrenchWord,
  lookupWiktionaryFr,
  setFrenchLexiconPathForTests,
} from '../src/lexicon-fr';

test('bundled lexicon loads and reports load time and RSS', () => {
  setFrenchLexiconPathForTests(null);
  const rss0 = process.memoryUsage().rss;
  const t0 = process.hrtime.bigint();
  assert.equal(frenchLexiconAvailable(), true);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const mb = (process.memoryUsage().rss - rss0) / 1048576;
  console.log(`# lexicon load ${ms.toFixed(0)} ms, RSS +${mb.toFixed(1)} MB`);
});

test('h aspiré gold list', () => {
  const aspire = 'hache haricot héros hibou honte hasard hauteur huit hollandais hiérarchie'.split(' ');
  const muet = 'homme hôtel héroïne heure histoire habitant huissier huître hiver humain'.split(' ');
  for (const w of aspire) assert.ok(lookupFrenchWord(w).some((e) => e.hAspire), `${w} should be aspiré`);
  for (const w of muet) {
    const es = lookupFrenchWord(w);
    assert.ok(es.length > 0 && es.every((e) => !e.hAspire), `${w} should be muet`);
  }
});

test('inflected forms resolve to lemma and features', () => {
  const chevaux = lookupFrenchWord('chevaux').find((e) => e.lemma === 'cheval');
  assert.equal(chevaux?.number, 'Plur');
  assert.equal(chevaux?.ipa, 'ʃəvo');
  assert.equal(chevaux?.liaisonConsonant, 'z');
  const fin = lookupFrenchWord('finissons').find((e) => e.lemma === 'finir');
  assert.equal(fin?.group, '2');
  assert.ok(fin?.feats.some((f) => f.includes('Person=1') && f.includes('Number=Plur')));
  const est = lookupFrenchWord('est');
  assert.ok(est.length >= 3 && est.some((e) => e.lemma === 'être'));
  assert.ok(lookupFrenchWord('yeux').some((e) => e.lemma === 'œil'));
});

test('héros: syllables, latent consonant, h marker removed from IPA', () => {
  const e = lookupFrenchWord('héros')[0];
  assert.equal(e.hAspire, true);
  assert.equal(e.ipa, 'eʁo');
  assert.deepEqual(e.syllables, ['e', 'ʁo']);
});

test('normalization and unknown words', () => {
  assert.ok(lookupFrenchWord('  AUJOURD’HUI ').length > 0);
  assert.deepEqual(lookupFrenchWord('aujourd’hui'), lookupFrenchWord("aujourd'hui"));
  assert.deepEqual(lookupFrenchWord(''), []);
  assert.deepEqual(lookupFrenchWord('xqzvvw'), []);
});

test('formatting', () => {
  const out = formatFrenchWordDetails('haricot', lookupFrenchWord('haricot'));
  assert.match(out, /Pronunciation \(IPA\): \/aʁiko\//);
  assert.match(out, /Syllables: a·ʁi·ko \(3\)/);
  assert.match(out, /h aspiré: yes/);
  assert.match(out, /Source: LeXiK 1\.0 \(Carrière 2026, Lectura\), CC BY-SA 4\.0\.$/);
  assert.match(formatFrenchWordDetails('finissons', lookupFrenchWord('finissons')), /Verb group: 2/);
  assert.equal(
    formatFrenchWordDetails('xqzvvw', []),
    'No entry for "xqzvvw" in the bundled French lexicon (LeXiK 1.0).',
  );
});

test('missing asset degrades without throwing', () => {
  setFrenchLexiconPathForTests('/nonexistent/fr-lexik.tsv.gz');
  assert.equal(frenchLexiconAvailable(), false);
  assert.deepEqual(lookupFrenchWord('homme'), []);
  setFrenchLexiconPathForTests(null);
  assert.equal(frenchLexiconAvailable(), true);
});

// Excerpts of real fr.wiktionary.org action=parse responses (verbatim lines, trimmed).
const HOMME =
  "{{voir|Homme}}\n\n== {{langue|fr}} ==\n=== {{S|étymologie}} ===\n: Du latin (avec la perte de la syllabe {{pron|-in-|fr}}), accusatif.\n\n" +
  "=== {{S|nom|fr}} ===\n{{fr-rég|ɔm}}\n'''homme''' {{h muet}} {{pron|ɔm|fr}} {{m}} {{équiv-pour|une femme|femme|lang=fr}}\n# Être humain adulte.\n" +
  '* {{T|it|trier}} : {{trad+|it|uomo|m}} \'\'sin\'\', {{trad+|it|uomini}} {{m}} {{p}}\n=== {{S|prononciation}} ===\n* Français méridional : {{pron|ˈɔ.mə|fr}}\n' +
  '\n== {{langue|en}} ==\n=== {{S|nom|en}} ===\n\'\'\'homme\'\'\' {{pron|hɒm|en}} {{f}}\n';
const HARICOT =
  "== {{langue|fr}} ==\n=== {{S|étymologie}} ===\n: ''Hericot de mouton''.\n=== {{S|nom|fr}} ===\n{{fr-rég|préfpron={{h aspiré}}|a.ʁi.ko}}\n" +
  "'''haricot''' {{h aspiré}}{{pron|a.ʁi.ko|fr}} {{m}}\n# Plante.\n=== {{S|prononciation}} ===\n* « le haricot » {{pron|lə a.ʁi.ko|fr}}\n";
const reply = (wikitext: string) => async () =>
  new Response(JSON.stringify({ parse: { title: 'x', pageid: 1, wikitext } }), { status: 200 });

test('Wiktionnaire parser: homme (h muet, gender m, English section ignored)', async () => {
  const r = await lookupWiktionaryFr('homme', reply(HOMME) as unknown as typeof fetch);
  assert.deepEqual(r, {
    found: true,
    ipa: 'ɔm',
    hAspire: false,
    genders: ['m'],
    pos: ['nom'],
    url: 'https://fr.wiktionary.org/wiki/homme',
  });
});

test('Wiktionnaire parser: haricot (h aspiré) and format', async () => {
  const r = await lookupWiktionaryFr('haricot', reply(HARICOT) as unknown as typeof fetch);
  assert.equal(r.ipa, 'a.ʁi.ko');
  assert.equal(r.hAspire, true);
  const out = formatWiktionaryFr('haricot', r);
  assert.match(out, /h aspiré: yes/);
  assert.match(out, /Source: Wiktionnaire \(https:\/\/fr\.wiktionary\.org\/wiki\/haricot\), CC BY-SA 4\.0\.$/);
});

test('Wiktionnaire: missing page, HTTP error, network error, and timeout never throw', async () => {
  const missing = (async () =>
    new Response(JSON.stringify({ error: { code: 'missingtitle' } }), { status: 200 })) as unknown as typeof fetch;
  assert.deepEqual(await lookupWiktionaryFr('zzzz', missing), {
    found: false,
    url: 'https://fr.wiktionary.org/wiki/zzzz',
    error: 'missingtitle',
  });
  const http = (async () => new Response('', { status: 503 })) as unknown as typeof fetch;
  assert.equal((await lookupWiktionaryFr('homme', http)).error, 'HTTP 503');
  const boom = (async () => {
    throw new Error('offline');
  }) as unknown as typeof fetch;
  assert.equal((await lookupWiktionaryFr('homme', boom)).error, 'offline');
  const hang = ((_u: string, init: RequestInit) =>
    new Promise((_res, rej) => init.signal?.addEventListener('abort', () => rej(init.signal?.reason)))) as unknown as typeof fetch;
  const alive = setTimeout(() => {}, 5000); // AbortSignal.timeout does not keep the process running
  const t = await lookupWiktionaryFr('homme', hang, 30);
  clearTimeout(alive);
  assert.equal(t.found, false);
  assert.ok(t.error);
  assert.match(formatWiktionaryFr('homme', t), /^No French Wiktionnaire entry/);
});

describe('review round 4: lexicon details', () => {
  it('aggregates gender and number over all analyses', () => {
    assert.match(formatFrenchWordDetails('héros', lookupFrenchWord('héros')), /Gender\/number: masculine, singular\/plural|Gender\/number: masculine, plural\/singular/);
  });
  it('normalizes NFD input and the modifier apostrophe', () => {
    assert.ok(lookupFrenchWord('e\u0301te\u0301').length > 0);
    assert.ok(lookupFrenchWord('aujourdʼhui').length > 0);
  });
  it('asks Wiktionnaire with redirects and keeps the curly apostrophe', async () => {
    let asked = '';
    const fake = (async (u: string) => { asked = u; return new Response(JSON.stringify({ error: { code: 'missingtitle' } })); }) as unknown as typeof fetch;
    await lookupWiktionaryFr('c’est-à-dire', fake);
    assert.match(asked, /redirects=1/);
    assert.match(asked, /c%E2%80%99est/);
  });
});
