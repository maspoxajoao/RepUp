import { z } from "zod";
import { MAX_PASSWORD_LENGTH } from "@/domain/constants";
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

const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(2, "Informe seu e-mail ou @usuário.")
    .max(120, "Identificador muito longo."),
  password: z
    .string()
    .min(1, "O campo de senha não pode estar vazio.")
    .max(MAX_PASSWORD_LENGTH, "Senha excede o limite permitido."),
});

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const ip = getClientIp(req);
    enforceRateLimit(
      `login:${ip}`,
      20,
      15 * 60 * 1000,
      "Muitas tentativas de login. Aguarde alguns minutos e tente novamente.",
    );

    const body = await parseJsonBody(req);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const repo = getRepository();
    const user = await repo.login(parsed.data.identifier, parsed.data.password);
    const res = privateJsonResponse({
      user,
      capabilities: getSystemCapabilities(),
    });
    attachSessionCookie(res, user.id);
    return res;
  } catch (err) {
    return handleApiException(err);
  }
}
