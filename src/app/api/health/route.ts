import { NextResponse } from "next/server";

// Health check mínimo sem expor detalhes internos de banco ou modelo de IA para não autenticados
export async function GET() {
  return NextResponse.json(
    { ok: true, app: "RepUp" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
