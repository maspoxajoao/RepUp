import { z } from "zod";
import {
  ALTURA_MAXIMA_CM,
  ALTURA_MINIMA_CM,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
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
import { attachSessionCookie } from "@/infrastructure/security/SessionManager";
import { enforceRateLimit, getClientIp } from "@/services/RateLimiter";

const registerSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, "Informe seu nome (mínimo 2 letras).")
    .max(60, "Nome muito longo."),
  username: z
    .string()
    .trim()
    .transform((v) => v.toLowerCase().replace(/^@/, ""))
    .pipe(
      z
        .string()
        .regex(
          /^[a-z0-9_.-]{2,30}$/,
          "O @usuário deve ter 2 a 30 caracteres (letras, números, _, . ou -).",
        ),
    ),
  email: z.string().trim().email("Por favor, insira um e-mail válido.").max(120),
  password: z
    .string()
    .min(
      MIN_PASSWORD_LENGTH,
      `A senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.`,
    )
    .max(MAX_PASSWORD_LENGTH, "Senha excede o limite permitido."),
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

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ip = getClientIp(req);
    enforceRateLimit(
      `register:${ip}`,
      10,
      15 * 60 * 1000,
      "Muitos cadastros recentes deste dispositivo. Tente novamente em instantes.",
    );

    const body = await parseJsonBody(req);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const repo = getRepository();
    const user = await repo.register(parsed.data);
    const res = privateJsonResponse(
      { user, capabilities: getSystemCapabilities() },
      201,
    );
    attachSessionCookie(res, user.id);
    return res;
  } catch (err) {
    return handleApiException(err);
  }
}
