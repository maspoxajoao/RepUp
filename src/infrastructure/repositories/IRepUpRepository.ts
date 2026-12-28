import type {
  CompletedExerciseLog,
  ConnectionsOverview,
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
  WorkoutLog,
  WorkoutMood,
  WorkoutPlan,
} from "@/domain/types";

export interface RegisterRequestDto {
  email: string;
  password: string;
  displayName: string;
  username: string;
  heightCm?: number | null;
  weightKg?: number | null;
  goal?: FitnessGoal;
  timezone?: string;
}

export interface OAuthProfileRequestDto {
  id: string;
  email: string;
  displayName: string;
  timezone?: string;
}

export interface UpdateProfileRequestDto {
  displayName?: string;
  heightCm?: number | null;
  weightKg?: number | null;
  goal?: FitnessGoal;
  timezone?: string;
}

export interface CreatePlanRequestDto {
  title: string;
  description: string;
  goal: FitnessGoal;
  visibility: PlanVisibility;
  sharedWithUserIds?: string[];
  source: PlanSource;
  days: WorkoutDay[];
}

export interface UpdatePlanRequestDto {
  title?: string;
  description?: string;
  goal?: FitnessGoal;
  visibility?: PlanVisibility;
  sharedWithUserIds?: string[];
  days?: WorkoutDay[];
}

export interface CreateWorkoutLogRequestDto {
  planId?: string | null;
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
  completedExercises: CompletedExerciseLog[];
}

export interface IRepUpRepository {
  readonly mode: "supabase" | "local";
  register(input: RegisterRequestDto): Promise<UserProfile>;
  login(emailOrUsername: string, password: string): Promise<UserProfile>;
  findOrCreateOAuthProfile(input: OAuthProfileRequestDto): Promise<UserProfile>;
  getProfileById(userId: string): Promise<UserProfile | null>;
  updateProfile(
    userId: string,
    patch: UpdateProfileRequestDto,
  ): Promise<UserProfile>;
  updateUserRole(
    actorId: string,
    targetUserId: string,
    nextRole: UserRole,
  ): Promise<UserProfile>;
  listFriendsWithStreaks(
    now?: Date,
    viewerId?: string,
  ): Promise<FriendSummary[]>;

  listConnections(userId: string): Promise<ConnectionsOverview>;
  requestConnection(
    requesterId: string,
    targetUsername: string,
    relationType: ConnectionType,
  ): Promise<UserConnection>;
  respondConnection(
    userId: string,
    connectionId: string,
    action: "accept" | "decline",
  ): Promise<UserConnection | null>;
  removeConnection(userId: string, connectionId: string): Promise<void>;

  listGroupsForUser(userId: string, now?: Date): Promise<FriendGroup[]>;
  createGroup(
    ownerId: string,
    input: {
      name: string;
      description?: string;
      initialMemberIds?: string[];
    },
  ): Promise<FriendGroup>;
  joinGroupByCode(userId: string, inviteCode: string): Promise<FriendGroup>;
  addGroupMember(
    actorId: string,
    groupId: string,
    targetUserId: string,
  ): Promise<FriendGroup>;
  removeGroupMember(
    actorId: string,
    groupId: string,
    targetUserId: string,
  ): Promise<void>;
  deleteGroup(ownerId: string, groupId: string): Promise<void>;

  getMemberProfileDetail(
    viewerId: string,
    targetUserId: string,
    now?: Date,
  ): Promise<MemberProfileDetail>;

  listPlansForUser(userId: string): Promise<{
    myPlans: WorkoutPlan[];
    sharedWithMe: WorkoutPlan[];
  }>;
  createPlan(userId: string, input: CreatePlanRequestDto): Promise<WorkoutPlan>;
  updatePlan(
    userId: string,
    planId: string,
    patch: UpdatePlanRequestDto,
  ): Promise<WorkoutPlan>;
  deletePlan(userId: string, planId: string): Promise<void>;
  clonePlan(userId: string, planId: string): Promise<WorkoutPlan>;
  assignPlanToUser(
    actorId: string,
    planId: string,
    targetUserId: string,
  ): Promise<WorkoutPlan>;

  listUserLogs(userId: string): Promise<WorkoutLog[]>;
  listFriendsFeed(limit?: number, viewerId?: string): Promise<WorkoutLog[]>;
  getWorkoutLogPhotoAccess(
    viewerId: string,
    logId: string,
  ): Promise<{ photoPath: string } | null>;
  createWorkoutLog(
    userId: string,
    input: CreateWorkoutLogRequestDto,
  ): Promise<WorkoutLog>;
  deleteWorkoutLog(
    userId: string,
    logId: string,
    actorRole?: UserRole,
  ): Promise<void>;
  toggleKudo(
    userId: string,
    logId: string,
    emoji: "🔥" | "💪",
  ): Promise<WorkoutLog>;
}
