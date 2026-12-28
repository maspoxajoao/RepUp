import {
  handleApiException,
  privateJsonResponse,
} from "@/exceptions/apiExceptionHandler";
import { getRepository } from "@/infrastructure/repositories";
import { requireAuthUser } from "@/services/AuthGuard";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const user = await requireAuthUser();
    const { id } = await context.params;
    const repo = getRepository();
    const detail = await repo.getMemberProfileDetail(user.id, id, new Date());
    return privateJsonResponse(detail);
  } catch (err) {
    return handleApiException(err);
  }
}
