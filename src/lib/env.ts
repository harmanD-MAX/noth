import { z } from "zod";

/**
 * Server-only environment. Validated lazily so a missing secret fails loudly
 * on the first request that needs it, with a message that says how to fix it.
 */
const ServerEnv = z.object({
  NOTH_SECRET: z
    .string()
    .min(32, "NOTH_SECRET must be at least 32 characters. Generate one: openssl rand -base64 32"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  GOOGLE_CLIENT_ID: z.string().trim().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().trim().min(1).optional(),
  APP_URL: z.string().url().optional(),
});

export type ServerEnv = z.infer<typeof ServerEnv>;

let cached: ServerEnv | null = null;

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = ServerEnv.safeParse({
    NOTH_SECRET: process.env.NOTH_SECRET,
    NODE_ENV: process.env.NODE_ENV,
    GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || undefined,
    GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || undefined,
    APP_URL: process.env.APP_URL || undefined,
  });
  if (!parsed.success) {
    throw new Error(`Invalid server env: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
  }
  cached = parsed.data;
  return cached;
}
