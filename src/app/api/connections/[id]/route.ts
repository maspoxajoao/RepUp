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

const respondConnectionSchema = z.object({
  action: z.enum(["accept", "decline"]),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();
    const { id } = await context.params;
    const body = await parseJsonBody(req);
    const parsed = respondConnectionSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const repo = getRepository();
    const connection = await repo.respondConnection(
      user.id,
      id,
      parsed.data.action,
    );
    return privateJsonResponse({ connection });
  } catch (err) {
    return handleApiException(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();
    const { id } = await context.params;
    const repo = getRepository();
    await repo.removeConnection(user.id, id);
    return privateJsonResponse({ ok: true });
  } catch (err) {
    return handleApiException(err);
  }
}
