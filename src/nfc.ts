/**
 * NFC for checked text. Sorting combining marks is quadratic in the length of a run, so a word with more than 30
 * marks in a row (the limit of the Unicode stream-safe format, UAX #15) stays as it is: no real word has that.
 */
const LONG_MARK_RUN = /\p{M}{31}/u;
export const nfc = (s: string): string => (LONG_MARK_RUN.test(s) ? s : s.normalize('NFC'));
