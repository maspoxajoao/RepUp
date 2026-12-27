import {
  assertSameOrigin,
  handleApiException,
  privateJsonResponse,
} from "@/exceptions/apiExceptionHandler";
import { getRepository } from "@/infrastructure/repositories";
import { requireAuthUser } from "@/services/AuthGuard";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();
    const { id } = await context.params;
    const repo = getRepository();
    const plan = await repo.clonePlan(user.id, id);
    return privateJsonResponse({ plan }, 201);
  } catch (err) {
    return handleApiException(err);
  }
}
