import crypto from "crypto";
import { createClient } from "@supabase/supabase-js";
import type { NextResponse } from "next/server";
import { cookies } from "next/headers";

const PKCE_COOKIE_NAME = "repup_oauth_pkce";
const PKCE_TTL_SECONDS = 60 * 10; // 10 minutos

function getSigningSecret(): string {
  return (
    process.env.AUTH_SECRET?.trim() ||
    "repup-dev-only-local-ephemeral-secret-32bytes"
  );
}

function signPayload(data: Record<string, string>): string {
  const encoded = Buffer.from(
    JSON.stringify({
      data,
      exp: Math.floor(Date.now() / 1000) + PKCE_TTL_SECONDS,
    }),
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

function verifyPayload(raw: string): Record<string, string> | null {
  const parts = raw.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto
    .createHmac("sha256", getSigningSecret())
    .update(encoded)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as { data?: Record<string, string>; exp?: number };
    if (!parsed.data || !parsed.exp) return null;
    if (parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function isGoogleOAuthAvailable(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
  );
}

export function resolveSafeOrigin(req: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  const url = new URL(req.url);
  return url.origin;
}

// Inicia fluxo OAuth2 PKCE do Google via Supabase Auth e captura code_verifier em memória
export async function startGoogleOAuthFlow(origin: string): Promise<{
  redirectUrl: string;
  pkceEntries: Record<string, string>;
}> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim();

  const pkceEntries: Record<string, string> = {};
  const client = createClient(url, anonKey, {
    auth: {
      flowType: "pkce",
      detectSessionInUrl: false,
      autoRefreshToken: false,
      persistSession: true,
      storage: {
        getItem: (key) => pkceEntries[key] ?? null,
        setItem: (key, value) => {
          pkceEntries[key] = value;
        },
        removeItem: (key) => {
          delete pkceEntries[key];
        },
      },
    },
  });

  const { data, error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/api/auth/google/callback`,
      skipBrowserRedirect: true,
      queryParams: {
        prompt: "select_account",
      },
    },
  });

  if (error || !data.url) {
    throw new Error(error?.message || "Não foi possível iniciar o login com Google.");
  }

  return { redirectUrl: data.url, pkceEntries };
}

export function attachPkceCookie(
  res: NextResponse,
  entries: Record<string, string>,
): void {
  res.cookies.set({
    name: PKCE_COOKIE_NAME,
    value: signPayload(entries),
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: PKCE_TTL_SECONDS,
  });
}

export function clearPkceCookie(res: NextResponse): void {
  res.cookies.set({
    name: PKCE_COOKIE_NAME,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

// Troca o authorization code pelo usuário autenticado no Google/Supabase usando o PKCE verifier
export async function exchangeGoogleOAuthCode(code: string): Promise<{
  id: string;
  email: string;
  displayName: string;
}> {
  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(PKCE_COOKIE_NAME)?.value;
  if (!rawCookie) {
    throw new Error("PKCE_MISSING");
  }

  const pkceEntries = verifyPayload(rawCookie);
  if (!pkceEntries) {
    throw new Error("PKCE_INVALID");
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim();

  const client = createClient(url, anonKey, {
    auth: {
      flowType: "pkce",
      detectSessionInUrl: false,
      autoRefreshToken: false,
      persistSession: true,
      storage: {
        getItem: (key) => pkceEntries[key] ?? null,
        setItem: (key, value) => {
          pkceEntries[key] = value;
        },
        removeItem: (key) => {
          delete pkceEntries[key];
        },
      },
    },
  });

  const { data, error } = await client.auth.exchangeCodeForSession(code);
  if (error || !data.user || !data.user.email) {
    throw new Error(error?.message || "EXCHANGE_FAILED");
  }

  const meta = data.user.user_metadata || {};
  const displayName =
    (typeof meta.full_name === "string" && meta.full_name.trim()) ||
    (typeof meta.name === "string" && meta.name.trim()) ||
    data.user.email.split("@")[0];

  return {
    id: data.user.id,
    email: data.user.email,
    displayName,
  };
}
