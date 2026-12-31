/**
 * Closed data for the separated compounds and missing hyphens of
 * src/dutch-spelling.ts. Reviewed pair by pair: a combination that also occurs
 * in a correct sentence is left out, so do not extend a list by analogy. Each
 * string is a space-separated list. Sources and guards: docs/dutch-spelling.md.
 */

/** First part to second parts; a leading "-" means the compound keeps a hyphen. */
export const NOUN_PAIRS: Record<string, string> = {
  bedrijfs: 'wagen gebouw leider naam pand website',
  kwaliteits: 'controle label',
  veiligheids: 'helm net harnas voorschriften maatregelen coördinator',
  personeels: 'beleid dossier dienst tekort lid',
  arbeids: 'overeenkomst ongeval contract markt voorwaarden',
  verzekerings: 'polis maatschappij',
  leverings: 'termijn voorwaarden',
  openings: 'uren tijden',
  betalings: 'bewijs termijn voorwaarden',
  toegangs: 'code controle',
  onderhouds: 'contract beurt kosten',
  opleidings: 'plan budget',
  groeps: 'reis reizen korting',
  landings: 'pagina',
  gebruiks: 'aanwijzing voorwaarden',
  gezins: 'vakantie kamer',
  zwangerschaps: 'verlof',
  ouderschaps: 'verlof',
  ondernemings: 'nummer plan',
  handels: 'register',
  functionerings: 'gesprek',
  huwelijks: 'reis',
  verblijfs: 'vergunning',
  zonne: 'paneel panelen -energie boiler scherm',
  uitzend: 'bureau kracht',
  'e-mail': 'adres',
  web: 'pagina applicatie ontwikkelaar',
  internet: 'pagina',
  home: 'pagina',
  computer: 'scherm programma',
  software: 'pakket ontwikkelaar',
  data: 'bank',
  netwerk: 'kabel',
  product: 'pagina foto catalogus categorie',
  winkel: 'mandje wagentje',
  nieuws: 'artikel',
  cookie: 'beleid banner verklaring',
  privacy: 'verklaring statement',
  login: 'pagina',
  klant: 'dossier',
  project: 'team groep',
  reis: 'bureau programma route datum document bestemming budget',
  vakantie: 'huis woning park bestemming',
  hotel: 'kamer',
  safari: 'lodge park',
  trein: 'ticket station',
  bus: 'halte',
  dak: 'rand koepel pan kapel luik venster helling dekker',
  gevel: 'paneel',
  productie: 'hal proces bedrijf -eenheid',
  risico: 'analyse factor -inventarisatie profiel groep',
  industrie: 'gebouw hal',
  warmte: 'camera',
  energie: 'factuur leverancier audit contract',
  keuken: 'kast',
  tuin: 'huis',
  garage: 'poort',
  vacature: 'site pagina',
  sollicitatie: 'gesprek formulier procedure',
  functie: 'omschrijving titel',
  loon: 'fiche strook',
  salaris: 'strook',
  team: 'uitje',
  evaluatie: 'gesprek',
  factuur: 'adres datum nummer',
  rekening: 'nummer',
  prijs: 'lijst',
  contact: 'pagina persoon',
  anti: 'slip doorval',
  privé: 'chauffeur transfer zwembad villa terras parking adres kliniek detective -excursie',
};

/**
 * Material plus roof word. `join` goes between the parts of the suggestion.
 * `guarded` second parts (plurals and mass nouns) can also be an object next to
 * the material, so they need more context.
 */
export const MATERIALS: Array<{ first: string; join: '' | '-'; second: string; guarded: string }> = [
  { first: 'EPDM TPO epdm tpo', join: '-',
    second: 'dak dakbaan membraan',
    guarded: 'daken dakbedekking dakbanen dakdichting dakfolie folie' },
  { first: 'PVC pvc', join: '-',
    second: 'dak dakbaan membraan plaat golfplaat dakplaat goot',
    guarded: 'daken dakbedekking dakbanen dakfolie folie platen golfplaten dakplaten goten' },
  { first: 'PIR PUR', join: '-',
    second: 'plaat dakplaat',
    guarded: 'isolatie platen dakplaten' },
  { first: 'asbest', join: '',
    second: 'dak plaat golfplaat dakplaat goot',
    guarded: 'daken dakbedekking isolatie platen golfplaten dakplaten leien goten' },
  { first: 'bitumen', join: '',
    second: 'dak dakbaan membraan golfplaat',
    guarded: 'daken dakbedekking dakbanen dakdichting golfplaten leien' },
  { first: 'roofing', join: '',
    second: 'dak dakbaan',
    guarded: 'daken dakbedekking dakbanen' },
  { first: 'pannen', join: '',
    second: 'dak',
    guarded: '' },
];

/** First parts that are no word by themselves, so the pair is wrong in any sentence. */
export const BOUND = new Set(('bedrijfs kwaliteits veiligheids personeels arbeids verzekerings leverings openings betalings toegangs '
  + 'onderhouds opleidings groeps landings gebruiks gezins zwangerschaps ouderschaps ondernemings handels functionerings huwelijks '
  + 'verblijfs zonne uitzend anti').split(' '));

/** Region or direction plus place name, joined with a hyphen. Exact capitals only. */
export const GEO: Record<string, string> = {
  Zuid: 'Afrika Amerika Korea Soedan Holland Limburg Europa Frankrijk Spanje Italië Duitsland Engeland Tirol Azië Nederland Afrikaans Afrikaanse Amerikaans Amerikaanse Koreaans Koreaanse Hollands Hollandse Europees Europese',
  Noord: 'Amerika Korea Holland Brabant Ierland Macedonië Europa Afrika Frankrijk Italië Spanje Duitsland Limburg Nederland Amerikaans Amerikaanse Koreaans Koreaanse Hollands Hollandse Brabants Brabantse Iers Ierse Europees Europese Afrikaans Afrikaanse',
  West: 'Vlaanderen Europa Afrika Duitsland Australië Vlaams Vlaamse Europees Europese Afrikaans Afrikaanse',
  Oost: 'Vlaanderen Europa Afrika Duitsland Timor Azië Vlaams Vlaamse Europees Europese Afrikaans Afrikaanse Duits Duitse',
  Midden: 'Amerika Oosten Europa Afrika Nederland',
  Centraal: 'Amerika Azië Afrika',
  Latijns: 'Amerika Amerikaans Amerikaanse',
  Frans: 'Polynesië Guyana Polynesisch Polynesische',
  Nieuw: 'Zeeland Caledonië Guinea Zeelands Zeelandse Zeelander Zeelanders',
  Vlaams: 'Brabant',
  Waals: 'Brabant',
  Klein: 'Azië',
  Wit: 'Rusland',
};

/** Words that are joined to a number in digits with a hyphen (10-daagse). */
export const NUMBER_TAILS = 'daags daagse jarig jarige persoons tal uurs';

const words = (list: string) => list.split(' ').filter(Boolean);

/** [first, second, correct] for every noun pair. */
export const nounPairs = (): Array<[string, string, string]> =>
  Object.entries(NOUN_PAIRS).flatMap(([first, list]) =>
    words(list).map((s): [string, string, string] => [first, s.replace(/^-/, ''), first + s]));

/** Every joined form that the material and place rules can suggest. */
export const materialAndGeoForms = (): string[] => [
  ...MATERIALS.flatMap((m) => words(m.first).flatMap((f) => words(`${m.second} ${m.guarded}`).map((s) => f + m.join + s))),
  ...Object.entries(GEO).flatMap(([first, list]) => words(list).map((s) => `${first}-${s}`)),
];
