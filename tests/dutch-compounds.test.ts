import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { GEO, MATERIALS, NUMBER_TAILS, nounPairs } from '../src/dutch-compounds.js';
import { findDutchSpellingIssues } from '../src/dutch-spelling.js';

const words = (list: string) => list.split(' ').filter(Boolean);

// [wrong, suggestion, rule ID, sentence with {} at the pair]
type Case = [string, string, string, string];
const CASES: Case[] = [
  ...nounPairs().map(([first, second, correct]): Case =>
    [`${first} ${second}`, correct, correct.includes('-') ? 'nl-vowel-collision-hyphen' : 'nl-compound-spacing', 'Wij bespreken {} vandaag.']),
  ...MATERIALS.flatMap((m) => words(m.first).flatMap((first) => words(`${m.second} ${m.guarded}`).map((second): Case =>
    [`${first} ${second}`, first + m.join + second, m.join ? 'nl-initialism-hyphen' : 'nl-compound-spacing', 'Wij bespreken {} vandaag.']))),
  ...Object.entries(GEO).flatMap(([first, list]) => words(list).map((second): Case =>
    [`${first} ${second}`, `${first}-${second}`, 'nl-geo-hyphen', 'Wij schrijven over {} vandaag.'])),
  ...words(NUMBER_TAILS).map((tail): Case => [`10 ${tail}`, `10-${tail}`, 'nl-number-letter-hyphen', 'Dit is een {} vandaag.']),
];

// The sentences of the issue and the counterexamples of the rejected pairs.
const ACCEPTED = [
  "Geeft een storm schade aan je dak?",
  "Heeft uw website onderhoud nodig?",
  "Als je vlucht vertraging heeft, bel dan.",
  "Wij gaan op safari reizen boeken.",
  "In 2025 tal van projecten.",
  "Wij vragen bij elke klant gegevens op.",
  "Je moet bij elke inlog gegevens invullen.",
  "Geef ons per e-mail bericht als je later komt.",
  "Wil je bij belangrijk nieuws bericht krijgen?",
  "Zodra ik het nieuws brief aan het team, bel ik je.",
  "Het toestel kan via internet verbinding maken met de server.",
  "De printer kan met het netwerk verbinding maken.",
  "Ik krijg een boete als ik data lek.",
  "Wie in dit domein naam wil maken, moet publiceren.",
  "Wij vragen gebruikers naam en adres.",
  "Je kunt voor meer privacy instellingen aanpassen.",
  "Ik weet pas wat het kost als ik het project plan.",
  "De directie beslist nadat ik het project voorstel.",
  "Wie binnen dit project leider is, staat in het contract.",
  "Zij werd na dat project manager van de afdeling.",
  "Wie in het team leider wordt, beslissen we morgen.",
  "Wie al een jaar van het team lid is, mag stemmen.",
  "Ik zoek eerst vluchten als ik een reis plan.",
  "Hij was tijdens de hele reis gids en chauffeur.",
  "Zij was tijdens die reis leider van de groep.",
  "Hij werd na die reis specialist in tropische ziekten.",
  "Zij werd na die reis organisator van het festival.",
  "Het is duurder wanneer ik op safari reis.",
  "Wij gaan op safari reizen boeken.",
  "Als ik vlieg reis ik met handbagage.",
  "Ik stuur een kaartje als ik de wereld rond reis.",
  "Je mag tijdens de zomer vakantie nemen.",
  "Wij willen dit jaar op het strand vakantie vieren.",
  "Je kunt na een week wellness vakantie nemen.",
  "Zij feesten op vakantie dag en nacht.",
  "Het regende tijdens de vakantie dagen aan een stuk.",
  "Wij halen voor de vakantie geld af.",
  "Huur auto en fiets ter plaatse.",
  "Als je vlucht vertraging heeft, bel je ons.",
  "Geeft een storm schade aan je dak?",
  "Heeft uw website onderhoud nodig?",
  "Hij werd dankzij die website bouwer van het jaar.",
  "Niemand mag zonder harnas op het dak werken.",
  "Je moet voor een plat dak bedekking kiezen die tegen water kan.",
  "Heeft je dak isolatie nodig?",
  "Na een storm verdient je dak controle.",
  "Na een storm verdient je dak inspectie.",
  "Je kunt voor een oud dak renovatie overwegen.",
  "Zo wordt je dak terras en tuin tegelijk.",
  "Ik reken meer aan als ik per dak raam en geen offerte maak.",
  "Je kunt voor de gevel bekleding in hout kiezen.",
  "Wij gebruiken voor de gevel steen uit de streek.",
  "Wij leggen onder de vloer verwarming.",
  "Het oude magazijn moet voor de bouw plaats maken.",
  "Ik krijg een premie als ik mensen voor de bouw werf.",
  "Wij bestellen voor de bouw materiaal uit Duitsland.",
  "Je moet voor de bouw vergunning aanvragen.",
  "Het duurt een dag als ik een steiger bouw.",
  "Een net moet bij een val beveiliging bieden.",
  "Een harnas moet bij een val bescherming bieden.",
  "Ik eet minder wanneer ik tijdens de productie lijn.",
  "Wij maken voor de productie capaciteit vrij.",
  "Wij moeten voor de productie kosten maken.",
  "Wij maken voor de productie tijd vrij.",
  "Ik stook meer als ik warmte verlies.",
  "Ik word moe als ik energie verlies.",
  "Ik betaal meer als ik energie verbruik.",
  "Je moet bij het gebruik van energie rekening houden met de piekuren.",
  "Wie energie zuinig gebruikt, betaalt minder.",
  "De goot moet bij regen water afvoeren.",
  "De sleutel hangt voor deur 3.",
  "Wij schrijven voor elke vacature tekst op maat.",
  "Reken uit wat een loon kost.",
  "Hoeveel mag een loon kosten?",
  "Je kunt na een jaar op je salaris verhoging krijgen.",
  "Je mag wegens ziekte verlof nemen.",
  "Zij werkten voor hun verlof dag en nacht.",
  "Op vrijdag thuis werk ik het liefst.",
  "Je moet bij de bank rekening houden met kosten.",
  "Je moet voor de belasting aangifte doen.",
  "Je moet op die inkomsten belasting betalen.",
  "Wij willen onze klanten dienst bewijzen.",
  "Wij testen of onze klanten bestand zijn tegen prijsstijgingen.",
  "Ik schrik altijd als ik de prijs vraag.",
  "De raad moet elk jaar verslag uitbrengen.",
  "Je moet elk jaar rekening houden met indexering.",
  "Wij draaien per jaar omzet uit drie landen.",
  "Wij willen op die markt aandeel winnen.",
  "De pakketten die ik verzend kosten veel.",
  "Klanten kiezen ons omdat maatwerk oplossingen biedt.",
  "Bestel knop en rits in dezelfde kleur.",
  "Start pagina 2 opnieuw als de teller vastloopt.",
  "Zoek resultaten op naam of datum.",
  "Zoek machines in je buurt.",
  "Je betaalt belasting als ik de wagen privé gebruik.",
  "Je moet ook privé rekening houden met die regel.",
  "Zij wil alleen privé les geven.",
  "Zakelijk zijn we streng, maar privé leven we losser.",
  "Wij vliegen samen, maar omdat we privé rondreizen, huren we elk een auto.",
  "De kerk heeft een leien dak.",
  "Het zinken dak is honderd jaar oud.",
  "Vroeger maakte men van zink goten en afvoerpijpen.",
  "Wij onderzoeken welke pannen daken het best beschermen.",
  "Wij leveren ook in de gemeente Oost Gelre.",
  "Het bedrijf verhuisde naar West Betuwe.",
  "Zij wonen in Oud Gastel.",
  "Wij vliegen rechtstreeks naar New York.",
  "Het bedrijf heet Air New Zealand.",
  "In 2025 tal van projecten afgewerkt.",
  "Wij sturen alle in 2024 jarige klanten een kaart.",
  "De 3 jarige collega's trakteren vandaag.",
  "Zij vertrok op 3 mei 2025 daags na het examen.",
  "Neem de druppels 3 daags na de ingreep opnieuw.",
  "Ik vergelijk prijzen als ik op het web winkel.",
  "Ik bel je zodra ik na mijn vakantie land.",
  "De jongeren gingen na het eten in het hotel keten.",
  "In die open boot tocht het altijd.",
  "Je kunt ook als beroeps opleiding volgen.",
  "Je kunt als beroeps ervaring opdoen in het buitenland.",
  "Door de hoge gebouwen voelt het als een stads centrum.",
  "Met die hond zou ik me niet in de winkel wagen.",
  "Zij moet na elke reis verslag uitbrengen.",
  "Je kunt voor een plat dak constructie in hout of staal kiezen."
];

// Each group is correct Dutch that one guard must leave alone.
const GUARDED: Record<string, string[]> = {
  'a number after the pair': ['Zij slapen in dit hotel kamer 12.', 'Zie op de product pagina 3.', 'Wij staan in de productie hal 4.',
    'Bel met het reis bureau 24 uur per dag.', 'Kijk op de contact pagina 2 eens.'],
  'per, elk, ieder, geen, or als before the pair': ['Wij maken per klant dossier en factuur op.', 'Vraag bij elk hotel kamer en ontbijt apart aan.',
    'Zij geeft elke klant dossier en pen.', 'Stuur ieder team uitje en agenda door.', 'Geef iedere reis bestemming en prijs op.',
    'Zij vraagt geen prijs lijst maar korting op.', 'Kies als hotel kamer of suite.'],
  'a subject after the pair': ['Voor de prijs lijst je alles op.', 'Op dat terras, waar ik tuin huis ik ook.', 'Met de regen pijp je niet.',
    'Als de bus halte ik uitstap.', 'Zodra de energie factuur er is, betalen we.', 'Aan die klant dossier het maar.', 'Wat een team uitje u biedt!',
    'Na de vakantie park hij de auto.', 'Door de garage poort ze naar buiten.'],
  'a capital in the second part': ['Wij kopen bij Hotel Kamer in Gent.', 'Het bedrijf Data Bank groeit.', 'Zij werkt voor Project Team nv.',
    'De winkel Keuken Kast is dicht.', 'Vraag naar Tuin Huis bij ons.'],
  'a whole cell, line, or list item': ['| hotel kamer | prijs lijst |', 'hotel kamer', '- reis bureau\n- vacature site', '1. privé zwembad',
    '* [ ] bedrijfs wagen\nTekst.', '<ul><li>trein ticket</li></ul>', 'Zoekwoorden:\n  asbest dak  \nEPDM folie\n', '|   PVC goot   |', '> asbest dak'],
  'a hyphenated neighbor with one of the parts': ['Onze energie-audit energie factuur loopt.', 'Het hotel kamer-en-hotel overzicht.',
    'De oude web-pagina web applicatie draait.', 'Een loon fiche loon-en-premie overzicht.', 'Het ski-team team uitje was leuk.'],
  'a plural or mass noun after a preposition, a copula, or a conjunction': ['Wij dichten met EPDM daken van elke grootte.',
    'Vroeger maakte men van asbest platen en leien.', 'Wij plaatsen op asbest platen van staal.', 'Je kunt met PUR isolatie aanbrengen.',
    'Het voordeel is dat EPDM daken lang dicht houdt.', 'Dat komt omdat EPDM daken waterdicht houdt.', 'Wat beter is PVC goten of zinken.',
    'Beton wordt bitumen dakbedekking genoemd.', 'Vraag of roofing daken kan beschermen.'],
  'the same noun after per or na': ['Wij controleren asbest dak per dak.', 'Zij vervangen PVC goot na goot.', 'Men dekt met pannen dak na dak.',
    'Wij leggen EPDM folie per folie.', 'Zij breken asbest plaat na plaat af.'],
  'capitals that are typography or a name': ['ASBEST DAK TE KOOP nu.', 'Pir plaat en Pur plaat staan klaar.', 'Een pir plaat ligt daar.',
    'Wij kozen EPDM Dak als merk.', 'Kies HOTEL kamer twee.'],
  'a year or a number tied to another number': ['Sinds 1998 jarig vieren we niet.', 'In 2024 jarige klanten krijgen een kaart.',
    'Een 3,5 uurs durende rit.', 'Neem 1.5 daagse porties.', 'Wij zien elkaar op 12/3 jarig of niet.', 'Om 14:30 tal en last.', 'In 2100 daagse kost.'],
  'tal before van, daags before a time word, jarige without a cue': ['Er zijn 20 tal van redenen.', 'Neem het 3 daags na de ingreep.',
    'Zij kwam 2 daags voor het feest.', 'Bel 1 daags tevoren.', 'Hij belde 2 daags nadien.', "De 3 jarige collega's trakteren.",
    'Onze 2 jarige klanten krijgen taart.', 'Er komen 4 jarige jongens langs.', 'Wij sturen 5 jarige leden een kaart.'],
  'a capitalized word next to a place': ['Wij boeken bij Zuid Afrika Reizen bv.', 'Hij werkt voor Stichting West Europa.',
    'Zij studeert aan de Universiteit Noord Holland.', 'Lees het bij de Noord Amerika Club.', 'Dat is van het Oost Europa Instituut.',
    'Het bedrijf heet Royal Zuid Holland.'],
  'a place without both capitals, or not on the list': ['Wij zoeken zuid Afrika reizen.', 'Een nieuw Zeeland gevoel.', 'Zij wonen in Oud Gastel.',
    'Wij vliegen naar New York en South Africa.', 'Hij komt uit Oost Gelre.', 'Ga naar Sri Lanka.'],
};

// Correct sentences from the review of the first build: two real words side by side.
const SIDE_BY_SIDE = [
  "Zet op de factuur datum, nummer en bedrag.",
  "Vermeld op je factuur adres en btw-nummer.",
  "Vermeld op de rekening nummer en datum.",
  "Bezorg ons via e-mail adres en telefoonnummer.",
  "Vermeld bij het product foto, prijs en levertijd.",
  "Kies bij een nieuw product categorie en prijs.",
  "Kies voor je reis datum en bestemming.",
  "Bepaal voor je reis route en budget.",
  "Je krijgt na de reis programma en foto's toegestuurd.",
  "Kies voor je vakantie bestemming en datum.",
  "Wij bewaken tijdens uw vakantie huis en tuin.",
  "Laat tijdens je vakantie woning en auto bewaken.",
  "De kinderen bezochten in de vakantie park en zwembad.",
  "Reserveer in het hotel kamer en parkeerplaats.",
  "Zij renoveren het hotel kamer per kamer.",
  "Boek voor je safari lodge en gids apart.",
  "Kies voor je safari park en seizoen.",
  "Wij reden met de trein station Brugge voorbij.",
  "De chauffeur reed met de bus halte Kerkplein voorbij.",
  "Boek voor de trein ticket en zitplaats samen.",
  "Is het ontbijt buffet of à la carte?",
  "Omdat het ontbijt buffet is, kies je zelf.",
  "Hij legde het dak pan voor pan opnieuw.",
  "Geef van je dak helling en oriëntatie door.",
  "Wij controleren op het dak rand, goot en schouw.",
  "Reinig op het dak koepel en goot.",
  "Wij plaatsen in het dak venster en koepel.",
  "Krijgt het dak kapel of balkon?",
  "Heeft het dak luik of koepel?",
  "Wij vernieuwen de gevel paneel per paneel.",
  "Wij verhuizen de productie hal per hal.",
  "Kies voor de productie locatie en leverancier.",
  "Leg voor de productie proces en planning vast.",
  "Noteer bij de productie eenheid en aantal.",
  "Zoek voor de productie bedrijf en partner.",
  "Omdat zo'n risico analyse verdient, wachten wij.",
  "Vraagt dit risico analyse of meteen actie?",
  "Noteer bij het risico groep en ernst.",
  "Zo wordt het risico factor nummer één.",
  "Wij koppelen aan het risico profiel en score.",
  "Nu de industrie terrein verliest, sluiten er fabrieken.",
  "Verliest de industrie terrein aan de dienstensector?",
  "Zet bij te veel warmte camera en laptop uit.",
  "Opa rookt zelfs in de regen pijp.",
  "Wij zetten in de keuken kast en tafel tegen de muur.",
  "Zij bouwden de keuken kast voor kast op.",
  "Een camera bewaakt vanuit de tuin huis en oprit.",
  "Wij schilderen aan de garage poort en gevel.",
  "Vermeld bij de vacature site en contactpersoon.",
  "Plan na de sollicitatie gesprek en proefdag.",
  "Vermeld bij de functie titel en omschrijving.",
  "Zet bij de functie omschrijving, loon en uren.",
  "Bezorg bij het loon fiche en attest.",
  "Geef je het team uitje of bonus?",
  "Plan na de evaluatie gesprek en opvolging.",
  "Zijn in de prijs lijst en glas inbegrepen?",
  "Noteer na het contact persoon en datum.",
  "Sluit op de computer scherm en toetsenbord aan.",
  "Bekijk op je computer programma en deelnemerslijst.",
  "Controleer bij een traag netwerk kabel en router.",
  "Geef de klant dossier en sleutels mee.",
  "Leg voor het project team en budget vast.",
  "Kies voor je project groep en begeleider.",
  "Neem in de winkel mandje of kar.",
  "Hij las op het web pagina na pagina over het merk.",
  "Zij las op internet pagina na pagina over het merk.",
  "Wij volgen het nieuws artikel per artikel op.",
  "Wij zijn van deze software ontwikkelaar en verdeler.",
  "Wij zijn voor groene energie leverancier en adviseur.",
  "Vraag voor energie factuur en contract op.",
  "Hij eist na die schending van zijn privacy verklaring en excuses.",
  "Huurt hij privé villa of appartement?",
  "Omdat hij privé terras en zwembad gebruikt, betaalt hij zelf.",
  "Zij noemt het web ontwikkelaar en gebruiker tegelijk schatplichtig.",
  "Vroeger beschermde asbest dak en gevel tegen brand.",
  "Wij maken met EPDM dak en goot waterdicht.",
  "Waarom beschermt EPDM dak en terras zo goed?",
  "Zo houdt bitumen dak en muren droog.",
  "Omdat die pannen dak en zolder beschermen, controleren wij ze.",
  "Wij maken in pvc goot en afvoer.",
  "Wij breken het asbest plaat voor plaat af.",
  "Maakt EPDM daken echt waterdicht?",
  "Lees waarom EPDM daken zo goed beschermt.",
  "Zo maakt EPDM daken jarenlang waterdicht.",
  "Hoe EPDM daken waterdicht houdt, lees je hier.",
  "Vervangt EPDM folie en bitumen?",
  "Geeft PUR isolatie en stevigheid tegelijk?",
  "Biedt PIR isolatie genoeg in de winter?",
  "Bevat asbest platen en leien aantastende stoffen?",
  "Vorig jaar bezocht Frans Polynesië met zijn vrouw.",
  "Toen wilde Frans Guyana zien.",
  "Vorig jaar bezocht Nina de Wit Rusland voor het eerst.",
  "Toen bezocht mevrouw Klein Azië.",
  "Wie is op de 14 jarig?",
  "Is oma de 5 jarig of de 6?",
  "Hij verliet kamer 12 daags voordat ik aankwam.",
  "Zij landde in 1815 daags voordien.",
  "Zij vertrok op de 14 daags voordien.",
  "Neem 3 daags een tablet.",
];

describe('closed compound and hyphen lists', () => {
  it('accepts an enumeration, a repetition, a verb, or a name next to the pair', () => {
    for (const text of SIDE_BY_SIDE) assert.deepEqual(findDutchSpellingIssues(text), [], text);
  });

  it('has no such guards for a first part that is no word by itself', () => {
    for (const text of ['Hij werkt als bedrijfs leider.', 'Je krijgt geen arbeids contract.', 'Met zonne panelen en een batterij.', 'Elke bedrijfs wagen rijdt.']) {
      assert.equal(findDutchSpellingIssues(text).length, 1, text);
    }
  });

  it('reports every listed combination once, at its position, with its suggestion', () => {
    for (const [wrong, correct, ruleId, sentence] of CASES) {
      const text = sentence.replace('{}', wrong);
      const hits = findDutchSpellingIssues(text);
      assert.deepEqual(hits.map((h) => [h.ruleId, h.suggestion, h.index, h.end, h.matched, h.confidence]),
        [[ruleId, correct, text.indexOf(wrong), text.indexOf(wrong) + wrong.length, wrong, 'medium']], wrong);
      assert.ok(hits[0].explanation.length > 30);
      assert.match(hits[0].source.url, /^https:\/\/www\.vlaanderen\.be\/team-taaladvies\//);
      assert.ok(hits[0].source.rule);
      assert.deepEqual(findDutchSpellingIssues(sentence.replace('{}', correct)), [], correct);
    }
  });

  it('accepts the sentences of the issue and every rejected pair', () => {
    for (const text of ACCEPTED) assert.deepEqual(findDutchSpellingIssues(text), [], text);
  });

  for (const [guard, texts] of Object.entries(GUARDED)) {
    it(`leaves ${guard} alone`, () => {
      for (const text of texts) assert.deepEqual(findDutchSpellingIssues(text), [], text);
    });
  }

  it('still reports next to the guards', () => {
    const suggestions = (text: string) => findDutchSpellingIssues(text).map((h) => h.suggestion);
    assert.deepEqual(suggestions('Asbest dak weg? Wij komen.'), ['Asbestdak']);
    assert.deepEqual(suggestions('Pvc goot vervangen? Bel ons.'), ['Pvc-goot']);
    assert.deepEqual(suggestions('Hotel kamer met zicht.'), ['Hotelkamer']);
    assert.deepEqual(suggestions('Wij werken met een EPDM dak.'), ['EPDM-dak']);
    assert.deepEqual(suggestions('Wij vieren ons 10 jarig bestaan met een 3 daagse reis voor een 20 tal klanten.'), ['10-jarig', '3-daagse', '20-tal']);
    assert.deepEqual(suggestions('Met 5 jarige ervaring en 1800 tal stuks.'), ['5-jarige', '1800-tal']);
    assert.deepEqual(suggestions('Naar Zuid Afrika. Daarna de Republiek Zuid Afrika en Noord Brabant.'), ['Zuid-Afrika', 'Zuid-Afrika', 'Noord-Brabant']);
    assert.deepEqual(suggestions('- Bezoek Nieuw Zeeland'), ['Nieuw-Zeeland']);
  });

  it('names the written form of a small number', () => {
    const explain = (text: string) => findDutchSpellingIssues(text)[0].explanation;
    assert.match(explain('Een 10 daagse reis.'), /tiendaagse/);
    assert.match(explain('Een 20 tal mensen.'), /twintigtal/);
    assert.match(explain('Een 2 uurs durende rit.'), /twee-uurs/);
    assert.doesNotMatch(explain('Een 24 uurs dienst.'), /In letters/);
  });

  it('keeps headings, code, protected terms, and line breaks out', () => {
    const text = '# Ons asbest dak\n\n`hotel kamer` en ```reis bureau``` zijn code. Een asbest\ndak en een hotel\r\nkamer, Zuid\nAfrika, 10\ndaagse.';
    assert.deepEqual(findDutchSpellingIssues(text), []);
    assert.deepEqual(findDutchSpellingIssues('Wij kopen bij hotel kamer en Zuid Afrika nu.', { protectedTerms: ['hotel kamer', 'Zuid Afrika'] }), []);
  });

  it('reports a pair inside prose in a table cell or list item', () => {
    const text = '| Een asbest dak weg |\n- Boek een hotel kamer.';
    assert.deepEqual(findDutchSpellingIssues(text).map((h) => h.suggestion), ['asbestdak', 'hotelkamer']);
  });

  it('stays fast on 200,000 characters of pairs and near pairs', () => {
    const fill = (unit: string) => unit.repeat(Math.ceil(200_000 / unit.length)).slice(0, 200_000);
    const units = [
      'een hotel kamer, asbest dak, Zuid Afrika en 10 daagse reis ',
      'hotel kame asbest da Zuid Afrik 10 daags1 productie ',
      'Wij Zuid Afrika ', 'per hotel kamer ', '| asbest dak ', ' '.repeat(300) + 'asbest dak', '1 '.repeat(50),
    ];
    for (const unit of units) {
      const text = fill(unit);
      const start = performance.now();
      findDutchSpellingIssues(text);
      assert.ok(performance.now() - start < 2000, `${unit.slice(0, 30)}: ${Math.round(performance.now() - start)} ms`);
    }
  });
});

const client = new Client({ name: 'dutch-compounds-test', version: '1.0.0' });

async function call(tool: string, args: Record<string, unknown>): Promise<string> {
  const result = await client.callTool({ name: tool, arguments: args });
  const out = (result.content as Array<{ text?: string }>).map((item) => item.text).join('\n');
  assert.ok(!result.isError, out);
  return out;
}

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

describe('the word check accepts every suggestion', { timeout: 120000 }, () => {
  before(async () => {
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/cli.ts'],
      cwd: path.resolve(__dirname, '..'),
      stderr: 'pipe',
    }));
  });
  after(async () => { await client.close(); });

  // With a capital too, as at the start of a sentence.
  const forms = [...new Set(CASES.flatMap(([, correct]) => [correct, capital(correct)]))];

  it('check_dutch_text knows them all', async () => {
    const out = await call('check_dutch_text', { text: forms.map((f) => `Hier staat ${f} nu.`).join('\n') });
    assert.match(out, / 0 unknown words\./, out);
    assert.match(out, /^0 rule findings/m, out);
  });

  it('validate_dutch_word accepts them', async () => {
    const sample = ['bedrijfswagen', 'Privé-eigendom', 'asbestdak', 'Bitumendaken', 'roofingdakbedekking', 'pannendak', 'EPDM-dak', 'pvc-goten',
      'PIR-dakplaat', 'Frans-Polynesische', 'Zuid-Afrika', '24-uurs', '2-persoons', '10-daagse', '3-jarige', '20-tal', 'E-mailadres', 'antidoorval'];
    for (const word of sample) assert.match(await call('validate_dutch_word', { word }), /is spelled correctly/, word);
  });

  it('the separate first part of a wrong form stays unknown', async () => {
    assert.match(await call('check_dutch_text', { text: 'Een bedrijfs wagen.' }), /- bedrijfs /);
  });
});
