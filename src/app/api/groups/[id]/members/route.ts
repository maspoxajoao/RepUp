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

const addMemberSchema = z.object({
  targetUserId: z
    .string()
    .trim()
    .min(2, "Selecione um perfil conectado.")
    .max(64),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();
    const { id } = await context.params;
    const body = await parseJsonBody(req);
    const parsed = addMemberSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const repo = getRepository();
    const group = await repo.addGroupMember(
      user.id,
      id,
      parsed.data.targetUserId,
    );
    return privateJsonResponse({ group }, 201);
  } catch (err) {
    return handleApiException(err);
  }
}
