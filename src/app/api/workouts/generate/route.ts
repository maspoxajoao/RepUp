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
import { getRepository } from "@/infrastructure/repositories";
import { requireAuthUser } from "@/services/AuthGuard";
import { generateWorkoutPlan } from "@/services/GeminiPlanService";
import { enforceRateLimit } from "@/services/RateLimiter";

// Garante janela suficiente na Vercel Hobby para chamada ao Gemini + fallback seguro
export const maxDuration = 30;

const generateSchema = z.object({
  goal: z.enum([
    "hypertrophy",
    "fat_loss",
    "conditioning",
    "strength",
    "beginner_health",
  ]),
  heightCm: z
    .number({ invalid_type_error: "Informe uma altura válida em cm." })
    .finite("Informe uma altura válida.")
    .min(ALTURA_MINIMA_CM, `Altura mínima: ${ALTURA_MINIMA_CM} cm.`)
    .max(ALTURA_MAXIMA_CM, `Altura máxima: ${ALTURA_MAXIMA_CM} cm.`),
  weightKg: z
    .number({ invalid_type_error: "Informe um peso válido em kg." })
    .finite("Informe um peso válido.")
    .min(PESO_MINIMO_KG, `Peso mínimo: ${PESO_MINIMO_KG} kg.`)
    .max(PESO_MAXIMO_KG, `Peso máximo: ${PESO_MAXIMO_KG} kg.`),
  daysPerWeek: z.number().int().min(2).max(6).default(3),
  level: z.enum(["beginner", "intermediate", "advanced"]).default("beginner"),
  equipment: z
    .enum(["full_gym", "dumbbells_home", "bodyweight"])
    .default("full_gym"),
  focusNotes: z
    .string()
    .max(250, "Use no máximo 250 caracteres nas observações.")
    .optional(),
  variation: z.number().int().min(0).max(50).optional(),
  syncProfileMetrics: z.boolean().default(false),
});

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();

    // Protege a cota gratuita do Gemini contra rajadas
    enforceRateLimit(
      `gemini:${user.id}`,
      8,
      5 * 60 * 1000,
      "Você gerou várias planilhas em sequência. Aguarde alguns minutos antes de gerar outra.",
    );

    const body = await parseJsonBody(req);
    const parsed = generateSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    let profileSynced = false;
    if (parsed.data.syncProfileMetrics) {
      try {
        const repo = getRepository();
        await repo.updateProfile(user.id, {
          heightCm: Math.round(parsed.data.heightCm),
          weightKg: Number(parsed.data.weightKg),
          goal: parsed.data.goal,
        });
        profileSynced = true;
      } catch (syncErr) {
        console.warn("[RepUp] Falha ao sincronizar métricas do perfil:", syncErr);
      }
    }

    const generated = await generateWorkoutPlan(parsed.data);
    return privateJsonResponse({ generated, profileSynced });
  } catch (err) {
    return handleApiException(err);
  }
}
