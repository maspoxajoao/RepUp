import { RateLimitException } from "@/exceptions/RepUpException";

interface BucketEntry {
  timestamps: number[];
}

const buckets = new Map<string, BucketEntry>();

// Limitador deslizante em memória para proteger login, cadastro e cota gratuita do Gemini
export function enforceRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number,
  message = "Muitas tentativas em pouco tempo. Aguarde alguns instantes e tente novamente.",
): void {
  const now = Date.now();
  const cutoff = now - windowMs;
  const current = buckets.get(key)?.timestamps.filter((t) => t > cutoff) ?? [];

  if (current.length >= maxRequests) {
    buckets.set(key, { timestamps: current });
    throw new RateLimitException(message);
  }

  current.push(now);
  buckets.set(key, { timestamps: current });

  // Limpeza periódica simples para evitar crescimento ilimitado
  if (buckets.size > 5000) {
    for (const [bucketKey, entry] of buckets.entries()) {
      const fresh = entry.timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        buckets.delete(bucketKey);
      }
    }
  }
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return req.headers.get("x-real-ip")?.trim() || "local";
}

export function resetRateLimiterForTests(): void {
  buckets.clear();
}
