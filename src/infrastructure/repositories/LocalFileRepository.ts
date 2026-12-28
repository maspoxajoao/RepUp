import crypto from "crypto";
import fs from "fs";
import path from "path";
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
  dummyPasswordVerify,
  hashPassword,
  verifyPassword,
} from "@/infrastructure/security/SessionManager";
import {
  deleteWorkoutPhoto,
  isValidOwnedPhotoPath,
} from "@/infrastructure/storage/PhotoStorage";
import {
  calculateStreakStats,
  getDateInTimeZone,
  normalizeTimeZone,
  shiftDateString,
} from "@/services/StreakService";

interface StoredUser extends UserProfile {
  passwordHash: string;
}

interface StoredPlan {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  goal: FitnessGoal;
  visibility: PlanVisibility;
  sharedWithUserIds: string[];
  source: PlanSource;
  clonedFromPlanId?: string | null;
  clonedFromAuthor?: string | null;
  days: WorkoutDay[];
  createdAt: string;
  updatedAt: string;
}

interface StoredLog {
  id: string;
  userId: string;
  planId: string | null;
  planTitle: string;
  dayName: string;
  performedDate: string;
  durationMinutes: number;
  totalVolumeKg: number;
  completedSets: number;
  totalSets: number;
  notes: string;
  mood: WorkoutMood;
  sharedToFeed: boolean;
  photoPath?: string | null;
  photoSharedToFeed?: boolean;
  completedExercises: WorkoutLog["completedExercises"];
  kudos: { userId: string; emoji: "🔥" | "💪" }[];
  createdAt: string;
}

interface StoredConnection {
  id: string;
  requesterId: string;
  targetId: string;
  relationType: ConnectionType;
  status: ConnectionStatus;
  createdAt: string;
  updatedAt: string;
}

interface StoredGroup {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  inviteCode: string;
  createdAt: string;
}

interface StoredGroupMember {
  groupId: string;
  userId: string;
  role: "owner" | "member";
  joinedAt: string;
}

interface LocalDbSchema {
  users: StoredUser[];
  plans: StoredPlan[];
  logs: StoredLog[];
  connections?: StoredConnection[];
  groups?: StoredGroup[];
  groupMembers?: StoredGroupMember[];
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

const USERNAME_RE = /^[a-z0-9_.-]{2,30}$/;

function toPublicUser(u: StoredUser): UserProfile {
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    displayName: u.displayName,
    avatarColor: u.avatarColor,
    heightCm: u.heightCm,
    weightKg: u.weightKg,
    goal: u.goal,
    role: u.role || DEFAULT_USER_ROLE,
    timezone: normalizeTimeZone(u.timezone),
    createdAt: u.createdAt,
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

function hydratePlan(
  plan: StoredPlan,
  usersMap: Map<string, StoredUser>,
  viewerId: string,
): WorkoutPlan {
  const owner = usersMap.get(plan.ownerId);
  return {
    ...plan,
    // Não vazar lista de destinatários para quem não é dono da planilha
    sharedWithUserIds:
      plan.ownerId === viewerId ? plan.sharedWithUserIds : [],
    ownerName: owner?.displayName ?? "Amigo",
    ownerUsername: owner?.username ?? "amigo",
    ownerAvatarColor: owner?.avatarColor ?? "#2dd4bf",
  };
}

function hydrateLog(
  log: StoredLog,
  usersMap: Map<string, StoredUser>,
  viewerId?: string,
): WorkoutLog {
  const author = usersMap.get(log.userId);
  const kudos: WorkoutKudo[] = log.kudos.map((k) => ({
    userId: k.userId,
    displayName: usersMap.get(k.userId)?.displayName ?? "Amigo",
    emoji: k.emoji,
  }));
  const isOwner = Boolean(viewerId && log.userId === viewerId);
  const canSeePhoto =
    Boolean(log.photoPath) &&
    (isOwner || (log.sharedToFeed && Boolean(log.photoSharedToFeed)));
  return {
    ...log,
    photoPath: undefined,
    photoUrl: canSeePhoto ? `/api/workouts/photos/${log.id}` : null,
    photoSharedToFeed: Boolean(log.photoSharedToFeed),
    userName: author?.displayName ?? "Amigo",
    userUsername: author?.username ?? "amigo",
    userAvatarColor: author?.avatarColor ?? "#2dd4bf",
    kudos,
  };
}

export class LocalFileRepository implements IRepUpRepository {
  readonly mode = "local" as const;
  private readonly filePath: string;
  private readonly seedDemoUsers: boolean;
  private mutex: Promise<void> = Promise.resolve();

  constructor(options?: { filePath?: string; seedDemoUsers?: boolean }) {
    this.filePath =
      options?.filePath || path.join(process.cwd(), ".data", "db.json");
    this.seedDemoUsers = options?.seedDemoUsers ?? true;
  }

  // Serializa operações de leitura-modificação-escrita para evitar race conditions
  private async withLock<T>(task: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const prev = this.mutex;
    this.mutex = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await task();
    } finally {
      release();
    }
  }

  private async createSeedData(): Promise<LocalDbSchema> {
    if (!this.seedDemoUsers) {
      return {
        users: [],
        plans: [],
        logs: [],
        connections: [],
        groups: [],
        groupMembers: [],
      };
    }

    // Usa fuso de São Paulo para que os treinos demo nunca apareçam no dia seguinte em servidor UTC
    const today = getDateInTimeZone(DEFAULT_TIMEZONE);
    const d = (offset: number) => shiftDateString(today, offset);
    const nowIso = new Date().toISOString();

    const [joaoHash, anaHash, lucasHash] = await Promise.all([
      hashPassword("123456"),
      hashPassword("123456"),
      hashPassword("123456"),
    ]);

    const joaoId = "user-joao-001";
    const anaId = "user-ana-002";
    const lucasId = "user-lucas-003";

    const users: StoredUser[] = [
      {
        id: joaoId,
        email: "joao@repup.app",
        username: "joao",
        displayName: "João Victor",
        avatarColor: "#D4FF00",
        heightCm: 178,
        weightKg: 78,
        goal: "hypertrophy",
        role: "ADMIN",
        timezone: DEFAULT_TIMEZONE,
        createdAt: nowIso,
        passwordHash: joaoHash,
      },
      {
        id: anaId,
        email: "ana@repup.app",
        username: "ana",
        displayName: "Ana Costa",
        avatarColor: "#22C55E",
        heightCm: 164,
        weightKg: 61,
        goal: "fat_loss",
        role: "PERSONAL",
        timezone: DEFAULT_TIMEZONE,
        createdAt: nowIso,
        passwordHash: anaHash,
      },
      {
        id: lucasId,
        email: "lucas@repup.app",
        username: "lucas",
        displayName: "Lucas Mendes",
        avatarColor: "#64748B",
        heightCm: 183,
        weightKg: 86,
        goal: "strength",
        role: "MEMBER",
        timezone: DEFAULT_TIMEZONE,
        createdAt: nowIso,
        passwordHash: lucasHash,
      },
    ];

    const joaoPlanId = "plan-joao-abc";
    const anaPlanId = "plan-ana-def";
    const lucasPlanId = "plan-lucas-forca";

    const plans: StoredPlan[] = [
      {
        id: joaoPlanId,
        ownerId: joaoId,
        title: "Hipertrofia ABC da Semana",
        description:
          "Divisão clássica Push / Pull / Legs focada em progressão de carga.",
        goal: "hypertrophy",
        visibility: "friends",
        sharedWithUserIds: [],
        source: "manual",
        days: [
          {
            id: "day-joao-a",
            name: "Treino A — Peito, Ombro e Tríceps",
            focus: "Empurrar",
            estimatedMinutes: 55,
            exercises: [
              { id: "ex-j-1", name: "Supino reto com barra", muscleGroup: "Peito", sets: 4, reps: "8-10", restSeconds: 90, suggestedWeightKg: 60, notes: "Controlar descida em 2s." },
              { id: "ex-j-2", name: "Supino inclinado com halteres", muscleGroup: "Peito Superior", sets: 3, reps: "10-12", restSeconds: 75, suggestedWeightKg: 22, notes: "Banco 30 graus." },
              { id: "ex-j-3", name: "Elevação lateral com halteres", muscleGroup: "Ombros", sets: 4, reps: "12-15", restSeconds: 60, suggestedWeightKg: 10 },
              { id: "ex-j-4", name: "Tríceps corda na polia", muscleGroup: "Tríceps", sets: 3, reps: "10-12", restSeconds: 60, suggestedWeightKg: 25 },
            ],
          },
          {
            id: "day-joao-b",
            name: "Treino B — Costas e Bíceps",
            focus: "Puxar",
            estimatedMinutes: 50,
            exercises: [
              { id: "ex-j-5", name: "Puxada alta aberta", muscleGroup: "Costas", sets: 4, reps: "8-12", restSeconds: 90, suggestedWeightKg: 55 },
              { id: "ex-j-6", name: "Remada baixa na polia", muscleGroup: "Costas", sets: 4, reps: "10-12", restSeconds: 75, suggestedWeightKg: 50 },
              { id: "ex-j-7", name: "Rosca direta barra W", muscleGroup: "Bíceps", sets: 3, reps: "10-12", restSeconds: 60, suggestedWeightKg: 24 },
              { id: "ex-j-8", name: "Rosca martelo alternada", muscleGroup: "Antebraço / Bíceps", sets: 3, reps: "12", restSeconds: 60, suggestedWeightKg: 12 },
            ],
          },
          {
            id: "day-joao-c",
            name: "Treino C — Pernas e Core",
            focus: "Inferiores",
            estimatedMinutes: 55,
            exercises: [
              { id: "ex-j-9", name: "Agachamento livre", muscleGroup: "Quadríceps / Glúteos", sets: 4, reps: "8-10", restSeconds: 120, suggestedWeightKg: 70 },
              { id: "ex-j-10", name: "Leg Press 45°", muscleGroup: "Pernas", sets: 4, reps: "10-12", restSeconds: 90, suggestedWeightKg: 140 },
              { id: "ex-j-11", name: "Mesa flexora", muscleGroup: "Posterior", sets: 3, reps: "12", restSeconds: 60, suggestedWeightKg: 40 },
              { id: "ex-j-12", name: "Prancha abdominal", muscleGroup: "Core", sets: 3, reps: "45s", restSeconds: 45, suggestedWeightKg: 0 },
            ],
          },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: anaPlanId,
        ownerId: anaId,
        title: "Definição & Ritmo (AB Metabólico)",
        description:
          "Treino dinâmico com descansos curtos e cardio final para definição.",
        goal: "fat_loss",
        visibility: "friends",
        sharedWithUserIds: [],
        source: "smart_engine",
        days: [
          {
            id: "day-ana-a",
            name: "Treino A — Inferiores + Cardio",
            focus: "Glúteos, Pernas e Gasto Calórico",
            estimatedMinutes: 45,
            exercises: [
              { id: "ex-a-1", name: "Agachamento Goblet", muscleGroup: "Pernas", sets: 4, reps: "12-15", restSeconds: 45, suggestedWeightKg: 16 },
              { id: "ex-a-2", name: "Elevação pélvica na máquina", muscleGroup: "Glúteos", sets: 4, reps: "12-15", restSeconds: 45, suggestedWeightKg: 60 },
              { id: "ex-a-3", name: "Afundo com halteres", muscleGroup: "Pernas", sets: 3, reps: "12", restSeconds: 45, suggestedWeightKg: 10 },
              { id: "ex-a-4", name: "Esteira inclinada ritmo moderado", muscleGroup: "Cardio", sets: 1, reps: "15 min", restSeconds: 30, suggestedWeightKg: 0 },
            ],
          },
          {
            id: "day-ana-b",
            name: "Treino B — Superiores + Core",
            focus: "Costas, Ombros e Abdômen",
            estimatedMinutes: 40,
            exercises: [
              { id: "ex-a-5", name: "Puxada frente na polia", muscleGroup: "Costas", sets: 3, reps: "12-15", restSeconds: 45, suggestedWeightKg: 35 },
              { id: "ex-a-6", name: "Desenvolvimento com halteres", muscleGroup: "Ombros", sets: 3, reps: "12-15", restSeconds: 45, suggestedWeightKg: 8 },
              { id: "ex-a-7", name: "Flexão inclinada", muscleGroup: "Peito / Tríceps", sets: 3, reps: "12", restSeconds: 45, suggestedWeightKg: 0 },
              { id: "ex-a-8", name: "Prancha com toque no ombro", muscleGroup: "Core", sets: 3, reps: "20", restSeconds: 40, suggestedWeightKg: 0 },
            ],
          },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: lucasPlanId,
        ownerId: lucasId,
        title: "Upper / Lower Força Bruta",
        description:
          "Compartilhada com o João para subir cargas nos exercícios base.",
        goal: "strength",
        visibility: "selected",
        sharedWithUserIds: [joaoId],
        source: "manual",
        days: [
          {
            id: "day-lucas-a",
            name: "Upper — Força Base",
            focus: "Supino, Remada e Desenvolvimento",
            estimatedMinutes: 60,
            exercises: [
              { id: "ex-l-1", name: "Supino reto com barra", muscleGroup: "Peito", sets: 5, reps: "5", restSeconds: 150, suggestedWeightKg: 85 },
              { id: "ex-l-2", name: "Remada curvada com barra", muscleGroup: "Costas", sets: 5, reps: "5", restSeconds: 150, suggestedWeightKg: 75 },
              { id: "ex-l-3", name: "Desenvolvimento militar", muscleGroup: "Ombros", sets: 4, reps: "6", restSeconds: 120, suggestedWeightKg: 45 },
            ],
          },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];

    const logs: StoredLog[] = [
      {
        id: "log-ana-0",
        userId: anaId,
        planId: anaPlanId,
        planTitle: "Definição & Ritmo (AB Metabólico)",
        dayName: "Treino A — Inferiores + Cardio",
        performedDate: d(0),
        durationMinutes: 46,
        totalVolumeKg: 4320,
        completedSets: 12,
        totalSets: 12,
        notes: "Cardio no final puxou demais, mas ofensiva garantida!",
        mood: "fire",
        sharedToFeed: true,
        completedExercises: [
          {
            exerciseId: "ex-a-1",
            name: "Agachamento Goblet",
            muscleGroup: "Pernas",
            trackingType: "reps",
            sets: [
              { setNumber: 1, reps: 15, weightKg: 16, completed: true },
              { setNumber: 2, reps: 15, weightKg: 16, completed: true },
              { setNumber: 3, reps: 14, weightKg: 16, completed: true },
              { setNumber: 4, reps: 14, weightKg: 16, completed: true },
            ],
          },
        ],
        kudos: [{ userId: lucasId, emoji: "🔥" }],
        createdAt: new Date(Date.now() - 1000 * 60 * 55).toISOString(),
      },
      ...[-1, -2, -3, -4, -5].map((offset, idx) => ({
        id: `log-ana-hist-${idx}`,
        userId: anaId,
        planId: anaPlanId,
        planTitle: "Definição & Ritmo (AB Metabólico)",
        dayName:
          idx % 2 === 0
            ? "Treino B — Superiores + Core"
            : "Treino A — Inferiores + Cardio",
        performedDate: d(offset),
        durationMinutes: 42,
        totalVolumeKg: 3500 + idx * 150,
        completedSets: 11,
        totalSets: 11,
        notes: "Constância em dia!",
        mood: "strong" as WorkoutMood,
        sharedToFeed: idx === 0,
        completedExercises: [],
        kudos: [],
        createdAt: new Date(Date.now() + offset * 86400000).toISOString(),
      })),
      {
        id: "log-lucas-0",
        userId: lucasId,
        planId: lucasPlanId,
        planTitle: "Upper / Lower Força Bruta",
        dayName: "Upper — Força Base",
        performedDate: d(0),
        durationMinutes: 62,
        totalVolumeKg: 5120,
        completedSets: 14,
        totalSets: 14,
        notes: "Subi 2kg no supino reto hoje!",
        mood: "proud",
        sharedToFeed: true,
        completedExercises: [
          {
            exerciseId: "ex-l-1",
            name: "Supino reto com barra",
            muscleGroup: "Peito",
            trackingType: "reps",
            sets: [
              { setNumber: 1, reps: 5, weightKg: 85, completed: true },
              { setNumber: 2, reps: 5, weightKg: 85, completed: true },
              { setNumber: 3, reps: 5, weightKg: 87, completed: true },
            ],
          },
        ],
        kudos: [{ userId: anaId, emoji: "💪" }],
        createdAt: new Date(Date.now() - 1000 * 60 * 140).toISOString(),
      },
      {
        id: "log-lucas-1",
        userId: lucasId,
        planId: lucasPlanId,
        planTitle: "Upper / Lower Força Bruta",
        dayName: "Upper — Força Base",
        performedDate: d(-1),
        durationMinutes: 58,
        totalVolumeKg: 4950,
        completedSets: 14,
        totalSets: 14,
        notes: "Treino privado do Lucas.",
        mood: "strong",
        sharedToFeed: false,
        completedExercises: [],
        kudos: [],
        createdAt: new Date(Date.now() - 86400000).toISOString(),
      },
      {
        id: "log-joao-1",
        userId: joaoId,
        planId: joaoPlanId,
        planTitle: "Hipertrofia ABC da Semana",
        dayName: "Treino B — Costas e Bíceps",
        performedDate: d(-1),
        durationMinutes: 52,
        totalVolumeKg: 6180,
        completedSets: 14,
        totalSets: 14,
        notes: "Puxada alta rendeu muito bem, boa conexão mente-músculo.",
        mood: "strong",
        sharedToFeed: true,
        completedExercises: [
          {
            exerciseId: "ex-j-5",
            name: "Puxada alta aberta",
            muscleGroup: "Costas",
            trackingType: "reps",
            sets: [
              { setNumber: 1, reps: 10, weightKg: 55, completed: true },
              { setNumber: 2, reps: 10, weightKg: 55, completed: true },
              { setNumber: 3, reps: 9, weightKg: 60, completed: true },
              { setNumber: 4, reps: 8, weightKg: 60, completed: true },
            ],
          },
        ],
        kudos: [
          { userId: anaId, emoji: "🔥" },
          { userId: lucasId, emoji: "💪" },
        ],
        createdAt: new Date(Date.now() - 86400000 + 3600000).toISOString(),
      },
      {
        id: "log-joao-2",
        userId: joaoId,
        planId: joaoPlanId,
        planTitle: "Hipertrofia ABC da Semana",
        dayName: "Treino A — Peito, Ombro e Tríceps",
        performedDate: d(-2),
        durationMinutes: 56,
        totalVolumeKg: 5840,
        completedSets: 14,
        totalSets: 14,
        notes: "Mantive 60kg em todas do supino!",
        mood: "fire",
        sharedToFeed: true,
        completedExercises: [],
        kudos: [{ userId: anaId, emoji: "💪" }],
        createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
      },
      {
        id: "log-joao-3",
        userId: joaoId,
        planId: joaoPlanId,
        planTitle: "Hipertrofia ABC da Semana",
        dayName: "Treino C — Pernas e Core",
        performedDate: d(-3),
        durationMinutes: 54,
        totalVolumeKg: 8240,
        completedSets: 14,
        totalSets: 14,
        notes: "Leg day pesado mas concluído.",
        mood: "tired",
        sharedToFeed: false,
        completedExercises: [],
        kudos: [],
        createdAt: new Date(Date.now() - 3 * 86400000).toISOString(),
      },
      {
        id: "log-joao-4",
        userId: joaoId,
        planId: joaoPlanId,
        planTitle: "Hipertrofia ABC da Semana",
        dayName: "Treino B — Costas e Bíceps",
        performedDate: d(-4),
        durationMinutes: 48,
        totalVolumeKg: 5720,
        completedSets: 14,
        totalSets: 14,
        notes: "Início da sequência!",
        mood: "strong",
        sharedToFeed: false,
        completedExercises: [],
        kudos: [],
        createdAt: new Date(Date.now() - 4 * 86400000).toISOString(),
      },
    ];

    const connections: StoredConnection[] = [
      {
        id: "conn-joao-ana-friend",
        requesterId: joaoId,
        targetId: anaId,
        relationType: "friend",
        status: "accepted",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: "conn-joao-lucas-friend",
        requesterId: joaoId,
        targetId: lucasId,
        relationType: "friend",
        status: "accepted",
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ];

    const demoGroupId = "group-repup-demo-001";
    const groups: StoredGroup[] = [
      {
        id: demoGroupId,
        ownerId: joaoId,
        name: "Turma da Academia",
        description: "Grupo principal para acompanhar treinos da semana.",
        inviteCode: "REPUP1",
        createdAt: nowIso,
      },
    ];

    const groupMembers: StoredGroupMember[] = [
      { groupId: demoGroupId, userId: joaoId, role: "owner", joinedAt: nowIso },
      { groupId: demoGroupId, userId: anaId, role: "member", joinedAt: nowIso },
      { groupId: demoGroupId, userId: lucasId, role: "member", joinedAt: nowIso },
    ];

    return { users, plans, logs, connections, groups, groupMembers };
  }

  private writeDbAtomic(db: LocalDbSchema): void {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmpPath = `${this.filePath}.${crypto.randomBytes(6).toString("hex")}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    fs.renameSync(tmpPath, this.filePath);
  }

  private async readDb(): Promise<LocalDbSchema> {
    if (!fs.existsSync(this.filePath)) {
      const seed = await this.createSeedData();
      this.writeDbAtomic(seed);
      return seed;
    }
    const raw = fs.readFileSync(this.filePath, "utf8");
    const parsed = JSON.parse(raw) as LocalDbSchema;
    parsed.connections = parsed.connections || [];
    parsed.groups = parsed.groups || [];
    parsed.groupMembers = parsed.groupMembers || [];
    return parsed;
  }

  async register(input: RegisterRequestDto): Promise<UserProfile> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const email = input.email.trim().toLowerCase();
      const username = input.username.trim().toLowerCase().replace(/^@/, "");

      if (!USERNAME_RE.test(username)) {
        throw new ValidationException(
          "O @usuário deve ter entre 2 e 30 caracteres (apenas letras, números, _, . ou -).",
        );
      }

      if (db.users.some((u) => u.email === email || u.username === username)) {
        throw new ConflictException(
          "Já existe uma conta cadastrada com este e-mail ou @usuário.",
        );
      }

      const passwordHash = await hashPassword(input.password);
      // Novo cadastro sempre inicia como MEMBER, salvo e-mail configurado em ADMIN_EMAILS ou 1º usuário em base vazia
      const initialRole: UserRole = resolveInitialRole(email, db.users.length);

      const newUser: StoredUser = {
        id: crypto.randomUUID(),
        email,
        username,
        displayName: input.displayName.trim(),
        avatarColor: AVATAR_PALETTE[db.users.length % AVATAR_PALETTE.length],
        heightCm: input.heightCm ?? null,
        weightKg: input.weightKg ?? null,
        goal: input.goal ?? "hypertrophy",
        role: initialRole,
        timezone: normalizeTimeZone(input.timezone),
        createdAt: new Date().toISOString(),
        passwordHash,
      };

      db.users.push(newUser);
      this.writeDbAtomic(db);
      return toPublicUser(newUser);
    });
  }

  async login(emailOrUsername: string, password: string): Promise<UserProfile> {
    const db = await this.withLock(() => this.readDb());
    const key = emailOrUsername.trim().toLowerCase().replace(/^@/, "");
    const user = db.users.find((u) => u.email === key || u.username === key);

    if (!user) {
      // Executa verificação dummy para manter tempo de resposta constante
      await dummyPasswordVerify(password);
      throw new UnauthorizedException(
        "E-mail/usuário ou senha incorretos. Verifique os dados e tente novamente.",
      );
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedException(
        "E-mail/usuário ou senha incorretos. Verifique os dados e tente novamente.",
      );
    }

    return toPublicUser(user);
  }

  async findOrCreateOAuthProfile(
    input: OAuthProfileRequestDto,
  ): Promise<UserProfile> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const email = input.email.trim().toLowerCase();

      const existing = db.users.find(
        (u) => u.id === input.id || u.email === email,
      );
      if (existing) return toPublicUser(existing);

      const baseRaw = (email.split("@")[0] || "atleta")
        .toLowerCase()
        .replace(/[^a-z0-9_.-]/g, "")
        .slice(0, 22);
      const base = baseRaw.length >= 2 ? baseRaw : "atleta";

      let candidate = base;
      let suffix = 1;
      while (db.users.some((u) => u.username === candidate)) {
        candidate = `${base}${suffix}`.slice(0, 30);
        suffix += 1;
      }

      const initialRole: UserRole = resolveInitialRole(email, db.users.length);

      const newUser: StoredUser = {
        id: input.id || crypto.randomUUID(),
        email,
        username: candidate,
        displayName: (input.displayName || candidate).trim().slice(0, 60),
        avatarColor: AVATAR_PALETTE[db.users.length % AVATAR_PALETTE.length],
        heightCm: null,
        weightKg: null,
        goal: "hypertrophy",
        role: initialRole,
        timezone: normalizeTimeZone(input.timezone),
        createdAt: new Date().toISOString(),
        // Conta OAuth sem senha local utilizável
        passwordHash: await hashPassword(crypto.randomBytes(32).toString("hex")),
      };

      db.users.push(newUser);
      this.writeDbAtomic(db);
      return toPublicUser(newUser);
    });
  }

  async getProfileById(userId: string): Promise<UserProfile | null> {
    const db = await this.withLock(() => this.readDb());
    const user = db.users.find((u) => u.id === userId);
    return user ? toPublicUser(user) : null;
  }

  async updateProfile(
    userId: string,
    patch: UpdateProfileRequestDto,
  ): Promise<UserProfile> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const user = db.users.find((u) => u.id === userId);
      if (!user) throw new NotFoundException("Perfil não encontrado.");

      if (patch.displayName !== undefined) {
        const trimmed = patch.displayName.trim();
        if (trimmed.length >= 2) user.displayName = trimmed;
      }
      if (patch.heightCm !== undefined) user.heightCm = patch.heightCm;
      if (patch.weightKg !== undefined) user.weightKg = patch.weightKg;
      if (patch.goal !== undefined) user.goal = patch.goal;
      if (patch.timezone !== undefined) {
        user.timezone = normalizeTimeZone(patch.timezone);
      }

      this.writeDbAtomic(db);
      return toPublicUser(user);
    });
  }

  async updateUserRole(
    _actorId: string,
    targetUserId: string,
    nextRole: UserRole,
  ): Promise<UserProfile> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const target = db.users.find((u) => u.id === targetUserId);
      if (!target) throw new NotFoundException("Perfil não encontrado.");

      const currentRole = target.role || DEFAULT_USER_ROLE;
      if (currentRole === "ADMIN" && nextRole !== "ADMIN") {
        const adminCount = db.users.filter(
          (u) => (u.role || DEFAULT_USER_ROLE) === "ADMIN",
        ).length;
        if (adminCount <= 1) {
          throw new ConflictException(
            "Não é possível remover o papel do último administrador do sistema.",
          );
        }
      }

      target.role = nextRole;
      this.writeDbAtomic(db);
      return toPublicUser(target);
    });
  }

  private getConnectedUserIds(db: LocalDbSchema, userId: string): Set<string> {
    const connected = new Set<string>();
    for (const c of db.connections || []) {
      if (c.status !== "accepted") continue;
      if (c.requesterId === userId && c.targetId !== userId) {
        connected.add(c.targetId);
      } else if (c.targetId === userId && c.requesterId !== userId) {
        connected.add(c.requesterId);
      }
    }
    const myGroupIds = new Set(
      (db.groupMembers || [])
        .filter((m) => m.userId === userId)
        .map((m) => m.groupId),
    );
    for (const m of db.groupMembers || []) {
      if (myGroupIds.has(m.groupId) && m.userId !== userId) {
        connected.add(m.userId);
      }
    }
    return connected;
  }

  private buildSummaries(
    db: LocalDbSchema,
    users: StoredUser[],
    now: Date = new Date(),
  ): FriendSummary[] {
    return users
      .map((user) => {
        const userToday = getDateInTimeZone(
          normalizeTimeZone(user.timezone),
          now,
        );
        const userLogs = db.logs.filter((l) => l.userId === user.id);
        const streak = calculateStreakStats(userLogs, userToday);
        return {
          id: user.id,
          username: user.username,
          displayName: user.displayName,
          avatarColor: user.avatarColor,
          goal: user.goal,
          role: user.role || DEFAULT_USER_ROLE,
          currentStreak: streak.currentStreak,
          bestStreak: streak.bestStreak,
          trainedToday: streak.trainedToday,
          totalWorkouts: streak.totalWorkouts,
          lastWorkoutDate: streak.trainedDates[0] ?? null,
        };
      })
      .sort(
        (a, b) =>
          b.currentStreak - a.currentStreak ||
          Number(b.trainedToday) - Number(a.trainedToday) ||
          b.totalWorkouts - a.totalWorkouts,
      );
  }

  // Cada amigo tem sua ofensiva avaliada no PRÓPRIO fuso horário (não no do visualizador)
  async listFriendsWithStreaks(
    now: Date = new Date(),
    viewerId?: string,
  ): Promise<FriendSummary[]> {
    const db = await this.withLock(() => this.readDb());
    let users = db.users;
    if (viewerId) {
      const connected = this.getConnectedUserIds(db, viewerId);
      users = db.users.filter((u) => u.id === viewerId || connected.has(u.id));
    }
    return this.buildSummaries(db, users, now);
  }

  private mapConnection(
    conn: StoredConnection,
    viewerId: string,
    usersMap: Map<string, StoredUser>,
  ): UserConnection {
    const isOutgoing = conn.requesterId === viewerId;
    const otherId = isOutgoing ? conn.targetId : conn.requesterId;
    const other = usersMap.get(otherId);
    return {
      id: conn.id,
      requesterId: conn.requesterId,
      targetId: conn.targetId,
      relationType: conn.relationType,
      status: conn.status,
      createdAt: conn.createdAt,
      direction: isOutgoing ? "outgoing" : "incoming",
      otherUser: {
        id: otherId,
        username: other?.username ?? "usuario",
        displayName: other?.displayName ?? "Usuário",
        avatarColor: other?.avatarColor ?? "#64748B",
        goal: other?.goal ?? "hypertrophy",
        role: other?.role || DEFAULT_USER_ROLE,
      },
    };
  }

  async listConnections(userId: string): Promise<ConnectionsOverview> {
    const db = await this.withLock(() => this.readDb());
    const usersMap = new Map(db.users.map((u) => [u.id, u]));
    const rows = (db.connections || [])
      .filter((c) => c.requesterId === userId || c.targetId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const accepted: UserConnection[] = [];
    const incoming: UserConnection[] = [];
    const outgoing: UserConnection[] = [];
    for (const row of rows) {
      const mapped = this.mapConnection(row, userId, usersMap);
      if (row.status === "accepted") accepted.push(mapped);
      else if (mapped.direction === "incoming") incoming.push(mapped);
      else outgoing.push(mapped);
    }
    return { accepted, incoming, outgoing };
  }

  async requestConnection(
    requesterId: string,
    targetUsername: string,
    relationType: ConnectionType,
  ): Promise<UserConnection> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const cleanUsername = targetUsername.trim().toLowerCase().replace(/^@/, "");
      if (!USERNAME_RE.test(cleanUsername)) {
        throw new ValidationException("Informe um @usuário válido.");
      }
      const requester = db.users.find((u) => u.id === requesterId);
      if (!requester) {
        throw new UnauthorizedException("Perfil solicitante não encontrado.");
      }
      const target = db.users.find((u) => u.username === cleanUsername);
      if (!target) {
        throw new NotFoundException(`Usuário @${cleanUsername} não encontrado.`);
      }
      if (target.id === requesterId) {
        throw new ValidationException("Você não pode adicionar a si mesmo.");
      }
      const requesterRole = requester.role || DEFAULT_USER_ROLE;
      if (
        relationType === "coach_student" &&
        requesterRole !== "PERSONAL" &&
        requesterRole !== "ADMIN"
      ) {
        throw new ForbiddenException(
          "Apenas perfis Personal ou Administrador podem vincular alunos.",
        );
      }

      const conns = db.connections || [];
      db.connections = conns;
      const usersMap = new Map(db.users.map((u) => [u.id, u]));
      const existing = conns.filter(
        (c) =>
          c.relationType === relationType &&
          ((c.requesterId === requesterId && c.targetId === target.id) ||
            (c.requesterId === target.id && c.targetId === requesterId)),
      );
      const sameDir = existing.find(
        (c) => c.requesterId === requesterId && c.targetId === target.id,
      );
      const reverseDir = existing.find(
        (c) => c.requesterId === target.id && c.targetId === requesterId,
      );

      if (relationType === "friend") {
        if (existing.some((c) => c.status === "accepted")) {
          throw new ConflictException("Vocês já são amigos.");
        }
        if (sameDir) {
          throw new ConflictException(
            "Já existe um convite enviado para este usuário.",
          );
        }
        if (reverseDir && reverseDir.status === "pending") {
          reverseDir.status = "accepted";
          reverseDir.updatedAt = new Date().toISOString();
          this.writeDbAtomic(db);
          return this.mapConnection(reverseDir, requesterId, usersMap);
        }
      } else if (sameDir) {
        throw new ConflictException(
          sameDir.status === "accepted"
            ? "Este usuário já está na sua carteira de alunos."
            : "Já existe uma solicitação pendente para este aluno.",
        );
      }

      const now = new Date().toISOString();
      const created: StoredConnection = {
        id: crypto.randomUUID(),
        requesterId,
        targetId: target.id,
        relationType,
        status: "pending",
        createdAt: now,
        updatedAt: now,
      };
      conns.unshift(created);
      this.writeDbAtomic(db);
      return this.mapConnection(created, requesterId, usersMap);
    });
  }

  async respondConnection(
    userId: string,
    connectionId: string,
    action: "accept" | "decline",
  ): Promise<UserConnection | null> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const conns = db.connections || [];
      const idx = conns.findIndex((c) => c.id === connectionId);
      if (idx === -1) throw new NotFoundException("Solicitação não encontrada.");
      const conn = conns[idx];
      if (conn.requesterId !== userId && conn.targetId !== userId) {
        throw new NotFoundException("Solicitação não encontrada.");
      }

      if (action === "accept") {
        if (conn.targetId !== userId || conn.status !== "pending") {
          throw new ForbiddenException(
            "Apenas o destinatário pode aceitar uma solicitação pendente.",
          );
        }
        conn.status = "accepted";
        conn.updatedAt = new Date().toISOString();
        this.writeDbAtomic(db);
        const usersMap = new Map(db.users.map((u) => [u.id, u]));
        return this.mapConnection(conn, userId, usersMap);
      }

      conns.splice(idx, 1);
      this.writeDbAtomic(db);
      return null;
    });
  }

  async removeConnection(userId: string, connectionId: string): Promise<void> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const conns = db.connections || [];
      const idx = conns.findIndex((c) => c.id === connectionId);
      if (idx === -1) throw new NotFoundException("Conexão não encontrada.");
      const conn = conns[idx];
      if (conn.requesterId !== userId && conn.targetId !== userId) {
        throw new NotFoundException("Conexão não encontrada.");
      }
      conns.splice(idx, 1);
      this.writeDbAtomic(db);
    });
  }

  private hydrateGroup(
    db: LocalDbSchema,
    group: StoredGroup,
    now: Date = new Date(),
  ): FriendGroup {
    const usersMap = new Map(db.users.map((u) => [u.id, u]));
    const memberIds = Array.from(
      new Set([
        group.ownerId,
        ...(db.groupMembers || [])
          .filter((m) => m.groupId === group.id)
          .map((m) => m.userId),
      ]),
    );
    const memberUsers = memberIds
      .map((id) => usersMap.get(id))
      .filter((u): u is StoredUser => Boolean(u));
    return {
      id: group.id,
      ownerId: group.ownerId,
      ownerName: usersMap.get(group.ownerId)?.displayName ?? "Usuário",
      name: group.name,
      description: group.description || "",
      inviteCode: group.inviteCode,
      memberIds,
      members: this.buildSummaries(db, memberUsers, now),
      createdAt: group.createdAt,
    };
  }

  async listGroupsForUser(
    userId: string,
    now: Date = new Date(),
  ): Promise<FriendGroup[]> {
    const db = await this.withLock(() => this.readDb());
    const memberGroupIds = new Set(
      (db.groupMembers || [])
        .filter((m) => m.userId === userId)
        .map((m) => m.groupId),
    );
    return (db.groups || [])
      .filter((g) => g.ownerId === userId || memberGroupIds.has(g.id))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((g) => this.hydrateGroup(db, g, now));
  }

  async createGroup(
    ownerId: string,
    input: {
      name: string;
      description?: string;
      initialMemberIds?: string[];
    },
  ): Promise<FriendGroup> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const name = input.name.trim();
      if (name.length < 2 || name.length > 60) {
        throw new ValidationException(
          "O nome do grupo deve ter entre 2 e 60 caracteres.",
        );
      }
      const groups = db.groups || [];
      const groupMembers = db.groupMembers || [];
      db.groups = groups;
      db.groupMembers = groupMembers;

      let inviteCode = generateInviteCode();
      while (groups.some((g) => g.inviteCode === inviteCode)) {
        inviteCode = generateInviteCode();
      }

      const now = new Date().toISOString();
      const group: StoredGroup = {
        id: crypto.randomUUID(),
        ownerId,
        name,
        description: (input.description || "").trim(),
        inviteCode,
        createdAt: now,
      };
      groups.unshift(group);

      const connected = this.getConnectedUserIds(db, ownerId);
      groupMembers.push({
        groupId: group.id,
        userId: ownerId,
        role: "owner",
        joinedAt: now,
      });
      const initialIds = Array.from(
        new Set(
          (input.initialMemberIds || []).filter(
            (id) => id !== ownerId && connected.has(id),
          ),
        ),
      );
      for (const uid of initialIds) {
        groupMembers.push({
          groupId: group.id,
          userId: uid,
          role: "member",
          joinedAt: now,
        });
      }

      this.writeDbAtomic(db);
      return this.hydrateGroup(db, group);
    });
  }

  async joinGroupByCode(
    userId: string,
    inviteCode: string,
  ): Promise<FriendGroup> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const cleanCode = inviteCode.trim().toUpperCase();
      if (cleanCode.length < 4) {
        throw new ValidationException("Informe um código de convite válido.");
      }
      const group = (db.groups || []).find((g) => g.inviteCode === cleanCode);
      if (!group) {
        throw new NotFoundException("Grupo não encontrado para este código.");
      }
      db.groupMembers = db.groupMembers || [];
      const exists = db.groupMembers.some(
        (m) => m.groupId === group.id && m.userId === userId,
      );
      if (!exists) {
        db.groupMembers.push({
          groupId: group.id,
          userId,
          role: group.ownerId === userId ? "owner" : "member",
          joinedAt: new Date().toISOString(),
        });
        this.writeDbAtomic(db);
      }
      return this.hydrateGroup(db, group);
    });
  }

  async addGroupMember(
    actorId: string,
    groupId: string,
    targetUserId: string,
  ): Promise<FriendGroup> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const group = (db.groups || []).find((g) => g.id === groupId);
      if (!group) throw new NotFoundException("Grupo não encontrado.");
      if (group.ownerId !== actorId) {
        throw new ForbiddenException(
          "Apenas o criador do grupo pode adicionar membros diretamente.",
        );
      }
      const connected = this.getConnectedUserIds(db, actorId);
      if (targetUserId !== actorId && !connected.has(targetUserId)) {
        throw new ValidationException(
          "Adicione esta pessoa como amiga/aluna ou envie o código do grupo.",
        );
      }
      db.groupMembers = db.groupMembers || [];
      if (
        !db.groupMembers.some(
          (m) => m.groupId === groupId && m.userId === targetUserId,
        )
      ) {
        db.groupMembers.push({
          groupId,
          userId: targetUserId,
          role: targetUserId === actorId ? "owner" : "member",
          joinedAt: new Date().toISOString(),
        });
        this.writeDbAtomic(db);
      }
      return this.hydrateGroup(db, group);
    });
  }

  async removeGroupMember(
    actorId: string,
    groupId: string,
    targetUserId: string,
  ): Promise<void> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const group = (db.groups || []).find((g) => g.id === groupId);
      if (!group) throw new NotFoundException("Grupo não encontrado.");
      if (actorId !== group.ownerId && actorId !== targetUserId) {
        throw new ForbiddenException(
          "Você não tem permissão para remover este membro.",
        );
      }
      if (targetUserId === group.ownerId) {
        throw new ValidationException(
          "O criador não pode sair do próprio grupo. Exclua o grupo se desejar encerrá-lo.",
        );
      }
      db.groupMembers = (db.groupMembers || []).filter(
        (m) => !(m.groupId === groupId && m.userId === targetUserId),
      );
      this.writeDbAtomic(db);
    });
  }

  async deleteGroup(ownerId: string, groupId: string): Promise<void> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const groups = db.groups || [];
      const idx = groups.findIndex(
        (g) => g.id === groupId && g.ownerId === ownerId,
      );
      if (idx === -1) throw new NotFoundException("Grupo não encontrado.");
      groups.splice(idx, 1);
      db.groupMembers = (db.groupMembers || []).filter(
        (m) => m.groupId !== groupId,
      );
      this.writeDbAtomic(db);
    });
  }

  async getMemberProfileDetail(
    viewerId: string,
    targetUserId: string,
    now: Date = new Date(),
  ): Promise<MemberProfileDetail> {
    const db = await this.withLock(() => this.readDb());
    const viewer = db.users.find((u) => u.id === viewerId);
    const target = db.users.find((u) => u.id === targetUserId);
    if (!viewer || !target) {
      throw new NotFoundException("Perfil não encontrado ou não conectado.");
    }

    const isSelf = viewerId === targetUserId;
    const conns = (db.connections || []).filter((c) => c.status === "accepted");
    const friendConn = conns.find(
      (c) =>
        c.relationType === "friend" &&
        ((c.requesterId === viewerId && c.targetId === targetUserId) ||
          (c.requesterId === targetUserId && c.targetId === viewerId)),
    );
    const studentConn = conns.find(
      (c) =>
        c.relationType === "coach_student" &&
        c.requesterId === viewerId &&
        c.targetId === targetUserId,
    );
    const coachConn = conns.find(
      (c) =>
        c.relationType === "coach_student" &&
        c.requesterId === targetUserId &&
        c.targetId === viewerId,
    );

    const viewerRole = viewer.role || DEFAULT_USER_ROLE;
    const isFriend = Boolean(friendConn);
    const isMyStudent =
      Boolean(studentConn) &&
      (viewerRole === "PERSONAL" || viewerRole === "ADMIN");
    const isMyCoach = Boolean(coachConn);

    const members = db.groupMembers || [];
    const viewerGroupIds = new Set(
      members.filter((m) => m.userId === viewerId).map((m) => m.groupId),
    );
    const sharedGroupIds = new Set(
      members
        .filter((m) => m.userId === targetUserId && viewerGroupIds.has(m.groupId))
        .map((m) => m.groupId),
    );
    const sharedGroupNames = isSelf
      ? []
      : (db.groups || [])
          .filter((g) => sharedGroupIds.has(g.id))
          .map((g) => g.name);

    const isConnected =
      isSelf ||
      isFriend ||
      isMyStudent ||
      isMyCoach ||
      sharedGroupNames.length > 0;

    const hasDirectShare =
      !isSelf &&
      db.plans.some(
        (p) =>
          p.ownerId === targetUserId &&
          p.visibility === "selected" &&
          p.sharedWithUserIds.includes(viewerId),
      );

    if (!isConnected && !hasDirectShare) {
      throw new NotFoundException("Perfil não encontrado ou não conectado.");
    }

    const accessLevel: "full" | "friend" =
      isSelf || isMyStudent ? "full" : "friend";
    const usersMap = new Map(db.users.map((u) => [u.id, u]));
    const [profile] = this.buildSummaries(db, [target], now);

    const plans = db.plans
      .filter((p) => {
        if (p.ownerId !== targetUserId) return false;
        if (accessLevel === "full") return true;
        return (
          (isConnected && p.visibility === "friends") ||
          (p.visibility === "selected" &&
            p.sharedWithUserIds.includes(viewerId))
        );
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((p) => hydratePlan(p, usersMap, viewerId));

    const targetLogs =
      accessLevel === "full" || isConnected
        ? db.logs
            .filter(
              (l) =>
                l.userId === targetUserId &&
                (accessLevel === "full" || l.sharedToFeed),
            )
            .sort(
              (a, b) =>
                b.performedDate.localeCompare(a.performedDate) ||
                b.createdAt.localeCompare(a.createdAt),
            )
            .map((l) => hydrateLog(l, usersMap, viewerId))
        : [];

    return {
      profile,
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
      recentLogs: targetLogs.slice(0, 20),
      ...(accessLevel === "full" ? { allLogs: targetLogs } : {}),
    };
  }

  async listPlansForUser(userId: string): Promise<{
    myPlans: WorkoutPlan[];
    sharedWithMe: WorkoutPlan[];
  }> {
    const db = await this.withLock(() => this.readDb());
    const usersMap = new Map(db.users.map((u) => [u.id, u]));

    const myPlans = db.plans
      .filter((p) => p.ownerId === userId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((p) => hydratePlan(p, usersMap, userId));

    const connectedIds = this.getConnectedUserIds(db, userId);
    const sharedWithMe = db.plans
      .filter(
        (p) =>
          p.ownerId !== userId &&
          ((p.visibility === "friends" && connectedIds.has(p.ownerId)) ||
            (p.visibility === "selected" &&
              p.sharedWithUserIds.includes(userId))),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((p) => hydratePlan(p, usersMap, userId));

    return { myPlans, sharedWithMe };
  }

  async createPlan(
    userId: string,
    input: CreatePlanRequestDto,
  ): Promise<WorkoutPlan> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const now = new Date().toISOString();
      const validIds = new Set(db.users.map((u) => u.id));
      const cleanSharedIds =
        input.visibility === "selected"
          ? Array.from(
              new Set(
                (input.sharedWithUserIds ?? []).filter(
                  (id) => id !== userId && validIds.has(id),
                ),
              ),
            )
          : [];

      const visibility: PlanVisibility =
        input.visibility === "selected" && cleanSharedIds.length === 0
          ? "private"
          : input.visibility;

      const plan: StoredPlan = {
        id: crypto.randomUUID(),
        ownerId: userId,
        title: input.title.trim(),
        description: input.description.trim(),
        goal: input.goal,
        visibility,
        sharedWithUserIds: cleanSharedIds,
        source: input.source,
        days: input.days,
        createdAt: now,
        updatedAt: now,
      };
      db.plans.unshift(plan);
      this.writeDbAtomic(db);
      const usersMap = new Map(db.users.map((u) => [u.id, u]));
      return hydratePlan(plan, usersMap, userId);
    });
  }

  async updatePlan(
    userId: string,
    planId: string,
    patch: UpdatePlanRequestDto,
  ): Promise<WorkoutPlan> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const plan = db.plans.find((p) => p.id === planId);
      // Resposta 404 uniforme para inexistente ou sem permissão (evita oracle)
      if (!plan || plan.ownerId !== userId) {
        throw new NotFoundException("Planilha não encontrada.");
      }

      if (patch.title !== undefined) plan.title = patch.title.trim();
      if (patch.description !== undefined) {
        plan.description = patch.description.trim();
      }
      if (patch.goal !== undefined) plan.goal = patch.goal;
      if (patch.days !== undefined) plan.days = patch.days;

      const validIds = new Set(db.users.map((u) => u.id));
      if (patch.visibility !== undefined) {
        plan.visibility = patch.visibility;
        if (patch.visibility !== "selected") {
          plan.sharedWithUserIds = [];
        }
      }
      if (patch.sharedWithUserIds !== undefined && plan.visibility === "selected") {
        plan.sharedWithUserIds = Array.from(
          new Set(
            patch.sharedWithUserIds.filter(
              (id) => id !== userId && validIds.has(id),
            ),
          ),
        );
      }
      if (plan.visibility === "selected" && plan.sharedWithUserIds.length === 0) {
        plan.visibility = "private";
      }

      plan.updatedAt = new Date().toISOString();
      this.writeDbAtomic(db);
      const usersMap = new Map(db.users.map((u) => [u.id, u]));
      return hydratePlan(plan, usersMap, userId);
    });
  }

  async deletePlan(userId: string, planId: string): Promise<void> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const idx = db.plans.findIndex((p) => p.id === planId);
      if (idx === -1 || db.plans[idx].ownerId !== userId) {
        throw new NotFoundException("Planilha não encontrada.");
      }
      db.plans.splice(idx, 1);

      // Mantém consistência com ON DELETE SET NULL do PostgreSQL/Supabase
      for (const log of db.logs) {
        if (log.planId === planId) log.planId = null;
      }
      for (const other of db.plans) {
        if (other.clonedFromPlanId === planId) other.clonedFromPlanId = null;
      }
      this.writeDbAtomic(db);
    });
  }

  async clonePlan(userId: string, planId: string): Promise<WorkoutPlan> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const sourcePlan = db.plans.find((p) => p.id === planId);
      const connectedIds = this.getConnectedUserIds(db, userId);
      const canAccess =
        sourcePlan &&
        (sourcePlan.ownerId === userId ||
          (sourcePlan.visibility === "friends" &&
            connectedIds.has(sourcePlan.ownerId)) ||
          (sourcePlan.visibility === "selected" &&
            sourcePlan.sharedWithUserIds.includes(userId)));

      if (!sourcePlan || !canAccess) {
        throw new NotFoundException("Planilha não encontrada.");
      }

      const usersMap = new Map(db.users.map((u) => [u.id, u]));
      const originalAuthor =
        usersMap.get(sourcePlan.ownerId)?.displayName ?? "Amigo";
      const now = new Date().toISOString();

      const cloned: StoredPlan = {
        id: crypto.randomUUID(),
        ownerId: userId,
        title: `${sourcePlan.title} (Cópia)`.slice(0, 120),
        description: sourcePlan.description,
        goal: sourcePlan.goal,
        visibility: "private",
        sharedWithUserIds: [],
        source: "cloned",
        clonedFromPlanId: sourcePlan.id,
        clonedFromAuthor: originalAuthor,
        days: sourcePlan.days.map((day) => ({
          ...day,
          id: crypto.randomUUID(),
          exercises: day.exercises.map((ex) => ({
            ...ex,
            id: crypto.randomUUID(),
          })),
        })),
        createdAt: now,
        updatedAt: now,
      };

      db.plans.unshift(cloned);
      this.writeDbAtomic(db);
      return hydratePlan(cloned, usersMap, userId);
    });
  }

  // Prescrição direta (PERSONAL/ADMIN) atribuindo uma planilha para o perfil de um atleta
  async assignPlanToUser(
    actorId: string,
    planId: string,
    targetUserId: string,
  ): Promise<WorkoutPlan> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const sourcePlan = db.plans.find((p) => p.id === planId);
      if (!sourcePlan || sourcePlan.ownerId !== actorId) {
        throw new NotFoundException("Planilha não encontrada.");
      }
      const targetUser = db.users.find((u) => u.id === targetUserId);
      if (!targetUser) {
        throw new NotFoundException("Perfil de destino não encontrado.");
      }

      const usersMap = new Map(db.users.map((u) => [u.id, u]));
      const authorName = usersMap.get(actorId)?.displayName ?? "Personal";
      const now = new Date().toISOString();

      const assigned: StoredPlan = {
        id: crypto.randomUUID(),
        ownerId: targetUserId,
        title: sourcePlan.title,
        description: sourcePlan.description,
        goal: sourcePlan.goal,
        visibility: "private",
        sharedWithUserIds: [],
        source: "cloned",
        clonedFromPlanId: sourcePlan.id,
        clonedFromAuthor: authorName,
        days: sourcePlan.days.map((day) => ({
          ...day,
          id: crypto.randomUUID(),
          exercises: day.exercises.map((ex) => ({
            ...ex,
            id: crypto.randomUUID(),
          })),
        })),
        createdAt: now,
        updatedAt: now,
      };

      db.plans.unshift(assigned);
      this.writeDbAtomic(db);
      return hydratePlan(assigned, usersMap, targetUserId);
    });
  }

  async listUserLogs(userId: string): Promise<WorkoutLog[]> {
    const db = await this.withLock(() => this.readDb());
    const usersMap = new Map(db.users.map((u) => [u.id, u]));
    return db.logs
      .filter((l) => l.userId === userId)
      .sort(
        (a, b) =>
          b.performedDate.localeCompare(a.performedDate) ||
          b.createdAt.localeCompare(a.createdAt),
      )
      .map((l) => hydrateLog(l, usersMap, userId));
  }

  async listFriendsFeed(limit = 30, viewerId?: string): Promise<WorkoutLog[]> {
    const db = await this.withLock(() => this.readDb());
    const usersMap = new Map(db.users.map((u) => [u.id, u]));
    const connectedIds = viewerId
      ? this.getConnectedUserIds(db, viewerId)
      : null;
    return db.logs
      .filter(
        (l) =>
          l.sharedToFeed &&
          (!viewerId ||
            l.userId === viewerId ||
            Boolean(connectedIds?.has(l.userId))),
      )
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit)
      .map((l) => hydrateLog(l, usersMap, viewerId));
  }

  async getWorkoutLogPhotoAccess(
    viewerId: string,
    logId: string,
  ): Promise<{ photoPath: string } | null> {
    const db = await this.withLock(() => this.readDb());
    const log = db.logs.find((l) => l.id === logId);
    if (!log || !log.photoPath) return null;
    if (log.userId === viewerId) return { photoPath: log.photoPath };
    if (!log.sharedToFeed || !log.photoSharedToFeed) return null;
    const connected = this.getConnectedUserIds(db, viewerId);
    if (!connected.has(log.userId)) return null;
    return { photoPath: log.photoPath };
  }

  async createWorkoutLog(
    userId: string,
    input: CreateWorkoutLogRequestDto,
  ): Promise<WorkoutLog> {
    return this.withLock(async () => {
      const db = await this.readDb();

      // Se a planilha compartilhada foi excluída durante o treino ou não é acessível, salva com planId = null sem perder o treino
      let safePlanId: string | null = null;
      if (input.planId) {
        const plan = db.plans.find((p) => p.id === input.planId);
        const accessible =
          plan &&
          (plan.ownerId === userId ||
            plan.visibility === "friends" ||
            (plan.visibility === "selected" &&
              plan.sharedWithUserIds.includes(userId)));
        if (accessible) {
          safePlanId = plan.id;
        }
      }

      const safePhotoPath = input.photoPath ? input.photoPath.trim() : null;
      if (safePhotoPath && !isValidOwnedPhotoPath(userId, safePhotoPath)) {
        throw new ValidationException("Caminho da foto inválido.");
      }

      const newLog: StoredLog = {
        id: crypto.randomUUID(),
        userId,
        planId: safePlanId,
        planTitle: input.planTitle.trim(),
        dayName: input.dayName.trim(),
        performedDate: input.performedDate,
        durationMinutes: Math.max(1, Math.round(input.durationMinutes)),
        totalVolumeKg: Math.max(0, Math.round(input.totalVolumeKg)),
        completedSets: input.completedSets,
        totalSets: input.totalSets,
        notes: input.notes.trim(),
        mood: input.mood,
        sharedToFeed: input.sharedToFeed,
        photoPath: safePhotoPath,
        photoSharedToFeed: Boolean(
          safePhotoPath && input.photoSharedToFeed,
        ),
        completedExercises: input.completedExercises,
        kudos: [],
        createdAt: new Date().toISOString(),
      };

      db.logs.unshift(newLog);
      this.writeDbAtomic(db);
      const usersMap = new Map(db.users.map((u) => [u.id, u]));
      return hydrateLog(newLog, usersMap, userId);
    });
  }

  async deleteWorkoutLog(
    userId: string,
    logId: string,
    actorRole: UserRole = "MEMBER",
  ): Promise<void> {
    let photoToDelete: string | null = null;
    await this.withLock(async () => {
      const db = await this.readDb();
      const idx = db.logs.findIndex((l) => l.id === logId);
      if (idx === -1) {
        throw new NotFoundException("Registro de treino não encontrado.");
      }
      const log = db.logs[idx];
      const isOwner = log.userId === userId;
      // ADMIN pode moderar registros públicos do feed, mas nunca registros privados de terceiros
      const canModerate = actorRole === "ADMIN" && log.sharedToFeed;
      if (!isOwner && !canModerate) {
        throw new NotFoundException("Registro de treino não encontrado.");
      }
      photoToDelete = log.photoPath || null;
      db.logs.splice(idx, 1);
      this.writeDbAtomic(db);
    });
    if (photoToDelete) {
      await deleteWorkoutPhoto(photoToDelete).catch(() => {});
    }
  }

  // Bloqueia IDOR: só permite kudo em treinos públicos (sharedToFeed) ou do próprio usuário
  async toggleKudo(
    userId: string,
    logId: string,
    emoji: "🔥" | "💪",
  ): Promise<WorkoutLog> {
    return this.withLock(async () => {
      const db = await this.readDb();
      const log = db.logs.find((l) => l.id === logId);
      if (!log || (!log.sharedToFeed && log.userId !== userId)) {
        throw new NotFoundException("Treino não encontrado.");
      }

      const existingIdx = log.kudos.findIndex(
        (k) => k.userId === userId && k.emoji === emoji,
      );
      if (existingIdx >= 0) {
        log.kudos.splice(existingIdx, 1);
      } else {
        log.kudos.push({ userId, emoji });
      }
      this.writeDbAtomic(db);
      const usersMap = new Map(db.users.map((u) => [u.id, u]));
      return hydrateLog(log, usersMap);
    });
  }
}
