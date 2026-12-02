// Measures retrieval quality: for each test question, is the expected section in the top-k results?
// Run with: npm run eval            (retrieval only — 1 embedding call per question)
//           npm run eval -- --answers  (also generates answers so you can read them)
import { readFile } from 'node:fs/promises';
import { retrieve, buildContext, getClient, SYSTEM_PROMPT, CHAT_MODEL, TOP_K, MIN_SCORE } from '../rag/core.js';

// [question, the section heading that should be retrieved]
const CASES = [
  ['What is the thinnest cinnamon grade you sell?', 'Alba — Ultra-thin Luxury (rarest grade)'],
  ['How thick are C4 quills?', 'C4 — Continental Grade (popular export)'],
  ['Which grade is best for making cinnamon powder cheaply?', 'H2 — Hamburg Grade (economical)'],
  ['What grade is popular in Mexico?', 'M — Mexican Grade'],
  ['What is your powder made from?', 'Ceylon Cinnamon Powder (ready to use)'],
  ['Which grade should I pick for a luxury gift shop?', 'Which grade should I choose?'],
  ['How much does a kilo cost?', 'Prices, minimum order quantity and shipping costs'],
  ['What is the minimum order?', 'Prices, minimum order quantity and shipping costs'],
  ['What is your WhatsApp number?', 'Contact details'],
  ['Are you open on Sunday?', 'Business hours (Sri Lanka time)'],
  ['Can you put my brand on the packaging?', 'Custom packaging and private labelling'],
  ['Can I get a sample before ordering?', 'Samples'],
  ['Do you ship to Europe?', 'Shipping'],
  ['How is the cinnamon peeled?', '2. Traditional hand-peeling'],
  ['Is this real cinnamon or cassia?', 'Ceylon cinnamon vs cassia'],
  ['Who runs the company?', 'Leadership (Board of Directors)'],
  ['When was Golden Bark founded?', 'Who we are'],
  ['Where does your cinnamon come from?', 'Where our cinnamon comes from'],
];

const showAnswers = process.argv.includes('--answers');
const index = JSON.parse(await readFile(new URL('../rag/index.json', import.meta.url), 'utf8'));

let hitsAt1 = 0;
let hitsAtK = 0;
for (const [question, expected] of CASES) {
  const results = await retrieve(index, question);
  const rank = results.findIndex((r) => r.heading === expected) + 1;
  if (rank === 1) hitsAt1++;
  if (rank > 0) hitsAtK++;

  const mark = rank === 1 ? '✓' : rank > 0 ? `~${rank}` : '✗';
  const top = results[0];
  console.log(`${mark.padEnd(3)} ${question}`);
  if (rank !== 1) console.log(`      expected "${expected}", got "${top.heading}" (${top.score.toFixed(3)})`);
  if (top.score < MIN_SCORE) console.log(`      top score below MIN_SCORE (${MIN_SCORE}) — context would be empty`);

  if (showAnswers) {
    const response = await getClient().models.generateContent({
      model: CHAT_MODEL,
      contents: `${buildContext(results)}\n\nVisitor question: ${question}`,
      config: { systemInstruction: SYSTEM_PROMPT, maxOutputTokens: 600 },
    });
    console.log(`      → ${response.text?.replace(/\n/g, '\n        ')}\n`);
  }
}

const pct = (n) => `${((n / CASES.length) * 100).toFixed(0)}%`;
console.log(`\nHit@1: ${hitsAt1}/${CASES.length} (${pct(hitsAt1)})   Hit@${TOP_K}: ${hitsAtK}/${CASES.length} (${pct(hitsAtK)})`);
