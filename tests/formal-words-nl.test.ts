// Every formal word or phrase: a sentence that uses it, the plain version, and
// sentences where the same letters are ordinary Dutch. All sentences are invented.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { findB1Hits } from '../src/b1rules';
import { FORMAL_RULES } from '../src/formal-words-nl';

const CASES: Array<[formal: string, plain: string, ordinary: string[]]> = [
  ["Indien u vragen hebt, kunt u ons bellen.", "Als u vragen hebt, kunt u ons bellen.", ["U kunt uw aanvraag online indienen."]],
  ["U dient dit formulier op tijd terug te sturen.", "U moet dit formulier op tijd terugsturen.", ["Deze knop dient om het toestel uit te schakelen.", "De kelder dient als opslagruimte en is te klein voor een bureau.", "Er dient zich een nieuwe kans aan om te groeien.", "Het personeel dient het ontbijt op vanaf zeven uur.", "Wij dienen uw aanvraag in en proberen u snel te helpen.", "Vergeet niet uw aanvraag in te dienen en te ondertekenen."]],
  ["U betaalt middels een overschrijving.", "U betaalt met een overschrijving.", ["De middelste knop zet het toestel aan."]],
  ["Wij leveren tafels alsmede stoelen.", "Wij leveren tafels en stoelen.", ["Als ook de tweede poging mislukt, bellen wij u."]],
  ["Wij bellen u teneinde een afspraak te maken.", "Wij bellen u om een afspraak te maken.", ["Onze voorraad loopt ten einde.", "Wij waren ten einde raad."]],
  ["Hebt u vragen inzake uw bestelling?", "Hebt u vragen over uw bestelling?", ["Zij is goed thuis in zaken als boekhouding."]],
  ["U krijgt bericht omtrent de levering.", "U krijgt bericht over de levering.", ["Het huis is gebouwd omtrent 1900."]],
  ["Hieromtrent ontvangt u nog een e-mail.", "Hierover ontvangt u nog een e-mail.", []],
  ["Wij sturen u informatie aangaande de garantie.", "Wij sturen u informatie over de garantie.", []],
  ["Controleer hetgeen u hebt ingevuld.", "Controleer wat u hebt ingevuld.", []],
  ["Wij hebben uw betaling reeds ontvangen.", "Wij hebben uw betaling al ontvangen.", ["Het gereedschap ligt klaar."]],
  ["U kunt tevens online betalen.", "U kunt ook online betalen.", []],
  ["De kans is klein doch niet uitgesloten.", "De kans is klein maar niet uitgesloten.", []],
  ["U kunt uw abonnement te allen tijde opzeggen.", "U kunt uw abonnement altijd opzeggen.", ["Wij hebben te allen tafels extra stoelen gezet."]],
  ["Lees de handleiding alvorens u het toestel aanzet.", "Lees de handleiding voordat u het toestel aanzet.", []],
  ["Ten gevolge van de storm is de winkel gesloten.", "Door de storm is de winkel gesloten.", ["Dat heeft grote gevolgen voor de planning."]],
  ["Stuur het formulier naar de desbetreffende afdeling.", "Stuur het formulier naar de betrokken afdeling.", []],
  ["In het onderhavige geval betaalt u niets.", "In dit geval betaalt u niets.", []],
  ["De bovengenoemde prijzen zijn inclusief btw.", "Deze prijzen zijn inclusief btw.", []],
  ["De schade is dusdanig groot dat herstellen niet loont.", "De schade is zo groot dat herstellen niet loont.", ["De functie als zodanig blijft bestaan."]],
  ["Aangezien het product op is, leveren wij later.", "Omdat het product op is, leveren wij later.", ["Hij werd aangezien voor de eigenaar.", "Wij hebben het lang genoeg aangezien."]],
  ["Vermits de winkel verbouwd wordt, is de ingang verplaatst.", "Omdat de winkel verbouwd wordt, is de ingang verplaatst.", []],
  ["Ingeval u niet thuis bent, laten wij een bericht achter.", "Als u niet thuis bent, laten wij een bericht achter.", ["Neem voor het geval dat een paraplu mee.", "In elk geval bellen wij u terug."]],
  ["Alhoewel de zaal klein is, passen er vijftig mensen in.", "Hoewel de zaal klein is, passen er vijftig mensen in.", []],
  ["Wij sturen een herinnering opdat u de afspraak niet vergeet.", "Wij sturen een herinnering zodat u de afspraak niet vergeet.", ["Let op dat u de juiste maat kiest."]],
  ["Zodoende bespaart u elke maand geld.", "Zo bespaart u elke maand geld.", []],
  ["De levering is dientengevolge vertraagd.", "De levering is daardoor vertraagd.", []],
  ["De winkel is bijgevolg op maandag gesloten.", "De winkel is dus op maandag gesloten.", []],
  ["Desondanks blijven wij elke dag open.", "Toch blijven wij elke dag open.", []],
  ["Het toestel is nochtans eenvoudig te bedienen.", "Het toestel is toch eenvoudig te bedienen.", []],
  ["U kunt eveneens telefonisch reserveren.", "U kunt ook telefonisch reserveren.", []],
  ["Wij ontvangen gaarne uw reactie.", "Wij ontvangen graag uw reactie.", []],
  ["Aanvankelijk leverden wij alleen in de regio.", "Eerst leverden wij alleen in de regio.", ["Het aanvankelijke plan is gewijzigd."]],
  ["Nadien ontvangt u de factuur.", "Daarna ontvangt u de factuur.", []],
  ["Wij hebben recentelijk onze prijzen aangepast.", "Wij hebben onlangs onze prijzen aangepast.", []],
  ["Wij zijn sedert 1995 actief in de regio.", "Wij zijn sinds 1995 actief in de regio.", []],
  ["Een herstelling duurt veelal een week.", "Een herstelling duurt vaak een week.", []],
  ["Wij werken hoofdzakelijk voor particulieren.", "Wij werken vooral voor particulieren.", []],
  ["Meld schade onverwijld aan onze klantendienst.", "Meld schade meteen aan onze klantendienst.", []],
  ["Wij nemen zo spoedig mogelijk contact met u op.", "Wij nemen zo snel mogelijk contact met u op.", []],
  ["U kiest zelf of u al dan niet een verzekering neemt.", "U kiest zelf of u wel of niet een verzekering neemt.", []],
  ["Uw bestelling staat gereed in de winkel.", "Uw bestelling staat klaar in de winkel.", ["Het gereedschap ligt klaar."]],
  ["Wij hebben een omvangrijk aanbod.", "Wij hebben een groot aanbod.", []],
  ["In verband met de feestdag zijn wij maandag gesloten.", "Door de feestdag zijn wij maandag gesloten.", ["Deze klacht staat niet in verband met de levering."]],
  ["Met het oog op uw veiligheid controleren wij elke fiets.", "Voor uw veiligheid controleren wij elke fiets.", []],
  ["U meet de ruimte met behulp van een meetlint.", "U meet de ruimte met een meetlint.", []],
  ["Gezien het feit dat de vraag groot is, raden wij aan vroeg te boeken.", "Omdat de vraag groot is, raden wij aan vroeg te boeken.", []],
  ["Door het feit dat wij zelf produceren, blijven de prijzen laag.", "Doordat wij zelf produceren, blijven de prijzen laag.", []],
  ["Ondanks het feit dat het regent, gaat de markt door.", "Hoewel het regent, gaat de markt door.", []],
  ["Op deze wijze bespaart u energie.", "Zo bespaart u energie.", ["Dat was een wijze beslissing."]],
  ["Wij leggen uit op welke wijze u kunt betalen.", "Wij leggen uit hoe u kunt betalen.", []],
  ["Lees meer over de wijze waarop wij werken.", "Lees meer over hoe wij werken.", ["Bij wijze van uitzondering leveren wij op zondag."]],
  ["Ten tijde van de verbouwing blijft de winkel open.", "Tijdens de verbouwing blijft de winkel open.", []],
  ["In de nabije toekomst openen wij een tweede winkel.", "Binnenkort openen wij een tweede winkel.", []],
  ["Het hotel ligt in de nabijheid van het station.", "Het hotel ligt in de buurt van het station.", []],
  ["Wij verzoeken u de factuur binnen 14 dagen te betalen.", "Wij vragen u de factuur binnen 14 dagen te betalen.", ["Uw verzoeken behandelen wij binnen vijf dagen.", "Op verzoek sturen wij een offerte.", "Hebt u een verzoek?"]],
  ["Wij trachten uw vraag binnen een dag te beantwoorden.", "Wij proberen uw vraag binnen een dag te beantwoorden.", ["Wij betrachten de nodige zorg."]],
  ["Wij pogen elke klant persoonlijk te helpen.", "Wij proberen elke klant persoonlijk te helpen.", ["Een tweede poging is gratis."]],
  ["Wij delen u mede dat uw bestelling klaar is.", "Wij laten u weten dat uw bestelling klaar is.", ["Lees de mededeling op onze website.", "Deze prijs is mede te danken aan ons team."]],
  ["Wij doen u de offerte deze week toekomen.", "Wij sturen u de offerte deze week.", ["Die eer komt haar toe.", "Uw aanvraag moet voor 1 april bij ons toekomen."]],
  ["Wij dragen zorg voor een snelle levering.", "Wij zorgen voor een snelle levering.", ["Zorg dat u uw pas bij u draagt.", "De verpleegkundigen dragen handschoenen in de zorg."]],
  ["Het hotel beschikt over een eigen parking.", "Het hotel heeft een eigen parking.", ["De rechter beschikt binnen zes weken.", "U kunt vrij over de tuin beschikken.", "U ontvangt de beschikking over twee weken."]],
  ["De cursus zal aanvangen op 3 mei.", "De cursus zal beginnen op 3 mei.", ["De kat vangt een muis aan de deur.", "Wij vangen het regenwater op."]],
  ["Deze isolatie bewerkstelligt een lagere energierekening.", "Deze isolatie zorgt voor een lagere energierekening.", []],
  ["U kunt het tegoed aanwenden voor een nieuwe bestelling.", "U kunt het tegoed gebruiken voor een nieuwe bestelling.", ["U kunt zich wenden tot onze klantendienst."]],
  ["De betaling geschiedt per overschrijving.", "De betaling gebeurt per overschrijving.", ["Lees de geschiedenis van ons bedrijf."]],
  ["U kunt het artikel binnen 30 dagen retourneren.", "U kunt het artikel binnen 30 dagen terugsturen.", ["Gebruik het retourformulier in de doos.", "Een retour is gratis."]],
  ["Gelieve het formulier volledig in te vullen.", "Vul het formulier volledig in.", []],
  ["Bent u woonachtig in Antwerpen?", "Woont u in Antwerpen?", []],
  ["U kunt de brochure gratis bekomen in onze winkel.", "U kunt de brochure gratis krijgen in onze winkel.", ["Hij is bekomen van de schrik.", "De maaltijd is mij slecht bekomen."]],
];

const matches = (i: number, text: string) => text.match(FORMAL_RULES[i].re) ?? [];

describe('formal words and wordy phrases (Dutch B1)', () => {
  it('has one case and one public source per rule', () => {
    assert.equal(CASES.length, FORMAL_RULES.length);
    for (const rule of FORMAL_RULES) assert.match(rule.source, /^https:\/\/(?:www\.vlaanderen\.be|onzetaal\.nl|taaladvies\.net)\//);
  });

  it('reports the formal sentence, not the plain one or the ordinary use', () => {
    CASES.forEach(([formal, plain, ordinary], i) => {
      const text = `Eerst een zin. ${formal}`;
      const hit = findB1Hits(text).find((h) => h.plain === FORMAL_RULES[i].plain);
      assert.ok(hit, formal);
      assert.equal(text.slice(hit.index, hit.index + hit.matched.length), hit.matched);
      for (const ok of [plain, ...ordinary]) assert.deepEqual([...matches(i, ok)], [], ok);
    });
  });

  it('finds split and inflected forms', () => {
    for (const [text, matched] of [
      ['Dient u het formulier vandaag nog terug te sturen?', 'Dient u het formulier vandaag nog terug te sturen'],
      ['Volg te allen tijde de regels.', 'te allen tijde'],
      ['Wij beschikken al jaren over twee magazijnen.', 'beschikken al jaren over'],
      ['De werken vangen op maandag aan.', 'vangen op maandag aan'],
    ]) assert.deepEqual(findB1Hits(text).map((h) => h.matched), [matched]);
  });

  it('keeps a phrase on one line and reports the longest phrase once', () => {
    assert.deepEqual(findB1Hits('De kast dient\n- om te stapelen\n- te sluiten').map((h) => h.matched), []);
    assert.deepEqual(findB1Hits('Gelet op het feit dat het regent, stoppen we.').map((h) => h.plain), ['omdat']);
  });

  it('skips a capitalized name in mid-sentence, not a sentence start', () => {
    assert.deepEqual(findB1Hits('Je wandelt bij Reeds Lookout.'), []);
    assert.deepEqual(findB1Hits('Reeds in mei begint het.').map((h) => h.matched), ['Reeds']);
  });

  it('stays linear on long input', () => {
    for (const unit of ['dient ', 'beschikt woord ', 'dienen de het een ', 'draagt vangt doet ', 'wat ']) {
      const start = performance.now();
      findB1Hits(unit.repeat(Math.ceil(200_000 / unit.length)));
      assert.ok(performance.now() - start < 3000, `${unit}: ${Math.round(performance.now() - start)} ms`);
    }
  });

  it('gives alternatives that fit for older rules', () => {
    const hits = (text: string) => findB1Hits(text).map((h) => `${h.matched} → ${h.plain}`);
    assert.deepEqual(hits('Wij creëren een plan. Het is gecreëerd.'), ['creëren → maken', 'gecreëerd → maken']);
    assert.deepEqual(hits('U moet zich realiseren dat uw betreffende dossier open blijft wegens ziekte.'), []);
    assert.deepEqual(hits('Dat klopt, aldus de directeur. Een krachtige, veelzijdige motor.'), []);
  });
});
