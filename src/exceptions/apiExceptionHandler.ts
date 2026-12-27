import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import {
  RepUpException,
  UnauthorizedException,
  ValidationException,
} from "@/exceptions/RepUpException";

// Handler global de exceções HTTP (equivalente ao ApiExceptionHandler / ExceptionFilter)
export function handleApiException(err: unknown): NextResponse {
  if (err instanceof RepUpException) {
    return NextResponse.json(
      {
        erro: err.message,
        error: err.message,
        ...(err.campos ? { campos: err.campos } : {}),
      },
      {
        status: err.statusCode,
        headers: { "Cache-Control": "no-store, private" },
      },
    );
  }

  // Nunca vazar stack trace ou erro interno de Postgres/SDK ao cliente
  console.error("[RepUp API Error]", err);
  return NextResponse.json(
    {
      erro: "Erro interno no servidor. Tente novamente em instantes.",
      error: "Erro interno no servidor. Tente novamente em instantes.",
    },
    {
      status: 500,
      headers: { "Cache-Control": "no-store, private" },
    },
  );
}

export function fromZodError(error: ZodError): ValidationException {
  const campos: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "geral";
    if (!campos[key]) {
      campos[key] = issue.message;
    }
  }
  const firstMessage = error.issues[0]?.message || "Dados inválidos.";
  return new ValidationException(firstMessage, campos);
}

export async function parseJsonBody(req: Request): Promise<unknown> {
  const contentType = req.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new ValidationException("Envie os dados no formato application/json.");
  }
  try {
    return await req.json();
  } catch {
    throw new ValidationException("JSON inválido na requisição.");
  }
}

// Proteção contra CSRF em rotas de mutação (POST/PATCH/DELETE)
export function assertSameOrigin(req: Request): void {
  const secFetchSite = req.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    throw new UnauthorizedException("Requisição bloqueada por política de origem.");
  }

  const origin = req.headers.get("origin");
  if (!origin) return;

  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (!host) return;

  try {
    const originHost = new URL(origin).host;
    if (originHost !== host) {
      throw new UnauthorizedException("Origem da requisição não autorizada.");
    }
  } catch (err) {
    if (err instanceof UnauthorizedException) throw err;
    throw new UnauthorizedException("Cabeçalho Origin inválido.");
  }
}

export function privateJsonResponse<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store, private" },
  });
}
