import { NextResponse } from "next/server";
import { getPwaIconBuffer } from "@/infrastructure/pwa/IconRenderer";

export async function GET(
  _req: Request,
  context: { params: Promise<{ name: string }> },
) {
  const { name } = await context.params;
  const png = getPwaIconBuffer(name);
  if (!png) {
    return NextResponse.json({ erro: "Ícone não encontrado." }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(png), {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
