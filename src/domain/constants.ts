import type {
  EquipmentType,
  ExperienceLevel,
  FitnessGoal,
  UserRole,
  WorkoutMood,
} from "@/domain/types";

// Constantes de negócio e limites de validação
export const PESO_MINIMO_KG = 30.0;
export const PESO_MAXIMO_KG = 300.0;
export const ALTURA_MINIMA_CM = 100;
export const ALTURA_MAXIMA_CM = 250;
export const ALTURA_MAXIMA_METROS = 2.5;

export const DEFAULT_TIMEZONE = "America/Sao_Paulo";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 dias
export const GEMINI_TIMEOUT_MS = 18_000;
export const GEMINI_DEFAULT_MODEL = "gemini-2.5-flash";
export const GEMINI_BACKUP_MODEL = "gemini-2.5-flash-lite";

export const MAX_DAYS_PER_PLAN = 14;
export const MAX_EXERCISES_PER_DAY = 30;
export const MAX_SETS_PER_EXERCISE = 12;
export const MAX_SHARED_TARGETS = 100;
export const MAX_VOLUME_KG = 1_000_000;
export const MAX_PASSWORD_LENGTH = 128;
export const MIN_PASSWORD_LENGTH = 6;

// Tons sóbrios de alto contraste calibrados para superfícies #0E1012 / #181B1F
export const AVATAR_PALETTE = [
  "#D4FF00",
  "#22C55E",
  "#E2E8F0",
  "#F59E0B",
  "#94A3B8",
  "#4ADE80",
  "#CBD5E1",
] as const;

export const GOAL_META: Record<
  FitnessGoal,
  { label: string; shortLabel: string; description: string; tone: string }
> = {
  hypertrophy: {
    label: "Hipertrofia",
    shortLabel: "Hipertrofia",
    description: "Volume moderado a alto com progressão contínua de carga.",
    tone: "flame",
  },
  fat_loss: {
    label: "Definição e Déficit Calórico",
    shortLabel: "Definição",
    description: "Descansos curtos, densidade alta e preservação de massa magra.",
    tone: "emerald",
  },
  conditioning: {
    label: "Condicionamento",
    shortLabel: "Condicionamento",
    description: "Capacidade cardiovascular, ritmo sustentado e resistência muscular.",
    tone: "teal",
  },
  strength: {
    label: "Força",
    shortLabel: "Força",
    description: "Compostos pesados, baixas repetições e intervalos longos.",
    tone: "brand",
  },
  beginner_health: {
    label: "Base e Adaptação",
    shortLabel: "Base",
    description: "Consistência semanal, controle técnico e progressão gradual.",
    tone: "amber",
  },
};

export const LEVEL_LABELS: Record<ExperienceLevel, string> = {
  beginner: "Iniciante",
  intermediate: "Intermediário",
  advanced: "Avançado",
};

export const EQUIPMENT_LABELS: Record<EquipmentType, string> = {
  full_gym: "Academia completa",
  dumbbells_home: "Halteres / Em casa",
  bodyweight: "Peso do corpo",
};

// Sem emojis decorativos — mantém contrato de chaves e tipagem intactos
export const DEFAULT_USER_ROLE: UserRole = "MEMBER";

export const ROLE_META: Record<
  UserRole,
  { label: string; shortLabel: string; description: string }
> = {
  ADMIN: {
    label: "Administrador",
    shortLabel: "ADMIN",
    description: "Gerencia papéis de acesso, modera o feed e atribui planilhas.",
  },
  PERSONAL: {
    label: "Personal",
    shortLabel: "PERSONAL",
    description: "Monta e atribui planilhas diretamente para outros perfis.",
  },
  MEMBER: {
    label: "Atleta",
    shortLabel: "ATLETA",
    description: "Cria, compartilha e acompanha os próprios treinos e frequência.",
  },
};

export const MOOD_META: Record<WorkoutMood, { emoji: string; label: string }> = {
  fire: { emoji: "", label: "Excelente" },
  strong: { emoji: "", label: "Forte" },
  proud: { emoji: "", label: "Meta batida" },
  tired: { emoji: "", label: "Pesado" },
};
