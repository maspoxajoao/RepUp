import {
  handleApiException,
  privateJsonResponse,
} from "@/exceptions/apiExceptionHandler";
import { getRepository } from "@/infrastructure/repositories";
import { requireAuthUser } from "@/services/AuthGuard";

export async function GET() {
  try {
    const user = await requireAuthUser();
    const repo = getRepository();
    const now = new Date();
    // Ofensiva de cada amigo é calculada no fuso horário próprio de cada perfil
    const profiles = await repo.listFriendsWithStreaks(now, user.id);
    if (user.role === "ADMIN") {
      const allUsers = await repo.listFriendsWithStreaks(now);
      return privateJsonResponse({ profiles, allUsers });
    }
    return privateJsonResponse({ profiles });
  } catch (err) {
    return handleApiException(err);
  }
}
