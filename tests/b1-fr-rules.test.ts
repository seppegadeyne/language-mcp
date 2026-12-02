// French B1 rule layers (src/b1rules-fr.ts), the French word-frequency
// table, and both French check tools end to end over MCP (source server,
// scrubbed environment).
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { findB1HitsFr, findNominalizationsFr, findReaderRefsFr } from '../src/b1rules-fr.js';
import { frequencyTableAvailable, getZipf, stripFrenchElision } from '../src/frequency.js';
import { suggestSynonyms, synonymTableAvailable } from '../src/synonyms.js';

const cats = (text: string) => findB1HitsFr(text).map((h) => `${h.category}:${h.matched}`);

describe('B1 rule precision (review round 4)', () => {
  const none4 = (t: string, re: RegExp) => assert.deepEqual(cats(t).filter((c) => re.test(c)), [], t);
  it('fixes noun and conjunction false positives', () => {
    none4('Le fort de Pointe-aux-Trembles.', /pointe/i);
    none4('Le requérant doit signer.', /^jargon:requérant/);
    none4('Les données des réponses sont publiées.', /données/);
    none4('La statue sur la place est belle.', /statue/);
    none4('Il est attendu que vous signiez.', /attendu/);
    none4("Je n'ai jamais vu que cela. On a déjà vu que oui. Nous avions vu que non. J'ai tout de suite vu que oui. Ils ont enfin vu que non.", /vu qu/);
    assert.deepEqual(cats('Vu que tout va bien, on part. Il part, vu qu’il pleut.').filter((c) => /vu qu/i.test(c)), ['wordy:Vu que', 'wordy:vu qu’']);
    none4('Classé sans suite à la fin du mois. Il ne donne pas suite à la demande.', /suite/);
    const t0 = Date.now();
    findB1HitsFr('vu que '.repeat(28000));
    assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`);
    none4('Par voie de conséquence, rien.', /voie/);
    none4('La majorité de sièges au parlement.', /majorité/);
    assert.deepEqual(cats('La majorité de la population vote.').filter((c) => /majorité/.test(c)), ['wordy:La majorité de']);
    assert.equal(findNominalizationsFr('Il faut tout simplement cliquer.', 5).total, 0);
  });
});

describe('B1 rule precision (review round 3)', () => {
  it('en fait only as a discourse marker', () => {
    assert.deepEqual(cats("En fait, c'est simple. C'est, en fait, simple."), ['filler:En fait', 'filler:en fait']);
    for (const t of ["Personne n'en fait davantage.", 'Marie en fait autant.', 'Il en fait trop.', 'Cela en fait partie.']) {
      assert.deepEqual(cats(t).filter((c) => c.startsWith('filler')), [], t);
    }
  });
  it('suite à, de manière + adjective, de pointe', () => {
    assert.deepEqual(cats('Tout de suite à gauche. Cela fait suite à votre demande.').filter((c) => /suite/.test(c)), []);
    assert.deepEqual(cats('Suite à votre demande, nous répondons.').filter((c) => /suite/i.test(c)), ['wordy:Suite à']);
    assert.deepEqual(cats('Nous agissons de manière rapide.').filter((c) => /manière/.test(c)), ['wordy:de manière rapide']);
    for (const t of ['Analysez de manière approfondie.', 'Gérée de façon centralisée.', 'De manière générale, oui.']) {
      assert.deepEqual(cats(t).filter((c) => /manière|façon/i.test(c)), [], t);
    }
    assert.deepEqual(cats('Aux heures de pointe, en période de pointe, la vitesse de pointe baisse.').filter((c) => /pointe/.test(c)), []);
  });
  it('nominalization allowlist covers everyday nouns', () => {
    const r = findNominalizationsFr('La gestion des inscriptions et la réservation dans l\'application : une situation connue, une possibilité.', 18);
    assert.equal(r.total, 0);
  });
});

describe('French B1 rule layers', () => {
  it('finds jargon, wordy phrases, hidden verbs, filler, and idioms', () => {
    assert.deepEqual(cats('Nonobstant les règles, nous avançons.'), ['jargon:Nonobstant']);
    assert.deepEqual(cats('Afin de vous aider, nous procédons à la vérification de votre dossier.'),
      ['wordy:Afin de', 'hidden-verb:procédons à la vérification']);
    assert.deepEqual(cats('Vous pouvez effectuer un paiement en ligne.'), ['hidden-verb:effectuer un paiement']);
    assert.deepEqual(cats('Il convient de prendre contact avec le service.'), ['jargon:Il convient de', 'hidden-verb:prendre contact avec']);
    assert.deepEqual(cats('Nous répondons dans les plus brefs délais.'), ['wordy:dans les plus brefs délais']);
    assert.deepEqual(cats("À l'heure actuelle, rien ne change."), ["wordy:À l'heure actuelle"]);
    assert.deepEqual(cats('Nous sommes en mesure de livrer.'), ['wordy:sommes en mesure de']);
    assert.deepEqual(cats('C’est vraiment simple.'), ['filler:vraiment']);
    assert.deepEqual(cats('Nous avons du pain sur la planche.'), ['idiom:du pain sur la planche']);
    assert.deepEqual(cats('Il a jeté l’éponge.'), ['idiom:jeté l’éponge']);
    assert.deepEqual(cats('De manière rapide.'), ['wordy:De manière rapide']);
    assert.deepEqual(cats('Nous allons apporter des modifications au contrat.'), ['hidden-verb:apporter des modifications']);
  });

  it('matches accented words at word edges (JavaScript \\b is ASCII-only)', () => {
    assert.deepEqual(cats('Étant donné que le délai est court.'), ['wordy:Étant donné que']);
    assert.deepEqual(cats('Une méthodologie claire.'), ['jargon:méthodologie']);
  });

  it('matches phrase alternatives that end in an elided d\' or qu\'', () => {
    assert.deepEqual(cats("Afin d'être clair."), ["wordy:Afin d'"]);
    assert.deepEqual(cats("Étant donné qu'il pleut."), ["wordy:Étant donné qu'"]);
    assert.deepEqual(cats("Il y a lieu d'agir."), ["wordy:Il y a lieu d'"]);
    assert.deepEqual(cats("Le fait qu'il pleuve."), ["filler:Le fait qu'"]);
  });

  it('stays silent on plain sentences', () => {
    for (const t of [
      'Nous installons une ligne de vie sur votre toit.', 'Le chat dort sur le lit.', 'De manière à ce que tout marche.',
      'De façon que tout aille.', 'Vous recevez un devis gratuit.', 'Le rapport précise les dates.', 'Nous avons pris le train.',
      'La statue de la Liberté.', "Je n'ai vu que deux personnes.", 'Ce produit en fait partie.', 'Il en fait trop.',
      'Évitez les heures de pointe.', 'Nous allons à la pointe du Raz.', 'De manière de faire.', 'De façon telle que.',
      'Le procédé à froid.', 'Leclient est une marque.',
    ]) assert.deepEqual(cats(t), [], t);
  });

  it('nominalization density counts -ment only after a determiner', () => {
    const text = 'La vérification et l’évaluation permettent l’amélioration rapide du fonctionnement. Le changement est rapidement visible.';
    const r = findNominalizationsFr(text, 20);
    assert.deepEqual(r.top.map((t) => t.word).sort(), ['amélioration', 'changement', 'fonctionnement', 'vérification', 'évaluation'].sort());
    assert.equal(r.per100, 25);
    assert.equal(findNominalizationsFr('Une question et une solution, en toute sécurité.', 8).total, 0);
  });

  it('counts third-person references to the reader', () => {
    const r = findReaderRefsFr('Les personnes intéressées et le demandeur remplissent le formulaire. Nos clients aiment.');
    assert.equal(r.readerRefs, 2);
    assert.deepEqual(r.readerTop.map((t) => t.word).sort(), ['le demandeur', 'les personnes intéressées']);
  });
});

describe('French synonym hints', () => {
  it('suggests only clearly more frequent synonyms, symmetric in the thesaurus', () => {
    assert.ok(synonymTableAvailable('fr'));
    assert.deepEqual(suggestSynonyms('ultérieurement', 2, 0.5, 'fr')?.suggestions, ['après', 'ensuite']);
    assert.deepEqual(suggestSynonyms('obtempérer', 2, 0.5, 'fr')?.suggestions, ['obéir']);
    // Loose thesaurus chains (électeur -> accessoire) are filtered out.
    assert.equal(suggestSynonyms('électeur', 2, 0.5, 'fr'), null);
    // Unknown frequency: no safe comparison.
    assert.equal(suggestSynonyms('antichute', 2, 0.5, 'fr'), null);
    // The Dutch default is unchanged.
    assert.ok(suggestSynonyms('splitsing') === null || Array.isArray(suggestSynonyms('splitsing')?.suggestions));
  });
});

describe('French frequency table', () => {
  it('is bundled and strips elided clitics', () => {
    assert.ok(frequencyTableAvailable('fr'));
    assert.ok((getZipf('sécurité', 'fr') ?? 0) > 4);
    assert.equal(getZipf("l'entreprise", 'fr'), getZipf('entreprise', 'fr'));
    assert.equal(getZipf('L’Entreprise', 'fr'), getZipf('entreprise', 'fr'));
    assert.equal(stripFrenchElision("aujourd'hui"), "aujourd'hui");
    assert.notEqual(getZipf("aujourd'hui", 'fr'), null);
    assert.equal(getZipf('aujourd’hui', 'fr'), getZipf("aujourd'hui", 'fr'));
    assert.equal(getZipf('antichute', 'fr'), null);
    // Rare but known: below the default Zipf 3 threshold.
    const z = getZipf('ultérieurement', 'fr');
    assert.ok(z !== null && z < 3, String(z));
  });
});

describe('check_french_text grammar lane over MCP (fake Grammalecte install)', { timeout: 60000 }, () => {
  // A fake grammalecte-cli.py that prints recorded Grammalecte 2.3.0 JSON, so the
  // wiring is tested without the GPL tool installed.
  const dir = mkdtempSync(path.join(tmpdir(), 'langmcp-fakegl-'));
  const recorded = {
    grammalecte: '2.3.0', lang: 'fr', data: [{ iParagraph: 1, lGrammarErrors: [
      { nStart: 4, nEnd: 10, sRuleId: 'g3__gn_les_1m__b3_a1_1', sType: 'gn', sMessage: 'Accord de nombre erroné : « enfant » devrait être au pluriel.', aSuggestions: ['enfants'] },
      { nStart: 26, nEnd: 32, sRuleId: 'g2__eleu_test__b1_a1_1', sType: 'conf', sMessage: 'overlaps our elision rule', aSuggestions: ['x'] },
    ], lSpellingErrors: [] }],
  };
  // JavaScript in a file named grammalecte-cli.py, run by Node: no python3 needed.
  writeFileSync(path.join(dir, 'grammalecte-cli.py'), `process.stdout.write(${JSON.stringify(JSON.stringify(recorded))});\n`);
  const fake = new Client({ name: 'fake-gl', version: '1.0.0' });
  before(async () => {
    await fake.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      stderr: 'pipe',
      env: { PATH: process.env.PATH, HOME: process.env.HOME, LANGUAGE_MCP_GRAMMALECTE_DIR: dir, LANGUAGE_MCP_GRAMMALECTE_PYTHON: process.execPath },
    }));
  });
  after(async () => { await fake.close(); rmSync(dir, { recursive: true, force: true }); });

  it('adds Grammalecte findings in their own block and drops overlaps with our rules', async () => {
    const r = await fake.callTool({ name: 'check_french_text', arguments: { text: 'Les enfant sont partis et que il vient.' } });
    const text = (r.content as Array<{ type: string; text?: string }>).map((i) => i.text).join('\n');
    assert.match(text, /Grammar: Grammalecte 2\.3\.0 \(GPL-3\.0, external process[^\n]*1 findings\./);
    assert.match(text, /Grammar findings \(Grammalecte; review hints, not verdicts\):\n- \[fr-grammar-gn\] "enfant" → "enfants" \(position 4, end 10; medium confidence\)/);
    assert.match(text, /\[fr-elision\] "que il"/);
    assert.doesNotMatch(text, /overlaps our elision rule/);
    assert.doesNotMatch(text, /Grammar and agreement are not checked/);
  });
});

describe('French tools over MCP (scrubbed env, source server)', { timeout: 120000 }, () => {
  const client = new Client({ name: 'fr-rules-test', version: '1.0.0' });
  before(async () => {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      stderr: 'pipe',
      env: { PATH: process.env.PATH, HOME: process.env.HOME, LANGUAGE_MCP_GRAMMALECTE: 'off' },
    }));
  });
  after(async () => { await client.close(); });

  it('get_french_word_details answers from the bundled lexicon without network', async () => {
    const r = await call('get_french_word_details', { word: 'Haricot' });
    assert.equal(r.isError, false);
    assert.match(r.text, /^haricot — NOUN/);
    assert.match(r.text, /h aspiré: yes/);
    assert.match(r.text, /Gender\/number: masculine, singular/);
    assert.match(r.text, /Source: LeXiK 1\.0/);
    assert.match((await call('get_french_word_details', { word: 'chevaux' })).text, /^cheval — NOUN/);
    assert.match((await call('get_french_word_details', { word: 'l’école' })).text, /^école — NOUN/);
    assert.match((await call('get_french_word_details', { word: 'c’est-à-dire' })).text, /^c'est-à-dire — /);
    assert.equal((await call('validate_french_word', { word: 'chat,chien' })).isError, true);
    assert.equal((await call('get_french_word_details', { word: '  ' })).isError, true);
  });

  it('does not flag a rare form of a common lemma (générales, consultez)', async () => {
    const r = await call('check_french_b1_text', { text: 'Lisez les conditions générales et consultez nos démarches. Nous livrerons ultérieurement.' });
    assert.doesNotMatch(r.text, /"générales"|"consultez"|"démarches"/);
    assert.match(r.text, /"ultérieurement"/);
  });

  it('check_french_text reports that grammar was not checked when Grammalecte is off', async () => {
    const r = await call('check_french_text', { text: 'Les enfant sont partis.' });
    assert.match(r.text, /Grammar: not checked \(disabled by LANGUAGE_MCP_GRAMMALECTE=off/);
    assert.match(r.text, /\(Grammar and agreement are not checked\.\)/);
    const off = await call('check_french_text', { text: 'Les enfant sont partis.', grammar: 'off' });
    assert.match(off.text, /Grammar: off\./);
  });

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content as Array<{ type: string; text?: string }>).map((i) => i.text).join('\n');
    return { text, isError: r.isError === true };
  };

  it('check_french_text reports rule findings with ID, source, and positions', async () => {
    const text = "Je pense que il viendra le 3 Mars, c'est à dire au 2ème étage.";
    const r = await call('check_french_text', { text });
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, /0 unknown words/);
    assert.match(r.text, /4 rule findings/);
    assert.match(r.text, /\[fr-elision\] "que il" → "qu'il" \(position 9, end 15; high confidence\)/);
    assert.match(r.text, /\[fr-calendar-lowercase\] "Mars" → "mars"/);
    assert.match(r.text, /\[fr-hyphen-locution\] "c'est à dire" → "c'est-à-dire"/);
    assert.match(r.text, /\[fr-ordinal-abbreviation\] "2ème" → "2e"/);
    assert.match(r.text, /Source: https:\/\/vitrinelinguistique\.oqlf\.gouv\.qc\.ca\//);
    assert.match(r.text, /Input: /);
  });

  it('check_french_text does not report the suffix of a digit ordinal as a word', async () => {
    const r = await call('check_french_text', { text: 'Le 1er mai, la 1re fois, les 2es places, au 3e étage.' });
    assert.match(r.text, /0 unknown words/);
    assert.match(r.text, /0 rule findings/);
    const typo = await call('check_french_text', { text: 'Le 2fios et le 3ème.' });
    assert.match(typo.text, /1 unknown words/);
    assert.match(typo.text, /\[fr-ordinal-abbreviation\] "3ème"/);
  });

  it('check_french_text: punctuation_spacing and protected_terms', async () => {
    const auto = await call('check_french_text', { text: 'Vraiment? Note: oui.' });
    assert.match(auto.text, /0 rule findings[^\n]*punctuation spacing: auto/);
    const fr = await call('check_french_text', { text: 'Vraiment? Note: oui.', punctuation_spacing: 'france' });
    assert.match(fr.text, /2 rule findings/);
    const qc = await call('check_french_text', { text: 'Vraiment? Note: oui.', punctuation_spacing: 'quebec' });
    assert.match(qc.text, /1 rule findings/);
    const off = await call('check_french_text', { text: 'Vraiment? Note: oui.', punctuation_spacing: 'off' });
    assert.match(off.text, /OK: no unknown words or selected rule findings found/);
    const prot = await call('check_french_text', { text: 'Contactez Que Il Faut aujourd’hui.', protected_terms: ['Que Il Faut'] });
    assert.match(prot.text, /0 rule findings/);
  });

  it('check_french_b1_text adds the plain-language, frequency, and reader sections', async () => {
    const text = [
      'Afin de vous aider, nous procédons à la vérification de votre dossier dans les plus brefs délais.',
      'Le demandeur doit effectuer un paiement ultérieurement.',
      'Nonobstant les règles, nous avons du pain sur la planche.',
    ].join(' ');
    const r = await call('check_french_b1_text', { text });
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, /Jargon and buzzwords \(plain alternatives\):\n(?:- [^\n]*\n)*- "Nonobstant" → malgré/);
    assert.match(r.text, /Wordy phrases:\n- "Afin de" → pour/);
    assert.match(r.text, /Hidden verbs \(use the verb, not the noun\):\n- "procédons à la vérification"/);
    assert.match(r.text, /- "effectuer un paiement" → payer, verser/);
    assert.match(r.text, /Idioms and metaphors[^\n]*\n- "du pain sur la planche"/);
    assert.match(r.text, /Word frequency \(Zipf, OpenSubtitles2018[^\n]*\n(?:- [^\n]*\n)*- "ultérieurement" \(Zipf 2\.\d/);
    assert.match(r.text, /- "ultérieurement" \(Zipf 2\.\d, 1x, position \d+\) — rare word, thesaurus hint \(check the meaning\): après, ensuite/);
    assert.match(r.text, /Synonym hints: Dicollecte thesaurus \(LGPL\)/);
    assert.match(r.text, /Nominalization density: [\d.]+ per 100 words/);
    assert.match(r.text, /Reader address: third-person references to the reader 1x[^\n]*le demandeur \(1x\)/);
    assert.match(r.text, /Voice consistency: OK/);
  });

  it('rare_word_zipf_max reaches the calculation', async () => {
    const text = 'Nous livrons ultérieurement.';
    const low = await call('check_french_b1_text', { text, rare_word_zipf_max: 1 });
    assert.match(low.text, /No rare words below Zipf 1\./);
    const high = await call('check_french_b1_text', { text, rare_word_zipf_max: 3 });
    assert.match(high.text, /"ultérieurement"/);
  });
});
