// MCP-level tests for check_finnish_b1_text: the tool exists with its
// parameters, reports every section on a 60+ word fixture with exact positions,
// parameters move the computation, short samples skip Wiio, missing Voikko
// degrades, path input adds the Input line, plus Dutch/French B1 snapshots
// (identical output before and after the Finnish change).
// Voikko is the fake CLI replaying tests/fixtures/voikko/recorded.json.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const client = new Client({ name: 'finnish-b1-test', version: '1.0.0' });
const dir = mkdtempSync(path.join(tmpdir(), 'langmcp-fi-b1-'));

async function call(name: string, args: Record<string, unknown>) {
  const result = await client.callTool({ name, arguments: args });
  const text = (result.content as Array<{ type: string; text?: string }>)
    .filter((i) => i.type === 'text').map((i) => i.text).join('\n');
  return { text, isError: result.isError === true };
}

// ≥60 words, with a passive (valmistetaan), a jargon word (Informaatio), a
// hidden verb (suorittaa tarkastus), a te form among sinä forms (te/saatte/Voitte
// against sinä/saat/suunnittelet), a 3-part compound (tietojärjestelmienhallinta,
// yhteistyösopimus) and a nominalization (kehittäminen).
const LONG =
  'Tietojärjestelmienhallinta on organisaation tärkeimpiä tehtäviä. Tietojärjestelmienhallinta vaatii yhteistyösopimuksen hyväksymistä ja huolellista kehittämistä. Asiakas voi tarkastella tietoja verkossa helposti. Sinä saat nopean vastauksen ja te saatte vahvistuksen. Informaatio liitetään asiakirjojen yhteyteen tarvittaessa ja sitä käsitellään huolellisesti. Huomioi myös yhteistyösopimus, kun suunnittelet kehittämistä. Seuraava vaihe on suorittaa tarkastus yhteistyösopimuksesta. Asiat valmistetaan järjestelmällisesti ja tiedotuspalvelun kautta. Voitte palata asiaan myöhemmin. Palvelun käyttö on tärkeää kaikille organisaation tiimeille.';
const SHORT = 'Tämä on lyhyt testi. Se ei ole kovin pitkä tai vaivaton. Jatketaan muuten.';

describe('check_finnish_b1_text over MCP (fake Voikko)', { timeout: 180000 }, () => {
  before(async () => {
    const env: Record<string, string> = {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      LANGUAGE_MCP_VOIKKO_BIN_DIR: path.resolve(__dirname, 'helpers', 'fake-voikko'),
      LANGUAGE_MCP_GRAMMALECTE: 'off',
    };
    if (process.env.LANGUAGE_MCP_VOIKKO_RECORD) env.LANGUAGE_MCP_VOIKKO_RECORD = process.env.LANGUAGE_MCP_VOIKKO_RECORD;
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      stderr: 'pipe',
      env,
    }));
  });
  after(async () => {
    await client.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('registers the tool with its parameters', async () => {
    const tools = (await client.listTools()).tools;
    const tool = tools.find((t) => t.name === 'check_finnish_b1_text');
    assert.ok(tool, 'check_finnish_b1_text is not registered');
    const props = Object.keys((tool!.inputSchema as { properties: object }).properties).sort();
    for (const p of ['text', 'path', 'start', 'end', 'expected_sha256', 'context', 'max_sentence_words', 'warn_sentence_words', 'max_para_words', 'wiio_max', 'voice', 'rare_word_zipf_max', 'compound_parts_min', 'possessive_stack_min']) {
      assert.ok(props.includes(p), p);
    }
    assert.equal(tool!.description?.includes('not a validated B1 verdict'), true);
  });

  it('reports every section on the long fixture, with exact positions', async () => {
    const r = await call('check_finnish_b1_text', { text: LONG });
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, /^Finnish B1 plain-language check \(B1 proxies, not a validated B1 verdict\)/);
    assert.match(r.text, /Wiio index: \d+(\.\d)? \(band: (harder than B1|much harder than B1)/);
    assert.match(r.text, /- Words: \d+, sentences: \d+, avg /);
    assert.match(r.text, /- Long words \(>=4 syllables\): \d+%/);
    assert.match(r.text, /- Paragraphs: 1/);

    // passive: exact position of valmistetaan
    assert.match(r.text, /Passive voice \(Voikko morphology; review flags, not verdicts\):/);
    assert.match(r.text, /Sentences with a passive: 2 of 10 \(20%\)/);
    const valmistetaanAt = LONG.indexOf('valmistetaan');
    assert.match(r.text, new RegExp(`- "valmistetaan" \\[finite, high\\] .*\\(position ${valmistetaanAt}\\)`));
    assert.match(r.text, /Finnish uses the passive widely; in instructions, direct address is easier to follow\./);

    // jargon: exact position of Informaatio
    const informaatioAt = LONG.indexOf('Informaatio');
    assert.match(r.text, new RegExp(`- "Informaatio" → tieto \\[source\\] \\(position ${informaatioAt}\\)`));

    // hidden verb: exact position of suorittaa tarkastus
    const suorittaaAt = LONG.indexOf('suorittaa tarkastus');
    assert.match(r.text, new RegExp(`- "suorittaa tarkastus" → tarkastaa \\[source\\] \\(position ${suorittaaAt}\\)`));

    // rare words: none below the Finnish default
    assert.match(r.text, /Word frequency \(Zipf/);
    assert.match(r.text, /- No rare words below Zipf 3\.25\./);

    // nominalization: exact position of the first kehittämistä
    assert.match(r.text, /Nominalization density:/);
    assert.match(r.text, /\(high — prefer verbs over nouns\)/);
    const kehittaAt = LONG.indexOf('kehittämistä');
    assert.match(r.text, new RegExp(`- "kehittämistä" \\[minen\\] \\(position ${kehittaAt}\\)`));

    // long compounds: exact position of the first Tietojärjestelmienhallinta
    assert.match(r.text, /Long compounds \(>= 3 parts\):/);
    assert.match(r.text, /- "Tietojärjestelmienhallinta" \(3 parts\) \(position 0\)/);

    // reader address: exact position of the first Asiakas
    assert.match(r.text, /Reader address:/);
    const asiakasAt = LONG.indexOf('Asiakas');
    assert.match(r.text, new RegExp(`third-person references to the reader 1x \\(first at position ${asiakasAt}\\): asiakas \\(1x\\)`));

    // voice: sinä among te, first te position
    assert.match(r.text, /Voice consistency:/);
    assert.match(r.text, /te-forms \d+x at position /);
    assert.match(r.text, /pick one address form\./);
    const teAt = LONG.search(/(?<![\p{L}])te(?![\p{L}])/u);
    assert.match(r.text, new RegExp(`- "te" \\(position ${teAt}\\)`));
    assert.match(r.text, /te is the plural or the formal "you"; the tool cannot tell which\./);
  });

  it('a word with one rare and one common lemma is not listed as rare (nuorille: nuora or nuori)', async () => {
    const text = 'Nuorille kertoo tämä.';
    const r = await call('check_finnish_b1_text', { text, rare_word_zipf_max: 4.5 });
    assert.equal(r.isError, false, r.text);
    assert.doesNotMatch(r.text, /- "nuorille"/);
  });

  it('counts inflected names on their base form in the Wiio index', async () => {
    // 54 words, 10 sentences. Long base forms (>= 4 syllables): only Jyväskylä (Jy-väs-ky-lä). Helsinki,
    // Tampere, Sibelius (the iu is a diphthong), and Eurooppa have 3, EU has 1, every other word 3 or fewer.
    // Wiio = 2.7 + 0.3 * (100 * 1 / 54) = 3.26 -> 3.3. On the surface forms Helsingissä (4), Tampereella (5),
    // Jyväskylässä (5), Sibeliuksen (5), and Euroopassa (4) would all be long: 5 long words, 2.7 + 0.3 * (500 / 54) = 5.5.
    const text = 'Minä asun Helsingissä ja työ on lähellä. Veli käy Tampereella joka viikko. Hän käy Jyväskylässä. Sibeliuksen musiikki on kaunista ja hyvää. Euroopassa on monta maata. EU:ssa on monta maata. Kissa istuu talossa ja koira nukkuu sängyssä. Minä luen kirjaa ja sinä katsot kuvaa. Me menemme kotiin ennen yötä. Aurinko paistaa ja taivas on sininen.';
    const r = await call('check_finnish_b1_text', { text });
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, /- Wiio index: 3\.3 \(/);
    // "EU:ssa on monta maata." is four words: EU:ssa counts once.
    assert.match(r.text, /- Words: 54, sentences: 10,/);
    // Names stay out of the other detectors: none becomes a rare word.
    assert.doesNotMatch(r.text, /- "(helsingissä|tampereella|sibeliuksen|euroopassa)"/);
  });

  it('wiio_max moves the band; warn_sentence_words changes the count; rare_word_zipf_max changes the list; compound_parts_min removes the compound', async () => {
    const defaultR = await call('check_finnish_b1_text', { text: LONG });
    assert.match(defaultR.text, /Wiio index: \d+(\.\d)? \(band: harder than B1/);

    const easy = await call('check_finnish_b1_text', { text: LONG, wiio_max: 13 });
    assert.match(easy.text, /Wiio index: \d+(\.\d)? \(band: B1/);

    const few = await call('check_finnish_b1_text', { text: LONG, warn_sentence_words: 5 });
    assert.match(few.text, /Sentences over 5 words: \d+/);
    assert.doesNotMatch(few.text, /Sentences over 15 words: /);

    const rare = await call('check_finnish_b1_text', { text: LONG, rare_word_zipf_max: 3.8 });
    assert.match(rare.text, /Word frequency \(Zipf, OpenSubtitles2018/);
    assert.match(rare.text, /- "(asiakirjojen|järjestelmällisesti|organisaation)" \(Zipf /);

    const compounds = await call('check_finnish_b1_text', { text: LONG, compound_parts_min: 4 });
    assert.match(compounds.text, /Long compounds \(>= 4 parts\):/);
    assert.match(compounds.text, /- 0 \(0 per 100 words\)/);
    assert.doesNotMatch(compounds.text, /Tietojärjestelmienhallinta/);
  });

  it('looks up the base form of a sentence-initial word in lowercase', async () => {
    const r = await call('check_finnish_b1_text', { text: 'Kissansa hän otti mukaan. Hän otti mukaan kissansa.' });
    assert.ok(!r.isError, r.text);
    assert.doesNotMatch(r.text, /- "kissansa" \(Zipf/);
  });

  it('voice te flips the consistency verdict', async () => {
    const text = 'Te tarkistatte ehdot. Te vahvistatte maksun. Te ilmoitatte tulokset heti.';
    const sina = await call('check_finnish_b1_text', { text });
    assert.match(sina.text, /te-forms used \d+x \(expected sinä\)/);
    assert.doesNotMatch(sina.text, /OK \(expected sinä/);
    const te = await call('check_finnish_b1_text', { text, voice: 'te' });
    assert.match(te.text, /OK \(expected te; te-forms \d+x, sinä-forms 0x\)/);
  });

  it('reports the review hints: passive -ttaessa, per, stacked -si, redundant sinun; possessive_stack_min moves the threshold', async () => {
    const text = 'Asiakkaasi maksavat käteisellä noudettaessa tai ovella. Näet tilaussivustollasi sinun nimesi, sinun kuvasi ja ravintolasi. Verkkomaksu maksaa 2 % per tilaus.';
    const r = await call('check_finnish_b1_text', { text });
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, new RegExp(`- "noudettaessa" → .*\\[editorial\\] \\(position ${text.indexOf('noudettaessa')}\\)`));
    assert.match(r.text, new RegExp(`- "per tilaus" → .*\\(position ${text.indexOf('per tilaus')}\\)`));
    assert.match(r.text, /Possessive suffixes \(-si\):/);
    assert.match(r.text, /\d+ words with a second-person possessive suffix; 1 sentence\(s\) with 3 or more; 2 "sinun" \+ possessive pair\(s\)\./);
    const strict = await call('check_finnish_b1_text', { text, possessive_stack_min: 6 });
    assert.match(strict.text, /0 sentence\(s\) with 6 or more/);
  });

  it('a short sample skips the Wiio index', async () => {
    const r = await call('check_finnish_b1_text', { text: SHORT });
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, /Wiio index: n\/a/);
    assert.match(r.text, /- Words: \d+, sentences: \d+, avg /);
  });

  it('path input gives the Input: line', async () => {
    const file = path.join(dir, 'long.txt');
    writeFileSync(file, LONG, 'utf8');
    const r = await call('check_finnish_b1_text', { path: file, context: 'in-test' });
    assert.equal(r.isError, false, r.text);
    const lines = r.text.split('\n');
    assert.match(lines[0], /^Finnish B1 plain-language check /);
    assert.match(lines[1], /^Input: file /);
    assert.match(r.text, /Context: in-test/);
  });

  it('Dutch and French B1 output are unchanged', async () => {
    const Dutch = await call('check_dutch_b1_text', { text: NL_TEXT });
    assert.equal(Dutch.isError, false, Dutch.text);
    assert.equal(Dutch.text, DUTCH_SNAPSHOT);
    const French = await call('check_french_b1_text', { text: FR_TEXT });
    assert.equal(French.isError, false, French.text);
    assert.equal(French.text, FRENCH_SNAPSHOT);
  });
});

const NL_TEXT = 'De klant moet de facturen ontvangen voor het einde van de maand. De betaling wordt verwerkt binnen vijf werkdagen en de levering volgt daarna. Neem contact op met de ondersteuning als u vragen heeft over de rekening. We streven ernaar om de administratie elk kwartaal te vernieuwen en de klantenservice te verbeteren. In het voorjaar volgt een verplichte audit van alle facturen zodat geen enkel bedrag over het hoofd wordt gezien.';
const FR_TEXT = 'Le client doit recevoir les factures avant la fin du mois. Le paiement sera traité dans les cinq jours ouvrables et la livraison suivra ensuite. Contactez-nous si vous avez des questions sur la facture. Nous visons à améliorer le service client et à moderniser l’administration chaque trimestre. Le prochain audit des factures aura lieu au printemps, afin qu’aucun montant ne passe inaperçu.';

const DUTCH_SNAPSHOT = `Dutch B1 simplicity check (B1 proxies, not a validated B1 verdict)
Input: inline text, 431 code points, input_sha256 25de5779aadfb68d584a36dca07779399e2388b024c4d7d5d6c4f1033180897e

Readability:
- Flesch-Douma: 62.4 (band: B1; B1 target 60-70)
- ARI: 9.3 (grade-level indication)
- LIX: 39.6 (Swedish scale 25/30/40/50/60; not validated for Dutch — compounds inflate it)
- Brouwer Leesindex: 53 (second Dutch Flesch variant; sentence length weighs 2x vs Flesch-Douma's 0.93)
- Words: 71, sentences: 5, avg 14.2 words/sentence
- Sentences over 15 words: 1 (0 over 20)
- Long words (>=4 syllables): 6%
- Paragraphs: 1 (0 over 150 words)

Passive voice (review flags, not verdicts):
- "wordt verwerkt" — "De betaling wordt verwerkt binnen vijf werkdagen en de levering volgt daarna." (position 65)
- "wordt gezien" — "In het voorjaar volgt een verplichte audit van alle facturen zodat geen enkel bedrag over…" (position 318)

Jargon and vague wording (plain alternatives):
- None found.

Word frequency (Zipf, OpenSubtitles2018 — spoken-language bias, top 50k table):
- "audit" (Zipf 2.6, 1x, position 355) — rare word, consider a plain alternative
- "werkdagen" (Zipf 2.7, 1x, position 104) — rare word, consider a plain alternative
- "klantenservice" (Zipf 2.9, 1x, position 288) — rare word, consider a plain alternative
- Rare words: 3 (4% of known words; 70 in table)
- Synonym suggestions: Open Dutch WordNet (CC BY-SA), only shown when clearly more frequent

Nominalization density: 5.6 per 100 words
  Top: administratie (1x), betaling (1x), levering (1x), ondersteuning (1x)

Voice consistency: u-forms used 1x (expected je) at position 184 — consider je/jij for web copy.`;

const FRENCH_SNAPSHOT = `French B1 plain-language check (B1 proxies, not a validated B1 verdict)
Input: inline text, 391 code points, input_sha256 83bab8a1caee2ed85e8be91448985c3f337547eb27f5972a4467b1b2d9705788

Readability:
- Kandel & Moles: 68.6 (band: B1; B1 target 60-70; French adaptation of Flesch Reading Ease, not validated for B1)
- Words: 62, sentences: 5, avg 12.4 words/sentence (an elided clitic counts with its word: l'ancrage = 1 word)
- Sentences over 20 words: 0 (0 over 25)
- Long words (>=4 syllables): 8% (syllables are estimated; mute final e not counted)
- Paragraphs: 1 (0 over 150 words)

Passive voice (être + past participle; review flags, not verdicts):
- "sera traité" — "Le paiement sera traité dans les cinq jours ouvrables et la livraison suivra ensuite." (position 59)

Jargon and buzzwords (plain alternatives):
- None found.

Wordy phrases:
- "afin qu’" → pour que (position 351)

Word frequency (Zipf, OpenSubtitles2018 — spoken-language bias, top 50k table):
- "moderniser" (Zipf 2.7, 1x, position 250) — rare word, consider a plain alternative
- Rare words: 1 (2% of known words; 58 in table)
- Synonym hints: Dicollecte thesaurus (LGPL), loose and sense-blind, only shown when clearly more frequent

Nominalization density: 1.6 per 100 words (-tion, -sion, -ance, -ence, -ité; -ment only after a determiner)
  Top: administration (1x)

Reader address: third-person references to the reader 1x (first at position 0): le client (1x) — address the reader as "vous" where they are the audience.

Voice consistency: OK (expected vous; vous-forms 1x, tu-forms 0x).
  Only pronouns and possessives are detected; a tu imperative without a pronoun is not.`;

// Missing Voikko: no isError, skipped lines under section 2–8, and the
// sentence statistics stay.
describe('check_finnish_b1_text without Voikko', { timeout: 60000 }, () => {
  const empty = mkdtempSync(path.join(tmpdir(), 'langmcp-novoikko-fi-'));
  const missingClient = new Client({ name: 'finnish-b1-novoikko-test', version: '1.0.0' });
  before(async () => {
    await missingClient.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      stderr: 'pipe',
      env: {
        PATH: process.env.PATH ?? '',
        HOME: process.env.HOME ?? '',
        LANGUAGE_MCP_GRAMMALECTE: 'off',
        LANGUAGE_MCP_VOIKKO_BIN_DIR: empty,
      },
    }));
  });
  after(async () => {
    await missingClient.close();
    rmSync(empty, { recursive: true, force: true });
  });
  it('prints section 1 without Wiio and skipped lines under sections 2–9', async () => {
    const r = await missingClient.callTool({ name: 'check_finnish_b1_text', arguments: { text: SHORT } });
    const text = (r.content as Array<{ type: string; text?: string }>).filter((i) => i.type === 'text').map((i) => i.text).join('\n');
    assert.equal(r.isError, undefined, text);
    assert.match(text, /Wiio index: skipped \(Voikko not found:/);
    assert.match(text, /- Words: \d+, sentences: \d+, avg /);
    assert.match(text, /- Sentences over \d+ words: \d+ \(\d+ over \d+\)/);
    assert.match(text, /- Paragraphs: 1/);
    const skipped = text.match(/skipped \(Voikko not found\)/g) ?? [];
    assert.equal(skipped.length, 8, text);
    for (const header of ['Passive voice', 'Jargon and officialese', 'Word frequency', 'Nominalization density', 'Long compounds', 'Reader address', 'Possessive suffixes', 'Voice consistency']) {
      assert.match(text, new RegExp(header));
    }
  });
});
