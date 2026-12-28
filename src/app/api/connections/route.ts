import { z } from "zod";
import {
  assertSameOrigin,
  fromZodError,
  handleApiException,
  parseJsonBody,
  privateJsonResponse,
} from "@/exceptions/apiExceptionHandler";
import { getRepository } from "@/infrastructure/repositories";
import { requireAuthUser } from "@/services/AuthGuard";

const requestConnectionSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, "Informe o @usuário.")
    .max(32, "O @usuário deve ter no máximo 32 caracteres."),
  relationType: z.enum(["friend", "coach_student"]).default("friend"),
});

export async function GET() {
  try {
    const user = await requireAuthUser();
    const repo = getRepository();
    const overview = await repo.listConnections(user.id);
    return privateJsonResponse(overview);
  } catch (err) {
    return handleApiException(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();
    const body = await parseJsonBody(req);
    const parsed = requestConnectionSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const repo = getRepository();
    const connection = await repo.requestConnection(
      user.id,
      parsed.data.username,
      parsed.data.relationType,
    );
    return privateJsonResponse({ connection }, 201);
  } catch (err) {
    return handleApiException(err);
  }
}
