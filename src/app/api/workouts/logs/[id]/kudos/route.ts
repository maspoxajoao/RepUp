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

const kudoSchema = z.object({
  emoji: z.enum(["🔥", "💪"]).default("🔥"),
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
    const parsed = kudoSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const repo = getRepository();
    const log = await repo.toggleKudo(user.id, id, parsed.data.emoji);
    return privateJsonResponse({ log });
  } catch (err) {
    return handleApiException(err);
  }
}
