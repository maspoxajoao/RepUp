import {
  handleApiException,
  privateJsonResponse,
} from "@/exceptions/apiExceptionHandler";
import { getRepository } from "@/infrastructure/repositories";
import { requireAuthUser } from "@/services/AuthGuard";

export async function GET() {
  try {
    await requireAuthUser();
    const repo = getRepository();
    // Ofensiva de cada amigo é calculada no fuso horário próprio de cada perfil
    const profiles = await repo.listFriendsWithStreaks(new Date());
    return privateJsonResponse({ profiles });
  } catch (err) {
    return handleApiException(err);
  }
}
