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

const createGroupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "O nome do grupo deve ter pelo menos 2 caracteres.")
    .max(60, "O nome do grupo deve ter no máximo 60 caracteres."),
  description: z.string().trim().max(200).optional(),
  initialMemberIds: z.array(z.string().max(64)).max(50).optional(),
});

export async function GET() {
  try {
    const user = await requireAuthUser();
    const repo = getRepository();
    const groups = await repo.listGroupsForUser(user.id, new Date());
    return privateJsonResponse({ groups });
  } catch (err) {
    return handleApiException(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();
    const body = await parseJsonBody(req);
    const parsed = createGroupSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const repo = getRepository();
    const group = await repo.createGroup(user.id, parsed.data);
    return privateJsonResponse({ group }, 201);
  } catch (err) {
    return handleApiException(err);
  }
}
