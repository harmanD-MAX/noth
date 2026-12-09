import "server-only";
import { z } from "zod";
import { serverEnv } from "@/lib/env";
import { signToken, verifyToken, type VerifyResult } from "@/lib/security/hmac";
import { ISODate } from "@/features/trips/schema";

/**
 * Group invite link payload. Signed (tamper-proof) but NOT encrypted — it only
 * carries what the invite card shows. No personal data goes in here.
 */
export const InvitePayload = z.object({
  tid: z.string().regex(/^[a-z0-9]{8,32}$/),
  dst: z.string().min(1).max(60),
  cc: z.string().length(2),
  sd: ISODate,
  ed: ISODate,
  n: z.number().int().min(2).max(30),
});
export type InvitePayload = z.infer<typeof InvitePayload>;

const INVITE_TTL = 60 * 60 * 24 * 14; // 14 days

export function signInvite(p: InvitePayload): Promise<string> {
  return signToken(serverEnv().NOTH_SECRET, "invite", InvitePayload.parse(p), INVITE_TTL);
}

export function verifyInvite(token: string): Promise<VerifyResult<InvitePayload>> {
  return verifyToken(serverEnv().NOTH_SECRET, "invite", token, InvitePayload);
}
