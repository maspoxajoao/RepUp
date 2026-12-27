import type { UserProfile, UserRole } from "@/domain/types";
import {
  ForbiddenException,
  UnauthorizedException,
} from "@/exceptions/RepUpException";
import { getRepository } from "@/infrastructure/repositories";
import { getSessionUserId } from "@/infrastructure/security/SessionManager";

// Valida cookie assinado e consulta o perfil atual (incluindo papel RBAC ao vivo)
export async function requireAuthUser(): Promise<UserProfile> {
  const userId = await getSessionUserId();
  if (!userId) {
    throw new UnauthorizedException("Faça login para acessar este recurso.");
  }
  const repo = getRepository();
  const user = await repo.getProfileById(userId);
  if (!user) {
    throw new UnauthorizedException("Sessão expirada. Entre novamente.");
  }
  return user;
}

export function hasRole(
  user: Pick<UserProfile, "role">,
  allowedRoles: readonly UserRole[],
): boolean {
  return allowedRoles.includes(user.role);
}

// Guard de autorização RBAC (retorna 403 Forbidden quando o papel não tem acesso)
export function requireRole(
  user: UserProfile,
  allowedRoles: readonly UserRole[],
  message = "Seu perfil não tem permissão para executar esta ação.",
): void {
  if (!hasRole(user, allowedRoles)) {
    throw new ForbiddenException(message);
  }
}
