import crypto from "crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  AVATAR_PALETTE,
  DEFAULT_TIMEZONE,
  DEFAULT_USER_ROLE,
} from "@/domain/constants";
import type {
  FitnessGoal,
  FriendSummary,
  PlanSource,
  PlanVisibility,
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
  completed_exercises: WorkoutLog["completedExercises"];
  created_at: string;
}

interface KudoRow {
  log_id: string;
  user_id: string;
  emoji: "🔥" | "💪";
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

function isBootstrapAdminEmail(email: string): boolean {
  const configured = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return configured.includes(email.toLowerCase());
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
    const initialRole: UserRole =
      isBootstrapAdminEmail(email) || (existingCount ?? 0) === 0
        ? "ADMIN"
        : DEFAULT_USER_ROLE;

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
    const initialRole: UserRole =
      isBootstrapAdminEmail(email) || (existingCount ?? 0) === 0
        ? "ADMIN"
        : DEFAULT_USER_ROLE;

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

  // Pagina além do limite padrão de 1000 linhas do PostgREST e calcula ofensiva no fuso de cada amigo
  async listFriendsWithStreaks(now: Date = new Date()): Promise<FriendSummary[]> {
    const { data: profiles, error: pErr } = await this.admin
      .from("profiles")
      .select("id, username, display_name, avatar_color, goal, role, timezone");

    if (pErr) throw new Error(pErr.message);

    const allLogs: {
      user_id: string;
      performed_date: string;
      total_volume_kg: number;
    }[] = [];

    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data: batch, error: lErr } = await this.admin
        .from("workout_logs")
        .select("user_id, performed_date, total_volume_kg")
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

    return ((profiles || []) as PublicProfileRow[])
      .map((p) => {
        const friendToday = getDateInTimeZone(
          normalizeTimeZone(p.timezone || DEFAULT_TIMEZONE),
          now,
        );
        const stats = calculateStreakStats(logsByUser.get(p.id) || [], friendToday);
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
    const [
      { data: myRows, error: myErr },
      { data: friendsRows, error: friendsErr },
      { data: myReceivedShares, error: recErr },
    ] = await Promise.all([
      this.admin
        .from("workout_plans")
        .select("*")
        .eq("owner_id", userId)
        .order("updated_at", { ascending: false }),
      this.admin
        .from("workout_plans")
        .select("*")
        .neq("owner_id", userId)
        .eq("visibility", "friends")
        .order("updated_at", { ascending: false }),
      this.admin
        .from("plan_shares")
        .select("plan_id")
        .eq("shared_with_user_id", userId),
    ]);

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

    const canAccess =
      sourceRow.owner_id === userId ||
      sourceRow.visibility === "friends" ||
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

  private async hydrateLogs(rows: LogRow[]): Promise<WorkoutLog[]> {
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
    return this.hydrateLogs(allRows);
  }

  async listFriendsFeed(limit = 30): Promise<WorkoutLog[]> {
    const { data, error } = await this.admin
      .from("workout_logs")
      .select("*")
      .eq("shared_to_feed", true)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);
    return this.hydrateLogs((data || []) as LogRow[]);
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
        completed_exercises: input.completedExercises,
      })
      .select("*")
      .single();

    if (error || !data) {
      throw new Error(error?.message || "Erro ao registrar treino.");
    }
    const [hydrated] = await this.hydrateLogs([data as LogRow]);
    return hydrated;
  }

  async deleteWorkoutLog(
    userId: string,
    logId: string,
    actorRole: UserRole = "MEMBER",
  ): Promise<void> {
    const { data: target, error: findErr } = await this.admin
      .from("workout_logs")
      .select("id, user_id, shared_to_feed")
      .eq("id", logId)
      .maybeSingle();
    if (findErr) throw new Error(findErr.message);

    const row = target as {
      id: string;
      user_id: string;
      shared_to_feed: boolean;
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

    const [hydrated] = await this.hydrateLogs([typedLog]);
    return hydrated;
  }
}
