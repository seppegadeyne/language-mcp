import test from 'node:test';
import assert from 'node:assert/strict';
import { findFinnishSpellingIssues, type FinnishSpellingIssue } from '../src/finnish-spelling.js';

const run = (text: string, id?: string, protectedTerms: string[] = []) =>
  findFinnishSpellingIssues(text, { protectedTerms }).filter((i) => !id || i.ruleId === id);

/** One exact finding: matched, suggestion, offsets taken from the first occurrence of `matched`. */
function expectOne(text: string, id: string, matched: string, suggestion: string, from = 0): FinnishSpellingIssue {
  const hits = run(text, id);
  assert.equal(hits.length, 1, `${id} on ${JSON.stringify(text)}: ${JSON.stringify(hits.map((h) => h.matched))}`);
  const index = text.indexOf(matched, from);
  assert.deepEqual([hits[0].matched, hits[0].suggestion, hits[0].index, hits[0].end], [matched, suggestion, index, index + matched.length]);
  assert.equal(hits[0].ruleId, id);
  return hits[0];
}
const silent = (text: string, id?: string) => assert.deepEqual(run(text, id).map((h) => h.matched), [], text);

test('every finding carries the source metadata', () => {
  const h = expectOne('Hän tuli alunperin Oulusta.', 'fi-fixed-phrase', 'alunperin', 'alun perin');
  assert.equal(h.source.name, 'Kielitoimiston ohjepankki (Kotus)');
  assert.equal(h.source.url, 'https://kielitoimistonohjepankki.fi/ohje/yhdyssana-vai-ei-nurin-pain-vai-nurinpain/');
  assert.equal(h.source.checked, '2026-12-07');
  assert.equal(h.confidence, 'medium');
  assert.ok(h.explanation.length > 20);
});

test('fi-fixed-phrase: incorrect, capital kept, inflecting entries', () => {
  expectOne('Hän puhui kokoajan puhelimessa.', 'fi-fixed-phrase', 'kokoajan', 'koko ajan');
  expectOne('Hän ei tullut ennenkuin kello löi.', 'fi-fixed-phrase', 'ennenkuin', 'ennen kuin');
  expectOne('Alunperin se oli puisto.', 'fi-fixed-phrase', 'Alunperin', 'Alun perin');
  expectOne('Se on muunmuassa hyvä.', 'fi-fixed-phrase', 'muunmuassa', 'muun muassa');
  expectOne('Sopimus on voimassaoleva vuoden.', 'fi-fixed-phrase', 'voimassaoleva', 'voimassa oleva');
  expectOne('Nämä edellämainitut asiat ratkaistiin.', 'fi-fixed-phrase', 'edellämainitut', 'edellä mainitut');
  expectOne('Kaikki ovat läsnä lukuunottamatta Villeä.', 'fi-fixed-phrase', 'lukuunottamatta', 'lukuun ottamatta');
});

test('fi-fixed-phrase: accepted forms and traps stay silent', () => {
  silent('Hän puhui koko ajan puhelimessa.', 'fi-fixed-phrase');
  silent('Se on voimassa oleva sopimus.', 'fi-fixed-phrase');
  silent('Kokoaikainen työ ja jokapäiväinen leipä.', 'fi-fixed-phrase');
  silent('KOKOAJAN', 'fi-fixed-phrase'); // all caps: typography
  silent('Hän tekee ensikertalaisen virheen.', 'fi-fixed-phrase');
  silent('Se on käsintehty ja varta vasten tehty.', 'fi-fixed-phrase'); // skipped entries
});

test('fi-percent-space', () => {
  expectOne('Hinta nousi 10% viime vuonna.', 'fi-percent-space', '10%', '10 %');
  expectOne('Alennus on 25%:n suuruinen.', 'fi-percent-space', '25%:n', '25 %:n');
  expectOne('Kasvu oli 10,5% nyt.', 'fi-percent-space', '10,5%', '10,5 %');
  silent('Hinta nousi 10 % viime vuonna.', 'fi-percent-space');
  silent('Alennus on 25 %:n suuruinen.', 'fi-percent-space');
  silent('Tiedosto a%20b ja %d ja 50%-osuus.', 'fi-percent-space');
});

test('fi-unit-space', () => {
  expectOne('Hinta on 59€ per henkilö.', 'fi-unit-space', '59€', '59 €');
  expectOne('Ulkona on 20°C tänään.', 'fi-unit-space', '20°C', '20 °C');
  expectOne('Latu on 30km pitkä.', 'fi-unit-space', '30km', '30 km');
  expectOne('Pussi painaa 2,5kg.', 'fi-unit-space', '2,5kg', '2,5 kg');
  silent('Hinta on 59 € ja 20 °C ja 30 km.', 'fi-unit-space');
  silent('Nopea 5G ja 3D, paperi A4, H2O, mp3, malli X10m, 12m2, tila 50m².', 'fi-unit-space');
  silent('Kulma on 90° ja 5km-lenkki.', 'fi-unit-space');
});

test('fi-decimal-comma', () => {
  expectOne('Se painaa 2.5 kg.', 'fi-decimal-comma', '2.5', '2,5');
  expectOne('Kasvu oli 3.5 %.', 'fi-decimal-comma', '3.5', '3,5');
  expectOne('Se maksaa 5.50 euroa.', 'fi-decimal-comma', '5.50', '5,50');
  expectOne('Lämpötila oli 14.6 °C.', 'fi-decimal-comma', '14.6', '14,6');
  silent('Kokous alkaa klo 14.30 ja päättyy 7.12. mennessä.', 'fi-decimal-comma');
  silent('Versio 2.5 ja kohta 3.2.1 sekä 1.2.3 kg.', 'fi-decimal-comma');
  silent('Hinta 1.000 € ja 2,5 kg.', 'fi-decimal-comma');
});


test('fi-percent-space and fi-unit-space: one finding for a glued decimal number', () => {
  assert.deepEqual(run('Pituus on 2.5m.').map((h) => [h.ruleId, h.matched, h.suggestion]), [['fi-unit-space', '2.5m', '2,5 m']]);
  assert.deepEqual(run('Korko on 2.5%.').map((h) => [h.ruleId, h.matched, h.suggestion]), [['fi-percent-space', '2.5%', '2,5 %']]);
  assert.deepEqual(run('Paino on 2.5 kg.').map((h) => [h.ruleId, h.matched, h.suggestion]), [['fi-decimal-comma', '2.5', '2,5']]);
  assert.deepEqual(run('Hinta on 1.000€.').map((h) => [h.ruleId, h.matched, h.suggestion]), [['fi-unit-space', '1.000€', '1.000 €']]);
  assert.deepEqual(run('Hinta on 59€.').map((h) => [h.ruleId, h.matched, h.suggestion]), [['fi-unit-space', '59€', '59 €']]);
});

test('fi-clock-separator', () => {
  expectOne('Kokous alkaa klo 9:15 tänään.', 'fi-clock-separator', '9:15', '9.15');
  expectOne('Kokous alkaa kello 14:00.', 'fi-clock-separator', '14:00', '14.00');
  expectOne('Avoinna klo 10:00–14:30 päivittäin.', 'fi-clock-separator', '10:00–14:30', '10.00–14.30');
  silent('Kokous alkaa klo 14.30.', 'fi-clock-separator');
  silent('Suhde oli 9:15 ja kello 3 ja tulos 2:1.', 'fi-clock-separator');
  silent('Aika oli klo 1:02:03.', 'fi-clock-separator');
});

test('fi-calendar-capital', () => {
  expectOne('Tapaamme taas Maanantaina aamulla.', 'fi-calendar-capital', 'Maanantaina', 'maanantaina');
  expectOne('Kokous on 6. Joulukuuta kello 10.', 'fi-calendar-capital', 'Joulukuuta', 'joulukuuta');
  expectOne('Se tapahtui viime Tammikuussa.', 'fi-calendar-capital', 'Tammikuussa', 'tammikuussa');
  const h = expectOne('Odotamme sitä ennen Juhannusta jännityksellä.', 'fi-calendar-capital', 'Juhannusta', 'juhannusta');
  assert.equal(h.confidence, 'medium');
  expectOne('Toivotamme hyvää Joulua kaikille.', 'fi-calendar-capital', 'Joulua', 'joulua');
  expectOne('Kokoonnumme keskiviikkona ja Perjantaisin.', 'fi-calendar-capital', 'Perjantaisin', 'perjantaisin');
  const m = expectOne('Se alkaa aina Elokuun alussa.', 'fi-calendar-capital', 'Elokuun', 'elokuun');
  assert.equal(m.confidence, 'high');
  expectOne('Hauskaa Vappua kaikille!', 'fi-calendar-capital', 'Vappua', 'vappua');
});

test('fi-calendar-capital: sentence start, names, headings stay silent', () => {
  silent('Hän tuli. Maanantaina alkoi työ.', 'fi-calendar-capital');
  silent('Maanantaina alkoi työ.', 'fi-calendar-capital');
  silent('- Maanantai on hyvä\n* Joulukuu on kylmä', 'fi-calendar-capital');
  silent('Se oli vuonna 2020. Maanantaina alkoi työ.', 'fi-calendar-capital');
  silent('Lucian päivä ja Kalevalan päivä ovat merkkipäiviä.', 'fi-calendar-capital');
  silent('Tuli sitten Vappu Virtanen kylään ja Vappu tuli.', 'fi-calendar-capital');
  silent('Tämä On Joulu Tapahtuma Kaupungissa', 'fi-calendar-capital'); // Title Case line
  silent('TERVETULOA MAANANTAINA JOULUKUUSSA', 'fi-calendar-capital');
  silent('Tapaamme maanantaina ja joulukuussa.', 'fi-calendar-capital');
  silent('Joulu-kortti ja Maanantai-yhtye.', 'fi-calendar-capital');
});


test('fi-calendar-capital: a greeting adjective before the name is accepted for every holiday', () => {
  assert.deepEqual(run('Hyvää Joulua kaikille!').map((h) => [h.ruleId, h.matched, h.suggestion]), [['fi-calendar-capital', 'Joulua', 'joulua']]);
  assert.deepEqual(run('Hauskaa Juhannusta!').map((h) => [h.ruleId, h.matched, h.suggestion]), [['fi-calendar-capital', 'Juhannusta', 'juhannusta']]);
  assert.deepEqual(run('Hyvää Vappua!').map((h) => [h.ruleId, h.matched, h.suggestion]), [['fi-calendar-capital', 'Vappua', 'vappua']]);
  silent('Joulu on pian.', 'fi-calendar-capital');
  silent('Vappu Virtanen tuli.', 'fi-calendar-capital');
  silent('Hyvää Joulua Toivottaa Virtasen Perhe', 'fi-calendar-capital');
});

test('fi-calendar-capital: capitalized titles stay silent', () => {
  silent('Kirjan nimi on Tammikuun Lumi.', 'fi-calendar-capital');
  silent('Elokuvan nimi on Joulu Pukinmaalla.', 'fi-calendar-capital');
  expectOne('Tapaamme ensi Maanantaina toimistolla.', 'fi-calendar-capital', 'Maanantaina', 'maanantaina');
});

test('fi-colon-ending', () => {
  expectOne('Se tapahtui YK\'ssa.', 'fi-colon-ending', 'YK\'ssa', 'YK:ssa');
  expectOne('Tämä on EU’n päätös.', 'fi-colon-ending', 'EU’n', 'EU:n');
  expectOne('Katso TV\'stä nyt.', 'fi-colon-ending', 'TV\'stä', 'TV:stä');
  expectOne('Ostin DVD\'t eilen.', 'fi-colon-ending', 'DVD\'t', 'DVD:t');
  silent('NASA\'s mission ja YK:n päätös ja Kela\'n.', 'fi-colon-ending');
  silent('Don\'t. I\'m here. IBM\'s.', 'fi-colon-ending');
});

test('fi-colon-ending: acronyms read as words take the ending directly', () => {
  expectOne("NATO'n päätös", 'fi-colon-ending', "NATO'n", 'NATO:n / NATOn');
  expectOne("IKEA'n valinta", 'fi-colon-ending', "IKEA'n", "IKEA:n / IKEAn");
  expectOne("EU'n päätös", 'fi-colon-ending', "EU'n", 'EU:n');
  expectOne("YK'n päätös", 'fi-colon-ending', "YK'n", 'YK:n');
  expectOne("SDP'n päätös", 'fi-colon-ending', "SDP'n", 'SDP:n');
});

test('fi-abbreviation-period', () => {
  expectOne('Kokous on klo. 9 alkaen.', 'fi-abbreviation-period', 'klo.', 'klo');
  expectOne('Ota 5 kpl. mukaan reppuun.', 'fi-abbreviation-period', 'kpl.', 'kpl');
  expectOne('Matka on 10 km. pitkä.', 'fi-abbreviation-period', 'km.', 'km');
  expectOne('Soita tri. ja maisterille.', 'fi-abbreviation-period', 'tri.', 'tri');
  expectOne('Huone 5, krs. 3 vasemmalla.', 'fi-abbreviation-period', 'krs.', 'krs');
  silent('Hän ostaa 5 kpl. Sitten hän lähti. Hinta 10 kg.', 'fi-abbreviation-period'); // sentence ends
  silent('Se on mm. kaunis, ns. hyvä, s. 5, v. 2015, vt. johtaja.', 'fi-abbreviation-period');
  silent('Kokous on klo 9 ja 5 kpl riittää.', 'fi-abbreviation-period');
});

test('fi-number-compound-hyphen', () => {
  expectOne('Hän on 35 vuotias.', 'fi-number-compound-hyphen', '35 vuotias', '35-vuotias');
  expectOne('Kyselyyn osallistui 18 vuotiaita.', 'fi-number-compound-hyphen', '18 vuotiaita', '18-vuotiaita');
  expectOne('Se on 15 prosenttinen liuos.', 'fi-number-compound-hyphen', '15 prosenttinen', '15-prosenttinen');
  expectOne('Näin 85 prosenttisesti.', 'fi-number-compound-hyphen', '85 prosenttisesti', '85-prosenttisesti');
  expectOne('Tämä tapahtui 1990 luvulla.', 'fi-number-compound-hyphen', '1990 luvulla', '1990-luvulla');
  expectOne('Se on 1800 luvun rakennus.', 'fi-number-compound-hyphen', '1800 luvun', '1800-luvun');
  expectOne('Talo on 12 kerroksinen.', 'fi-number-compound-hyphen', '12 kerroksinen', '12-kerroksinen');
  expectOne('Valitse 5 henkinen perhe.', 'fi-number-compound-hyphen', '5 henkinen', '5-henkinen');
  expectOne('Se on yli 100-vuotta vanha.', 'fi-number-compound-hyphen', '100-vuotta', '100 vuotta');
  const h = run('Hän on 35 vuotias.', 'fi-number-compound-hyphen')[0];
  assert.equal(h.confidence, 'high');
  silent('Hän on 2½-vuotias ja 2 1/2 -vuotias ja 1 500 -kertainen.', 'fi-number-compound-hyphen');
  silent('Hän on 3 vuotta vanha, 35-vuotias, 15-prosenttinen, 1990-luvulla.', 'fi-number-compound-hyphen');
  silent('Se maksoi 1 500 kertainen ja luku 10 luvun summa.', 'fi-number-compound-hyphen');
});

test('fi-comma-conjunction', () => {
  const comma = expectOne('Kaikki tietävät kyllä että myöhästyminen on kallista.', 'fi-comma-conjunction', ' että', ', että');
  assert.equal(comma.confidence, 'low');
  expectOne('Hän jäi kotiin koska hänellä oli kuume.', 'fi-comma-conjunction', ' koska', ', koska');
  expectOne('Ota mukaan avaimet jotta pääset sisään.', 'fi-comma-conjunction', ' jotta', ', jotta');
  silent('Kaikki tietävät kyllä, että myöhästyminen on kallista.', 'fi-comma-conjunction');
  silent('Sulje ikkuna siten että se ei kolise.', 'fi-comma-conjunction');
  silent('Hän sanoi sekä itse että muiden olevan paikalla.', 'fi-comma-conjunction');
  silent('Toivon että tulet. Lomaa voi pitää koska hyvänsä, kunhan sovitaan.', 'fi-comma-conjunction');
  silent('Hän lähti mutta koska hän oli myöhässä, hän juoksi. Tämä on se että.', 'fi-comma-conjunction');
  silent('Ei vain että hän tuli, vaan myös ilman että kukaan huomasi sen.', 'fi-comma-conjunction');
  silent('Että hän tuli, oli hyvä. Koska sataa, jäämme.', 'fi-comma-conjunction');
  silent('Hän sanoi "kaikki tietävät kyllä että" ja lähti.', 'fi-comma-conjunction');
});

test('fi-number-compound-hyphen: no compound after a year form', () => {
  silent('Vuonna 2020 henkinen hyvinvointi heikkeni.', 'fi-number-compound-hyphen');
  silent('Vuonna 1889 metrinen järjestelmä otettiin käyttöön.', 'fi-number-compound-hyphen');
  silent('Verrattuna vuoden 2010 luvun arvoon.', 'fi-number-compound-hyphen');
  expectOne('4 henkinen perhe', 'fi-number-compound-hyphen', '4 henkinen', '4-henkinen');
  expectOne('100 metrinen', 'fi-number-compound-hyphen', '100 metrinen', '100-metrinen');
  expectOne('1990 luvulla', 'fi-number-compound-hyphen', '1990 luvulla', '1990-luvulla');
});

test('fi-comma-conjunction: multi-part conjunctions stay silent', () => {
  silent('Sen sijaan että valittaisit, auta.', 'fi-comma-conjunction');
  silent('Hän joutui lähtemään sen vuoksi että satoi.', 'fi-comma-conjunction');
  silent('Hän joutui lähtemään sen tähden että sataa.', 'fi-comma-conjunction');
  silent('Hän sanoi sen vuoksi että sataa.', 'fi-comma-conjunction');
  expectOne('Hän sanoi eilen että tulee.', 'fi-comma-conjunction', ' että', ', että');
});

test('code, URLs, headings, quotations, and protected terms are not reported', () => {
  silent('Teksti `alunperin 10%` ja\n```\nklo 9:15 kokoajan\n```\n');
  silent('Katso https://example.com/alunperin/10% ja www.example.fi/kokoajan.');
  silent('# Alunperin 10% klo 9:15\n\nTeksti.');
  silent('Hän sanoi "alunperin 10%" ja ”kokoajan 20°C” ja lähti.');
  silent('Se on Maanantai-sarjan alunperin 10% osa.', 'fi-calendar-capital');
  assert.deepEqual(run('Palvelu alunperin 10% kokoajan.', undefined, ['alunperin 10%']).map((h) => h.matched), ['kokoajan']);
  assert.deepEqual(run('Kirja Koko Maanantaina klo 9:15.', undefined, ['Koko Maanantaina']).map((h) => h.ruleId), ['fi-clock-separator']);
});

test('NBSP, Windows newlines, and an emoji before the hit keep offsets right', () => {
  expectOne('Hinta nousi 10%.', 'fi-percent-space', '10%', '10 %');
  const nbsp = 'Hän puhui koko\u00a0ajan ja kokoajan.';
  expectOne(nbsp, 'fi-fixed-phrase', 'kokoajan', 'koko ajan', nbsp.indexOf('ja ') );
  expectOne('Tulos 25 vuotias', 'fi-number-compound-hyphen', '25 vuotias', '25-vuotias');
  expectOne('Tulos 25\u00a0vuotias', 'fi-number-compound-hyphen', '25\u00a0vuotias', '25-vuotias');
  expectOne('Kokous klo\u00a09:15 alkaa.', 'fi-clock-separator', '9:15', '9.15');
  const crlf = 'Otsikko rivi\r\nHän tuli kokoajan.\r\nToinen rivi klo 9:15.\r\n';
  const hits = run(crlf);
  assert.deepEqual(hits.map((h) => [h.matched, h.index, h.end]), [
    ['kokoajan', crlf.indexOf('kokoajan'), crlf.indexOf('kokoajan') + 8],
    ['9:15', crlf.indexOf('9:15'), crlf.indexOf('9:15') + 4],
  ]);
  const emoji = '😀🎉 Hän puhui kokoajan 😀 ja 10% sekä klo 9:15.';
  const eh = run(emoji);
  assert.deepEqual(eh.map((h) => [h.ruleId, h.matched]), [['fi-fixed-phrase', 'kokoajan'], ['fi-percent-space', '10%'], ['fi-clock-separator', '9:15']]);
  for (const h of eh) assert.equal(emoji.slice(h.index, h.end), h.matched);
  const sorted = run('klo 9:15 ja 10% ja kokoajan');
  assert.deepEqual(sorted.map((h) => h.index), [...sorted.map((h) => h.index)].sort((a, b) => a - b));
});

test('adversarial 200,000-character inputs finish under 2 seconds', () => {
  for (const unit of ['5% ', 'että ', 'klo 9:15 ', '10.5 € ', 'Maanantaina ', 'koko Maanantaina ', '1990 luvulla ', 'koko ajan ']) {
    const text = unit.repeat(Math.ceil(200_000 / unit.length));
    const start = performance.now();
    findFinnishSpellingIssues(text);
    const ms = performance.now() - start;
    assert.ok(ms < 2000, `${JSON.stringify(unit)} took ${Math.round(ms)} ms`);
  }
});
