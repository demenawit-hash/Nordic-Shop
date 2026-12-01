import { z } from "zod";


const int = (def: number) => z.coerce.number().int().nonnegative().default(def);

const EnvSchema = z.object({
  APP_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),

  DATABASE_URL: z.string().min(1).default("pglite://.data/pglite"),
  SESSION_SECRET: z.string().min(32).default("dev-only-session-secret-change-me-0123456789"),

  STORAGE_PROVIDER: z.enum(["supabase", "local"]).default("local"),
  LOCAL_STORAGE_DIR: z.string().default(".data/storage"),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_STORAGE_BUCKET: z.string().default("artworks"),

  IMAGE_PROVIDER: z.enum(["fal", "mock"]).default("mock"),
  FAL_KEY: z.string().optional(),
  FAL_GENERATION_MODEL: z.string().default("fal-ai/bytedance/seedream/v4/edit"),
  UPSCALER_PROVIDER: z.enum(["fal", "mock"]).default("mock"),
  FAL_UPSCALE_MODEL: z.string().default("fal-ai/esrgan"),

  EVALUATOR_PROVIDER: z.enum(["fal", "anthropic", "mock"]).default("mock"),
  /** Vision models on fal's any-llm endpoint (billed to the fal account): the full check and the dedicated hands/fingers check. */
  FAL_EVAL_MODEL: z.string().default("google/gemini-2.5-flash"),
  FAL_ANATOMY_MODEL: z.string().default("google/gemini-2.5-flash"),
  PHOTO_VALIDATOR: z.enum(["anthropic", "basic"]).default("basic"),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-haiku-4-5-20251001"),

  PAYMENT_PROVIDER: z.enum(["stripe", "mock"]).default("mock"),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),

  EMAIL_PROVIDER: z.enum(["resend", "console"]).default("console"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("Pet Portraits <hello@example.com>"),
  SUPPORT_EMAIL: z.string().email().default("support@example.com"),
  ADMIN_NOTIFY_EMAIL: z.string().email().optional(),

  JOB_RUNNER: z.enum(["inline", "trigger"]).default("inline"),
  TRIGGER_SECRET_KEY: z.string().optional(),

  ADMIN_AUTH: z.enum(["supabase", "password"]).default("password"),
  ADMIN_EMAILS: z.string().default(""),
  ADMIN_PASSWORD: z.string().optional(),

  TURNSTILE_SECRET_KEY: z.string().optional(),
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: z.string().optional(),
  NEXT_PUBLIC_POSTHOG_KEY: z.string().optional(),
  NEXT_PUBLIC_POSTHOG_HOST: z.string().url().default("https://eu.i.posthog.com"),
  SENTRY_DSN: z.string().optional(),
  CRON_SECRET: z.string().optional(),

  // Limits & business configuration (all overridable without code changes)
  MAX_UPLOAD_MB: int(20),
  MIN_UPLOAD_PX: int(512),
  MAX_GENERATIONS_PER_SESSION: int(8),
  GENERATION_RATE_LIMIT_PER_IP_PER_HOUR: int(12),
  UPLOAD_RATE_LIMIT_PER_IP_PER_HOUR: int(20),
  CHECKOUT_RATE_LIMIT_PER_IP_PER_HOUR: int(20),
  /** How long an affiliate link visit keeps credit for the customer's order (last click wins). */
  AFFILIATE_ATTRIBUTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  MAX_GENERATION_ATTEMPTS: int(2),
  GENERATION_TIMEOUT_SECONDS: int(240),
  STALE_JOB_MINUTES: int(15),
  MIN_PRINT_DPI: int(200),
  DELIVERY_POSTAL_PREFIXES: z.string().default("40"),
  GENERATION_COST_CENTS: z.coerce.number().default(3),
  UPSCALE_COST_CENTS: z.coerce.number().default(1),
  EVALUATION_COST_CENTS: z.coerce.number().default(1),
  PAYMENT_FEE_PERCENT: z.coerce.number().default(1.5),
  PAYMENT_FEE_FIXED_CENTS: z.coerce.number().default(25),
  // Mock evaluator behaviour for demos/tests: pass | fail_first | fail_all
  MOCK_EVAL_MODE: z.enum(["pass", "fail_first", "fail_all"]).default("pass"),
});

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | null = null;

export function getEnv(): Env {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const env = parsed.data;
  assertConsistent(env);
  cached = env;
  return env;
}

/** Test helper: force re-read of process.env. */
export function resetEnvCache() {
  cached = null;
}

function assertConsistent(env: Env) {
  const problems: string[] = [];
  const need = (cond: boolean, msg: string) => {
    if (!cond) problems.push(msg);
  };

  if (env.STORAGE_PROVIDER === "supabase" || env.ADMIN_AUTH === "supabase") {
    need(!!env.SUPABASE_URL, "SUPABASE_URL is required");
    need(!!env.SUPABASE_ANON_KEY, "SUPABASE_ANON_KEY is required");
  }
  if (env.STORAGE_PROVIDER === "supabase") need(!!env.SUPABASE_SERVICE_ROLE_KEY, "SUPABASE_SERVICE_ROLE_KEY is required");
  if (env.IMAGE_PROVIDER === "fal" || env.UPSCALER_PROVIDER === "fal" || env.EVALUATOR_PROVIDER === "fal") need(!!env.FAL_KEY, "FAL_KEY is required");
  if (env.EVALUATOR_PROVIDER === "anthropic" || env.PHOTO_VALIDATOR === "anthropic")
    need(!!env.ANTHROPIC_API_KEY, "ANTHROPIC_API_KEY is required");
  if (env.PAYMENT_PROVIDER === "stripe") {
    need(!!env.STRIPE_SECRET_KEY, "STRIPE_SECRET_KEY is required");
    need(!!env.STRIPE_WEBHOOK_SECRET, "STRIPE_WEBHOOK_SECRET is required");
  }
  if (env.EMAIL_PROVIDER === "resend") need(!!env.RESEND_API_KEY, "RESEND_API_KEY is required");
  if (env.JOB_RUNNER === "trigger") need(!!env.TRIGGER_SECRET_KEY, "TRIGGER_SECRET_KEY is required");
  if (env.ADMIN_AUTH === "password" && env.APP_ENV === "production")
    need(!!env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.length >= 12, "ADMIN_PASSWORD (min 12 chars) is required when ADMIN_AUTH=password");

  // Demo/mock mode must never run in production by accident.
  if (env.APP_ENV === "production") {
    need(env.IMAGE_PROVIDER !== "mock", "IMAGE_PROVIDER=mock is not allowed in production");
    need(env.UPSCALER_PROVIDER !== "mock", "UPSCALER_PROVIDER=mock is not allowed in production");
    need(env.PAYMENT_PROVIDER !== "mock", "PAYMENT_PROVIDER=mock is not allowed in production");
    need(env.EMAIL_PROVIDER !== "console", "EMAIL_PROVIDER=console is not allowed in production");
    need(env.STORAGE_PROVIDER !== "local", "STORAGE_PROVIDER=local is not allowed in production");
    need(!env.DATABASE_URL.startsWith("pglite"), "PGlite DATABASE_URL is not allowed in production");
    need(!env.SESSION_SECRET.startsWith("dev-only"), "SESSION_SECRET must be set in production");
    need(env.APP_URL.startsWith("https://"), "APP_URL must be https in production");
  }

  if (problems.length) throw new Error(`Invalid environment configuration:\n- ${problems.join("\n- ")}`);
}

export function postalPrefixes(env = getEnv()): string[] {
  return env.DELIVERY_POSTAL_PREFIXES.split(",").map((s) => s.trim()).filter(Boolean);
}

export function adminEmails(env = getEnv()): string[] {
  return env.ADMIN_EMAILS.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}
