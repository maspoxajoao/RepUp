import { z } from "zod";
import {
  assertSameOrigin,
  fromZodError,
  handleApiException,
  parseJsonBody,
  privateJsonResponse,
} from "@/exceptions/apiExceptionHandler";
import { getRepository } from "@/infrastructure/repositories";
import { requireAuthUser, requireRole } from "@/services/AuthGuard";

const assignPlanSchema = z.object({
  targetUserId: z
    .string()
    .trim()
    .min(2, "Selecione o perfil que receberá a planilha.")
    .max(64),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(req);
    const actor = await requireAuthUser();
    requireRole(
      actor,
      ["ADMIN", "PERSONAL"],
      "Apenas perfis Personal ou Administrador podem atribuir planilhas diretamente.",
    );

    const { id } = await context.params;
    const body = await parseJsonBody(req);
    const parsed = assignPlanSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const repo = getRepository();
    const plan = await repo.assignPlanToUser(
      actor.id,
      id,
      parsed.data.targetUserId,
    );
    return privateJsonResponse({ plan }, 201);
  } catch (err) {
    return handleApiException(err);
  }
}
