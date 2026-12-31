// The correct sentences are the real test: these patterns hardly occur in text, so
// zero findings on a corpus proves nothing. All sentences are invented.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { findDutchGrammar, findEnglishGrammar } from '../src/closed-grammar';

const CASES: Record<string, { wrong: Array<[text: string, matched: string, suggestion: string]>; correct: string[] }> = {
  'nl-verb-hij-stem': {
    wrong: [
      ["Hij word boos als de trein te laat is.", "Hij word", "Hij wordt"],
      ["De klant wordt morgen gebeld, maar hij vind dat te laat.", "hij vind", "hij vindt"],
      ["Zij vind de offerte te duur.", "Zij vind", "Zij vindt"],
      ["Mijn collega zegt dat zij word overgeplaatst naar Gent.", "zij word", "zij wordt"],
      ["Ze vind het een goed idee.", "Ze vind", "Ze vindt"],
      ["Daarna belt de aannemer haar op en ze word dan op de hoogte gebracht.", "ze word", "ze wordt"],
      ["Als hij vind dat het beter kan, zegt hij dat.", "hij vind", "hij vindt"],
      ["Waarom hij word overgeslagen, weet niemand.", "hij word", "hij wordt"],
    ],
    correct: [
      "Als hij Word gebruikt, loopt de opmaak altijd fout.",
      "Net als hij vind ik dat de vergadering te lang duurt.",
      "Zo groot als zij word ik nooit.",
      "Even oud als hij word je pas volgend jaar.",
      "Net als ze vind je dat waarschijnlijk overdreven.",
      "Als ik de sleutels zoek en ze vind, bel ik je meteen.",
      "Ik hoop dat ik ze vind voor het donker wordt.",
      "Als ’k ze vind, laat ik het direct weten.",
      "Mooi zijn ze vind ik niet, maar wel stevig.",
      "Ik zie ze niet vaak, maar als ik ze vind, geef ik een seintje.",
      "Rijker dan zij word je er niet van.",
      "Zowel hij als zij vind ik geschikt voor de functie.",
      "Zij aan zij word je sterker.",
      "De campagne is goedkoop en volgens hem levert ze word of mouth op.",
      "Doe zoals hij: word lid van de vereniging.",
      "Daar staat hij. Word jij ook zo zenuwachtig?",
      "Hij wordt boos als de trein te laat is.",
      "Zij vindt de offerte te duur.",
      "Ze vindt het een goed idee.",
      "Wordt hij volgende maand echt veertig?",
      "Vindt zij dat ook?",
      "Hij vond het huis te klein en zij werd er stil van.",
      "Wat hij ervan vindt, weet ik niet.",
      "Omdat zij wordt overgeplaatst, zoeken we een vervanger.",
      "Ze worden morgen verwacht en ze vinden de weg zelf wel.",
      "In de mail stond letterlijk \"hij word ontslagen\", met de fout erbij.",
      "Hij vindt het hartstikke leuk en zij wordt er ook blij van.",
      "Ze vindt het plezant dat hij wordt uitgenodigd.",
      "Zeg het tegen hem of tegen ze; vind je dat lastig, mail dan.",
      "## Hoe hij wordt wie hij is",
    ],
  },
  'nl-verb-gebeurd-er': {
    wrong: [
      ["Wat gebeurd er als ik te laat betaal?", "Wat gebeurd er", "Wat gebeurt er"],
      ["Ik vraag me af: wat gebeurd er met mijn gegevens?", "wat gebeurd er", "wat gebeurt er"],
      ["Maar wat gebeurd er eigenlijk tijdens zo’n keuring?", "wat gebeurd er", "wat gebeurt er"],
      ["WAT GEBEURD ER NU?", "WAT GEBEURD ER", "WAT GEBEURT ER"],
      ["En wat gebeurd er dan met de oude dakpannen?", "wat gebeurd er", "wat gebeurt er"],
      ["Wat gebeurd er wanneer de stroom uitvalt?", "Wat gebeurd er", "Wat gebeurt er"],
      ["Je vraagt je misschien af wat gebeurd er na de bestelling.", "wat gebeurd er", "wat gebeurt er"],
    ],
    correct: [
      "Wat gebeurt er als ik te laat betaal?",
      "Wat is er gebeurd?",
      "Vertel eens wat er gebeurd is.",
      "Wat gebeurd is, is gebeurd.",
      "Wat er gisteren gebeurd is, mag nooit meer voorkomen.",
      "Er is niets gebeurd.",
      "Weet jij wat er gebeurt als de stroom uitvalt?",
      "Wat gebeurde er toen?",
      "Is er iets gebeurd?",
      "Het is gebeurd, er valt niets meer aan te doen.",
      "Wat gebeurd is, daar praten we niet meer over.",
      "Alles wat gebeurd is, staat in het verslag.",
      "Wat er ook gebeurt, wij blijven bereikbaar.",
      "Gebeurt er nog iets vandaag?",
      "Dat is nu eenmaal gebeurd. Er komt een nieuwe afspraak.",
      "Wat zou er gebeurd zijn zonder dat alarm?",
      "Wat gebeurt er met mijn gegevens?",
      "Zo gezegd, zo gebeurd: er stond een uur later een monteur voor de deur.",
      "Wat er gebeurd was, wist niemand precies.",
      "Wat gebeurd is erger dan we dachten.",
      "Hoe is dat gebeurd en wat gebeurt er nu?",
      "Amai, wat is er hier gebeurd?",
      "Wat gebeurd is, kan er niet meer uit.",
      "Hij weet niet wat gebeurd\nEr staat niets over in het verslag.",
    ],
  },
  'nl-verb-ik-t': {
    wrong: [
      ["Ik wordt morgen opgehaald.", "Ik wordt", "Ik word"],
      ["Ik vindt dat een goed voorstel.", "Ik vindt", "Ik vind"],
      ["Ze vraagt hoe ik wordt geholpen.", "ik wordt", "ik word"],
      ["Hij weet dat ik vindt dat het beter kan.", "ik vindt", "ik vind"],
      ["Het regent, maar ik wordt niet nat.", "ik wordt", "ik word"],
      ["Dat is precies wat ik vindt.", "ik vindt", "ik vind"],
      ["Bel me even, want ik wordt daar zenuwachtig van.", "ik wordt", "ik word"],
      ["Eerlijk gezegd, ik vindt het te duur.", "ik vindt", "ik vind"],
      ["Omdat ik wordt overgeplaatst, zoek ik een nieuwe woning.", "ik wordt", "ik word"],
      ["- Ik vindt de nieuwe site duidelijker.", "Ik vindt", "Ik vind"],
    ],
    correct: [
      "Net als ik vindt zij dat de prijs te hoog is.",
      "Wie ben ik vindt u op de pagina over ons team.",
      "Even oud als ik wordt hij pas in december.",
      "Groter dan ik wordt ze waarschijnlijk niet.",
      "Iemand zoals ik vindt daar niet snel werk.",
      "Iedereen behalve ik vindt het een goed plan.",
      "Mijn broer of ik wordt de nieuwe voorzitter.",
      "Het woord ik wordt in het Nederlands met een kleine letter geschreven.",
      "De ik wordt in deze roman nooit bij naam genoemd.",
      "Dat denk ik wordt nog een lastige klus.",
      "Mensen als ik wordt zelden iets gevraagd.",
      "Wie het beter weet dan ik wordt vriendelijk verzocht zich te melden.",
      "Een vrouw zoals ik vindt overal haar weg.",
      "Het nummer Jij en ik wordt vaak gedraaid op bruiloften.",
      "Net als\nik vindt zij dat te duur.",
      "Niet ik, maar mijn buurman wordt daar rijk van.",
      "Ik word morgen opgehaald.",
      "Ik vind dat een goed voorstel.",
      "Ze vraagt hoe ik word geholpen.",
      "Word ik nog teruggebeld?",
      "Dat vind ik ook.",
      "Als ik word gevraagd, zeg ik ja.",
      "Hij wordt boos en ik word er moe van.",
      "Wat ik vind, vindt hij niet belangrijk.",
      "Ge weet dat ik vind dat het goed is.",
      "In het verslag stond \"ik wordt\", en dat hebben we verbeterd.",
      "Dat ben ik. Vindt u het een goede foto?",
      "Het Ik wordt volgens die theorie gevormd in de kindertijd.",
    ],
  },
  'en-more-then-number': {
    wrong: [
      ["The repair took more then 3 hours.", "more then", "more than"],
      ["Less then 10 percent of visitors click that button.", "Less then", "Less than"],
      ["We have more then twenty years of experience.", "more then", "more than"],
      ["The plan costs less then $5 a month.", "less then", "less than"],
      ["There were more then a hundred people in the room.", "more then", "more than"],
      ["No more then two guests per room.", "more then", "more than"],
      ["The page loads in less then 2 seconds.", "less then", "less than"],
      ["It weighs more then 40 pounds.", "more then", "more than"],
      ["More then one answer can be correct.", "More then", "More than"],
      ["The course lasts more then twenty-five weeks.", "more then", "more than"],
    ],
    correct: [
      "If you need more, then ten people can help.",
      "It cost less then 10 years ago.",
      "If you need more then ten people can help.",
      "When the kids want more then two of us go to the store.",
      "Until we know more then 2 of us will stay.",
      "We had less then; 20 years later we have plenty.",
      "Do ten more then 10 more after a short rest.",
      "We talked some more then two of them left.",
      "Play it once more then two songs from the new album.",
      "He was earning more then. Ten years later he retired.",
      "Sir Thomas More then 51 years old gave up his post.",
      "I trusted him less then one day he surprised me.",
      "Read a few pages more, then 20 minutes of rest.",
      "Prices were lower and people bought more then 5 years later demand fell.",
      "First we add more then 2 minutes of stirring.",
      "Back then 10 dollars bought more.",
      "We need more. Then 10 minutes later the bus came.",
      "She weighed less then than she does now.",
      "It was better then.",
      "Nevertheless then 10 people showed up.",
      "Add a cup of sugar or more to taste, then 2 eggs.",
      "They wanted more and then 10 minutes passed.",
      "More or less, then, 10 people agreed.",
      "Is it more? Then 12 is the answer.",
      "The repair took more than 3 hours.",
      "Less than 10 percent of visitors click that button.",
      "More than one answer can be correct.",
      "He typed \"more then 5\" by mistake.",
    ],
  },
  'en-plug-ins': {
    wrong: [
      ["Update all plug ins before you upgrade.", "plug ins", "plug-ins"],
      ["The site uses twelve plug ins.", "plug ins", "plug-ins"],
      ["Plug ins can slow down a page.", "Plug ins", "Plug-ins"],
      ["Which plug ins do you recommend?", "plug ins", "plug-ins"],
      ["Old plug ins are a security risk.", "plug ins", "plug-ins"],
      ["We removed the plug ins, and the page loaded faster.", "plug ins", "plug-ins"],
      ["Check that your plug ins and themes are current.", "plug ins", "plug-ins"],
    ],
    correct: [
      "He plugs in the charger every night.",
      "This guide covers the spark plug ins and outs.",
      "Learn the plug ins & outs of rewiring.",
      "Update all plug-ins before you upgrade.",
      "Plug in the router and wait a minute.",
      "The plugin is free.",
      "Which plugins do you recommend?",
      "Just plug in your phone.",
      "You can plug INS data into the report.",
      "Plug it in and turn it on.",
      "The plug is in the wall.",
      "She plugged in the lamp.",
      "Plugging in takes a second.",
      "Pull the plug. Ins and outs are labeled on the back.",
      "A plug-in hybrid uses less gas.",
      "Earplug inserts come in three sizes.",
      "Plug in, sit back, and relax.",
      "Our plug-ins page lists every add-on.",
      "Don’t plug in two heaters on one outlet.",
      "The plug insulation was cracked.",
      "Check the plug inside the panel.",
      "Each plug installs in seconds.",
      "- Plug in the cable",
      "The unit has two plug inserts and one cable.",
      "Is the heater plugged in?",
      "Search for \"plug ins\" in the old docs.",
    ],
  },
  'en-doubled-the': {
    wrong: [
      ["Send the the invoice today.", "the the", "the"],
      ["The the meeting starts at nine.", "The the", "The"],
      ["We met at the the front desk.", "the the", "the"],
      ["Open the door and check the the lock.", "the the", "the"],
      ["Most of the the work is done.", "the the", "the"],
      ["Please read the the terms before you sign.", "the the", "the"],
      ["She is the the best person for the job.", "the the", "the"],
    ],
    correct: [
      "Call the The Hague office tomorrow.",
      "The band The The played here in 1989.",
      "He read the The New York Times review.",
      "We toured the The Dalles area in Oregon.",
      "He joined the The Economist staff in May.",
      "Articles: a, an, the\nthe is used for known things.",
      "The, the most common English word, appears twice here.",
      "She said the... the house was sold.",
      "The typo \"the the\" is easy to miss.",
      "Send the invoice today.",
      "Fix the roof, then the gutters.",
      "The more the merrier.",
      "Is that the theme you picked?",
      "Meet the then president of the board.",
      "They went to the theater.",
      "Both the Netherlands and the Philippines take the article.",
      "At the theme park, the lines were short.",
      "Other, the, then: sort these words.",
      "Put the lathe the right way up.",
      "That is the theory.",
      "Was it the them-versus-us tone?",
      "I like the tea the way you make it.",
      "Did the other the students ignore answer?",
    ],
  },
};

const find = (id: string, text: string) => (id.startsWith('nl-') ? findDutchGrammar(text) : findEnglishGrammar(text));

describe('closed grammar patterns', () => {
  for (const [id, { wrong, correct }] of Object.entries(CASES)) {
    it(`${id}: reports the errors at the right place`, () => {
      for (const [text, matched, suggestion] of wrong) {
        const hits = find(id, `Voltiq.\n\n${text}`).filter((h) => h.ruleId === id);
        assert.deepEqual(hits.map((h) => [h.matched, h.suggestion]), [[matched, suggestion]], text);
        assert.equal(`Voltiq.\n\n${text}`.slice(hits[0].index, hits[0].end), matched);
      }
    });
    it(`${id}: leaves ${correct.length} correct sentences alone`, () => {
      assert.ok(correct.length >= 20);
      for (const text of correct) assert.deepEqual(find(id, text), [], text);
    });
  }

  it('leaves alone what the review of the first build found', () => {
    for (const text of [
      'Net als hij vind ook ik dat het beter kan.', 'Zoals hij vind ikzelf dat het beter kan.', 'Net als hij vind\nik dat het kan.',
      'Als ik de facturen van o.a. 2023 zoek en ze vind, bel ik je.', 'Ik bel je zodra ik\nze vind.', 'Als ‘k ze vind, bel ik.',
      'In de les maken ze word clouds.', 'Zoek ze vind ze koop ze', 'Zij vind je overal.',
      'Het ik is niet vast. Dat ik wordt gevormd in de kindertijd.', 'De verteller is een ik. Die ik wordt nooit genoemd.', 'Ik wordt wij.',
    ]) assert.deepEqual(findDutchGrammar(text), [], text);
    for (const text of [
      'Do twelve more then 10 slow ones.', 'Do a few more then 10 slow ones.', 'Hold for 10 seconds more then 20 push-ups.',
      'Tap more then 2-step verification.', 'He bought more then 40 years back.', 'All plug ins/outs are labeled.', 'Check the plug ins, outs, and grounds.',
    ]) assert.deepEqual(findEnglishGrammar(text), [], text);
  });

  it('finds common errors that a wider guard would hide', () => {
    const nl = (text: string) => findDutchGrammar(text).map((h) => h.suggestion);
    assert.deepEqual(nl('Hij vind je leuk.'), ['Hij vindt']);
    assert.deepEqual(nl('Ik denk dat ze vind dat het kan.'), ['ze vindt']);
    assert.deepEqual(nl('Ik hoop dat ze word aangenomen.'), ['ze wordt']);
    assert.deepEqual(nl('Als hij vind dat het beter kan, zegt hij het.'), ['hij vindt']);
    assert.deepEqual(nl('Als ik wordt gebeld, neem ik op.'), ['ik word']);
    const en = (text: string) => findEnglishGrammar(text).map((h) => h.suggestion);
    assert.deepEqual(en('You should drink no more then 2 cups.'), ['more than']);
    assert.deepEqual(en('We have more then ten years of experience.'), ['more than']);
  });

  it('leaves out the patterns that fire on correct sentences', () => {
    for (const text of ['Wat we hadden hadden we zelf gebouwd.', 'Je checkt in in je hotel.', 'In het deze week verschenen rapport staat alles.',
      'Wij geven u raad.', 'Die we hun hebben beloofd.', 'Zoals wij heeft hij een dak.']) assert.deepEqual(findDutchGrammar(text), [], text);
    for (const text of ['Does it have a roof?', 'It was better then.']) assert.deepEqual(findEnglishGrammar(text), [], text);
  });

  it('skips protected terms, code, and quotations', () => {
    assert.deepEqual(findDutchGrammar('Het lied Hij word is oud.', ['Hij word']), []);
    assert.deepEqual(findDutchGrammar('Schrijf niet "hij word" of `hij word`.'), []);
    assert.deepEqual(findEnglishGrammar('Search for "the the" and `plug ins`.'), []);
  });

  it('stays linear on long input', () => {
    for (const unit of ['hij word ', 'ik wordt ', 'wat gebeurd er ', 'more then ten ', 'the the ', 'plug ins ', 'ik en ze vind ']) {
      const text = unit.repeat(Math.ceil(200_000 / unit.length));
      const start = performance.now();
      findDutchGrammar(text);
      findEnglishGrammar(text);
      assert.ok(performance.now() - start < 5000, `${unit}: ${Math.round(performance.now() - start)} ms`);
    }
  });
});
