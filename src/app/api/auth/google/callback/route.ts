import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { nanoid } from "nanoid";
import { z } from "zod";
import { serverEnv } from "@/lib/env";
import { isGoogleConfigured, resolveAppOrigin, sanitizeNextPath, upsertGoogleUser } from "@/features/auth/server";
import { clearOAuthState, issueSession, readOAuthState, readSession } from "@/features/session/server";

export const dynamic = "force-dynamic";

const TokenRes = z.object({
  access_token: z.string().min(10),
  token_type: z.string().optional(),
});

const UserInfoRes = z.object({
  sub: z.string().min(5),
  email: z.string().email(),
  email_verified: z.boolean().optional(),
  name: z.string().optional(),
  picture: z.string().url().optional(),
});

function eqConst(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Complete Google OAuth, upsert creator record, and issue signed session cookie. */
export async function GET(req: NextRequest) {
  const origin = resolveAppOrigin(req);
  const oauth = await readOAuthState();
  await clearOAuthState();

  const next = sanitizeNextPath(oauth?.next);
  const fail = (reason: string) => {
    const url = new URL(next, origin);
    url.searchParams.set("auth_error", reason);
    return NextResponse.redirect(url, { status: 302, headers: { "Cache-Control": "no-store" } });
  };

  if (!isGoogleConfigured()) return fail("not_configured");
  const error = req.nextUrl.searchParams.get("error");
  if (error) return fail(error === "access_denied" ? "cancelled" : "google_denied");

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  if (!oauth || !code || !state || !eqConst(oauth.state, state)) {
    return fail("invalid_state");
  }

  const env = serverEnv();
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: `${origin}/api/auth/google/callback`,
      grant_type: "authorization_code",
      code_verifier: oauth.verifier,
    }),
    cache: "no-store",
  }).catch(() => null);

  if (!tokenRes?.ok) return fail("token_exchange");
  const tokenParsed = TokenRes.safeParse(await tokenRes.json().catch(() => null));
  if (!tokenParsed.success) return fail("token_invalid");

  const userRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokenParsed.data.access_token}` },
    cache: "no-store",
  }).catch(() => null);
  if (!userRes?.ok) return fail("userinfo");

  const infoParsed = UserInfoRes.safeParse(await userRes.json().catch(() => null));
  if (!infoParsed.success || infoParsed.data.email_verified === false) {
    return fail("email_unverified");
  }

  const user = await upsertGoogleUser({
    sub: infoParsed.data.sub,
    email: infoParsed.data.email,
    name: infoParsed.data.name,
    picture: infoParsed.data.picture,
  });
  if (!user) return fail("db_unavailable");

  const existing = await readSession();
  const did = existing?.did ?? nanoid(21);
  await issueSession(did, user.id);

  return NextResponse.redirect(new URL(next, origin), {
    status: 302,
    headers: { "Cache-Control": "no-store" },
  });
}
