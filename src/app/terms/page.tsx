import type { Metadata } from "next";
import { LegalPage } from "@/features/legal/LegalPage";

export const metadata: Metadata = { title: "Terms of use", description: "The rules for using noth." };

export default function TermsPage() {
  return (
    <LegalPage label="Legal" title="Terms of use" updated="9 December 2026">
      <p>By using noth you agree to these terms. They’re short, so please read them.</p>

      <h2>What noth is</h2>
      <p>
        noth is a free trip planner. It suggests places, builds day plans, and compares flight and hotel prices from partners. We are not a travel agent: we don’t sell
        tickets or rooms, and every booking is made directly with the partner you choose.
      </p>

      <h2>Plans are suggestions</h2>
      <ul>
        <li>Opening hours, prices, weather, crowd levels, drive times and routes come from public and partner data and can be wrong or out of date.</li>
        <li>Check anything important (opening times, visas, entry rules, road and weather conditions) before you rely on it.</li>
        <li>Prices shown are estimates; the partner’s checkout price is the one that counts.</li>
      </ul>

      <h2>Bookings and partners</h2>
      <p>
        Bookings, payments, changes and refunds are between you and the partner, under their terms. We may earn a commission when you book through a link; it never changes
        your price.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>You can use noth without an account. If you sign in with Google, keep access to that account secure.</li>
        <li>You’re responsible for what you share, including trip links, squad votes and reels.</li>
      </ul>

      <h2>Things you can’t do</h2>
      <ul>
        <li>Upload anything illegal, hateful, or that you don’t have the right to share.</li>
        <li>Scrape the service, overload it, or try to get around rate limits or security.</li>
        <li>Pretend to be someone else, or use noth to harass anyone.</li>
      </ul>
      <p>We can remove content or block access when these rules are broken.</p>

      <h2>Content and credits</h2>
      <p>
        Maps are © OpenStreetMap contributors. Place photos come from Wikimedia Commons under their own licences. The noth name, design and code belong to us.
      </p>

      <h2>No guarantees</h2>
      <p>
        noth is provided “as is”. We work hard to keep it accurate and available, but we can’t promise it will always be either. To the extent the law allows, we aren’t
        liable for losses from relying on a plan, a price or a partner’s service.
      </p>

      <h2>Changes</h2>
      <p>We may update these terms. If we do, we’ll change the date at the top; continuing to use noth means you accept the new version.</p>
    </LegalPage>
  );
}
