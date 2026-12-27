import { z } from "zod";
import {
  ALTURA_MAXIMA_CM,
  ALTURA_MINIMA_CM,
  PESO_MAXIMO_KG,
  PESO_MINIMO_KG,
} from "@/domain/constants";
import {
  assertSameOrigin,
  fromZodError,
  handleApiException,
  parseJsonBody,
  privateJsonResponse,
} from "@/exceptions/apiExceptionHandler";
import {
  getRepository,
  getSystemCapabilities,
} from "@/infrastructure/repositories";
import {
  clearSessionCookie,
  getSessionUserId,
} from "@/infrastructure/security/SessionManager";
import { requireAuthUser } from "@/services/AuthGuard";

const updateProfileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, "Informe um nome com pelo menos 2 letras.")
    .max(60)
    .optional(),
  heightCm: z
    .number()
    .int()
    .min(ALTURA_MINIMA_CM)
    .max(ALTURA_MAXIMA_CM)
    .nullable()
    .optional(),
  weightKg: z
    .number()
    .min(PESO_MINIMO_KG)
    .max(PESO_MAXIMO_KG)
    .nullable()
    .optional(),
  goal: z
    .enum([
      "hypertrophy",
      "fat_loss",
      "conditioning",
      "strength",
      "beginner_health",
    ])
    .optional(),
  timezone: z.string().max(64).optional(),
});

export async function GET() {
  try {
    const capabilities = getSystemCapabilities();
    const userId = await getSessionUserId();

    if (!userId) {
      return privateJsonResponse({
        user: null,
        capabilities: {
          ...capabilities,
          // Em produção não expõe nome exato do modelo antes do login
          geminiModel:
            process.env.NODE_ENV === "production" ? "" : capabilities.geminiModel,
        },
      });
    }

    const repo = getRepository();
    const user = await repo.getProfileById(userId);
    if (!user) {
      const res = privateJsonResponse({ user: null, capabilities });
      clearSessionCookie(res);
      return res;
    }

    return privateJsonResponse({ user, capabilities });
  } catch (err) {
    return handleApiException(err);
  }
}

export async function PATCH(req: Request) {
  try {
    assertSameOrigin(req);
    const currentUser = await requireAuthUser();
    const body = await parseJsonBody(req);
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const repo = getRepository();
    const user = await repo.updateProfile(currentUser.id, parsed.data);
    return privateJsonResponse({ user });
  } catch (err) {
    return handleApiException(err);
  }
}
