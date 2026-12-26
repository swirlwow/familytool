// Saves the current card data as the checked copy. Run it after rewardRules.ts matches the bank pages:
//   node tools/update-offer-baseline.mjs     (Node.js 24)
import { writeFileSync } from "node:fs";
import { offerCards, offerUrl, parseOffer } from "../src/app/cards/offerWatch.ts";
const offers = {};
for (const card of offerCards) {
  const response = await fetch(offerUrl(card));
  if (!response.ok) throw Error(card + " HTTP " + response.status);
  offers[card] = parseOffer(await response.json(), card);
}
writeFileSync(
  new URL("../src/app/cards/offerBaseline.json", import.meta.url),
  JSON.stringify({ at: new Date().toISOString(), offers }, null, 1) + "\n",
);
