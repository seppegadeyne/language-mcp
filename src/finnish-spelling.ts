/**
 * Selected Finnish spelling and typography rules for check_finnish_text.
 * Voikko remains the word-check engine; this layer finds errors that a
 * word-by-word dictionary check cannot see because every word is valid on its
 * own: a fixed expression written as one word (alunperin), a number glued to a
 * unit or percent sign, a decimal point, a colon in a clock time, a capitalized
 * weekday or month, a missing colon before an inflection ending, and so on.
 *
 * Same contract as src/dutch-spelling.ts and src/french-spelling.ts: closed,
 * source-backed patterns, stable rule IDs, original UTF-16 offsets, a
 * confidence, and the source. Code, markup, links, headings, quotations, and
 * protected terms are masked with the same length-preserving barriers.
 * Not a grammar checker. Pure and synchronous: no Voikko, no I/O.
 */
import { bounded, protectText, SPACE, WORD_EDGE, type DutchSpellingIssue } from './dutch-spelling.js';
import { covers } from './protected-forms.js';

export type FinnishSpellingIssue = Omit<DutchSpellingIssue, 'confidence'> & { confidence: 'high' | 'medium' | 'low' };

export interface FinnishSpellingOptions {
  /** Case-sensitive names or titles; horizontal whitespace may vary. */
  protectedTerms?: string[];
}

type Rule = Pick<FinnishSpellingIssue, 'ruleId' | 'explanation' | 'confidence' | 'source'>;

function rule(ruleId: string, slug: string, heading: string, explanation: string, confidence: Rule['confidence'] = 'high'): Rule {
  return {
    ruleId, explanation, confidence,
    source: { name: 'Kielitoimiston ohjepankki (Kotus)', url: `https://kielitoimistonohjepankki.fi/ohje/${slug}/`, rule: heading, checked: '2026-12-07' },
  };
}

const FIXED = rule('fi-fixed-phrase', 'yhdyssana-vai-ei-nurin-pain-vai-nurinpain', 'Yhdyssana vai ei: nurin päin vai nurinpäin?',
  'The standard language writes this fixed expression as separate words, not as one word.', 'medium');
const PERCENT = rule('fi-percent-space', 'prosenttimerkki', 'Prosenttimerkki (%)',
  'In Finnish text a space separates the number from the percent sign (11 %). An inflection ending is added with a colon (25 %:n).');
const UNIT = rule('fi-unit-space', 'lyhenteet-taivutuspaatteen-merkitseminen', 'Lyhenteet: taivutuspäätteen merkitseminen',
  'A space always separates a number from a unit sign or currency sign (5 km, 29,90 €, 20 °C). Related pages: Rahasummat, Asteen ja tuuman merkit.', 'medium');
const DECIMAL = rule('fi-decimal-comma', 'luvut-ja-numerot-desimaaliluvut', 'Luvut ja numerot: desimaaliluvut',
  'Finnish text separates the decimal part with a comma (14,6 °C), not a period. Check that this number is not a thousands grouping.', 'medium');
const CLOCK = rule('fi-clock-separator', 'ajanilmaukset-kellonajat-merkinta-ja-taivutus', 'Ajanilmaukset: kellonajat (merkintä ja taivutus)',
  'General Finnish text separates hours and minutes with a period (klo 9.15). The colon form is for digital clocks and data.', 'medium');
const CAL_DAYS = rule('fi-calendar-capital', 'ajanilmaukset-lyhenteet-ajan-yksikot-ja-viikonpaivat', 'Ajanilmaukset: lyhenteet (ajan yksiköt ja viikonpäivät)',
  'Weekday names are common nouns and start with a lowercase letter in running Finnish text. Keep the capital for a name or title.');
const CAL_MONTH = rule('fi-calendar-capital', 'alkukirjain-kuukausien-nimet', 'Alkukirjain: kuukausien nimet',
  'Month names are common nouns and start with a lowercase letter. Keep the capital for a name or title.');
const CAL_HOLIDAY = rule('fi-calendar-capital', 'alkukirjain-juhla-ja-merkkipaivien-nimet', 'Alkukirjain: juhla- ja merkkipäivien nimet',
  'Holiday names such as joulu, juhannus, pääsiäinen, and itsenäisyyspäivä start with a lowercase letter unless they begin with a proper name. Keep the capital for a name or title.', 'medium');
const COLON = rule('fi-colon-ending', 'lyhenteet-taivutuspaatteen-merkitseminen', 'Lyhenteet: taivutuspäätteen merkitseminen',
  'An inflection ending is joined to a letter-by-letter acronym with a colon (YK:n, EU:ssa), not an apostrophe. Acronyms read as words (Kela, Nato) take the ending directly.', 'medium');
const ABBREV = rule('fi-abbreviation-period', 'lyhenteet-pisteettomat', 'Lyhenteet: pisteettömät',
  'Inner abbreviations (klo, nro, tri, hlö, krs) and unit signs (kg, km, cm, kpl) are written without a period.', 'medium');
const NUMBER_COMPOUND = rule('fi-number-compound-hyphen', 'yhdysmerkki-yhdyssanassa-jossa-lyhenne-numero-tms-tosi-tv-f1-kilpailu',
  'Yhdysmerkki yhdyssanassa, jossa lyhenne, numero tms.: tosi-tv, F1-kilpailu',
  'A number that is the first part of a compound is joined to it with a hyphen (23-vuotias, 12-prosenttinen, 1990-luvulla).', 'medium');
const AGE = rule('fi-number-compound-hyphen', 'ajanilmaukset-ika-ja-syntymapaivat-numeroin', 'Ajanilmaukset: ikä ja syntymäpäivät numeroin',
  'Age takes a hyphen when it is an adjective (35-vuotias). A duration (vuotta, kuukautta) after a number is a separate word and takes no hyphen.');
const PERCENT_ADJ = rule('fi-number-compound-hyphen', 'prosenttimerkki', 'Prosenttimerkki (%)',
  'The numeral and prosenttinen or prosenttisesti form one compound, so a hyphen joins them (15-prosenttinen).');
const COMMA = rule('fi-comma-conjunction', 'pilkku-ja-alistuskonjunktiolla-esim-etta-jos-alkava-lause', 'Pilkku ja alistuskonjunktiolla (esim. että, jos) alkava lause',
  'A clause that starts with a subordinating conjunction (että, jotta, koska) is separated from the main clause by a comma. Review it: the comma is optional in a very short clause.', 'low');

// ---------------------------------------------------------------------------
// Rule 1: fixed expressions
// ---------------------------------------------------------------------------
// Only entries of the page's list with one accepted form written apart (no ~).
// Skipped on purpose (a joined form is a real word or accepted by dictionaries,
// or the page lists a variant): kerta kaikkiaan, käsi kädessä, varta vasten,
// yhtä kaikki, yltä päältä, koko päivän (kokopäivän), käsin kirjoitettu / tehty
// (käsintehty), itse tehty, ani harva / ani harvoin / ani varhain, tuiki ...,
// sen kuin, ylös alas, pienen pieni, and every adjective or participle pair
// that carries a ~ variant (aikaa vievä, kantaa ottava, suuntaa antava ...).
const SENTENCE_PHRASES = [
  'alun perin', 'koko ajan', 'ennen kuin', 'niin kuin', 'sen sijaan', 'sitä paitsi', 'toisin sanoen', 'ikään kuin',
  'jonkin verran', 'aika lailla', 'itse asiassa', 'loppujen lopuksi', 'paikan päällä', 'saman tien', 'ensi viikolla',
  'ensi vuonna', 'tällä hetkellä', 'joka päivä', 'joka tapauksessa', 'kaiken kaikkiaan', 'muun muassa', 'suurin piirtein',
  'totta kai', 'viime vuonna', 'aika tavalla', 'aivan kuin', 'ajan mittaan', 'ajan myötä', 'ajan tasalla', 'alun alkaen',
  'alun pitäen', 'ennen kaikkea', 'ennen pitkää', 'ensi alkuun', 'ensi kertaa', 'ensi kerralla', 'ensi kädessä',
  'ensi silmäyksellä', 'ensi sijassa', 'ensi tilassa', 'eri lailla', 'eri tavalla', 'hädin tuskin', 'hällä väliä',
  'huomioon ottaen', 'huomioon ottamatta', 'ilman muuta', 'joka ainoa', 'joka ikinen', 'jossain määrin', 'kahden kesken',
  'kaikin puolin', 'kaksin kerroin', 'kaksin verroin', 'kaupan päälle', 'kautta aikojen', 'koko lailla', 'lukuun ottamatta',
  'läsnä ollessa', 'melko lailla', 'minkä takia', 'minkä tähden', 'minkä vuoksi', 'mitä varten', 'monin paikoin',
  'mukaan lukien', 'mukaan luettuna', 'niin ikään', 'niin ollen', 'niin sanotusti', 'näin ollen', 'omin luvin', 'omin päin',
  'omin voimin', 'paikka paikoin', 'perin juurin', 'perin pohjin', 'pois lukien', 'pois sulkien', 'päätä pahkaa',
  'samalla lailla', 'saman verran', 'sen takia', 'sen tähden', 'sen vuoksi', 'siellä täällä', 'silloin tällöin',
  'sillä aikaa', 'sillä lailla', 'sillä välin', 'silmällä pitäen', 'sinne tänne', 'sitten kun', 'sitä vastoin', 'toisin kuin',
  'toisin sanottuna', 'toissa päivänä', 'toissa talvena', 'toissa viikolla', 'toissa vuonna', 'toden teolla', 'tuota pikaa',
  'työn alla', 'tänä päivänä', 'tänä kesänä', 'töin tuskin', 'viime aikoina', 'viime hetkellä', 'viime kädessä',
  'vuoron perään', 'vähän väliä', 'yhtä aikaa', 'yhtä kuin', 'yhtä lailla', 'yleisesti ottaen',
  // Pairs of two like-sounding words, also written apart per the page.
  'hujan hajan', 'mullin mallin', 'ristiin rastiin', 'sikin sokin', 'hissun kissun', 'huiskin haiskin', 'kiikun kaakun',
  'kipin kapin', 'nipin napin', 'mielin kielin', 'mielin määrin', 'vinksin vonksin', 'yllin kyllin', 'mukkelis makkelis',
];
// Entries whose last word inflects: a closed set of endings.
const INFLECTING_PHRASES: Array<[string, string[]]> = [
  ['edellä mainittu', ['mainittu', 'mainitun', 'mainittua', 'mainitut', 'mainittuja', 'mainittujen', 'mainitussa', 'mainituissa', 'mainitulla', 'mainituilla']],
  ['yllä mainittu', ['mainittu', 'mainitun', 'mainittua', 'mainitut', 'mainittuja', 'mainittujen', 'mainitussa', 'mainituissa', 'mainitulla', 'mainituilla']],
  ['viimeksi mainittu', ['mainittu', 'mainitun', 'mainittua', 'mainitut', 'mainittuja', 'mainittujen', 'mainitussa', 'mainituissa']],
  ['voimassa oleva', ['oleva', 'olevan', 'olevaa', 'olevat', 'olevia', 'olevien', 'olevassa', 'olevissa', 'olevalla', 'olevilla']],
  ['läsnä oleva', ['oleva', 'olevan', 'olevaa', 'olevat', 'olevia', 'olevien', 'olevassa', 'olevissa']],
  ['yllä oleva', ['oleva', 'olevan', 'olevaa', 'olevat', 'olevia', 'olevien', 'olevassa', 'olevissa']],
  ['niin sanottu', ['sanottu', 'sanotun', 'sanottua', 'sanotut', 'sanottuja', 'sanottujen']],
  ['voimaan tullut', ['tullut', 'tulleen', 'tulleet', 'tulleita', 'tulleiden', 'tullutta']],
  ['huomioon otettu', ['otettu', 'otetun', 'otettua', 'otetut', 'otettuja', 'otettujen']],
  ['salassa pidettävä', ['pidettävä', 'pidettävän', 'pidettävää', 'pidettävät', 'pidettäviä', 'pidettävien']],
  ['huomiota herättävä', ['herättävä', 'herättävän', 'herättävää', 'herättävät', 'herättäviä', 'herättävien']],
];
// Joined form (lowercase) -> spaced form.
const FIXED_FORMS = new Map<string, string>();
for (const p of SENTENCE_PHRASES) FIXED_FORMS.set(p.replace(/ /g, ''), p);
for (const [p, ends] of INFLECTING_PHRASES) {
  const stem = p.slice(0, p.lastIndexOf(' ') + 1);
  for (const e of ends) FIXED_FORMS.set((stem + e).replace(/ /g, ''), stem + e);
}
const FIXED_RE = bounded([...FIXED_FORMS.keys()].sort((x, y) => y.length - x.length).join('|'), 'giu');

// ---------------------------------------------------------------------------
// Numbers, units, and percent
// ---------------------------------------------------------------------------
// Closed, case-sensitive: every sign below occurs next to a number in the pages
// "Lyhenteet: taivutuspäätteen merkitseminen", "Lyhenteet: pisteettömät", and
// "Lyhenteet: isot vai pienet kirjaimet" (kWh). Left out on purpose: l, s, t, h,
// min, g/kg-like codes in model numbers, and G, D, B (5G, 3D, 16B).
const UNITS = 'kWh|kcal|kpl|km|cm|mm|kg|dl|ml|m|g';
const NUM = '(?:\\d{1,3}(?:[ \\u00a0]\\d{3}){1,5}|\\d+)(?:[.,]\\d+)?';
const NOT_NUM_START = '(?<![\\p{L}\\p{N}_.,/])';

// ---------------------------------------------------------------------------
// Calendar names
// ---------------------------------------------------------------------------
type CalKind = 'weekday' | 'month' | 'holiday';
const DAY_END = ['', 'n', 'na', 'ta', 'sta', 'hin', 'lle', 'sin', 'ssa', 'lla', 'lta', 'ksi'];
const MONTH_END = ['kuu', 'kuun', 'kuuta', 'kuussa', 'kuusta', 'kuuhun', 'kuulla', 'kuulta', 'kuulle', 'kuuksi', 'kuuna'];
const CAL_FORMS = new Map<string, { kind: CalKind; greeting: boolean }>();
for (const d of ['maanantai', 'tiistai', 'torstai', 'perjantai', 'lauantai', 'sunnuntai']) for (const e of DAY_END) CAL_FORMS.set(d + e, { kind: 'weekday', greeting: false });
for (const f of ['keskiviikko', 'keskiviikon', 'keskiviikkona', 'keskiviikkoa', 'keskiviikosta', 'keskiviikkoon', 'keskiviikolle', 'keskiviikkoisin', 'keskiviikolla', 'keskiviikolta', 'keskiviikossa']) CAL_FORMS.set(f, { kind: 'weekday', greeting: false });
for (const m of ['tammi', 'helmi', 'maalis', 'huhti', 'touko', 'kesä', 'heinä', 'elo', 'syys', 'loka', 'marras', 'joulu']) for (const e of MONTH_END) CAL_FORMS.set(m + e, { kind: 'month', greeting: false });
const HOLIDAYS: Array<[string, boolean]> = [
  ['joulu joulua jouluna joulun jouluksi joulusta jouluun joulussa joululle', false],
  ['juhannus juhannusta juhannuksena juhannuksen juhannukseksi juhannuksesta juhannukseen juhannuksessa juhannukselle', false],
  ['pääsiäinen pääsiäistä pääsiäisenä pääsiäisen pääsiäiseksi pääsiäisestä pääsiäiseen pääsiäisessä pääsiäiselle', false],
  ['itsenäisyyspäivä itsenäisyyspäivää itsenäisyyspäivänä itsenäisyyspäivän itsenäisyyspäiväksi itsenäisyyspäivästä itsenäisyyspäivään itsenäisyyspäivässä', false],
  // Vappu is also a first name: only after a greeting adjective.
  ['vappu vappua vappuna vapun vapuksi vapusta vappuun vapussa', true],
];
for (const [forms, greeting] of HOLIDAYS) for (const f of forms.split(' ')) CAL_FORMS.set(f, { kind: 'holiday', greeting });
const CAL_RE = bounded([...CAL_FORMS.keys()].sort((x, y) => y.length - x.length).join('|'), 'giu');
const GREETING_ADJ = new Set(['hyvää', 'hauskaa', 'iloista', 'onnellista', 'riemukasta', 'valoisaa', 'rauhallista', 'siunattua']);

// ---------------------------------------------------------------------------
// Number compounds
// ---------------------------------------------------------------------------
// -inen adjectives that the source pages show after a numeral (kertainen,
// kerroksinen, asteinen, sivuinen, vuotinen) plus the same pattern for the other
// measure words in the task list. The stem drops "nen"; endings are a closed set.
const INEN_WORDS = ['kertainen', 'kerroksinen', 'asteinen', 'sivuinen', 'vuotinen', 'metrinen', 'kiloinen', 'päiväinen', 'viikkoinen', 'tuntinen', 'henkinen', 'paikkainen', 'osainen'];
const INEN_END = ['nen', 'sen', 'sta', 'set', 'sia', 'sten', 'seen', 'sessa', 'sena', 'seksi', 'siin', 'sille', 'sesti'];
const INEN_FORMS = INEN_WORDS.flatMap((w) => INEN_END.map((e) => w.slice(0, -3) + e));
const VUOTIAS = ['vuotias', 'vuotiaan', 'vuotiasta', 'vuotiaat', 'vuotiaita', 'vuotiaiden', 'vuotiaana', 'vuotiaaksi', 'vuotiaassa', 'vuotiaalle', 'vuotiaasta', 'vuotiaiksi', 'vuotiaina'];
const PROSENTTINEN = ['prosenttinen', 'prosenttisen', 'prosenttista', 'prosenttiset', 'prosenttisia', 'prosenttisessa', 'prosenttisena', 'prosenttiseksi', 'prosenttisesti', 'prosenttisten'];
const NO_GROUP = '(?<![\\p{L}\\p{N}_.,/\\-½¼¾])(?<!\\d[ \\u00a0])';

// ---------------------------------------------------------------------------
// Comma before että, jotta, koska
// ---------------------------------------------------------------------------
const COMMA_SILENT_BEFORE = new Set(['niin', 'siten', 'siksi', 'ilman', 'ja', 'tai', 'sekä', 'eli', 'mutta', 'vaan', 'kuin', 'vain', 'juuri', 'myös', 'paitsi', 'se', 'sen', 'siitä', 'siihen']);
const COMMA_SILENT_PAIRS = new Set(['sen takia', 'sitä varten', 'sen lisäksi', 'siitä huolimatta', 'sen sijaan', 'sen vuoksi', 'sen tähden', 'siitä syystä', 'siinä tapauksessa', 'sillä edellytyksellä', 'sillä tavalla', 'siinä mielessä']);

const lower = (s: string) => s.toLowerCase();

/** Return review findings without modifying the caller's source text. */
export function findFinnishSpellingIssues(text: string, options: FinnishSpellingOptions = {}): FinnishSpellingIssue[] {
  const t = protectText(text, options.protectedTerms ?? []);
  const hits: FinnishSpellingIssue[] = [];
  const add = (definition: Rule, index: number, end: number, suggestion: string) =>
    hits.push({ ...definition, matched: text.slice(index, end), suggestion, index, end });

  // Rule 4 would report a decimal number only when it is not a thousands
  // grouping (three digits after the dot, unless the integer part is 0).
  const decimalLike = (num: string) => {
    const dot = num.indexOf('.');
    if (dot < 0) return false;
    const frac = num.slice(dot + 1);
    return !(frac.length === 3 && num.slice(0, dot) !== '0');
  };

  // Line limits clipped to 300 characters on each side: a scan to the real line
  // ends would be quadratic on a long line (shortcut: a rule that counts words in
  // a line sees at most 600 characters of it).
  const lineBounds = (from: number, to: number): [number, number] => {
    const lo = Math.max(0, from - 300);
    const hi = Math.min(t.length, to + 300);
    const back = lo + t.slice(lo, from).lastIndexOf('\n');
    const fwd = t.slice(to, hi).indexOf('\n');
    return [back >= lo ? back + 1 : lo, fwd < 0 ? hi : to + fwd];
  };

  // --- 1. Fixed expressions --------------------------------------------------
  for (const m of t.matchAll(FIXED_RE)) {
    const spaced = FIXED_FORMS.get(lower(m[0]));
    if (!spaced) continue;
    if (m[0] === lower(m[0])) add(FIXED, m.index, m.index + m[0].length, spaced);
    else if (m[0] === m[0][0].toUpperCase() + lower(m[0]).slice(1)) add(FIXED, m.index, m.index + m[0].length, spaced[0].toUpperCase() + spaced.slice(1));
    // Other capitals (ALL CAPS, internal capitals) are typography or names.
  }

  // Rule 4 must stay silent inside the span of a percent or unit finding:
  // the rule itself carries the comma ("2,5 %").
  const gluedSpans: Array<[number, number]> = [];

  // --- 2. Percent ------------------------------------------------------------
  for (const m of t.matchAll(new RegExp(`${NOT_NUM_START}(${NUM})%(:[\\p{L}]+)?(?![\\p{L}\\p{N}%\\-])`, 'gu'))) {
    const num = decimalLike(m[1]) ? m[1].replace('.', ',') : m[1];
    gluedSpans.push([m.index, m.index + m[0].length]);
    add(PERCENT, m.index, m.index + m[0].length, `${num} %${m[2] ?? ''}`);
  }

  // --- 3. Unit and currency signs ---------------------------------------------
  for (const m of t.matchAll(new RegExp(`${NOT_NUM_START}(${NUM})(€|\\$|£|°C|°F|${UNITS})(?![\\p{L}\\p{N}\\-])`, 'gu'))) {
    const num = decimalLike(m[1]) ? m[1].replace('.', ',') : m[1];
    gluedSpans.push([m.index, m.index + m[0].length]);
    add(UNIT, m.index, m.index + m[0].length, `${num} ${m[2]}`);
  }

  const inGlued = covers(gluedSpans.sort((a, b) => a[0] - b[0]));
  // --- 4. Decimal comma --------------------------------------------------------
  // A dot before % € °C euroa prosenttia or a unit. Three digits after the dot
  // may be a thousands grouping (1.000 €): only 0.xxx counts there.
  for (const m of t.matchAll(new RegExp(`(?<![\\p{L}\\p{N}_.,/:])(\\d+)\\.(\\d+)(?![.,\\d])(?=[ \\u00a0]?(?:%|€|°C|euroa(?![\\p{L}\\p{N}])|prosenttia(?![\\p{L}\\p{N}])|(?:${UNITS})(?![\\p{L}\\p{N}])))`, 'gu'))) {
    if (m[2].length === 3 && m[1] !== '0') continue;
    if (inGlued(m.index, m.index + m[0].length)) continue;
    add(DECIMAL, m.index, m.index + m[0].length, `${m[1]},${m[2]}`);
  }

  // --- 5. Clock separator ------------------------------------------------------
  // Only after klo or kello; a range (klo 9:15–10:30) is one finding.
  for (const m of t.matchAll(new RegExp(`(?<![\\p{L}\\p{N}_])(?:klo|kello|Klo|Kello)${SPACE}(\\d{1,2}:[0-5]\\d(?![\\d:])(?:[ \\u00a0]?[–-][ \\u00a0]?\\d{1,2}:[0-5]\\d(?![\\d:]))?)`, 'gu'))) {
    const start = m.index + m[0].length - m[1].length;
    add(CLOCK, start, m.index + m[0].length, m[1].replace(/:/g, '.'));
  }

  // --- 6. Calendar capitals ------------------------------------------------------
  for (const m of t.matchAll(CAL_RE)) {
    if (!/^\p{Lu}\p{Ll}+$/u.test(m[0])) continue;
    const info = CAL_FORMS.get(lower(m[0]));
    if (!info) continue;
    const [lineStart, lineEnd] = lineBounds(m.index, m.index + m[0].length);
    // Mid-sentence only: a lowercase word, a digit, or a comma right before it.
    const prev = /(\p{L}+|\d+\.?|,)[ \t\u00a0]+$/u.exec(t.slice(Math.max(lineStart, m.index - 40), m.index));
    if (!prev) continue;
    const token = prev[1];
    if (/^\p{Lu}/u.test(token) && !(info.kind === 'holiday' && GREETING_ADJ.has(lower(token)))) continue;
    if (token.endsWith('.')) {
      // An ordinal before a month is a date (6. Joulukuuta); elsewhere it ends a sentence.
      const day = Number(token.slice(0, -1));
      if (info.kind !== 'month' || day < 1 || day > 31) continue;
    }
    if (info.greeting && !GREETING_ADJ.has(lower(token))) continue;
    // Part of a capitalized title: the next word also starts with a capital letter.
    const next = /\p{L}+/u.exec(t.slice(m.index + m[0].length));
    if (next && /^\p{Lu}/u.test(next[0])) continue;
    // An all-caps or Title Case line is a heading or a menu, not a sentence.
    const line = t.slice(lineStart, lineEnd);
    const words = line.match(/\p{L}+/gu) ?? [];
    if (!/\p{Ll}/u.test(line) || (words.length >= 3 && words.every((w) => /^\p{Lu}/u.test(w)))) continue;
    add(info.kind === 'weekday' ? CAL_DAYS : info.kind === 'month' ? CAL_MONTH : CAL_HOLIDAY, m.index, m.index + m[0].length, lower(m[0]));
  }

  // --- 7. Colon before an ending --------------------------------------------------
  for (const m of t.matchAll(/(?<![\p{L}\p{N}_])(\p{Lu}{2,}\d*)['’´](n|a|ä|ta|tä|ssa|ssä|sta|stä|lla|llä|lta|ltä|lle|ksi|na|nä|an|än|hin|hun|hon|een|iin|t)(?![\p{L}\p{N}])/gu)) {
    // An acronym read as a word (NATO, IKEA) takes the ending without a colon; suggest both.
    const letters = (m[1].match(/\p{L}/gu) ?? []).length;
    const suggestion = letters >= 4 && /[aeiouyäö]/iu.test(m[1]) ? `${m[1]}:${m[2]} / ${m[1]}${m[2]}` : `${m[1]}:${m[2]}`;
    add(COLON, m.index, m.index + m[0].length, suggestion);
  }

  // --- 8. Abbreviation period -------------------------------------------------------
  // Never mm. (muun muassa), ns., s., v., vt.: they take a period or collide.
  for (const m of t.matchAll(/(?<![\p{L}\p{N}_.\-])(klo|nro|tri|hlö|krs|kg|km|cm|kpl)\.(?=[ \t\u00a0]+(?:\d|\p{Ll}))/gu)) {
    add(ABBREV, m.index, m.index + m[0].length, m[1]);
  }

  // A number right after a year form (vuonna 2020 henkinen) is not a compound.
  const YEAR_FORMS = new Set(['vuonna', 'vuoden', 'vuodesta', 'vuoteen', 'vuodelta', 'vuodelle', 'vuosina', 'vuosien']);
  const precededByYearWord = (index: number) => {
    const m = /(\p{L}+)[ \t\u00a0]*$/u.exec(t.slice(Math.max(0, index - 40), index));
    return m !== null && YEAR_FORMS.has(lower(m[1]));
  };

  // --- 9. Hyphen in a number compound --------------------------------------------------
  const compound = (words: string[], definition: Rule, minDigits = 1) => {
    for (const m of t.matchAll(new RegExp(`${NO_GROUP}(\\d+(?:,\\d+)?)(${SPACE})(?:${words.join('|')})(?![\\p{L}\\p{N}_'’\\-])`, 'gu'))) {
      if (precededByYearWord(m.index)) continue;
      if (m[1].replace(/\D/g, '').length < minDigits) continue;
      const word = m[0].slice(m[1].length + m[2].length);
      add(definition, m.index, m.index + m[0].length, `${m[1]}-${word}`);
    }
  };
  compound(VUOTIAS, AGE);
  compound(PROSENTTINEN, PERCENT_ADJ);
  compound(INEN_FORMS, NUMBER_COMPOUND);
  // Decades and centuries: 1990 luvulla -> 1990-luvulla (number ends in 0).
  for (const m of t.matchAll(new RegExp(`${NO_GROUP}(\\d*0)(${SPACE})(luvulla|luvulta|luvulle|luvun)(?![\\p{L}\\p{N}_'’\\-])`, 'gu'))) {
    // "luvun" is also the genitive of "luku": only a 3-4 digit year counts there.
    if (precededByYearWord(m.index)) continue;
    if (m[1].length < 2 || (m[3] === 'luvun' && m[1].length < 3)) continue;
    add(NUMBER_COMPOUND, m.index, m.index + m[0].length, `${m[1]}-${m[3]}`);
  }
  // The reverse error the source names: 100-vuotta -> 100 vuotta.
  for (const m of t.matchAll(/(?<![\p{L}\p{N}_.,/\-])(\d+)-(vuotta|kuukautta)(?![\p{L}\p{N}_'’\-])/gu)) {
    add(AGE, m.index, m.index + m[0].length, `${m[1]} ${m[2]}`);
  }

  // --- 10. Comma before että, jotta, koska --------------------------------------------------
  for (const m of t.matchAll(new RegExp(`(?<=\\p{L})${SPACE}(että|jotta|koska)(?!${WORD_EDGE})`, 'gu'))) {
    const conj = m[1];
    const at = m.index + m[0].length - conj.length;
    const [lineStart, lineEnd] = lineBounds(m.index, at + conj.length);
    const line = t.slice(lineStart, lineEnd);
    if ((line.match(/\p{L}+/gu)?.length ?? 0) < 4) continue;
    // The clause so far: back to the last sentence mark, comma, or hidden span.
    const window = t.slice(Math.max(lineStart, m.index - 300), m.index);
    const clauseStart = Math.max(...[',', ';', ':', '.', '!', '?', '–', '—', '(', ')', '\0', '"', '”', '“', '«', '»'].map((c) => window.lastIndexOf(c))) + 1;
    const clause = window.slice(clauseStart);
    const words = clause.match(/\p{L}+/gu) ?? [];
    if (words.length === 0) continue;
    if (clauseStart === 0 && m.index - 300 > lineStart) continue; // clause longer than the look-back
    const before = lower(words[words.length - 1]);
    if (COMMA_SILENT_BEFORE.has(before)) continue;
    if (words.length >= 2 && COMMA_SILENT_PAIRS.has(`${lower(words[words.length - 2])} ${before}`)) continue;
    // sekä ... että: the pair can span commas and a long stretch of the sentence.
    const sentence = t.slice(Math.max(lineStart, m.index - 600), m.index);
    if (/(?<![\p{L}\p{N}_])sekä(?![\p{L}\p{N}_])/iu.test(sentence.slice(Math.max(...['.', '!', '?', '\0'].map((c) => sentence.lastIndexOf(c))) + 1))) continue;
    // koska hyvänsä / koska tahansa means "whenever".
    if (conj === 'koska' && /^[ \t\u00a0]+(?:hyvänsä|tahansa)(?![\p{L}\p{N}])/u.test(t.slice(at + 5, at + 20))) continue;
    // A main clause of one word before a very short clause: the comma is optional.
    if (words.length === 1) continue;
    add(COMMA, m.index, at + conj.length, `,${m[0].slice(0, m[0].length - conj.length)}${conj}`);
  }

  return hits.sort((a, b) => a.index - b.index || a.ruleId.localeCompare(b.ruleId));
}
