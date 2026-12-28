import {
  assertSameOrigin,
  handleApiException,
  privateJsonResponse,
} from "@/exceptions/apiExceptionHandler";
import { getRepository } from "@/infrastructure/repositories";
import { requireAuthUser } from "@/services/AuthGuard";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();
    const { id } = await context.params;
    const repo = getRepository();
    await repo.deleteGroup(user.id, id);
    return privateJsonResponse({ ok: true });
  } catch (err) {
    return handleApiException(err);
  }
}
