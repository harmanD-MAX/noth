import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { UpstreamError } from "./http";

/** Parse query params with Zod, run the handler, map failures to clean JSON errors. */
export async function handle<S extends z.ZodTypeAny>(
  input: unknown,
  schema: S,
  run: (args: z.infer<S>) => Promise<unknown>,
  { maxAge = 300, shared = false }: { maxAge?: number; /** same answer for everyone → a CDN may cache it */ shared?: boolean } = {},
) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid", issues: parsed.error.flatten().fieldErrors }, { status: 422 });
  }
  try {
    const data = await run(parsed.data);
    const partial = !!data && typeof data === "object" && (data as { partial?: unknown }).partial === true;
    return NextResponse.json(data, {
      headers: {
        "Cache-Control": partial
          ? "no-store"
          : shared
            ? `public, max-age=${Math.min(maxAge, 600)}, s-maxage=${maxAge}, stale-while-revalidate=${maxAge * 4}`
            : `private, max-age=${maxAge}, stale-while-revalidate=${maxAge * 4}`,
      },
    });
  } catch (e) {
    const src = e instanceof UpstreamError ? e.source : "server";
    console.error("[api]", e);
    return NextResponse.json({ error: "upstream", source: src }, { status: 502 });
  }
}

export const query = (url: string) => Object.fromEntries(new URL(url).searchParams);

export const Lat = z.coerce.number().min(-90).max(90);
export const Lng = z.coerce.number().min(-180).max(180);
export const ISODay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const IATA = z.string().regex(/^[A-Z]{3}$/);
