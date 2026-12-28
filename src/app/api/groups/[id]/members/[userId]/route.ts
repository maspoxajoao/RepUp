import {
  assertSameOrigin,
  handleApiException,
  privateJsonResponse,
} from "@/exceptions/apiExceptionHandler";
import { getRepository } from "@/infrastructure/repositories";
import { requireAuthUser } from "@/services/AuthGuard";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string; userId: string }> },
) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();
    const { id, userId } = await context.params;
    const repo = getRepository();
    await repo.removeGroupMember(user.id, id, userId);
    return privateJsonResponse({ ok: true });
  } catch (err) {
    return handleApiException(err);
  }
}
