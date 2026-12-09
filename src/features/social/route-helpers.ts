import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { actorId, readSession, type SessionData } from "@/features/session/server";

export const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

/** Parse a JSON body and require a session (crew/voters use device id; signed-in creators use `u:<uid>`). */
export async function withSession<S extends z.ZodTypeAny>(
  req: Request,
  schema: S,
  run: (actor: string, body: z.infer<S>, session: SessionData) => Promise<Response>,
): Promise<Response> {
  const session = await readSession();
  if (!session) return json({ error: "no_session" }, 401);
  const body = await req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: "invalid", issues: parsed.error.flatten().fieldErrors }, 422);
  return run(actorId(session), parsed.data, session);
}

export const DB_DOWN = () => json({ error: "db_unavailable", hint: "Start Postgres: docker compose up -d" }, 503);
