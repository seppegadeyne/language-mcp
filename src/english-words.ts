import { hunspellRejected } from './hunspell.js';

/**
 * General web and software words that the bundled en_US dictionary lacks
 * (checked against SCOWL 2026.02.25). No client names, project terms, file
 * names, or code words. A test fails when the dictionary learns an entry.
 */
export const ENGLISH_WEB_WORDS: ReadonlySet<string> = new Set(`
  integrations chatbot chatbots frontend frontends backend backends webhook
  webhooks copywriting onboarding agentic subagent subagents config configs
  changelog changelogs ecommerce serverless scrollable stylesheet stylesheets noindex
  nofollow hreflang crawlable indexable findable prebuilt walkthrough walkthroughs
  breakpoint viewport viewports whitespace wireframe wireframes mockup mockups
  minify minified linter linters toolset toolsets subfolder subfolders
  filesystem filesystems runtimes schemas allowlist allowlists readonly lifecycle
  lifecycles oversized untrusted flyer flyers tokenizer tokenizers APIs
  PDFs CVEs SaaS JSON OAuth TypeScript LinkedIn WhatsApp
`.trim().split(/\s+/));

/**
 * Cased like a dictionary entry: a lowercase word may also be capitalized or in
 * all capitals; a word with fixed capitals only as listed. 's and ’s are allowed.
 */
export function isEnglishWebWord(word: string): boolean {
  const base = word.replace(/['’]s$/i, '');
  if (ENGLISH_WEB_WORDS.has(base)) return true;
  const low = base.toLowerCase();
  return ENGLISH_WEB_WORDS.has(low) && (base === base.toUpperCase() || base === low[0].toUpperCase() + low.slice(1));
}

// your's, their's: the possessive pronoun has no apostrophe.
const PRONOUN = /^(?:you|your|yours|he|her|hers|his|my|mine|our|ours|their|theirs|its|they|them|we|us|me|whose|i)$/i;

/**
 * The rejected words that are correct after all: listed web words, and 's after a
 * known word (the dictionary lists profile and Stripe, but not every possessive).
 */
export async function acceptedEnglish(rejected: string[]): Promise<Set<string>> {
  const accepted = new Set(rejected.filter(isEnglishWebWord));
  const bases = new Map(rejected
    .filter((word) => /\p{L}['’]s$/u.test(word) && !accepted.has(word))
    .map((word) => [word, word.slice(0, -2)] as const)
    .filter(([, base]) => !PRONOUN.test(base)));
  if (bases.size === 0) return accepted;
  const unknown = await hunspellRejected([...new Set(bases.values())], 'en_US');
  for (const [word, base] of bases) if (!unknown.has(base)) accepted.add(word);
  return accepted;
}
