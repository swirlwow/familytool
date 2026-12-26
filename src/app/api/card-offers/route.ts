import { NextResponse } from "next/server";
import { offerCards, offerUrl, parseOffer, type Offer, type OfferCard } from "@/app/cards/offerWatch";

export const dynamic = "force-dynamic";

/** Fetches public card data only. No user or account data is sent. Sign-in is enforced in src/proxy.ts. */
export async function GET() {
  const offers: Partial<Record<OfferCard, Offer>> = {};
  const failed: OfferCard[] = [];
  await Promise.all(
    offerCards.map(async (card) => {
      try {
        const response = await fetch(offerUrl(card), {
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) throw new Error("HTTP " + response.status);
        offers[card] = parseOffer(await response.json(), card);
      } catch (error) {
        console.warn("Card offer check failed", card, error);
        failed.push(card);
      }
    }),
  );
  return NextResponse.json({ offers, failed });
}
