/**
 * Finnish plain-language rule data for check_finnish_b1_text. Patterns use Voikko base forms.
 *
 * Pattern tokens: a plain token is a base form (any analysis), `token!` needs every
 * analysis to have that base form, `=token` is an exact surface form (case-insensitive).
 * Punctuation between tokens is not part of a pattern (`=siinä =tapauksessa =että`
 * is written "siinä tapauksessa, että" in running text).
 *
 * The base forms of one analysis are its BASEFORM and, for a participle, the verb in the
 * first parentheses of WORDBASES (suoritettu -> suorittaa), so `suorittaa` also matches
 * `suoritettu` and `suoritetun`. A `=token` ending in a dot (`=ao.`) needs a dot right after
 * the word in the text. Without `loose` the tokens match consecutive words of one sentence;
 * with `loose: true` they match different words in any order, at most 4 positions apart.
 *
 * Case filter: a plain token may end in `@<sijamuoto>` (Voikko case names separated by `|`,
 * for example `toimenpide@sisatulento`) or `@any`. Without a suffix, every plain token after
 * the first in a `loose` rule needs nimento, omanto, or osanto (object cases), and every plain
 * token of a `reader-reference` rule needs nimento or omanto. An unknown word matches only
 * `=` tokens. When two hits overlap, the one with more tokens wins, then the earlier rule.
 *
 * Every hit is a review hint, not a verdict: a legal or technical text may need the term.
 * Alternatives and examples are original; sources are cited for the item or its class only.
 */
export type B1CategoryFi = 'jargon' | 'wordy' | 'hidden-verb' | 'filler' | 'idiom' | 'reader-reference';

export interface B1RuleFi {
  /** Stable ID: fi-<category>-<slug>, ASCII, e.g. fi-jargon-mikali. */
  id: string;
  category: B1CategoryFi;
  pattern: string;
  loose?: boolean;
  /** Plain alternative(s) in Finnish, short; several separated by " / ". */
  plain: string;
  /** English note for the report when the alternative depends on context. */
  note?: string;
  /** 'source' = a cited guide names this item or its class; 'editorial' = our own judgment. */
  basis: 'source' | 'editorial';
  /** URL of the guide (required when basis is 'source'). */
  source?: string;
  /** A natural Finnish sentence in which the pattern must match. */
  example: string;
  /** A natural Finnish sentence with similar wording that must NOT match (required for every `!` token and for short or ambiguous lemmas). */
  counterExample?: string;
}

// Kielitoimiston ohjepankki: koskien, liittyen, sisältäen as unclear postpositions.
const KKO_POSTPREP = 'https://kielitoimistonohjepankki.fi/ohje/post-ja-prepositiot-koskien-liittyen-sisaltyen-epaselvia-tulkintoja/';
// Kielitoimiston ohjepankki: noun style; general verbs suorittaa, tehdä, toteuttaa, tapahtua, edellyttää.
const KKO_SUBST = 'https://kielitoimistonohjepankki.fi/vk/ohjeita-saadoskieleen/substantiivityyli';
// Kielitoimiston ohjepankki, writer's checklist: verbs over action nouns; address the reader directly in instructions.
const KKO_CHECK = 'https://kielitoimistonohjepankki.fi/vk/tekstien-parantamisen-lahtokohtia/tekstintekijan-tarkistuslista';
// Kotus column (2018): johtuen, riippuen, koskien, liittyen, sinällään blur the meaning.
const KOTUS_COL = 'https://kotus.fi/kolumni/hyvasta-kielesta-lukijan-palvelemiseen';
// Kotus column (2007): action nouns with placeholder verbs (tehdä päätös, toteuttaa korotus).
const KOTUS_SUBST = 'https://kotus.fi/kolumni/substantiivitaudin-oireita';
// Jukka Korpela, Nykyajan kielenopas 7.10: suorittaa, toteuttaa, tehdä + noun.
const JKORPELA = 'https://jkorpela.fi/kielenopas/7.10.html';
// Politiikasta.fi: a warning list of postposition-like words that mark stiff text.
const POLITIIKASTA = 'https://politiikasta.fi/olettaen-sen-kautta-viitaten-johdosta-taman-toimesta';
// Selkokeskus, Selkokielen mittari 2.0 criteria: loanwords, figures of speech, abbreviations.
const SELKO_CRIT = 'https://selkokeskus.fi/selkokieli/selkokielen-mittari/selkokielen-mittarin-ohjeet-ja-kriteerit/';

const READER_NOTE =
  'Hint only: in instructions and service copy, address the reader directly (voit, sinun, imperative). Third person is fine in terms and conditions, on sensitive topics, or when the text is about someone else.';
const NOUN_STYLE_NOTE = 'Keep the noun when it is a fixed term or carries a modifier that a verb cannot express.';
// Measured on the evaluation corpus (2026-12-07): these three fire more often in easy Finnish
// (selkokieli) than in standard text (päätös 0.41 against 0.10 per 1,000 words), because the
// noun there is the document or the official act itself.
const OFFICIAL_ACT_NOTE = 'Easy-Finnish texts use this wording too when the noun is the document or the official act itself; change it only when the verb alone says the same.';

export const B1_RULES_FI: B1RuleFi[] = [
  // --- jargon: officialese and bookish words ---------------------------------------------
  { id: 'fi-jargon-mikali', category: 'jargon', pattern: 'mikäli', plain: 'jos', basis: 'editorial',
    example: 'Mikäli et pääse paikalle, peru aikasi ajoissa.' },
  { id: 'fi-jargon-kyseinen', category: 'jargon', pattern: 'kyseinen', plain: 'tämä / se', basis: 'editorial',
    note: 'Or repeat the noun.',
    example: 'Täytä kyseinen lomake ja palauta se toimistoon.' },
  { id: 'fi-jargon-omata', category: 'jargon', pattern: 'omata!', plain: 'olla (jollakulla on)', basis: 'editorial',
    note: 'Forms shared with "oma" (omaa, omaan, omasi) are skipped.',
    example: 'Hakijan tulee omata hyvä suomen kielen taito.',
    counterExample: 'Voit käyttää palvelussa omaa pankkitunnustasi.' },
  { id: 'fi-jargon-omaava', category: 'jargon', pattern: 'omaava', plain: 'jolla on', basis: 'editorial',
    example: 'Etsimme hyvät vuorovaikutustaidot omaavaa myyjää.' },
  { id: 'fi-jargon-taten', category: 'jargon', pattern: 'täten', plain: '(jätä pois)', basis: 'editorial',
    example: 'Ilmoitamme täten, että myymälä on suljettu juhannuksena.' },
  { id: 'fi-jargon-oheinen', category: 'jargon', pattern: 'oheinen', plain: 'liitteenä oleva / tämä', basis: 'editorial',
    note: 'On a web page, point to the item itself: alla oleva, viereinen.',
    example: 'Täytä oheinen lomake ja lähetä se meille.' },
  { id: 'fi-jargon-ao', category: 'jargon', pattern: '=ao.', plain: 'asiaa hoitava / tämä', basis: 'source', source: SELKO_CRIT,
    note: 'Abbreviation of "asianomainen". Name the party or item instead.',
    example: 'Lähetä hakemus ao. viranomaiselle.' },
  { id: 'fi-jargon-ko', category: 'jargon', pattern: '=ko.', plain: 'tämä / se', basis: 'source', source: SELKO_CRIT,
    note: 'Abbreviation of "kyseessä oleva". Or repeat the noun.',
    example: 'Lisätietoja ko. tuotteesta saat asiakaspalvelustamme.' },
  { id: 'fi-jargon-em', category: 'jargon', pattern: '=em.', plain: 'nämä / edellä mainitut', basis: 'source', source: SELKO_CRIT,
    note: 'Abbreviation of "edellä mainittu". Write it out or repeat the noun.',
    example: 'Kaikki em. hinnat sisältävät arvonlisäveron.' },
  { id: 'fi-jargon-johtuen', category: 'jargon', pattern: '=johtuen', plain: 'vuoksi / takia / koska', basis: 'source', source: KOTUS_COL,
    note: 'A koska clause is usually the clearest: "remontista johtuen" → "koska tiloja remontoidaan".',
    example: 'Myymälä on suljettu remontista johtuen.' },
  { id: 'fi-jargon-liittyen', category: 'jargon', pattern: '=liittyen', plain: 'liittyvä / joka liittyy', basis: 'source', source: KKO_POSTPREP,
    note: 'A plain case form is often enough: "kysyttävää laskuun liittyen" → "kysyttävää laskusta".',
    example: 'Ota yhteyttä, jos sinulla on kysyttävää laskuun liittyen.' },
  { id: 'fi-jargon-koskien', category: 'jargon', pattern: '=koskien', plain: 'koskeva / joka koskee', basis: 'source', source: KKO_POSTPREP,
    note: 'A plain case form is often enough: "tietoa koskien aukioloaikoja" → "tietoa aukioloajoista". Ignore the hit when the word is the plural genitive of "koski" (rapids).',
    example: 'Saat pian lisätietoa koskien uusia aukioloaikoja.' },
  { id: 'fi-jargon-riippuen', category: 'jargon', pattern: '=riippuen', plain: 'mukaan', basis: 'source', source: KOTUS_COL,
    note: 'For example "tilanteesta riippuen" → "tilanteen mukaan".',
    example: 'Toimitusaika on tilanteesta riippuen 2–5 arkipäivää.' },
  { id: 'fi-jargon-sisaltaen', category: 'jargon', pattern: '=sisältäen', plain: 'ja siihen sisältyy / johon sisältyy', basis: 'source', source: KKO_POSTPREP,
    example: 'Paketin hinta on 49 euroa sisältäen toimituskulut.' },
  { id: 'fi-jargon-sinallaan', category: 'jargon', pattern: '=sinällään', plain: 'sinänsä / sellaisenaan', basis: 'source', source: KOTUS_COL,
    note: 'The word hides which of the two is meant; pick one.',
    example: 'Lomake kelpaa sinällään myös yritysasiakkaille.' },
  { id: 'fi-jargon-osalta', category: 'jargon', pattern: '=osalta', plain: 'esim. laskutuksen osalta → laskutuksessa', basis: 'source', source: POLITIIKASTA,
    note: 'A plain case form or the bare noun usually says the same.',
    example: 'Laskutuksen osalta käytäntö säilyy ennallaan.',
    counterExample: 'Vastaamme omalta osaltamme palvelun laadusta.' },
  { id: 'fi-jargon-puitteissa', category: 'jargon', pattern: '=puitteissa', plain: 'rajoissa / mukaan', basis: 'source', source: POLITIIKASTA,
    example: 'Toteutamme työn sovitun budjetin puitteissa.' },
  { id: 'fi-jargon-taholta', category: 'jargon', pattern: '=taholta', plain: 'esim. asiakkaiden taholta → asiakkailta', basis: 'source', source: POLITIIKASTA,
    example: 'Olemme saaneet asiakkaiden taholta paljon palautetta.' },
  { id: 'fi-jargon-toimesta', category: 'jargon', pattern: '=toimesta', plain: 'esim. järjestetään kaupungin toimesta → kaupunki järjestää', basis: 'source', source: POLITIIKASTA,
    note: 'Make the agent the subject of an active clause.',
    example: 'Tilaisuus järjestetään kaupungin toimesta.',
    counterExample: 'Hän erosi toimestaan viime vuonna.' },
  { id: 'fi-jargon-viitaten', category: 'jargon', pattern: '=viitaten', plain: 'esim. viitaten keskusteluumme → kuten sovimme', basis: 'source', source: POLITIIKASTA,
    example: 'Viitaten puhelinkeskusteluumme lähetämme tarjouksen liitteenä.' },
  { id: 'fi-jargon-anoa', category: 'jargon', pattern: 'anoa', plain: 'hakea', basis: 'editorial',
    note: 'Fixed in a few phrases (anoa armoa).',
    example: 'Voit anoa lisäaikaa maksulle verkkopalvelussa.' },
  { id: 'fi-jargon-anomus', category: 'jargon', pattern: 'anomus', plain: 'hakemus', basis: 'editorial',
    example: 'Lähetä anomus viimeistään 31.3.' },
  { id: 'fi-jargon-edesauttaa', category: 'jargon', pattern: 'edesauttaa', plain: 'auttaa / helpottaa / edistää', basis: 'editorial',
    example: 'Liikunta edesauttaa työkyvyn säilymistä.' },
  { id: 'fi-jargon-edella-mainittu', category: 'jargon', pattern: '=edellä mainittu', plain: 'tämä / se', basis: 'editorial',
    note: 'Or repeat the noun, so the reader does not have to look back.',
    example: 'Edellä mainitut ehdot koskevat kaikkia tilauksia.' },
  { id: 'fi-jargon-asianomainen', category: 'jargon', pattern: 'asianomainen', plain: 'asiaa hoitava / se, jota asia koskee', basis: 'editorial',
    note: 'Say who is meant.',
    example: 'Toimita hakemus asianomaiselle viranomaiselle.' },
  { id: 'fi-jargon-tiedustella', category: 'jargon', pattern: 'tiedustella', plain: 'kysyä', basis: 'editorial',
    example: 'Vapaita aikoja voit tiedustella asiakaspalvelustamme.' },
  { id: 'fi-jargon-resurssi', category: 'jargon', pattern: 'resurssi', plain: 'aika / raha / työ / työntekijät', basis: 'source', source: SELKO_CRIT,
    note: 'Say which resource is meant.',
    example: 'Meillä ei ole riittävästi resursseja hankkeen toteuttamiseen.' },
  { id: 'fi-jargon-informaatio', category: 'jargon', pattern: 'informaatio', plain: 'tieto', basis: 'source', source: SELKO_CRIT,
    example: 'Sivulta löydät lisää informaatiota palveluistamme.' },
  { id: 'fi-jargon-reklamoida', category: 'jargon', pattern: 'reklamoida', plain: 'valittaa / tehdä valitus', basis: 'source', source: SELKO_CRIT,
    example: 'Voit reklamoida viallisesta tuotteesta 14 päivän kuluessa.' },
  { id: 'fi-jargon-priorisoida', category: 'jargon', pattern: 'priorisoida', plain: 'tehdä ensin / asettaa tärkeysjärjestykseen', basis: 'editorial',
    example: 'Priorisoimme kiireelliset korjaukset.' },
  { id: 'fi-jargon-relevantti', category: 'jargon', pattern: 'relevantti', plain: 'olennainen / tärkeä', basis: 'editorial',
    example: 'Liitä hakemukseen kaikki relevantit todistukset.' },
  { id: 'fi-jargon-tarkoituksenmukainen', category: 'jargon', pattern: 'tarkoituksenmukainen', plain: 'sopiva / järkevä', basis: 'editorial',
    example: 'Valitsemme jokaiselle asiakkaalle tarkoituksenmukaisen ratkaisun.' },
  { id: 'fi-jargon-asianmukainen', category: 'jargon', pattern: 'asianmukainen', plain: 'oikea / sopiva / kunnollinen', basis: 'editorial',
    note: 'Adverb: asianmukaisesti → oikein / kunnolla.',
    example: 'Käytä työssä asianmukaisia suojavarusteita.' },
  { id: 'fi-jargon-paasaantoisesti', category: 'jargon', pattern: '=pääsääntöisesti', plain: 'yleensä / useimmiten', basis: 'editorial',
    example: 'Vastaamme viesteihin pääsääntöisesti kahden arkipäivän kuluessa.' },
  { id: 'fi-jargon-lahtokohtaisesti', category: 'jargon', pattern: '=lähtökohtaisesti', plain: 'yleensä', basis: 'editorial',
    note: 'If there are exceptions, name them.',
    example: 'Palvelu on lähtökohtaisesti maksuton.' },
  { id: 'fi-jargon-viipymatta', category: 'jargon', pattern: '=viipymättä', plain: 'heti / mahdollisimman pian', basis: 'editorial',
    example: 'Ilmoita osoitteenmuutoksesta viipymättä vuokranantajalle.' },
  { id: 'fi-jargon-ainoastaan', category: 'jargon', pattern: 'ainoastaan', plain: 'vain', basis: 'editorial',
    example: 'Tarjous koskee ainoastaan verkkokaupan tilauksia.' },
  { id: 'fi-jargon-kokonaisuudessaan', category: 'jargon', pattern: '=kokonaisuudessaan', plain: 'kokonaan', basis: 'editorial',
    example: 'Lasku on maksettava kokonaisuudessaan eräpäivään mennessä.' },
  { id: 'fi-jargon-pikimmiten', category: 'jargon', pattern: 'pikimmiten', plain: 'pian / mahdollisimman pian', basis: 'editorial',
    example: 'Otamme sinuun yhteyttä pikimmiten.' },
  { id: 'fi-jargon-kuluvan-vuoden', category: 'jargon', pattern: '=kuluvan =vuoden', plain: 'tämän vuoden', basis: 'editorial',
    note: 'For example "kuluvan vuoden aikana" → "tänä vuonna".',
    example: 'Remontti valmistuu kuluvan vuoden aikana.' },
  { id: 'fi-jargon-edellyttaa', category: 'jargon', pattern: 'edellyttää', plain: 'vaatia / tarvita', basis: 'source', source: KKO_SUBST,
    note: 'Often clearer: say who has to do what ("Rekisteröidy, jotta voit käyttää palvelua"). In legal and official text it is often the exact term: keep it there.',
    example: 'Palvelun käyttö edellyttää rekisteröitymistä.' },
  { id: 'fi-jargon-mahdollistaa', category: 'jargon', pattern: 'mahdollistaa!', plain: 'esim. sovellus mahdollistaa maksamisen → sovelluksella voit maksaa', basis: 'editorial',
    note: 'Say what the reader can do.',
    example: 'Sovellus mahdollistaa laskujen maksamisen puhelimella.',
    counterExample: 'Se ei valitettavasti ole mahdollista.' },
  { id: 'fi-jargon-ohjeistaa', category: 'jargon', pattern: 'ohjeistaa!', plain: 'neuvoa / opastaa', basis: 'editorial',
    note: 'Forms shared with "ohje" (ohjeista, ohjeistamme) are skipped.',
    example: 'Asiakaspalvelu ohjeistaa sinua tarvittaessa.',
    counterExample: 'Löydät lisätietoa ohjeista.' },
  { id: 'fi-jargon-ohjeistus', category: 'jargon', pattern: 'ohjeistus', plain: 'ohje / ohjeet', basis: 'editorial',
    example: 'Lue ohjeistus ennen laitteen käyttöä.' },
  { id: 'fi-jargon-haasteellinen', category: 'jargon', pattern: 'haasteellinen', plain: 'vaikea / hankala', basis: 'editorial',
    example: 'Tilanne on monelle yrittäjälle haasteellinen.' },

  // Native review of website copy (2026-12-07): marketing officialese.
  { id: 'fi-jargon-sopimusaika', category: 'jargon', pattern: 'sopimusaika', plain: 'sitoutuminen (ei sitoutumista)', basis: 'editorial',
    note: 'Editorial; a native review of website copy confirmed it. In marketing copy "ei sopimusaikaa" is bureaucratic and "ei sitoutumista" is the usual phrase. Keep the term in a contract.',
    example: 'Palvelussa ei ole kuukausimaksua eikä sopimusaikaa.',
    counterExample: 'Palvelussa ei ole kuukausimaksua eikä sitoutumista.' },
  { id: 'fi-jargon-juomaraha', category: 'jargon', pattern: 'juomaraha', plain: 'tippi', basis: 'editorial',
    note: 'Editorial; a native review of website copy confirmed it. Both are correct: "tippi" is the everyday word in informal copy, "juomaraha" the formal one.',
    example: 'Hinta sisältää toimitusmaksun ja juomarahan.',
    counterExample: 'Hinta sisältää toimitusmaksun ja tipin.' },

  // --- wordy: phrases with a shorter form -------------------------------------------------
  { id: 'fi-wordy-siina-tapauksessa-etta', category: 'wordy', pattern: '=siinä =tapauksessa =että', plain: 'jos', basis: 'editorial',
    example: 'Palautamme maksun siinä tapauksessa, että tilaisuus perutaan.',
    counterExample: 'Siinä tapauksessa palautamme maksun.' },
  { id: 'fi-wordy-sen-johdosta-etta', category: 'wordy', pattern: '=sen =johdosta =että', plain: 'koska', basis: 'editorial',
    example: 'Toimitus viivästyy sen johdosta, että varasto on suljettu inventaarion ajan.' },
  { id: 'fi-wordy-siita-syysta-etta', category: 'wordy', pattern: '=siitä =syystä =että', plain: 'koska', basis: 'editorial',
    example: 'Hinta nousee siitä syystä, että raaka-aineet ovat kallistuneet.' },
  { id: 'fi-wordy-siita-huolimatta-etta', category: 'wordy', pattern: '=siitä =huolimatta =että', plain: 'vaikka', basis: 'editorial',
    example: 'Lasku on maksettava siitä huolimatta, että olet palauttanut osan tuotteista.',
    counterExample: 'Sää oli huono, mutta tapahtuma järjestettiin siitä huolimatta.' },
  { id: 'fi-wordy-huolimatta-siita-etta', category: 'wordy', pattern: '=huolimatta =siitä =että', plain: 'vaikka', basis: 'editorial',
    example: 'Tapahtuma järjestetään huolimatta siitä, että sää on epävakaa.' },
  { id: 'fi-wordy-silla-edellytyksella-etta', category: 'wordy', pattern: '=sillä =edellytyksellä =että', plain: 'jos / kunhan', basis: 'editorial',
    example: 'Saat alennuksen sillä edellytyksellä, että tilaat viimeistään perjantaina.' },
  { id: 'fi-wordy-siihen-asti-kunnes', category: 'wordy', pattern: '=siihen =asti =kunnes', plain: 'kunnes', basis: 'editorial',
    example: 'Varaus on voimassa siihen asti, kunnes perut sen.' },
  { id: 'fi-wordy-olettaen-etta', category: 'wordy', pattern: '=olettaen =että', plain: 'jos', basis: 'source', source: POLITIIKASTA,
    example: 'Toimitamme tilauksen perjantaina olettaen, että tuote on varastossa.' },
  { id: 'fi-wordy-lukuun-ottamatta', category: 'wordy', pattern: '=lukuun =ottamatta', plain: 'paitsi', basis: 'editorial',
    note: 'For example "sunnuntaita lukuun ottamatta" → "paitsi sunnuntaisin".',
    example: 'Olemme avoinna joka päivä sunnuntaita lukuun ottamatta.' },
  { id: 'fi-wordy-enenevassa-maarin', category: 'wordy', pattern: '=enenevässä =määrin', plain: 'yhä enemmän / yhä useammin', basis: 'editorial',
    example: 'Asiakkaat asioivat enenevässä määrin verkossa.' },
  { id: 'fi-wordy-nain-ollen', category: 'wordy', pattern: '=näin =ollen', plain: 'siksi / joten', basis: 'editorial',
    example: 'Hakemus saapui myöhässä, ja näin ollen emme voi käsitellä sitä.' },
  { id: 'fi-wordy-taman-johdosta', category: 'wordy', pattern: '=tämän =johdosta', plain: 'siksi / tämän vuoksi', basis: 'editorial',
    example: 'Päivitämme järjestelmää, ja tämän johdosta palvelu on poissa käytöstä lauantaina.' },
  { id: 'fi-wordy-olla-velvollinen', category: 'wordy', pattern: 'olla velvollinen', loose: true, plain: 'täytyy / pitää', basis: 'editorial',
    note: 'For example "on velvollinen ilmoittamaan" → "hänen täytyy ilmoittaa" / "sinun täytyy ilmoittaa".',
    example: 'Vuokralainen on velvollinen ilmoittamaan vioista vuokranantajalle.' },
  { id: 'fi-wordy-olla-tietoinen', category: 'wordy', pattern: 'olla =tietoinen', plain: 'tietää', basis: 'editorial',
    example: 'Oletko tietoinen uusista maksuehdoista?',
    counterExample: 'Valinta on tietoisesti tehty.' },
  { id: 'fi-wordy-olla-tietoisia', category: 'wordy', pattern: 'olla =tietoisia', plain: 'tietää', basis: 'editorial',
    example: 'Olemme tietoisia ongelmasta ja korjaamme sen pian.' },
  { id: 'fi-wordy-pitaa-sisallaan', category: 'wordy', pattern: 'pitää =sisällään', plain: 'sisältää / kuulua', basis: 'editorial',
    note: 'For example "hinta pitää sisällään aamiaisen" → "hintaan kuuluu aamiainen".',
    example: 'Hinta pitää sisällään aamiaisen ja saunan.' },
  { id: 'fi-wordy-kayda-ilmi', category: 'wordy', pattern: 'käydä =ilmi', plain: 'näkyä / selvitä', basis: 'editorial',
    note: 'For example "laskusta käy ilmi eräpäivä" → "eräpäivä näkyy laskusta".',
    example: 'Laskusta käy ilmi maksun eräpäivä.' },
  { id: 'fi-wordy-saattaa-tiedoksi', category: 'wordy', pattern: 'saattaa =tiedoksi', plain: 'ilmoittaa / kertoa', basis: 'editorial',
    example: 'Päätös saatetaan tiedoksi kirjeellä.' },
  { id: 'fi-wordy-ryhtya-toimenpiteisiin', category: 'wordy', pattern: 'ryhtyä toimenpide@sisatulento', loose: true, plain: 'ryhtyä toimiin / toimia', basis: 'editorial',
    note: 'Better still: say what will be done.',
    example: 'Ryhdymme tarvittaviin toimenpiteisiin vian korjaamiseksi.' },
  { id: 'fi-wordy-loppujen-lopuksi', category: 'wordy', pattern: '=loppujen =lopuksi', plain: 'lopulta', basis: 'editorial',
    example: 'Loppujen lopuksi valinta on sinun.' },
  { id: 'fi-wordy-valisena-aikana', category: 'wordy', pattern: '=välisenä =aikana', plain: '(jätä pois)', basis: 'editorial',
    note: 'The dates alone say it: "1.–5.7. välisenä aikana" → "1.–5.7.".',
    example: 'Toimisto on suljettu 1.–5.7. välisenä aikana.' },
  { id: 'fi-wordy-mahdollisuuksien-mukaan', category: 'wordy', pattern: '=mahdollisuuksien =mukaan', plain: 'jos mahdollista / jos voit', basis: 'editorial',
    example: 'Saavu paikalle mahdollisuuksien mukaan jo kello 9.' },
  { id: 'fi-wordy-tarpeen-vaatiessa', category: 'wordy', pattern: '=tarpeen =vaatiessa', plain: 'tarvittaessa / jos on tarpeen', basis: 'editorial',
    example: 'Lähetämme tarpeen vaatiessa asentajan paikalle.' },
  { id: 'fi-wordy-ensi-tilassa', category: 'wordy', pattern: '=ensi =tilassa', plain: 'mahdollisimman pian / heti', basis: 'editorial',
    example: 'Korjaamme vian ensi tilassa.' },

  { id: 'fi-wordy-arvonlisavero', category: 'wordy', pattern: 'arvonlisävero', plain: 'alv', basis: 'editorial',
    note: 'Editorial; a native review of website copy confirmed it. "alv" is the established short form in price notes ("Hinnat alv 0 %"); keep the full term in legal or accounting text and at the first mention.',
    example: 'Hinnat ilman arvonlisäveroa.',
    counterExample: 'Hinnat alv 0 %.' },

  // --- hidden-verb: light verb + action noun (loose) --------------------------------------
  { id: 'fi-hidden-verb-suorittaa-tarkastus', category: 'hidden-verb', pattern: 'suorittaa tarkastus', loose: true, plain: 'tarkastaa', basis: 'source', source: KKO_SUBST,
    note: NOUN_STYLE_NOTE,
    example: 'Suoritamme tarkastuksen ennen laitteen käyttöönottoa.' },
  { id: 'fi-hidden-verb-suorittaa-valvonta', category: 'hidden-verb', pattern: 'suorittaa valvonta', loose: true, plain: 'valvoa', basis: 'source', source: KKO_SUBST,
    example: 'Alueella suoritetaan valvontaa ympäri vuorokauden.' },
  { id: 'fi-hidden-verb-suorittaa-maksu', category: 'hidden-verb', pattern: 'suorittaa maksu', loose: true, plain: 'maksaa', basis: 'source', source: KKO_CHECK,
    example: 'Maksu suoritetaan laskulla 14 päivän kuluessa.' },
  { id: 'fi-hidden-verb-suorittaa-arviointi', category: 'hidden-verb', pattern: 'suorittaa arviointi', loose: true, plain: 'arvioida', basis: 'source', source: KKO_SUBST,
    example: 'Suoritamme arvioinnin kurssin lopussa.' },
  { id: 'fi-hidden-verb-suorittaa-mittaus', category: 'hidden-verb', pattern: 'suorittaa mittaus', loose: true, plain: 'mitata', basis: 'source', source: KKO_SUBST,
    example: 'Asentaja suorittaa mittaukset paikan päällä.' },
  { id: 'fi-hidden-verb-suorittaa-asennus', category: 'hidden-verb', pattern: 'suorittaa asennus', loose: true, plain: 'asentaa', basis: 'source', source: KKO_SUBST,
    example: 'Suoritamme asennuksen sovittuna päivänä.' },
  { id: 'fi-hidden-verb-toteuttaa-siivous', category: 'hidden-verb', pattern: 'toteuttaa siivous', loose: true, plain: 'siivota', basis: 'source', source: JKORPELA,
    example: 'Tiloissa toteutetaan siivous kerran viikossa.' },
  { id: 'fi-hidden-verb-toteuttaa-korotus', category: 'hidden-verb', pattern: 'toteuttaa korotus', loose: true, plain: 'korottaa', basis: 'source', source: KOTUS_SUBST,
    example: 'Hintoihin toteutetaan korotus vuoden alussa.' },
  { id: 'fi-hidden-verb-tehda-paatos', category: 'hidden-verb', pattern: 'tehdä päätös', loose: true, plain: 'päättää', basis: 'source', source: KKO_CHECK,
    note: OFFICIAL_ACT_NOTE,
    example: 'Teemme päätöksen kahden viikon kuluessa.' },
  { id: 'fi-hidden-verb-tehda-ilmoitus', category: 'hidden-verb', pattern: 'tehdä ilmoitus', loose: true, plain: 'ilmoittaa', basis: 'source', source: KKO_SUBST,
    note: OFFICIAL_ACT_NOTE,
    example: 'Tee ilmoitus vahingosta mahdollisimman pian.' },
  { id: 'fi-hidden-verb-tehda-hakemus', category: 'hidden-verb', pattern: 'tehdä hakemus', loose: true, plain: 'hakea', basis: 'source', source: KKO_SUBST,
    note: OFFICIAL_ACT_NOTE,
    example: 'Tee hakemus verkkopalvelussamme.' },
  { id: 'fi-hidden-verb-tehda-tilaus', category: 'hidden-verb', pattern: 'tehdä tilaus', loose: true, plain: 'tilata', basis: 'source', source: KKO_SUBST,
    example: 'Voit tehdä tilauksen myös puhelimitse.' },
  { id: 'fi-hidden-verb-tehda-varaus', category: 'hidden-verb', pattern: 'tehdä varaus', loose: true, plain: 'varata', basis: 'source', source: KKO_SUBST,
    example: 'Tee varaus viimeistään päivää ennen.' },
  { id: 'fi-hidden-verb-tehda-muutos', category: 'hidden-verb', pattern: 'tehdä muutos', loose: true, plain: 'muuttaa', basis: 'source', source: KKO_SUBST,
    example: 'Voit tehdä muutoksia omilla sivuillasi.' },
  { id: 'fi-hidden-verb-tehda-ehdotus', category: 'hidden-verb', pattern: 'tehdä ehdotus', loose: true, plain: 'ehdottaa', basis: 'source', source: KKO_SUBST,
    example: 'Teemme ehdotuksen uudesta aikataulusta.' },
  { id: 'fi-hidden-verb-tehda-tarkastus', category: 'hidden-verb', pattern: 'tehdä tarkastus', loose: true, plain: 'tarkastaa', basis: 'source', source: KKO_SUBST,
    example: 'Teemme tarkastuksen kerran vuodessa.' },
  { id: 'fi-hidden-verb-tehda-peruutus', category: 'hidden-verb', pattern: 'tehdä peruutus', loose: true, plain: 'perua / peruuttaa', basis: 'source', source: KKO_SUBST,
    example: 'Tee peruutus viimeistään 24 tuntia ennen varattua aikaa.' },
  { id: 'fi-hidden-verb-antaa-vastaus', category: 'hidden-verb', pattern: 'antaa vastaus', loose: true, plain: 'vastata', basis: 'editorial',
    example: 'Annamme vastauksen viiden arkipäivän kuluessa.' },
  { id: 'fi-hidden-verb-antaa-neuvonta', category: 'hidden-verb', pattern: 'antaa neuvonta', loose: true, plain: 'neuvoa', basis: 'editorial',
    example: 'Annamme neuvontaa puhelimitse arkisin.' },
  { id: 'fi-hidden-verb-kayda-keskustelu', category: 'hidden-verb', pattern: 'käydä keskustelu', loose: true, plain: 'keskustella', basis: 'editorial',
    example: 'Käymme keskustelun jokaisen hakijan kanssa.' },
  { id: 'fi-hidden-verb-ilmoittautuminen-tapahtuu', category: 'hidden-verb', pattern: '=ilmoittautuminen tapahtua@any', loose: true, plain: 'esim. ilmoittautuminen tapahtuu verkossa → ilmoittaudu verkossa', basis: 'source', source: KKO_SUBST,
    example: 'Ilmoittautuminen tapahtuu verkkolomakkeella.' },

  // --- filler: words that add nothing in written copy -------------------------------------
  { id: 'fi-filler-itse-asiassa', category: 'filler', pattern: '=itse =asiassa', plain: '(jätä pois)', basis: 'editorial',
    example: 'Palvelun käyttöönotto on itse asiassa hyvin helppoa.' },
  { id: 'fi-filler-periaatteessa', category: 'filler', pattern: '=periaatteessa', plain: '(jätä pois)', basis: 'editorial',
    note: 'If there is a condition or an exception, state it.',
    example: 'Palvelu on periaatteessa avoin kaikille.' },
  { id: 'fi-filler-niin-sanotusti', category: 'filler', pattern: '=niin =sanotusti', plain: '(jätä pois)', basis: 'editorial',
    example: 'Tuote on niin sanotusti valmis käyttöön.' },
  { id: 'fi-filler-luonnollisesti', category: 'filler', pattern: '=luonnollisesti', plain: '(jätä pois) / tietysti', basis: 'editorial',
    example: 'Autamme luonnollisesti myös asennuksessa.' },
  { id: 'fi-filler-sinansa', category: 'filler', pattern: '=sinänsä', plain: '(jätä pois)', basis: 'editorial',
    note: 'Keep it only when the contrast "in itself, but ..." matters.',
    example: 'Hakeminen on sinänsä helppoa, mutta liitteitä tarvitaan useita.' },
  { id: 'fi-filler-oikeastaan', category: 'filler', pattern: '=oikeastaan', plain: '(jätä pois)', basis: 'editorial',
    example: 'Tämä on oikeastaan koko palvelun tärkein ominaisuus.' },
  { id: 'fi-filler-suoraan-sanottuna', category: 'filler', pattern: '=suoraan =sanottuna', plain: '(jätä pois)', basis: 'editorial',
    example: 'Suoraan sanottuna vanha järjestelmä oli hidas.' },
  { id: 'fi-filler-sanomattakin-selvaa', category: 'filler', pattern: '=sanomattakin =selvää', plain: '(jätä pois)', basis: 'editorial',
    note: 'State the point directly.',
    example: 'On sanomattakin selvää, että käsittelemme tietojasi luottamuksellisesti.' },
  { id: 'fi-filler-on-syyta-huomata', category: 'filler', pattern: '=on =syytä =huomata', plain: '(jätä pois) / huomaa', basis: 'editorial',
    example: 'On syytä huomata, että hinnat muuttuvat vuoden alussa.' },
  { id: 'fi-filler-voidaan-todeta', category: 'filler', pattern: '=voidaan =todeta', plain: '(jätä pois)', basis: 'editorial',
    note: 'State the point directly.',
    example: 'Yhteenvetona voidaan todeta, että hanke onnistui hyvin.' },
  { id: 'fi-filler-todettakoon', category: 'filler', pattern: '=todettakoon', plain: '(jätä pois)', basis: 'editorial',
    example: 'Todettakoon vielä, että ilmoittautuminen on sitova.' },

  // --- idiom: figures of speech a second-language reader cannot decode word by word --------
  { id: 'fi-idiom-tiekartta', category: 'idiom', pattern: 'tiekartta', plain: 'suunnitelma', basis: 'source', source: SELKO_CRIT,
    note: 'Only in the sense "plan"; ignore the hit for a real road map.',
    example: 'Julkaisimme tiekartan palvelun kehittämisestä.' },
  { id: 'fi-idiom-silmiinpistava', category: 'idiom', pattern: 'silmiinpistävä', plain: 'selvästi erottuva / huomiota herättävä', basis: 'source', source: SELKO_CRIT,
    example: 'Uudessa mallissa on silmiinpistävän suuri näyttö.' },
  { id: 'fi-idiom-lyoda-laimin', category: 'idiom', pattern: 'lyödä =laimin', plain: 'jättää tekemättä / jättää hoitamatta', basis: 'editorial',
    example: 'Älä lyö laimin auton määräaikaishuoltoa.' },
  { id: 'fi-idiom-tulla-kyseeseen', category: 'idiom', pattern: 'tulla =kyseeseen', plain: 'olla mahdollinen / sopia', basis: 'editorial',
    example: 'Osamaksu voi tulla kyseeseen yli 200 euron ostoksissa.' },
  { id: 'fi-idiom-pitaa-paikkansa', category: 'idiom', pattern: 'pitää =paikkansa', plain: 'olla oikein / olla totta', basis: 'editorial',
    example: 'Tarkista, että yhteystietosi pitävät paikkansa.' },
  { id: 'fi-idiom-pahkinankuoressa', category: 'idiom', pattern: '=pähkinänkuoressa', plain: 'lyhyesti', basis: 'editorial',
    example: 'Palvelumme pähkinänkuoressa: nopea toimitus ja reilut hinnat.' },
  { id: 'fi-idiom-saman-katon-alta', category: 'idiom', pattern: '=saman =katon =alta', plain: 'samasta paikasta', basis: 'editorial',
    example: 'Saat meiltä kaikki palvelut saman katon alta.' },
  { id: 'fi-idiom-avaimet-kateen', category: 'idiom', pattern: '=avaimet =käteen', plain: 'täysin valmiina', basis: 'editorial',
    note: 'Say what is included in the delivery.',
    example: 'Toimitamme keittiöremontin avaimet käteen -periaatteella.' },
  { id: 'fi-idiom-kadesta-pitaen', category: 'idiom', pattern: '=kädestä =pitäen', plain: 'vaihe vaiheelta / henkilökohtaisesti', basis: 'editorial',
    example: 'Opastamme sinut palvelun käyttöön kädestä pitäen.' },
  { id: 'fi-idiom-yhden-luukun', category: 'idiom', pattern: '=yhden =luukun', plain: 'esim. yhden luukun palvelu → kaikki palvelut yhdestä paikasta', basis: 'editorial',
    example: 'Tarjoamme yrityksille yhden luukun palvelua.' },
  { id: 'fi-idiom-ajan-hermolla', category: 'idiom', pattern: '=ajan =hermolla', plain: 'ajan tasalla', basis: 'editorial',
    example: 'Pysy ajan hermolla ja tilaa uutiskirjeemme.' },
  { id: 'fi-idiom-vieda-maaliin', category: 'idiom', pattern: 'viedä =maaliin', loose: true, plain: 'saada valmiiksi', basis: 'editorial',
    example: 'Viemme projektisi maaliin sovitussa aikataulussa.' },
  { id: 'fi-idiom-pitkassa-juoksussa', category: 'idiom', pattern: '=pitkässä =juoksussa', plain: 'pitkällä aikavälillä / ajan mittaan', basis: 'editorial',
    example: 'Laadukas eristys säästää rahaa pitkässä juoksussa.' },
  { id: 'fi-idiom-loppupeleissa', category: 'idiom', pattern: '=loppupeleissä', plain: 'lopulta', basis: 'editorial',
    example: 'Loppupeleissä halvin vaihtoehto voi tulla kalliiksi.' },
  { id: 'fi-idiom-matalalla-kynnyksella', category: 'idiom', pattern: '=matalalla =kynnyksellä', plain: 'helposti / rohkeasti', basis: 'editorial',
    note: 'For example "ota yhteyttä matalalla kynnyksellä" → "ota rohkeasti yhteyttä".',
    example: 'Ota meihin yhteyttä matalalla kynnyksellä.',
    counterExample: 'Sisäänkäynnissä on matala kynnys.' },
  { id: 'fi-idiom-matalan-kynnyksen', category: 'idiom', pattern: '=matalan =kynnyksen', plain: 'esim. matalan kynnyksen neuvonta → neuvonta, johon on helppo tulla', basis: 'editorial',
    example: 'Tarjoamme nuorille matalan kynnyksen neuvontaa.' },
  { id: 'fi-idiom-kellon-ympari', category: 'idiom', pattern: '=kellon =ympäri', plain: 'ympäri vuorokauden', basis: 'editorial',
    example: 'Asiakaspalvelumme auttaa sinua kellon ympäri.' },
  { id: 'fi-idiom-viime-kadessa', category: 'idiom', pattern: '=viime =kädessä', plain: 'lopulta', basis: 'editorial',
    example: 'Viime kädessä vastuu turvallisuudesta on työnantajalla.' },
  { id: 'fi-idiom-jalkauttaa', category: 'idiom', pattern: 'jalkauttaa', plain: 'ottaa käyttöön / viedä käytäntöön', basis: 'editorial',
    example: 'Jalkautamme uuden strategian kaikkiin toimipisteisiin.' },
  { id: 'fi-idiom-kivijalkakauppa', category: 'idiom', pattern: 'kivijalkakauppa', plain: 'myymälä / liike', basis: 'editorial',
    example: 'Tuotteita myydään verkossa ja kivijalkakaupassa.' },
  { id: 'fi-idiom-raataloity', category: 'idiom', pattern: 'räätälöity', plain: 'sinulle suunniteltu / tarpeidesi mukaan tehty', basis: 'editorial',
    note: 'Ignore the hit for actual tailoring.',
    example: 'Tarjoamme yrityksellesi räätälöidyn ratkaisun.' },

  // --- reader-reference: nouns that name the reader in the third person ------------------
  { id: 'fi-reader-reference-asiakas', category: 'reader-reference', pattern: 'asiakas', plain: 'sinä (esim. asiakas voi → voit)', basis: 'source', source: KKO_CHECK,
    note: READER_NOTE,
    example: 'Asiakas voi perua tilauksen 14 päivän kuluessa.',
    counterExample: 'Asiakaspalvelumme on avoinna arkisin.' },
  { id: 'fi-reader-reference-kayttaja', category: 'reader-reference', pattern: 'käyttäjä', plain: 'sinä (esim. käyttäjä voi → voit)', basis: 'source', source: KKO_CHECK,
    note: READER_NOTE,
    example: 'Käyttäjä voi vaihtaa salasanansa asetuksista.',
    counterExample: 'Luo käyttäjätunnus ja salasana.' },
  { id: 'fi-reader-reference-hakija', category: 'reader-reference', pattern: 'hakija', plain: 'sinä (esim. hakijan on liitettävä → liitä)', basis: 'source', source: KKO_CHECK,
    note: READER_NOTE,
    example: 'Hakijan on liitettävä hakemukseen työtodistus.' },
  { id: 'fi-reader-reference-tilaaja', category: 'reader-reference', pattern: 'tilaaja', plain: 'sinä (esim. tilaaja vastaa → vastaat)', basis: 'source', source: KKO_CHECK,
    note: READER_NOTE,
    example: 'Tilaaja vastaa palautuksen postikuluista.' },
  { id: 'fi-reader-reference-ostaja', category: 'reader-reference', pattern: 'ostaja@nimento|omanto|ulkoolento', plain: 'sinä (esim. ostajalla on → sinulla on)', basis: 'source', source: KKO_CHECK,
    note: READER_NOTE,
    example: 'Ostajalla on oikeus palauttaa tuote 14 päivän kuluessa.' },
  { id: 'fi-reader-reference-vuokralainen', category: 'reader-reference', pattern: 'vuokralainen', plain: 'sinä (esim. vuokralaisen on ilmoitettava → ilmoita)', basis: 'source', source: KKO_CHECK,
    note: READER_NOTE,
    example: 'Vuokralaisen on ilmoitettava vioista heti.' },
  { id: 'fi-reader-reference-osallistuja', category: 'reader-reference', pattern: 'osallistuja', plain: 'sinä (esim. osallistuja saa → saat)', basis: 'source', source: KKO_CHECK,
    note: READER_NOTE,
    example: 'Osallistuja saa kurssista todistuksen.' },
  { id: 'fi-reader-reference-matkustaja', category: 'reader-reference', pattern: 'matkustaja', plain: 'sinä (esim. matkustajan on näytettävä → näytä)', basis: 'source', source: KKO_CHECK,
    note: READER_NOTE,
    example: 'Matkustajan on näytettävä lippu tarkastajalle.' },
];
