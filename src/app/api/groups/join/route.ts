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

const joinGroupSchema = z.object({
  inviteCode: z
    .string()
    .trim()
    .min(4, "Informe o código de convite do grupo.")
    .max(16, "Código de convite inválido."),
});

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();
    const body = await parseJsonBody(req);
    const parsed = joinGroupSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const repo = getRepository();
    const group = await repo.joinGroupByCode(user.id, parsed.data.inviteCode);
    return privateJsonResponse({ group });
  } catch (err) {
    return handleApiException(err);
  }
}
