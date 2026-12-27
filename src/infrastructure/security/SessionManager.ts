import crypto from "crypto";
import { cookies } from "next/headers";
import type { NextResponse } from "next/server";
import { SESSION_TTL_SECONDS } from "@/domain/constants";
import { ConfigurationException } from "@/exceptions/RepUpException";

const SCRYPT_N = 32768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

function scryptDerive(
  password: string,
  salt: string,
  keylen: number,
  options?: crypto.ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const callback = (err: Error | null, derivedKey: Buffer) => {
      if (err) reject(err);
      else resolve(derivedKey);
    };
    if (options) {
      crypto.scrypt(password, salt, keylen, options, callback);
    } else {
      crypto.scrypt(password, salt, keylen, callback);
    }
  });
}

const DEV_FALLBACK_SECRET = "repup-dev-only-local-ephemeral-secret-32bytes";
const FORBIDDEN_PROD_SECRETS = new Set([
  "repup-dev-secret-change-in-production-2026",
  "troque-por-uma-chave-secreta-longa-em-producao",
  DEV_FALLBACK_SECRET,
]);

// Hash dummy usado para manter tempo constante quando usuário não existe (evita timing oracle)
const DUMMY_PASSWORD_HASH =
  "scrypt$32768$8$1$00000000000000000000000000000000$" + "0".repeat(128);

export function getSessionCookieName(): string {
  return process.env.NODE_ENV === "production"
    ? "__Host-repup_session"
    : "repup_session";
}

function getAuthSecret(): string {
  const raw = process.env.AUTH_SECRET?.trim() || "";
  if (process.env.NODE_ENV === "production") {
    if (raw.length < 32 || FORBIDDEN_PROD_SECRETS.has(raw)) {
      throw new ConfigurationException(
        "AUTH_SECRET precisa ser configurado em produção com pelo menos 32 caracteres aleatórios.",
      );
    }
    return raw;
  }
  return raw || DEV_FALLBACK_SECRET;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = await scryptDerive(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${derived.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  try {
    if (storedHash.startsWith("scrypt$")) {
      const parts = storedHash.split("$");
      if (parts.length !== 6) return false;
      const N = Number(parts[1]);
      const r = Number(parts[2]);
      const p = Number(parts[3]);
      const salt = parts[4];
      const keyHex = parts[5];
      if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) {
        return false;
      }
      const keyBuf = Buffer.from(keyHex, "hex");
      const derived = await scryptDerive(password, salt, keyBuf.length, {
        N,
        r,
        p,
        maxmem: SCRYPT_MAXMEM,
      });
      if (derived.length !== keyBuf.length) return false;
      return crypto.timingSafeEqual(derived, keyBuf);
    }

    // Compatibilidade com hashes legados salt:keyHex
    const legacy = storedHash.split(":");
    if (legacy.length !== 2) return false;
    const [salt, keyHex] = legacy;
    const keyBuf = Buffer.from(keyHex, "hex");
    const derived = await scryptDerive(password, salt, keyBuf.length);
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export async function dummyPasswordVerify(password: string): Promise<void> {
  await verifyPassword(password, DUMMY_PASSWORD_HASH);
}

interface SessionPayload {
  uid: string;
  exp: number;
}

export function createSessionToken(
  userId: string,
  ttlSeconds = SESSION_TTL_SECONDS,
): string {
  const payload: SessionPayload = {
    uid: userId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto
    .createHmac("sha256", getAuthSecret())
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  let expectedSig: string;
  try {
    expectedSig = crypto
      .createHmac("sha256", getAuthSecret())
      .update(encoded)
      .digest("base64url");
  } catch {
    return null;
  }

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, "base64url").toString("utf8"),
    ) as SessionPayload;
    if (!payload.uid || typeof payload.exp !== "number") return null;
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload.uid;
  } catch {
    return null;
  }
}

export function attachSessionCookie(res: NextResponse, userId: string): void {
  const token = createSessionToken(userId);
  res.cookies.set({
    name: getSessionCookieName(),
    value: token,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set({
    name: getSessionCookieName(),
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

export async function getSessionUserId(): Promise<string | null> {
  const cookieStore = await cookies();
  const raw = cookieStore.get(getSessionCookieName())?.value;
  if (!raw) return null;
  return verifySessionToken(raw);
}
