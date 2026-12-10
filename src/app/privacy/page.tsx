import type { Metadata } from "next";
import { LegalPage } from "@/features/legal/LegalPage";

export const metadata: Metadata = { title: "Privacy policy", description: "What noth collects, why, and what you can do about it." };

export default function PrivacyPage() {
  return (
    <LegalPage label="Legal" title="Privacy policy" updated="9 December 2026">
      <p>
        noth plans trips. To do that well we need a little information, and we try to keep it to that. We don’t sell your data, we don’t show ads, and we don’t use analytics or
        tracking cookies.
      </p>

      <h2>What stays on your device</h2>
      <ul>
        <li>Your trips, plans and settings are stored in your browser so they work offline. Clearing your browser data removes them.</li>
        <li>
          If you let noth use your location (for “No idea where?”), it’s used to find places near you. We send a rounded position (about 10 km) to our server to work out drive
          times; we don’t keep a history of where you’ve been.
        </li>
      </ul>

      <h2>What we keep if you sign in</h2>
      <ul>
        <li>Your name, email address and Google account ID, from Google sign-in. We never see your Google password.</li>
        <li>Copies of your trips, so they appear on every device you sign in on.</li>
        <li>The name you choose to show friends when you share a trip.</li>
      </ul>

      <h2>When you plan with friends</h2>
      <ul>
        <li>Squad votes store each person’s nickname, votes, availability and trip-style answers so everyone sees the same board.</li>
        <li>Anyone with a vote or invite link can join it, so only share links with people you trust.</li>
      </ul>

      <h2>Reels you share</h2>
      <p>
        When you tap “Share link” on a reel, the video is uploaded to our server and anyone with the link can watch it. Downloading a reel keeps it on your device only.
      </p>

      <h2>Services we use</h2>
      <p>To build a plan, noth asks these services for public information. They receive the place or route being looked up, not your account details:</p>
      <ul>
        <li>Google, for sign-in.</li>
        <li>OpenStreetMap, OpenFreeMap and FOSSGIS routing, for maps and routes.</li>
        <li>Wikidata and Wikimedia Commons, for places and photos.</li>
        <li>Open-Meteo, for weather and terrain.</li>
        <li>Travelpayouts and hotel price partners, for fares and room prices.</li>
      </ul>
      <p>
        When you open a booking link you leave noth and the partner’s own privacy policy applies. We may earn a commission from some bookings; it never changes your price.
      </p>

      <h2>Cookies</h2>
      <p>
        We use one cookie to keep you signed in (<code>noth_sid</code>) and one short-lived cookie during Google sign-in (<code>noth_oauth</code>). That’s all.
      </p>

      <h2>Security and abuse</h2>
      <p>We use your IP address briefly to limit request rates and stop abuse. It isn’t linked to your account or kept long-term.</p>

      <h2>Your choices</h2>
      <ul>
        <li>Delete a trip from My trips at any time. Deleting it while signed in removes our copy too.</li>
        <li>Sign out whenever you like; your trips stay in your browser.</li>
        <li>To have your account and everything linked to it deleted, email us and we’ll do it.</li>
      </ul>

      <h2>Children</h2>
      <p>noth isn’t meant for children under 13, and we don’t knowingly collect their information.</p>

      <h2>Changes</h2>
      <p>If we change this policy we’ll update the date at the top. Big changes will be announced in the app.</p>
    </LegalPage>
  );
}
