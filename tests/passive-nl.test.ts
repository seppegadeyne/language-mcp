import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeProse } from '../src/prose.js';
import { detectPassives } from '../src/passive.js';
import { STRONG_PARTICIPLE_BASES, isStrongParticiple } from '../src/dutch-participles.js';

/** "aux participle" per finding. */
const found = async (text: string): Promise<string[]> =>
  (await detectPassives(analyzeProse(text).sentences)).map((h) => `${h.aux} ${h.participle}`.toLowerCase());

/** One test per sentence: the expected findings, [] for none. */
function cases(name: string, hits: [string, ...string[]][], misses: string[]): void {
  describe(name, () => {
    it('reports', async () => {
      for (const [text, ...expected] of hits) assert.deepEqual(await found(text), expected, text);
    });
    it('does not report', async () => {
      for (const text of misses) assert.deepEqual(await found(text), [], text);
    });
  });
}

cases('weak participles: the -e form decides', [
  ['De tent wordt geplaatst.', 'wordt geplaatst'],
  ['De factuur wordt morgen betaald.', 'wordt betaald'],
  ['De vloer wordt eerst gezet.', 'wordt gezet'],
  ['Het bedrag wordt vergroot.', 'wordt vergroot'],
  ['De klant werd veroordeeld.', 'werd veroordeeld'],
  ['De lamp wordt omgezet.', 'wordt omgezet'],
  ['De tank wordt nagevuld.', 'wordt nagevuld'],
  ['De tijd wordt goed besteed.', 'wordt besteed'],
  ['U wordt morgen gecontacteerd.', 'wordt gecontacteerd'],
  ['De staking wordt afgekondigd.', 'wordt afgekondigd'],
  ['Elke fout wordt gelogd.', 'wordt gelogd'],
], [
  'Hij is agent bij ons.',
  'Het is ontbijt voor twee.',
  'Dat is gewicht in de schaal.',
  'Dit is onderhoud aan het dak.',
  'Er is opstand in de stad.',
  'Dit is resultaat van hard werk.',
  'Dat is beleid van de firma.',
  'Dit is gebied van de gemeente.',
  'Hier is bericht van de buren.',
  'Dat is overgewicht.',
]);

cases('strong participles: closed list', [
  ['Hij wordt aangevallen.', 'wordt aangevallen'],
  ['De belofte wordt nagekomen.', 'wordt nagekomen'],
  ['De groep wordt uitgesloten.', 'wordt uitgesloten'],
  ['De zieke wordt opgenomen.', 'wordt opgenomen'],
  ['Het middel wordt voorgeschreven.', 'wordt voorgeschreven'],
  ['Het werk wordt gedaan.', 'wordt gedaan'],
  ['De dader wordt gezien.', 'wordt gezien'],
  ['De brief is verzonden.', 'is verzonden'],
], [
  'Wij zijn hier om dozen te bewaren.',
  'Het is lastig vergelijken.',
  'Dat is snel verwijderen.',
  'Dit is een geplaatste order.',
  'Dat is een verhuurde woning.',
  'Het is morgen vroeg.',
  'Wij zijn blij u te ontvangen.',
]);

cases('clause boundaries', [
  ['De kraan is gemaakt, zegt de buur.', 'is gemaakt'],
  ['Waar de haken voor zijn gemaakt, weet niemand.', 'zijn gemaakt'],
  ['De ramen waar de platen voor zijn besteld liggen klaar.', 'zijn besteld'],
  ['Is dat al geregeld?', 'is geregeld'],
  ['De zaal wordt na het feest door de ploeg schoongemaakt.', 'wordt schoongemaakt'],
  ['De lijst wordt, denk ik, goed. De rest wordt gewist.', 'wordt gewist'],
], [
  'Dat is jammer, verbouwd of niet.',
  'Het is koud; betaald parkeren mag hier.',
  'Dit is nieuw: verzegeld glas.',
  'De man met zijn gewicht van honderd kilo.',
  'Zij fietst met zijn gekregen fiets.',
  'Dit is een gesloten systeem.',
  'Het is mijn gebroken arm.',
  'Zij heeft zijn rekening betaald.',
  'Het is leuk, maar betaald werk lijkt het niet.',
  'Hij is ziek en opgenomen.',
  'Zij wordt boos omdat hij betaald heeft.',
  'Dat wordt lastig als je niet betaald hebt.',
]);

cases('looking back', [
  ['Dit is de app die vaak gebruikt wordt.', 'wordt gebruikt'],
  ['De spullen die door ons geleverd zijn staan klaar.', 'zijn geleverd'],
  ['Ik weet niet waar de kast geplaatst kan worden.', 'worden geplaatst'],
  ['Alles wat hier geregeld moet worden staat vast.', 'worden geregeld'],
  ['Als de deur gesloten is, gaat het alarm aan.', 'is gesloten'],
  ['Het hout dat gezaagd wordt is nat.', 'wordt gezaagd'],
  ['De vloer moet geschuurd worden.', 'worden geschuurd'],
  ['De brief wordt verzonden worden.', 'wordt verzonden'],
], [
  'De gasten die gekomen zijn blijven eten.',
  'Zij weten dat het verplicht is.',
  'Alle mensen die betrokken zijn krijgen post.',
  'De gewonden zijn moe.',
  'Als je hebt geboekt zijn de kosten laag.',
  'De oproep om te vergeten is vreemd.',
  'Na het eten, zijn wij moe.',
]);

cases('fixed adjectives and active perfects after zijn', [
  ['Het loket is gesloten.', 'is gesloten'],
  ['De zaak is bekend gemaakt.', 'is gemaakt'],
  ['U wordt verplicht om te komen.', 'wordt verplicht'],
  ['De soep wordt vers bereid.', 'wordt bereid'],
  ['Uw gegevens worden beperkt bewaard.', 'worden beperkt'],
  ['De actie wordt gericht op jongeren.', 'wordt gericht'],
], [
  'Dit is geschikt voor kinderen.',
  'Het adres is bekend.',
  'Een helm is verplicht.',
  'Het klimaat is gematigd.',
  'Wij zijn gewend aan drukte.',
  'Zij is bereid om te helpen.',
  'De ruimte is beperkt.',
  'Hij is bevoegd en gehuwd.',
  'Wij zijn gevestigd in Gent.',
  'Ben je geïnteresseerd?',
  'De groei is gegroeid. Ze zijn gekomen. Hij is gebleven. Het is begonnen.',
  'Dit wordt bekend.',
]);

describe('passive kinds', () => {
  it('keeps high for worden and low for zijn', async () => {
    const hits = await detectPassives(analyzeProse('De weg wordt geveegd. De weg is geveegd.').sentences);
    assert.deepEqual(hits.map((h) => [h.kind, h.confidence]), [['word-passive', 'high'], ['zijn-passive', 'low']]);
  });
});

describe('strong participle list', () => {
  it('holds at least 150 unique base forms, each accepted', () => {
    assert.equal(new Set(STRONG_PARTICIPLE_BASES).size, STRONG_PARTICIPLE_BASES.length);
    assert.ok(STRONG_PARTICIPLE_BASES.length >= 150);
    for (const w of STRONG_PARTICIPLE_BASES) assert.ok(isStrongParticiple(w), w);
  });
  it('rejects infinitives and inflected forms', () => {
    for (const w of ['bewaren', 'vergelijken', 'verwijderen', 'geplaatsten', 'morgen', 'geweest', 'geven']) assert.equal(isStrongParticiple(w), false, w);
  });
});
