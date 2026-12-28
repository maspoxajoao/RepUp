import crypto from "crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  AVATAR_PALETTE,
  DEFAULT_TIMEZONE,
  DEFAULT_USER_ROLE,
} from "@/domain/constants";
import type {
  ConnectionsOverview,
  ConnectionStatus,
  ConnectionType,
  FitnessGoal,
  FriendGroup,
  FriendSummary,
  MemberProfileDetail,
  PlanSource,
  PlanVisibility,
  UserConnection,
  UserProfile,
  UserRole,
  WorkoutDay,
  WorkoutKudo,
  WorkoutLog,
  WorkoutMood,
  WorkoutPlan,
} from "@/domain/types";
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  ValidationException,
} from "@/exceptions/RepUpException";
import type {
  CreatePlanRequestDto,
  CreateWorkoutLogRequestDto,
  IRepUpRepository,
  OAuthProfileRequestDto,
  RegisterRequestDto,
  UpdatePlanRequestDto,
  UpdateProfileRequestDto,
} from "@/infrastructure/repositories/IRepUpRepository";
import {
  deleteWorkoutPhoto,
  isValidOwnedPhotoPath,
} from "@/infrastructure/storage/PhotoStorage";
import {
  calculateStreakStats,
  getDateInTimeZone,
  normalizeTimeZone,
} from "@/services/StreakService";

const USERNAME_RE = /^[a-z0-9_.-]{2,30}$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 1000;

interface ProfileRow {
  id: string;
  email: string;
  username: string;
  display_name: string;
  avatar_color: string;
  height_cm: number | null;
  weight_kg: number | null;
  goal: FitnessGoal;
  role?: UserRole | null;
  timezone?: string | null;
  created_at: string;
}

interface PublicProfileRow {
  id: string;
  username: string;
  display_name: string;
  avatar_color: string;
  goal: FitnessGoal;
  role?: UserRole | null;
  timezone?: string | null;
}

interface PlanRow {
  id: string;
  owner_id: string;
  title: string;
  description: string;
  goal: FitnessGoal;
  visibility: PlanVisibility;
  source: PlanSource;
  cloned_from_plan_id: string | null;
  cloned_from_author: string | null;
  days: WorkoutDay[];
  created_at: string;
  updated_at: string;
}

interface LogRow {
  id: string;
  user_id: string;
  plan_id: string | null;
  plan_title: string;
  day_name: string;
  performed_date: string;
  duration_minutes: number;
  total_volume_kg: number;
  completed_sets: number;
  total_sets: number;
  notes: string;
  mood: WorkoutMood;
  shared_to_feed: boolean;
  photo_path?: string | null;
  photo_shared_to_feed?: boolean | null;
  completed_exercises: WorkoutLog["completedExercises"];
  created_at: string;
}

interface KudoRow {
  log_id: string;
  user_id: string;
  emoji: "🔥" | "💪";
}

interface ConnectionRow {
  id: string;
  requester_id: string;
  target_id: string;
  relation_type: ConnectionType;
  status: ConnectionStatus;
  created_at: string;
  updated_at: string;
}

interface GroupRow {
  id: string;
  owner_id: string;
  name: string;
  description: string;
  invite_code: string;
  created_at: string;
}

interface GroupMemberRow {
  group_id: string;
  user_id: string;
  role: "owner" | "member";
  joined_at: string;
}

const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateInviteCode(): string {
  const bytes = crypto.randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += INVITE_ALPHABET[bytes[i] % INVITE_ALPHABET.length];
  }
  return code;
}

function mapProfile(row: ProfileRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    username: row.username,
    displayName: row.display_name,
    avatarColor: row.avatar_color || "#2dd4bf",
    heightCm: row.height_cm,
    weightKg: row.weight_kg !== null ? Number(row.weight_kg) : null,
    goal: row.goal || "hypertrophy",
    role: row.role || DEFAULT_USER_ROLE,
    timezone: normalizeTimeZone(row.timezone),
    createdAt: row.created_at,
  };
}

function getBootstrapAdminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function resolveInitialRole(email: string, existingCount: number): UserRole {
  const admins = getBootstrapAdminEmails();
  if (admins.includes(email.toLowerCase())) return "ADMIN";
  // Só promove o 1º cadastro quando não há ADMIN_EMAILS configurado (ex.: ambiente local sem env)
  if (admins.length === 0 && existingCount === 0) return "ADMIN";
  return DEFAULT_USER_ROLE;
}

export class SupabaseRepository implements IRepUpRepository {
  readonly mode = "supabase" as const;
  private readonly url: string;
  private readonly anonKey: string;
  private readonly admin: SupabaseClient;

  constructor(url: string, anonKey: string, serviceRoleKey: string) {
    this.url = url;
    this.anonKey = anonKey;
    this.admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  // Cliente efêmero por login para não compartilhar estado de sessão em memória entre requests
  private createEphemeralAuthClient(): SupabaseClient {
    return createClient(this.url, this.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  private async getPublicProfilesByIds(
    ids: string[],
  ): Promise<Map<string, PublicProfileRow>> {
    const unique = Array.from(new Set(ids.filter(Boolean)));
    if (unique.length === 0) return new Map();

    const { data, error } = await this.admin
      .from("profiles")
      .select("id, username, display_name, avatar_color, goal, role, timezone")
      .in("id", unique);

    if (error) {
      throw new Error(`Erro ao consultar perfis: ${error.message}`);
    }
    return new Map(
      ((data || []) as PublicProfileRow[]).map((p) => [p.id, p]),
    );
  }

  async register(input: RegisterRequestDto): Promise<UserProfile> {
    const email = input.email.trim().toLowerCase();
    const username = input.username.trim().toLowerCase().replace(/^@/, "");

    if (!USERNAME_RE.test(username)) {
      throw new ValidationException(
        "O @usuário deve ter entre 2 e 30 caracteres (apenas letras, números, _, . ou -).",
      );
    }

    const { data: existingUsername, error: checkErr } = await this.admin
      .from("profiles")
      .select("id")
      .eq("username", username)
      .maybeSingle();

    if (checkErr) {
      throw new Error(`Erro ao validar usuário: ${checkErr.message}`);
    }
    if (existingUsername) {
      throw new ConflictException(
        "Já existe uma conta cadastrada com este e-mail ou @usuário.",
      );
    }

    const { data: createdAuth, error: authErr } =
      await this.admin.auth.admin.createUser({
        email,
        password: input.password,
        email_confirm: true,
      });

    if (authErr || !createdAuth.user) {
      if (authErr?.message?.toLowerCase().includes("already")) {
        throw new ConflictException(
          "Já existe uma conta cadastrada com este e-mail ou @usuário.",
        );
      }
      throw new ValidationException("Não foi possível criar sua conta agora.");
    }

    const authUserId = createdAuth.user.id;
    const avatarColor =
      AVATAR_PALETTE[Math.floor(Math.random() * AVATAR_PALETTE.length)];

    const { count: existingCount } = await this.admin
      .from("profiles")
      .select("id", { count: "exact", head: true });
    const initialRole: UserRole = resolveInitialRole(email, existingCount ?? 0);

    const { data: inserted, error: profileErr } = await this.admin
      .from("profiles")
      .insert({
        id: authUserId,
        email,
        username,
        display_name: input.displayName.trim(),
        avatar_color: avatarColor,
        height_cm: input.heightCm ?? null,
        weight_kg: input.weightKg ?? null,
        goal: input.goal ?? "hypertrophy",
        role: initialRole,
        timezone: normalizeTimeZone(input.timezone),
      })
      .select("*")
      .single();

    if (profileErr || !inserted) {
      // Rollback obrigatório para não deixar conta órfã em auth.users
      await this.admin.auth.admin.deleteUser(authUserId).catch((cleanupErr) => {
        console.error("[RepUp Supabase] falha ao desfazer auth user:", cleanupErr);
      });

      if (profileErr?.code === "23505") {
        throw new ConflictException(
          "Já existe uma conta cadastrada com este e-mail ou @usuário.",
        );
      }
      throw new Error(profileErr?.message || "Erro ao criar perfil.");
    }

    return mapProfile(inserted as ProfileRow);
  }

  async login(emailOrUsername: string, password: string): Promise<UserProfile> {
    const rawKey = emailOrUsername.trim().toLowerCase().replace(/^@/, "");
    let email = rawKey;

    if (!rawKey.includes("@")) {
      const { data: profileByUsername, error: lookupErr } = await this.admin
        .from("profiles")
        .select("email")
        .eq("username", rawKey)
        .maybeSingle();

      if (lookupErr) {
        throw new Error(`Erro ao autenticar: ${lookupErr.message}`);
      }
      if (!profileByUsername?.email) {
        throw new UnauthorizedException(
          "E-mail/usuário ou senha incorretos. Verifique os dados e tente novamente.",
        );
      }
      email = profileByUsername.email as string;
    }

    const authClient = this.createEphemeralAuthClient();
    const { data, error } = await authClient.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user) {
      throw new UnauthorizedException(
        "E-mail/usuário ou senha incorretos. Verifique os dados e tente novamente.",
      );
    }

    const profile = await this.getProfileById(data.user.id);
    if (!profile) {
      throw new UnauthorizedException(
        "E-mail/usuário ou senha incorretos. Verifique os dados e tente novamente.",
      );
    }
    return profile;
  }

  async findOrCreateOAuthProfile(
    input: OAuthProfileRequestDto,
  ): Promise<UserProfile> {
    const existingById = await this.getProfileById(input.id);
    if (existingById) return existingById;

    const email = input.email.trim().toLowerCase();
    const { data: existingByEmail } = await this.admin
      .from("profiles")
      .select("*")
      .eq("email", email)
      .maybeSingle();
    if (existingByEmail) return mapProfile(existingByEmail as ProfileRow);

    const baseRaw = (email.split("@")[0] || "atleta")
      .toLowerCase()
      .replace(/[^a-z0-9_.-]/g, "")
      .slice(0, 22);
    const base = baseRaw.length >= 2 ? baseRaw : "atleta";
    const displayName = (input.displayName || base).trim().slice(0, 60);
    const avatarColor =
      AVATAR_PALETTE[Math.floor(Math.random() * AVATAR_PALETTE.length)];

    const { count: existingCount } = await this.admin
      .from("profiles")
      .select("id", { count: "exact", head: true });
    const initialRole: UserRole = resolveInitialRole(email, existingCount ?? 0);

    // Tenta até 5 variações caso o @usuário derivado já esteja em uso
    for (let attempt = 0; attempt < 5; attempt++) {
      const username =
        attempt === 0
          ? base
          : `${base.slice(0, 22)}_${crypto.randomBytes(2).toString("hex")}`;

      const { data: inserted, error } = await this.admin
        .from("profiles")
        .insert({
          id: input.id,
          email,
          username,
          display_name: displayName,
          avatar_color: avatarColor,
          height_cm: null,
          weight_kg: null,
          goal: "hypertrophy",
          role: initialRole,
          timezone: normalizeTimeZone(input.timezone),
        })
        .select("*")
        .single();

      if (!error && inserted) {
        return mapProfile(inserted as ProfileRow);
      }
      if (error?.code !== "23505") {
        throw new Error(error?.message || "Erro ao criar perfil OAuth.");
      }
    }

    throw new Error("Não foi possível gerar um @usuário único para esta conta Google.");
  }

  async getProfileById(userId: string): Promise<UserProfile | null> {
    const { data, error } = await this.admin
      .from("profiles")
      .select("*")
      .eq("id", userId)
      .maybeSingle();

    if (error) {
      throw new Error(`Erro ao carregar perfil: ${error.message}`);
    }
    return data ? mapProfile(data as ProfileRow) : null;
  }

  async updateProfile(
    userId: string,
    patch: UpdateProfileRequestDto,
  ): Promise<UserProfile> {
    const updates: Record<string, unknown> = {};
    if (patch.displayName !== undefined) {
      const trimmed = patch.displayName.trim();
      if (trimmed.length >= 2) updates.display_name = trimmed;
    }
    if (patch.heightCm !== undefined) updates.height_cm = patch.heightCm;
    if (patch.weightKg !== undefined) updates.weight_kg = patch.weightKg;
    if (patch.goal !== undefined) updates.goal = patch.goal;
    if (patch.timezone !== undefined) {
      updates.timezone = normalizeTimeZone(patch.timezone);
    }

    if (Object.keys(updates).length === 0) {
      const current = await this.getProfileById(userId);
      if (!current) throw new NotFoundException("Perfil não encontrado.");
      return current;
    }

    const { data, error } = await this.admin
      .from("profiles")
      .update(updates)
      .eq("id", userId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(error?.message || "Erro ao atualizar perfil.");
    }
    return mapProfile(data as ProfileRow);
  }

  async updateUserRole(
    _actorId: string,
    targetUserId: string,
    nextRole: UserRole,
  ): Promise<UserProfile> {
    const target = await this.getProfileById(targetUserId);
    if (!target) throw new NotFoundException("Perfil não encontrado.");

    if (target.role === "ADMIN" && nextRole !== "ADMIN") {
      const { count, error: countErr } = await this.admin
        .from("profiles")
        .select("id", { count: "exact", head: true })
        .eq("role", "ADMIN");
      if (countErr) throw new Error(countErr.message);
      if ((count ?? 0) <= 1) {
        throw new ConflictException(
          "Não é possível remover o papel do último administrador do sistema.",
        );
      }
    }

    const { data, error } = await this.admin
      .from("profiles")
      .update({ role: nextRole })
      .eq("id", targetUserId)
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(error?.message || "Erro ao atualizar papel do perfil.");
    }
    return mapProfile(data as ProfileRow);
  }

  private async getConnectedUserIds(userId: string): Promise<Set<string>> {
    const connected = new Set<string>();
    const [
      { data: connRows, error: connErr },
      { data: myGroups, error: myGroupErr },
    ] = await Promise.all([
      this.admin
        .from("user_connections")
        .select("requester_id, target_id")
        .eq("status", "accepted")
        .or(`requester_id.eq.${userId},target_id.eq.${userId}`),
      this.admin
        .from("friend_group_members")
        .select("group_id")
        .eq("user_id", userId),
    ]);

    if (connErr) throw new Error(connErr.message);
    if (myGroupErr) throw new Error(myGroupErr.message);

    for (const c of (connRows || []) as {
      requester_id: string;
      target_id: string;
    }[]) {
      const other = c.requester_id === userId ? c.target_id : c.requester_id;
      if (other !== userId) connected.add(other);
    }

    const groupIds = ((myGroups || []) as { group_id: string }[]).map(
      (g) => g.group_id,
    );
    if (groupIds.length > 0) {
      const { data: peers, error: peersErr } = await this.admin
        .from("friend_group_members")
        .select("user_id")
        .in("group_id", groupIds);
      if (peersErr) throw new Error(peersErr.message);
      for (const p of (peers || []) as { user_id: string }[]) {
        if (p.user_id !== userId) connected.add(p.user_id);
      }
    }

    return connected;
  }

  private async buildSummariesForProfiles(
    profiles: PublicProfileRow[],
    now: Date = new Date(),
  ): Promise<FriendSummary[]> {
    if (profiles.length === 0) return [];
    const userIds = profiles.map((p) => p.id);

    const allLogs: {
      user_id: string;
      performed_date: string;
      total_volume_kg: number;
    }[] = [];

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data: batch, error: lErr } = await this.admin
        .from("workout_logs")
        .select("user_id, performed_date, total_volume_kg")
        .in("user_id", userIds)
        .order("performed_date", { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1);

      if (lErr) throw new Error(lErr.message);
      const rows = (batch || []) as {
        user_id: string;
        performed_date: string;
        total_volume_kg: number;
      }[];
      allLogs.push(...rows);
      if (rows.length < PAGE_SIZE) break;
    }

    const logsByUser = new Map<
      string,
      { performedDate: string; totalVolumeKg: number }[]
    >();
    for (const row of allLogs) {
      const list = logsByUser.get(row.user_id) || [];
      list.push({
        performedDate: row.performed_date,
        totalVolumeKg: Number(row.total_volume_kg || 0),
      });
      logsByUser.set(row.user_id, list);
    }

    return profiles
      .map((p) => {
        const friendToday = getDateInTimeZone(
          normalizeTimeZone(p.timezone || DEFAULT_TIMEZONE),
          now,
        );
        const stats = calculateStreakStats(
          logsByUser.get(p.id) || [],
          friendToday,
        );
        return {
          id: p.id,
          username: p.username,
          displayName: p.display_name,
          avatarColor: p.avatar_color || "#64748B",
          goal: p.goal || "hypertrophy",
          role: p.role || DEFAULT_USER_ROLE,
          currentStreak: stats.currentStreak,
          bestStreak: stats.bestStreak,
          trainedToday: stats.trainedToday,
          totalWorkouts: stats.totalWorkouts,
          lastWorkoutDate: stats.trainedDates[0] ?? null,
        };
      })
      .sort(
        (a, b) =>
          b.currentStreak - a.currentStreak ||
          Number(b.trainedToday) - Number(a.trainedToday) ||
          b.totalWorkouts - a.totalWorkouts,
      );
  }

  // Pagina além do limite padrão de 1000 linhas do PostgREST e calcula ofensiva no fuso de cada amigo
  async listFriendsWithStreaks(
    now: Date = new Date(),
    viewerId?: string,
  ): Promise<FriendSummary[]> {
    let query = this.admin
      .from("profiles")
      .select("id, username, display_name, avatar_color, goal, role, timezone");

    if (viewerId) {
      const connected = await this.getConnectedUserIds(viewerId);
      const allowedIds = [viewerId, ...Array.from(connected)];
      query = query.in("id", allowedIds);
    }

    const { data: profiles, error: pErr } = await query;
    if (pErr) throw new Error(pErr.message);

    return this.buildSummariesForProfiles(
      (profiles || []) as PublicProfileRow[],
      now,
    );
  }

  private mapConnection(
    row: ConnectionRow,
    viewerId: string,
    profilesMap: Map<string, PublicProfileRow>,
  ): UserConnection {
    const isOutgoing = row.requester_id === viewerId;
    const otherId = isOutgoing ? row.target_id : row.requester_id;
    const other = profilesMap.get(otherId);
    return {
      id: row.id,
      requesterId: row.requester_id,
      targetId: row.target_id,
      relationType: row.relation_type,
      status: row.status,
      createdAt: row.created_at,
      direction: isOutgoing ? "outgoing" : "incoming",
      otherUser: {
        id: otherId,
        username: other?.username ?? "usuario",
        displayName: other?.display_name ?? "Usuário",
        avatarColor: other?.avatar_color ?? "#64748B",
        goal: other?.goal ?? "hypertrophy",
        role: other?.role ?? DEFAULT_USER_ROLE,
      },
    };
  }

  async listConnections(userId: string): Promise<ConnectionsOverview> {
    const { data, error } = await this.admin
      .from("user_connections")
      .select("*")
      .or(`requester_id.eq.${userId},target_id.eq.${userId}`)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);

    const rows = (data || []) as ConnectionRow[];
    const userIds = rows.flatMap((r) => [r.requester_id, r.target_id]);
    const profilesMap = await this.getPublicProfilesByIds(userIds);

    const accepted: UserConnection[] = [];
    const incoming: UserConnection[] = [];
    const outgoing: UserConnection[] = [];

    for (const row of rows) {
      const mapped = this.mapConnection(row, userId, profilesMap);
      if (row.status === "accepted") {
        accepted.push(mapped);
      } else if (mapped.direction === "incoming") {
        incoming.push(mapped);
      } else {
        outgoing.push(mapped);
      }
    }

    return { accepted, incoming, outgoing };
  }

  async requestConnection(
    requesterId: string,
    targetUsername: string,
    relationType: ConnectionType,
  ): Promise<UserConnection> {
    const cleanUsername = targetUsername.trim().toLowerCase().replace(/^@/, "");
    if (!USERNAME_RE.test(cleanUsername)) {
      throw new ValidationException("Informe um @usuário válido.");
    }

    const [requesterProfile, targetLookup] = await Promise.all([
      this.getProfileById(requesterId),
      this.admin
        .from("profiles")
        .select("id, username, display_name, avatar_color, goal, role, timezone")
        .eq("username", cleanUsername)
        .maybeSingle(),
    ]);

    if (!requesterProfile) {
      throw new UnauthorizedException("Perfil solicitante não encontrado.");
    }
    if (targetLookup.error) throw new Error(targetLookup.error.message);
    const target = targetLookup.data as PublicProfileRow | null;
    if (!target) {
      throw new NotFoundException(`Usuário @${cleanUsername} não encontrado.`);
    }
    if (target.id === requesterId) {
      throw new ValidationException("Você não pode adicionar a si mesmo.");
    }
    if (
      relationType === "coach_student" &&
      requesterProfile.role !== "PERSONAL" &&
      requesterProfile.role !== "ADMIN"
    ) {
      throw new ForbiddenException(
        "Apenas perfis Personal ou Administrador podem vincular alunos.",
      );
    }

    const { data: existingRows, error: exErr } = await this.admin
      .from("user_connections")
      .select("*")
      .eq("relation_type", relationType)
      .or(
        `and(requester_id.eq.${requesterId},target_id.eq.${target.id}),and(requester_id.eq.${target.id},target_id.eq.${requesterId})`,
      );
    if (exErr) throw new Error(exErr.message);

    const existing = (existingRows || []) as ConnectionRow[];
    const sameDir = existing.find(
      (r) => r.requester_id === requesterId && r.target_id === target.id,
    );
    const reverseDir = existing.find(
      (r) => r.requester_id === target.id && r.target_id === requesterId,
    );

    const profilesMap = new Map<string, PublicProfileRow>([
      [
        requesterProfile.id,
        {
          id: requesterProfile.id,
          username: requesterProfile.username,
          display_name: requesterProfile.displayName,
          avatar_color: requesterProfile.avatarColor,
          goal: requesterProfile.goal,
          role: requesterProfile.role,
          timezone: requesterProfile.timezone,
        },
      ],
      [target.id, target],
    ]);

    if (relationType === "friend") {
      if (existing.some((r) => r.status === "accepted")) {
        throw new ConflictException("Vocês já são amigos.");
      }
      if (sameDir) {
        throw new ConflictException("Já existe um convite enviado para este usuário.");
      }
      if (reverseDir && reverseDir.status === "pending") {
        const { data: acceptedRow, error: accErr } = await this.admin
          .from("user_connections")
          .update({
            status: "accepted",
            updated_at: new Date().toISOString(),
          })
          .eq("id", reverseDir.id)
          .select("*")
          .single();
        if (accErr || !acceptedRow) {
          throw new Error(accErr?.message || "Erro ao aceitar convite cruzado.");
        }
        return this.mapConnection(acceptedRow as ConnectionRow, requesterId, profilesMap);
      }
    } else if (sameDir) {
      throw new ConflictException(
        sameDir.status === "accepted"
          ? "Este usuário já está na sua carteira de alunos."
          : "Já existe uma solicitação pendente para este aluno.",
      );
    }

    const { data: inserted, error: insErr } = await this.admin
      .from("user_connections")
      .insert({
        requester_id: requesterId,
        target_id: target.id,
        relation_type: relationType,
        status: "pending",
      })
      .select("*")
      .single();

    if (insErr || !inserted) {
      if (insErr?.code === "23505") {
        throw new ConflictException("Solicitação já existente.");
      }
      throw new Error(insErr?.message || "Erro ao enviar solicitação.");
    }

    return this.mapConnection(inserted as ConnectionRow, requesterId, profilesMap);
  }

  async respondConnection(
    userId: string,
    connectionId: string,
    action: "accept" | "decline",
  ): Promise<UserConnection | null> {
    if (!UUID_RE.test(connectionId)) {
      throw new NotFoundException("Solicitação não encontrada.");
    }

    const { data: row, error: findErr } = await this.admin
      .from("user_connections")
      .select("*")
      .eq("id", connectionId)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);
    if (!row) throw new NotFoundException("Solicitação não encontrada.");

    const conn = row as ConnectionRow;
    if (conn.requester_id !== userId && conn.target_id !== userId) {
      throw new NotFoundException("Solicitação não encontrada.");
    }

    if (action === "accept") {
      if (conn.target_id !== userId || conn.status !== "pending") {
        throw new ForbiddenException(
          "Apenas o destinatário pode aceitar uma solicitação pendente.",
        );
      }
      const { data: updated, error: upErr } = await this.admin
        .from("user_connections")
        .update({
          status: "accepted",
          updated_at: new Date().toISOString(),
        })
        .eq("id", connectionId)
        .select("*")
        .single();
      if (upErr || !updated) {
        throw new Error(upErr?.message || "Erro ao aceitar solicitação.");
      }
      const profilesMap = await this.getPublicProfilesByIds([
        conn.requester_id,
        conn.target_id,
      ]);
      return this.mapConnection(updated as ConnectionRow, userId, profilesMap);
    }

    const { error: delErr } = await this.admin
      .from("user_connections")
      .delete()
      .eq("id", connectionId);
    if (delErr) throw new Error(delErr.message);
    return null;
  }

  async removeConnection(userId: string, connectionId: string): Promise<void> {
    if (!UUID_RE.test(connectionId)) {
      throw new NotFoundException("Conexão não encontrada.");
    }
    const { data: row, error: findErr } = await this.admin
      .from("user_connections")
      .select("id, requester_id, target_id")
      .eq("id", connectionId)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);
    const conn = row as {
      id: string;
      requester_id: string;
      target_id: string;
    } | null;
    if (!conn || (conn.requester_id !== userId && conn.target_id !== userId)) {
      throw new NotFoundException("Conexão não encontrada.");
    }
    const { error: delErr } = await this.admin
      .from("user_connections")
      .delete()
      .eq("id", connectionId);
    if (delErr) throw new Error(delErr.message);
  }

  private async hydrateGroups(
    groups: GroupRow[],
    now: Date = new Date(),
  ): Promise<FriendGroup[]> {
    if (groups.length === 0) return [];
    const groupIds = groups.map((g) => g.id);

    const { data: memberRows, error: mErr } = await this.admin
      .from("friend_group_members")
      .select("group_id, user_id, role, joined_at")
      .in("group_id", groupIds);
    if (mErr) throw new Error(mErr.message);

    const typedMembers = (memberRows || []) as GroupMemberRow[];
    const allUserIds = Array.from(
      new Set([
        ...groups.map((g) => g.owner_id),
        ...typedMembers.map((m) => m.user_id),
      ]),
    );

    const { data: profiles, error: pErr } = await this.admin
      .from("profiles")
      .select("id, username, display_name, avatar_color, goal, role, timezone")
      .in("id", allUserIds);
    if (pErr) throw new Error(pErr.message);

    const profileRows = (profiles || []) as PublicProfileRow[];
    const profilesMap = new Map(profileRows.map((p) => [p.id, p]));
    const summaries = await this.buildSummariesForProfiles(profileRows, now);
    const summariesMap = new Map(summaries.map((s) => [s.id, s]));

    const membersByGroup = new Map<string, string[]>();
    for (const m of typedMembers) {
      const list = membersByGroup.get(m.group_id) || [];
      list.push(m.user_id);
      membersByGroup.set(m.group_id, list);
    }

    return groups.map((g) => {
      const memberIds = Array.from(
        new Set([g.owner_id, ...(membersByGroup.get(g.id) || [])]),
      );
      const members = memberIds
        .map((id) => summariesMap.get(id))
        .filter((s): s is FriendSummary => Boolean(s))
        .sort(
          (a, b) =>
            b.currentStreak - a.currentStreak ||
            Number(b.trainedToday) - Number(a.trainedToday) ||
            b.totalWorkouts - a.totalWorkouts,
        );
      return {
        id: g.id,
        ownerId: g.owner_id,
        ownerName: profilesMap.get(g.owner_id)?.display_name ?? "Usuário",
        name: g.name,
        description: g.description || "",
        inviteCode: g.invite_code,
        memberIds,
        members,
        createdAt: g.created_at,
      };
    });
  }

  async listGroupsForUser(
    userId: string,
    now: Date = new Date(),
  ): Promise<FriendGroup[]> {
    const [
      { data: memberRows, error: mErr },
      { data: ownedRows, error: oErr },
    ] = await Promise.all([
      this.admin
        .from("friend_group_members")
        .select("group_id")
        .eq("user_id", userId),
      this.admin
        .from("friend_groups")
        .select("*")
        .eq("owner_id", userId)
        .order("created_at", { ascending: false }),
    ]);
    if (mErr) throw new Error(mErr.message);
    if (oErr) throw new Error(oErr.message);

    const owned = (ownedRows || []) as GroupRow[];
    const memberGroupIds = ((memberRows || []) as { group_id: string }[])
      .map((r) => r.group_id)
      .filter((gid) => !owned.some((o) => o.id === gid));

    let joined: GroupRow[] = [];
    if (memberGroupIds.length > 0) {
      const { data: jRows, error: jErr } = await this.admin
        .from("friend_groups")
        .select("*")
        .in("id", memberGroupIds)
        .order("created_at", { ascending: false });
      if (jErr) throw new Error(jErr.message);
      joined = (jRows || []) as GroupRow[];
    }

    const all = [...owned, ...joined].sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    );
    return this.hydrateGroups(all, now);
  }

  async createGroup(
    ownerId: string,
    input: {
      name: string;
      description?: string;
      initialMemberIds?: string[];
    },
  ): Promise<FriendGroup> {
    const name = input.name.trim();
    const description = (input.description || "").trim();
    if (name.length < 2 || name.length > 60) {
      throw new ValidationException("O nome do grupo deve ter entre 2 e 60 caracteres.");
    }

    let created: GroupRow | null = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const inviteCode = generateInviteCode();
      const { data, error } = await this.admin
        .from("friend_groups")
        .insert({
          owner_id: ownerId,
          name,
          description,
          invite_code: inviteCode,
        })
        .select("*")
        .single();
      if (!error && data) {
        created = data as GroupRow;
        break;
      }
      if (error?.code !== "23505") {
        throw new Error(error?.message || "Erro ao criar grupo.");
      }
    }
    if (!created) {
      throw new Error("Não foi possível gerar um código único para o grupo.");
    }

    const connected = await this.getConnectedUserIds(ownerId);
    const initialIds = Array.from(
      new Set(
        (input.initialMemberIds || []).filter(
          (uid) => uid !== ownerId && UUID_RE.test(uid) && connected.has(uid),
        ),
      ),
    );

    const rowsToInsert = [
      { group_id: created.id, user_id: ownerId, role: "owner" as const },
      ...initialIds.map((uid) => ({
        group_id: created!.id,
        user_id: uid,
        role: "member" as const,
      })),
    ];

    const { error: mErr } = await this.admin
      .from("friend_group_members")
      .insert(rowsToInsert);
    if (mErr) {
      await this.admin.from("friend_groups").delete().eq("id", created.id);
      throw new Error(mErr.message);
    }

    const [hydrated] = await this.hydrateGroups([created]);
    return hydrated;
  }

  async joinGroupByCode(
    userId: string,
    inviteCode: string,
  ): Promise<FriendGroup> {
    const cleanCode = inviteCode.trim().toUpperCase();
    if (cleanCode.length < 4) {
      throw new ValidationException("Informe um código de convite válido.");
    }

    const { data: group, error: gErr } = await this.admin
      .from("friend_groups")
      .select("*")
      .eq("invite_code", cleanCode)
      .maybeSingle();
    if (gErr) throw new Error(gErr.message);
    if (!group) {
      throw new NotFoundException("Grupo não encontrado para este código.");
    }

    const { error: insErr } = await this.admin
      .from("friend_group_members")
      .upsert(
        {
          group_id: (group as GroupRow).id,
          user_id: userId,
          role: (group as GroupRow).owner_id === userId ? "owner" : "member",
        },
        { onConflict: "group_id,user_id", ignoreDuplicates: true },
      );
    if (insErr) throw new Error(insErr.message);

    const [hydrated] = await this.hydrateGroups([group as GroupRow]);
    return hydrated;
  }

  async addGroupMember(
    actorId: string,
    groupId: string,
    targetUserId: string,
  ): Promise<FriendGroup> {
    if (!UUID_RE.test(groupId) || !UUID_RE.test(targetUserId)) {
      throw new NotFoundException("Grupo ou usuário não encontrado.");
    }

    const { data: group, error: gErr } = await this.admin
      .from("friend_groups")
      .select("*")
      .eq("id", groupId)
      .maybeSingle();
    if (gErr) throw new Error(gErr.message);
    if (!group) throw new NotFoundException("Grupo não encontrado.");

    const gRow = group as GroupRow;
    if (gRow.owner_id !== actorId) {
      throw new ForbiddenException(
        "Apenas o criador do grupo pode adicionar membros diretamente.",
      );
    }

    const connected = await this.getConnectedUserIds(actorId);
    if (targetUserId !== actorId && !connected.has(targetUserId)) {
      throw new ValidationException(
        "Adicione esta pessoa como amiga/aluna ou envie o código do grupo.",
      );
    }

    const { error: insErr } = await this.admin
      .from("friend_group_members")
      .upsert(
        {
          group_id: groupId,
          user_id: targetUserId,
          role: targetUserId === actorId ? "owner" : "member",
        },
        { onConflict: "group_id,user_id", ignoreDuplicates: true },
      );
    if (insErr) throw new Error(insErr.message);

    const [hydrated] = await this.hydrateGroups([gRow]);
    return hydrated;
  }

  async removeGroupMember(
    actorId: string,
    groupId: string,
    targetUserId: string,
  ): Promise<void> {
    if (!UUID_RE.test(groupId) || !UUID_RE.test(targetUserId)) {
      throw new NotFoundException("Grupo não encontrado.");
    }
    const { data: group, error: gErr } = await this.admin
      .from("friend_groups")
      .select("id, owner_id")
      .eq("id", groupId)
      .maybeSingle();
    if (gErr) throw new Error(gErr.message);
    const gRow = group as { id: string; owner_id: string } | null;
    if (!gRow) throw new NotFoundException("Grupo não encontrado.");

    if (actorId !== gRow.owner_id && actorId !== targetUserId) {
      throw new ForbiddenException(
        "Você não tem permissão para remover este membro.",
      );
    }
    if (targetUserId === gRow.owner_id) {
      throw new ValidationException(
        "O criador não pode sair do próprio grupo. Exclua o grupo se desejar encerrá-lo.",
      );
    }

    const { error: delErr } = await this.admin
      .from("friend_group_members")
      .delete()
      .eq("group_id", groupId)
      .eq("user_id", targetUserId);
    if (delErr) throw new Error(delErr.message);
  }

  async deleteGroup(ownerId: string, groupId: string): Promise<void> {
    if (!UUID_RE.test(groupId)) {
      throw new NotFoundException("Grupo não encontrado.");
    }
    const { data, error } = await this.admin
      .from("friend_groups")
      .delete()
      .eq("id", groupId)
      .eq("owner_id", ownerId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new NotFoundException("Grupo não encontrado.");
  }

  async getMemberProfileDetail(
    viewerId: string,
    targetUserId: string,
    now: Date = new Date(),
  ): Promise<MemberProfileDetail> {
    if (!UUID_RE.test(targetUserId)) {
      throw new NotFoundException("Perfil não encontrado ou não conectado.");
    }

    const [viewer, targetRowResp, connsResp, viewerGroupsResp] =
      await Promise.all([
        this.getProfileById(viewerId),
        this.admin
          .from("profiles")
          .select("id, username, display_name, avatar_color, goal, role, timezone")
          .eq("id", targetUserId)
          .maybeSingle(),
        this.admin
          .from("user_connections")
          .select("*")
          .eq("status", "accepted")
          .or(
            `and(requester_id.eq.${viewerId},target_id.eq.${targetUserId}),and(requester_id.eq.${targetUserId},target_id.eq.${viewerId})`,
          ),
        this.admin
          .from("friend_group_members")
          .select("group_id")
          .eq("user_id", viewerId),
      ]);

    if (targetRowResp.error) throw new Error(targetRowResp.error.message);
    if (connsResp.error) throw new Error(connsResp.error.message);
    if (viewerGroupsResp.error) throw new Error(viewerGroupsResp.error.message);

    const target = targetRowResp.data as PublicProfileRow | null;
    if (!viewer || !target) {
      throw new NotFoundException("Perfil não encontrado ou não conectado.");
    }

    const isSelf = viewerId === targetUserId;
    const acceptedConns = (connsResp.data || []) as ConnectionRow[];
    const friendConn = acceptedConns.find((c) => c.relation_type === "friend");
    const studentConn = acceptedConns.find(
      (c) =>
        c.relation_type === "coach_student" &&
        c.requester_id === viewerId &&
        c.target_id === targetUserId,
    );
    const coachConn = acceptedConns.find(
      (c) =>
        c.relation_type === "coach_student" &&
        c.requester_id === targetUserId &&
        c.target_id === viewerId,
    );

    const isFriend = Boolean(friendConn);
    const isMyStudent =
      Boolean(studentConn) &&
      (viewer.role === "PERSONAL" || viewer.role === "ADMIN");
    const isMyCoach = Boolean(coachConn);

    const viewerGroupIds = (
      (viewerGroupsResp.data || []) as { group_id: string }[]
    ).map((g) => g.group_id);

    let sharedGroupNames: string[] = [];
    if (!isSelf && viewerGroupIds.length > 0) {
      const { data: targetInGroups, error: tigErr } = await this.admin
        .from("friend_group_members")
        .select("group_id")
        .eq("user_id", targetUserId)
        .in("group_id", viewerGroupIds);
      if (tigErr) throw new Error(tigErr.message);
      const sharedIds = (
        (targetInGroups || []) as { group_id: string }[]
      ).map((g) => g.group_id);
      if (sharedIds.length > 0) {
        const { data: groupMeta, error: gmErr } = await this.admin
          .from("friend_groups")
          .select("name")
          .in("id", sharedIds);
        if (gmErr) throw new Error(gmErr.message);
        sharedGroupNames = ((groupMeta || []) as { name: string }[]).map(
          (g) => g.name,
        );
      }
    }

    const isConnected =
      isSelf ||
      isFriend ||
      isMyStudent ||
      isMyCoach ||
      sharedGroupNames.length > 0;

    // Planilhas do alvo + verificação de compartilhamento direto (plan_shares)
    const [{ data: targetPlanRows, error: tpErr }, { data: sharedWithViewer, error: swErr }] =
      await Promise.all([
        this.admin
          .from("workout_plans")
          .select("*")
          .eq("owner_id", targetUserId)
          .order("updated_at", { ascending: false }),
        this.admin
          .from("plan_shares")
          .select("plan_id")
          .eq("shared_with_user_id", viewerId),
      ]);
    if (tpErr) throw new Error(tpErr.message);
    if (swErr) throw new Error(swErr.message);

    const rawPlans = (targetPlanRows || []) as PlanRow[];
    const sharedSet = new Set(
      ((sharedWithViewer || []) as { plan_id: string }[]).map(
        (s) => s.plan_id,
      ),
    );
    const hasDirectShare =
      !isSelf &&
      rawPlans.some((p) => p.visibility === "selected" && sharedSet.has(p.id));

    if (!isConnected && !hasDirectShare) {
      throw new NotFoundException("Perfil não encontrado ou não conectado.");
    }

    const accessLevel: "full" | "friend" =
      isSelf || isMyStudent ? "full" : "friend";
    const [summary] = await this.buildSummariesForProfiles([target], now);

    let visiblePlanRows = rawPlans;
    if (accessLevel === "friend") {
      visiblePlanRows = rawPlans.filter(
        (p) =>
          (isConnected && p.visibility === "friends") ||
          (p.visibility === "selected" && sharedSet.has(p.id)),
      );
    }

    const profilesMap = new Map<string, PublicProfileRow>([[target.id, target]]);
    const plans = visiblePlanRows.map((p) =>
      this.hydratePlan(p, profilesMap, new Map(), viewerId),
    );

    if (accessLevel === "full") {
      const allLogs = await this.listUserLogs(targetUserId);
      return {
        profile: summary,
        relationship: {
          isSelf,
          isFriend,
          isMyStudent,
          isMyCoach,
          sharedGroupNames,
          friendConnectionId: friendConn?.id ?? null,
          studentConnectionId: studentConn?.id ?? null,
        },
        accessLevel,
        plans,
        recentLogs: allLogs.slice(0, 20),
        allLogs,
      };
    }

    let recentLogs: WorkoutLog[] = [];
    if (isConnected) {
      const { data: publicLogRows, error: plErr } = await this.admin
        .from("workout_logs")
        .select("*")
        .eq("user_id", targetUserId)
        .eq("shared_to_feed", true)
        .order("performed_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(20);
      if (plErr) throw new Error(plErr.message);
      recentLogs = await this.hydrateLogs(
        (publicLogRows || []) as LogRow[],
        viewerId,
      );
    }
    return {
      profile: summary,
      relationship: {
        isSelf,
        isFriend,
        isMyStudent,
        isMyCoach,
        sharedGroupNames,
        friendConnectionId: friendConn?.id ?? null,
        studentConnectionId: studentConn?.id ?? null,
      },
      accessLevel,
      plans,
      recentLogs,
    };
  }

  private hydratePlan(
    row: PlanRow,
    profilesMap: Map<string, PublicProfileRow>,
    sharesByPlan: Map<string, string[]>,
    viewerId: string,
  ): WorkoutPlan {
    const owner = profilesMap.get(row.owner_id);
    return {
      id: row.id,
      ownerId: row.owner_id,
      ownerName: owner?.display_name ?? "Amigo",
      ownerUsername: owner?.username ?? "amigo",
      ownerAvatarColor: owner?.avatar_color ?? "#2dd4bf",
      title: row.title,
      description: row.description || "",
      goal: row.goal,
      visibility: row.visibility,
      sharedWithUserIds:
        row.owner_id === viewerId ? sharesByPlan.get(row.id) || [] : [],
      source: row.source,
      clonedFromPlanId: row.cloned_from_plan_id,
      clonedFromAuthor: row.cloned_from_author,
      days: Array.isArray(row.days) ? row.days : [],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async listPlansForUser(userId: string): Promise<{
    myPlans: WorkoutPlan[];
    sharedWithMe: WorkoutPlan[];
  }> {
    const connectedIds = await this.getConnectedUserIds(userId);
    const connectedList = Array.from(connectedIds);

    const [
      { data: myRows, error: myErr },
      friendsResp,
      { data: myReceivedShares, error: recErr },
    ] = await Promise.all([
      this.admin
        .from("workout_plans")
        .select("*")
        .eq("owner_id", userId)
        .order("updated_at", { ascending: false }),
      connectedList.length > 0
        ? this.admin
            .from("workout_plans")
            .select("*")
            .in("owner_id", connectedList)
            .eq("visibility", "friends")
            .order("updated_at", { ascending: false })
        : Promise.resolve({ data: [] as PlanRow[], error: null }),
      this.admin
        .from("plan_shares")
        .select("plan_id")
        .eq("shared_with_user_id", userId),
    ]);

    const friendsRows = friendsResp.data;
    const friendsErr = friendsResp.error;

    if (myErr) throw new Error(myErr.message);
    if (friendsErr) throw new Error(friendsErr.message);
    if (recErr) throw new Error(recErr.message);

    const receivedPlanIds = ((myReceivedShares || []) as { plan_id: string }[]).map(
      (s) => s.plan_id,
    );

    let selectedRows: PlanRow[] = [];
    if (receivedPlanIds.length > 0) {
      const { data: selData, error: selErr } = await this.admin
        .from("workout_plans")
        .select("*")
        .in("id", receivedPlanIds)
        .neq("owner_id", userId)
        .eq("visibility", "selected")
        .order("updated_at", { ascending: false });
      if (selErr) throw new Error(selErr.message);
      selectedRows = (selData || []) as PlanRow[];
    }

    const ownedPlans = (myRows || []) as PlanRow[];
    const sharedRows = [...((friendsRows || []) as PlanRow[]), ...selectedRows].sort(
      (a, b) => b.updated_at.localeCompare(a.updated_at),
    );

    const ownedIds = ownedPlans.map((p) => p.id);
    const sharesByPlan = new Map<string, string[]>();
    if (ownedIds.length > 0) {
      const { data: ownedShares, error: ownedSharesErr } = await this.admin
        .from("plan_shares")
        .select("plan_id, shared_with_user_id")
        .in("plan_id", ownedIds);
      if (ownedSharesErr) throw new Error(ownedSharesErr.message);
      for (const s of (ownedShares || []) as {
        plan_id: string;
        shared_with_user_id: string;
      }[]) {
        const list = sharesByPlan.get(s.plan_id) || [];
        list.push(s.shared_with_user_id);
        sharesByPlan.set(s.plan_id, list);
      }
    }

    const ownerIds = [...ownedPlans, ...sharedRows].map((p) => p.owner_id);
    const profilesMap = await this.getPublicProfilesByIds(ownerIds);

    return {
      myPlans: ownedPlans.map((row) =>
        this.hydratePlan(row, profilesMap, sharesByPlan, userId),
      ),
      sharedWithMe: sharedRows.map((row) =>
        this.hydratePlan(row, profilesMap, sharesByPlan, userId),
      ),
    };
  }

  async createPlan(
    userId: string,
    input: CreatePlanRequestDto,
  ): Promise<WorkoutPlan> {
    const cleanSharedIds =
      input.visibility === "selected"
        ? Array.from(
            new Set(
              (input.sharedWithUserIds ?? []).filter(
                (id) => id !== userId && UUID_RE.test(id),
              ),
            ),
          )
        : [];
    const finalVisibility: PlanVisibility =
      input.visibility === "selected" && cleanSharedIds.length === 0
        ? "private"
        : input.visibility;

    const { data, error } = await this.admin
      .from("workout_plans")
      .insert({
        owner_id: userId,
        title: input.title.trim(),
        description: input.description.trim(),
        goal: input.goal,
        visibility: finalVisibility,
        source: input.source,
        days: input.days,
      })
      .select("*")
      .single();

    if (error || !data) throw new Error(error?.message || "Erro ao criar planilha.");
    const planRow = data as PlanRow;

    if (cleanSharedIds.length > 0) {
      const { error: shareErr } = await this.admin.from("plan_shares").insert(
        cleanSharedIds.map((uid) => ({
          plan_id: planRow.id,
          shared_with_user_id: uid,
        })),
      );
      if (shareErr) {
        await this.admin.from("workout_plans").delete().eq("id", planRow.id);
        throw new Error(`Erro ao salvar compartilhamento: ${shareErr.message}`);
      }
    }

    const profilesMap = await this.getPublicProfilesByIds([userId]);
    return this.hydratePlan(
      planRow,
      profilesMap,
      new Map([[planRow.id, cleanSharedIds]]),
      userId,
    );
  }

  async updatePlan(
    userId: string,
    planId: string,
    patch: UpdatePlanRequestDto,
  ): Promise<WorkoutPlan> {
    const { data: existing, error: findErr } = await this.admin
      .from("workout_plans")
      .select("*")
      .eq("id", planId)
      .eq("owner_id", userId)
      .maybeSingle();

    if (findErr) throw new Error(findErr.message);
    if (!existing) throw new NotFoundException("Planilha não encontrada.");
    const currentRow = existing as PlanRow;

    const { data: currentSharesRows, error: currShareErr } = await this.admin
      .from("plan_shares")
      .select("shared_with_user_id")
      .eq("plan_id", planId);
    if (currShareErr) throw new Error(currShareErr.message);

    let finalSharedIds = (
      (currentSharesRows || []) as { shared_with_user_id: string }[]
    ).map((s) => s.shared_with_user_id);

    let nextVisibility = patch.visibility ?? currentRow.visibility;
    let shouldRewriteShares = false;

    if (nextVisibility !== "selected") {
      if (finalSharedIds.length > 0) shouldRewriteShares = true;
      finalSharedIds = [];
    } else if (patch.sharedWithUserIds !== undefined) {
      shouldRewriteShares = true;
      finalSharedIds = Array.from(
        new Set(
          patch.sharedWithUserIds.filter(
            (id) => id !== userId && UUID_RE.test(id),
          ),
        ),
      );
      if (finalSharedIds.length === 0) {
        nextVisibility = "private";
      }
    } else if (finalSharedIds.length === 0) {
      nextVisibility = "private";
    }

    const updates: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
      visibility: nextVisibility,
    };
    if (patch.title !== undefined) updates.title = patch.title.trim();
    if (patch.description !== undefined) {
      updates.description = patch.description.trim();
    }
    if (patch.goal !== undefined) updates.goal = patch.goal;
    if (patch.days !== undefined) updates.days = patch.days;

    const { data: updated, error: upErr } = await this.admin
      .from("workout_plans")
      .update(updates)
      .eq("id", planId)
      .eq("owner_id", userId)
      .select("*")
      .single();

    if (upErr || !updated) {
      throw new Error(upErr?.message || "Erro ao atualizar planilha.");
    }

    if (shouldRewriteShares) {
      const { error: delErr } = await this.admin
        .from("plan_shares")
        .delete()
        .eq("plan_id", planId);
      if (delErr) throw new Error(delErr.message);

      if (nextVisibility === "selected" && finalSharedIds.length > 0) {
        const { error: insErr } = await this.admin.from("plan_shares").insert(
          finalSharedIds.map((uid) => ({
            plan_id: planId,
            shared_with_user_id: uid,
          })),
        );
        if (insErr) throw new Error(insErr.message);
      }
    }

    const profilesMap = await this.getPublicProfilesByIds([userId]);
    return this.hydratePlan(
      updated as PlanRow,
      profilesMap,
      new Map([[planId, finalSharedIds]]),
      userId,
    );
  }

  async deletePlan(userId: string, planId: string): Promise<void> {
    const { data, error } = await this.admin
      .from("workout_plans")
      .delete()
      .eq("id", planId)
      .eq("owner_id", userId)
      .select("id")
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (!data) throw new NotFoundException("Planilha não encontrada.");
  }

  async clonePlan(userId: string, planId: string): Promise<WorkoutPlan> {
    const { data: source, error } = await this.admin
      .from("workout_plans")
      .select("*")
      .eq("id", planId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!source) throw new NotFoundException("Planilha não encontrada.");
    const sourceRow = source as PlanRow;

    const { data: shareRows, error: shareErr } = await this.admin
      .from("plan_shares")
      .select("shared_with_user_id")
      .eq("plan_id", planId);
    if (shareErr) throw new Error(shareErr.message);

    const sharedIds = (
      (shareRows || []) as { shared_with_user_id: string }[]
    ).map((s) => s.shared_with_user_id);

    const connectedIds = await this.getConnectedUserIds(userId);
    const canAccess =
      sourceRow.owner_id === userId ||
      (sourceRow.visibility === "friends" &&
        connectedIds.has(sourceRow.owner_id)) ||
      (sourceRow.visibility === "selected" && sharedIds.includes(userId));
    if (!canAccess) {
      throw new NotFoundException("Planilha não encontrada.");
    }

    const profilesMap = await this.getPublicProfilesByIds([
      sourceRow.owner_id,
      userId,
    ]);
    const originalAuthor =
      profilesMap.get(sourceRow.owner_id)?.display_name ?? "Amigo";

    const clonedDays = (sourceRow.days || []).map((day) => ({
      ...day,
      id: crypto.randomUUID(),
      exercises: (day.exercises || []).map((ex) => ({
        ...ex,
        id: crypto.randomUUID(),
      })),
    }));

    const { data: inserted, error: insErr } = await this.admin
      .from("workout_plans")
      .insert({
        owner_id: userId,
        title: `${sourceRow.title} (Cópia)`.slice(0, 120),
        description: sourceRow.description,
        goal: sourceRow.goal,
        visibility: "private",
        source: "cloned",
        cloned_from_plan_id: sourceRow.id,
        cloned_from_author: originalAuthor,
        days: clonedDays,
      })
      .select("*")
      .single();

    if (insErr || !inserted) {
      throw new Error(insErr?.message || "Erro ao copiar planilha.");
    }

    return this.hydratePlan(inserted as PlanRow, profilesMap, new Map(), userId);
  }

  async assignPlanToUser(
    actorId: string,
    planId: string,
    targetUserId: string,
  ): Promise<WorkoutPlan> {
    const { data: source, error } = await this.admin
      .from("workout_plans")
      .select("*")
      .eq("id", planId)
      .eq("owner_id", actorId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!source) throw new NotFoundException("Planilha não encontrada.");

    const targetProfile = await this.getProfileById(targetUserId);
    if (!targetProfile) {
      throw new NotFoundException("Perfil de destino não encontrado.");
    }

    const sourceRow = source as PlanRow;
    const profilesMap = await this.getPublicProfilesByIds([actorId, targetUserId]);
    const authorName = profilesMap.get(actorId)?.display_name ?? "Personal";

    const assignedDays = (sourceRow.days || []).map((day) => ({
      ...day,
      id: crypto.randomUUID(),
      exercises: (day.exercises || []).map((ex) => ({
        ...ex,
        id: crypto.randomUUID(),
      })),
    }));

    const { data: inserted, error: insErr } = await this.admin
      .from("workout_plans")
      .insert({
        owner_id: targetUserId,
        title: sourceRow.title,
        description: sourceRow.description,
        goal: sourceRow.goal,
        visibility: "private",
        source: "cloned",
        cloned_from_plan_id: sourceRow.id,
        cloned_from_author: authorName,
        days: assignedDays,
      })
      .select("*")
      .single();

    if (insErr || !inserted) {
      throw new Error(insErr?.message || "Erro ao atribuir planilha.");
    }

    return this.hydratePlan(
      inserted as PlanRow,
      profilesMap,
      new Map(),
      targetUserId,
    );
  }

  private async hydrateLogs(
    rows: LogRow[],
    viewerId?: string,
  ): Promise<WorkoutLog[]> {
    if (rows.length === 0) return [];
    const logIds = rows.map((r) => r.id);

    const { data: kudoRows, error: kErr } = await this.admin
      .from("workout_kudos")
      .select("log_id, user_id, emoji")
      .in("log_id", logIds);
    if (kErr) throw new Error(kErr.message);

    const typedKudos = (kudoRows || []) as KudoRow[];
    const neededUserIds = [
      ...rows.map((r) => r.user_id),
      ...typedKudos.map((k) => k.user_id),
    ];
    const profilesMap = await this.getPublicProfilesByIds(neededUserIds);

    const kudosByLog = new Map<string, WorkoutKudo[]>();
    for (const k of typedKudos) {
      const list = kudosByLog.get(k.log_id) || [];
      list.push({
        userId: k.user_id,
        displayName: profilesMap.get(k.user_id)?.display_name ?? "Amigo",
        emoji: k.emoji,
      });
      kudosByLog.set(k.log_id, list);
    }

    return rows.map((row) => {
      const author = profilesMap.get(row.user_id);
      const isOwner = Boolean(viewerId && row.user_id === viewerId);
      const canSeePhoto =
        Boolean(row.photo_path) &&
        (isOwner ||
          (row.shared_to_feed && Boolean(row.photo_shared_to_feed)));
      return {
        id: row.id,
        userId: row.user_id,
        userName: author?.display_name ?? "Amigo",
        userUsername: author?.username ?? "amigo",
        userAvatarColor: author?.avatar_color ?? "#2dd4bf",
        planId: row.plan_id,
        planTitle: row.plan_title,
        dayName: row.day_name,
        performedDate: row.performed_date,
        durationMinutes: row.duration_minutes,
        totalVolumeKg: Number(row.total_volume_kg || 0),
        completedSets: row.completed_sets,
        totalSets: row.total_sets,
        notes: row.notes || "",
        mood: row.mood || "strong",
        sharedToFeed: row.shared_to_feed,
        photoUrl: canSeePhoto ? `/api/workouts/photos/${row.id}` : null,
        photoSharedToFeed: Boolean(row.photo_shared_to_feed),
        completedExercises: Array.isArray(row.completed_exercises)
          ? row.completed_exercises
          : [],
        kudos: kudosByLog.get(row.id) || [],
        createdAt: row.created_at,
      };
    });
  }

  async listUserLogs(userId: string): Promise<WorkoutLog[]> {
    const allRows: LogRow[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await this.admin
        .from("workout_logs")
        .select("*")
        .eq("user_id", userId)
        .order("performed_date", { ascending: false })
        .order("created_at", { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw new Error(error.message);
      const batch = (data || []) as LogRow[];
      allRows.push(...batch);
      if (batch.length < PAGE_SIZE) break;
    }
    return this.hydrateLogs(allRows, userId);
  }

  async listFriendsFeed(limit = 30, viewerId?: string): Promise<WorkoutLog[]> {
    let query = this.admin
      .from("workout_logs")
      .select("*")
      .eq("shared_to_feed", true)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (viewerId) {
      const connected = await this.getConnectedUserIds(viewerId);
      const allowedIds = [viewerId, ...Array.from(connected)];
      query = query.in("user_id", allowedIds);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return this.hydrateLogs((data || []) as LogRow[], viewerId);
  }

  async getWorkoutLogPhotoAccess(
    viewerId: string,
    logId: string,
  ): Promise<{ photoPath: string } | null> {
    if (!UUID_RE.test(logId)) return null;
    const { data, error } = await this.admin
      .from("workout_logs")
      .select("user_id, shared_to_feed, photo_path, photo_shared_to_feed")
      .eq("id", logId)
      .maybeSingle();
    if (error || !data) return null;
    const row = data as {
      user_id: string;
      shared_to_feed: boolean;
      photo_path: string | null;
      photo_shared_to_feed: boolean | null;
    };
    if (!row.photo_path) return null;
    if (row.user_id === viewerId) return { photoPath: row.photo_path };
    if (!row.shared_to_feed || !row.photo_shared_to_feed) return null;
    const connected = await this.getConnectedUserIds(viewerId);
    if (!connected.has(row.user_id)) return null;
    return { photoPath: row.photo_path };
  }

  async createWorkoutLog(
    userId: string,
    input: CreateWorkoutLogRequestDto,
  ): Promise<WorkoutLog> {
    // Valida existência/acesso da planilha; se o amigo apagou durante o treino, salva com plan_id = null (sem erro FK 23503)
    let safePlanId: string | null = null;
    if (input.planId && UUID_RE.test(input.planId)) {
      const { data: plan } = await this.admin
        .from("workout_plans")
        .select("id, owner_id, visibility")
        .eq("id", input.planId)
        .maybeSingle();

      if (plan) {
        const p = plan as { id: string; owner_id: string; visibility: PlanVisibility };
        if (p.owner_id === userId || p.visibility === "friends") {
          safePlanId = p.id;
        } else if (p.visibility === "selected") {
          const { data: share } = await this.admin
            .from("plan_shares")
            .select("id")
            .eq("plan_id", p.id)
            .eq("shared_with_user_id", userId)
            .maybeSingle();
          if (share) safePlanId = p.id;
        }
      }
    }

    const safePhotoPath = input.photoPath ? input.photoPath.trim() : null;
    if (safePhotoPath && !isValidOwnedPhotoPath(userId, safePhotoPath)) {
      throw new ValidationException("Caminho da foto inválido.");
    }

    const { data, error } = await this.admin
      .from("workout_logs")
      .insert({
        user_id: userId,
        plan_id: safePlanId,
        plan_title: input.planTitle.trim(),
        day_name: input.dayName.trim(),
        performed_date: input.performedDate,
        duration_minutes: Math.max(1, Math.round(input.durationMinutes)),
        total_volume_kg: Math.max(0, Math.round(input.totalVolumeKg)),
        completed_sets: input.completedSets,
        total_sets: input.totalSets,
        notes: input.notes.trim(),
        mood: input.mood,
        shared_to_feed: input.sharedToFeed,
        photo_path: safePhotoPath,
        photo_shared_to_feed: Boolean(
          safePhotoPath && input.photoSharedToFeed,
        ),
        completed_exercises: input.completedExercises,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(error?.message || "Erro ao registrar treino.");
    }
    const [hydrated] = await this.hydrateLogs([data as LogRow], userId);
    return hydrated;
  }

  async deleteWorkoutLog(
    userId: string,
    logId: string,
    actorRole: UserRole = "MEMBER",
  ): Promise<void> {
    const { data: target, error: findErr } = await this.admin
      .from("workout_logs")
      .select("id, user_id, shared_to_feed, photo_path")
      .eq("id", logId)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);

    const row = target as {
      id: string;
      user_id: string;
      shared_to_feed: boolean;
      photo_path: string | null;
    } | null;
    if (!row) throw new NotFoundException("Registro de treino não encontrado.");

    const isOwner = row.user_id === userId;
    const canModerate = actorRole === "ADMIN" && row.shared_to_feed;
    if (!isOwner && !canModerate) {
      throw new NotFoundException("Registro de treino não encontrado.");
    }

    const { error } = await this.admin
      .from("workout_logs")
      .delete()
      .eq("id", logId);
    if (error) throw new Error(error.message);
    if (row.photo_path) {
      await deleteWorkoutPhoto(row.photo_path).catch(() => {});
    }
  }

  // Bloqueia IDOR: valida shared_to_feed ou propriedade antes de reagir
  async toggleKudo(
    userId: string,
    logId: string,
    emoji: "🔥" | "💪",
  ): Promise<WorkoutLog> {
    const { data: targetLog, error: logErr } = await this.admin
      .from("workout_logs")
      .select("*")
      .eq("id", logId)
      .maybeSingle();

    if (logErr) throw new Error(logErr.message);
    const typedLog = targetLog as LogRow | null;
    if (!typedLog || (!typedLog.shared_to_feed && typedLog.user_id !== userId)) {
      throw new NotFoundException("Treino não encontrado.");
    }

    const { data: existing, error: selErr } = await this.admin
      .from("workout_kudos")
      .select("id")
      .eq("log_id", logId)
      .eq("user_id", userId)
      .eq("emoji", emoji)
      .maybeSingle();

    if (selErr) throw new Error(selErr.message);

    if (existing?.id) {
      const { error: delErr } = await this.admin
        .from("workout_kudos")
        .delete()
        .eq("id", existing.id);
      if (delErr) throw new Error(delErr.message);
    } else {
      const { error: insErr } = await this.admin.from("workout_kudos").insert({
        log_id: logId,
        user_id: userId,
        emoji,
      });
      // Ignora 23505 (double-click simultâneo), propaga demais erros
      if (insErr && insErr.code !== "23505") {
        throw new Error(insErr.message);
      }
    }

    const [hydrated] = await this.hydrateLogs([typedLog], userId);
    return hydrated;
  }
}
