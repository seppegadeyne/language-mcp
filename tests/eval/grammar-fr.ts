// Opt-in: runs the REAL Grammalecte install over sample sentences.
// Usage: npx tsx tests/eval/grammar-fr.ts
import { findFrenchGrammarIssues, grammalecteStatus } from '../../src/grammar-fr.js';

const wrong = ['Les enfant sont partis.', 'Il a manger.', 'Je vais a la plage.', 'Où tu veux, ou tu vas.', 'Elle est allé.', "Les pommes que j'ai mangé étaient bonnes."];
const right = ["Les pommes que j'ai mangées étaient bonnes.", 'Nous installons des lignes de vie conformes à la norme EN 795.'];

async function main() {
  console.log(JSON.stringify(grammalecteStatus()));
  for (const [label, list] of [['WRONG', wrong], ['CORRECT', right]] as const) {
    for (const s of list) {
      const r = await findFrenchGrammarIssues(s, {});
      const hits = r.issues.map((i) => `${i.ruleId} "${i.matched}" -> ${i.suggestion}`);
      console.log(`${label} | ${s} | ${r.status} | ${hits.join('; ') || '(none)'}`);
    }
  }
}
void main();
