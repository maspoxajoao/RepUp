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

const updateRoleSchema = z.object({
  role: z.enum(["ADMIN", "PERSONAL", "MEMBER"], {
    invalid_type_error: "Papel inválido. Use ADMIN, PERSONAL ou MEMBER.",
  }),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(req);
    const actor = await requireAuthUser();
    requireRole(
      actor,
      ["ADMIN"],
      "Apenas administradores podem alterar papéis de acesso.",
    );

    const { id } = await context.params;
    const body = await parseJsonBody(req);
    const parsed = updateRoleSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const repo = getRepository();
    const user = await repo.updateUserRole(actor.id, id, parsed.data.role);
    return privateJsonResponse({ user });
  } catch (err) {
    return handleApiException(err);
  }
}
