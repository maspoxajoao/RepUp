export type UserRole = "ADMIN" | "PERSONAL" | "MEMBER";

export type FitnessGoal =
  | "hypertrophy"
  | "fat_loss"
  | "conditioning"
  | "strength"
  | "beginner_health";

export type ExperienceLevel = "beginner" | "intermediate" | "advanced";
export type EquipmentType = "full_gym" | "dumbbells_home" | "bodyweight";
export type PlanVisibility = "private" | "friends" | "selected";
export type PlanSource = "manual" | "gemini" | "smart_engine" | "cloned";
export type WorkoutMood = "fire" | "strong" | "tired" | "proud";
export type ExerciseTrackingType = "reps" | "seconds" | "minutes";

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  displayName: string;
  avatarColor: string;
  heightCm: number | null;
  weightKg: number | null;
  goal: FitnessGoal;
  role: UserRole;
  timezone: string;
  createdAt: string;
}

export interface ExerciseItem {
  id: string;
  catalogId?: string;
  name: string;
  muscleGroup: string;
  sets: number;
  reps: string;
  restSeconds: number;
  suggestedWeightKg?: number;
  notes?: string;
  supersetGroup?: string;
}

export interface WorkoutDay {
  id: string;
  name: string;
  focus: string;
  estimatedMinutes: number;
  exercises: ExerciseItem[];
}

export interface WorkoutPlan {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerUsername: string;
  ownerAvatarColor: string;
  title: string;
  description: string;
  goal: FitnessGoal;
  visibility: PlanVisibility;
  // Preenchido apenas para o dono da planilha (evita vazar destinatários entre terceiros)
  sharedWithUserIds: string[];
  source: PlanSource;
  clonedFromPlanId?: string | null;
  clonedFromAuthor?: string | null;
  days: WorkoutDay[];
  createdAt: string;
  updatedAt: string;
}

export interface CompletedSetLog {
  setNumber: number;
  reps: number;
  weightKg: number;
  completed: boolean;
}

export interface CompletedExerciseLog {
  exerciseId: string;
  catalogId?: string;
  name: string;
  muscleGroup: string;
  trackingType?: ExerciseTrackingType;
  sets: CompletedSetLog[];
}

export interface WorkoutKudo {
  userId: string;
  displayName: string;
  emoji: "🔥" | "💪";
}

export interface WorkoutLog {
  id: string;
  userId: string;
  userName: string;
  userUsername: string;
  userAvatarColor: string;
  planId: string | null;
  planTitle: string;
  dayName: string;
  performedDate: string; // YYYY-MM-DD no fuso local do usuário
  durationMinutes: number;
  totalVolumeKg: number;
  completedSets: number;
  totalSets: number;
  notes: string;
  mood: WorkoutMood;
  sharedToFeed: boolean;
  photoPath?: string | null;
  photoUrl?: string | null;
  photoSharedToFeed?: boolean;
  completedExercises: CompletedExerciseLog[];
  kudos: WorkoutKudo[];
  createdAt: string;
}

export interface WeekDayStatus {
  date: string;
  label: string;
  shortLabel: string;
  trained: boolean;
  isToday: boolean;
  isFuture: boolean;
}

export interface StreakStats {
  currentStreak: number;
  bestStreak: number;
  trainedToday: boolean;
  streakAtRisk: boolean;
  totalWorkouts: number;
  workoutsThisWeek: number;
  trainedDaysThisWeek: number;
  workoutsThisMonth: number;
  totalVolumeKg: number;
  weekDays: WeekDayStatus[];
  trainedDates: string[];
}

// Sem biometria privada (heightCm/weightKg nunca expostos para outros perfis)
export interface FriendSummary {
  id: string;
  username: string;
  displayName: string;
  avatarColor: string;
  goal: FitnessGoal;
  role: UserRole;
  currentStreak: number;
  bestStreak: number;
  trainedToday: boolean;
  totalWorkouts: number;
  lastWorkoutDate: string | null;
}

export type ConnectionType = "friend" | "coach_student";
export type ConnectionStatus = "pending" | "accepted";

export interface UserConnection {
  id: string;
  requesterId: string;
  targetId: string;
  relationType: ConnectionType;
  status: ConnectionStatus;
  createdAt: string;
  direction: "incoming" | "outgoing";
  otherUser: {
    id: string;
    username: string;
    displayName: string;
    avatarColor: string;
    goal: FitnessGoal;
    role: UserRole;
  };
}

export interface ConnectionsOverview {
  accepted: UserConnection[];
  incoming: UserConnection[];
  outgoing: UserConnection[];
}

export interface FriendGroup {
  id: string;
  ownerId: string;
  ownerName: string;
  name: string;
  description: string;
  inviteCode: string;
  memberIds: string[];
  members: FriendSummary[];
  createdAt: string;
}

export interface MemberProfileDetail {
  profile: FriendSummary;
  relationship: {
    isSelf: boolean;
    isFriend: boolean;
    isMyStudent: boolean;
    isMyCoach: boolean;
    sharedGroupNames: string[];
    friendConnectionId?: string | null;
    studentConnectionId?: string | null;
  };
  accessLevel: "full" | "friend";
  plans: WorkoutPlan[];
  recentLogs: WorkoutLog[];
  allLogs?: WorkoutLog[];
}

export interface ImcResult {
  bmi: number;
  formatted: string;
  category: string;
  guidance: string;
  isExtremeLow: boolean;
  isExtremeHigh: boolean;
}

export interface GeneratePlanInput {
  goal: FitnessGoal;
  heightCm: number;
  weightKg: number;
  daysPerWeek: number;
  level: ExperienceLevel;
  equipment: EquipmentType;
  focusNotes?: string;
  variation?: number;
}

export interface GeneratedPlanResult {
  title: string;
  description: string;
  goal: FitnessGoal;
  bmi: number;
  bmiCategory: string;
  rationale: string;
  tips: string[];
  safetyWarning?: string;
  source: "gemini" | "smart_engine";
  modelUsed?: string;
  fallbackNotice?: string;
  notesIgnoredInFallback?: boolean;
  days: WorkoutDay[];
}

export interface SystemCapabilities {
  storageMode: "supabase" | "local";
  aiMode: "gemini" | "fallback";
  geminiModel: string;
}
