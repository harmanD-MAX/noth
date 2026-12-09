import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env";
import { createPkcePair, isGoogleConfigured, resolveAppOrigin, sanitizeNextPath } from "@/features/auth/server";
import { issueOAuthState } from "@/features/session/server";

export const dynamic = "force-dynamic";

/** Start Google OAuth 2.0 + PKCE login flow. */
export async function GET(req: NextRequest) {
  const next = sanitizeNextPath(req.nextUrl.searchParams.get("next"));
  const origin = resolveAppOrigin(req);

  if (!isGoogleConfigured()) {
    const back = new URL(next, origin);
    back.searchParams.set("auth_error", "not_configured");
    return NextResponse.redirect(back, { status: 302 });
  }

  const state = randomBytes(24).toString("base64url");
  const { verifier, challenge } = createPkcePair();
  await issueOAuthState({ state, verifier, next });

  const params = new URLSearchParams({
    client_id: serverEnv().GOOGLE_CLIENT_ID!,
    redirect_uri: `${origin}/api/auth/google/callback`,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });

  return NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, {
    status: 302,
    headers: { "Cache-Control": "no-store" },
  });
}
