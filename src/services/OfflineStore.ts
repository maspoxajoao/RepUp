import type {
  CompletedExerciseLog,
  ConnectionsOverview,
  FriendGroup,
  FriendSummary,
  SystemCapabilities,
  UserProfile,
  WorkoutLog,
  WorkoutMood,
  WorkoutPlan,
} from "@/domain/types";
import { dataUrlToBlob } from "@/services/ImageCompressor";
import { getLocalDateString } from "@/services/StreakService";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface OfflineSessionRecord {
  user: UserProfile;
  capabilities: SystemCapabilities;
  savedAt: string;
}

export interface OfflineSnapshot {
  myPlans: WorkoutPlan[];
  sharedWithMe: WorkoutPlan[];
  myLogs: WorkoutLog[];
  friendsFeed: WorkoutLog[];
  friends: FriendSummary[];
  allUsers: FriendSummary[];
  connections: ConnectionsOverview;
  groups: FriendGroup[];
  savedAt: string;
}

export interface OfflineWorkoutPayload {
  planId: string | null;
  planTitle: string;
  dayName: string;
  performedDate: string;
  today: string;
  durationMinutes: number;
  totalVolumeKg: number;
  completedSets: number;
  totalSets: number;
  notes: string;
  mood: WorkoutMood;
  sharedToFeed: boolean;
  photoPath?: string | null;
  photoSharedToFeed?: boolean;
  offlinePhotoDataUrl?: string | null;
  completedExercises: CompletedExerciseLog[];
}

export interface PendingWorkoutSync {
  localId: string;
  userId: string;
  createdAt: string;
  payload: OfflineWorkoutPayload;
  optimisticLog: WorkoutLog;
  lastError?: string;
}

export interface FlushPendingResult {
  syncedCount: number;
  remaining: PendingWorkoutSync[];
  authExpired: boolean;
  networkFailed: boolean;
}

const SESSION_KEY = "repup:offline:session";

function snapshotKey(userId: string): string {
  return `repup:offline:snapshot:${userId}`;
}

function queueKey(userId: string): string {
  return `repup:offline:queue:${userId}`;
}

function resolveStorage(custom?: StorageLike): StorageLike | null {
  if (custom) return custom;
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function safeReadJson<T>(key: string, storage?: StorageLike): T | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(key: string, value: unknown, storage?: StorageLike): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(key, JSON.stringify(value));
  } catch {
    // Ignora falha de quota ou modo privado
  }
}

function safeRemove(key: string, storage?: StorageLike): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.removeItem(key);
  } catch {
    // Ignora
  }
}

function generateLocalId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `offline-${crypto.randomUUID()}`;
  }
  return `offline-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function isOfflineLogId(logId: string): boolean {
  return logId.startsWith("offline-");
}

// ============================================================
// Sessão offline (permite abrir o app em modo avião)
// ============================================================
export function saveOfflineSession(
  user: UserProfile,
  capabilities: SystemCapabilities,
  storage?: StorageLike,
): void {
  const record: OfflineSessionRecord = {
    user,
    capabilities,
    savedAt: new Date().toISOString(),
  };
  safeWriteJson(SESSION_KEY, record, storage);
}

export function loadOfflineSession(
  storage?: StorageLike,
): OfflineSessionRecord | null {
  const data = safeReadJson<OfflineSessionRecord>(SESSION_KEY, storage);
  if (!data?.user?.id || !data.capabilities) return null;
  return data;
}

export function clearOfflineSession(storage?: StorageLike): void {
  safeRemove(SESSION_KEY, storage);
}

// ============================================================
// Snapshot offline isolado por usuário
// ============================================================
export function saveOfflineSnapshot(
  userId: string,
  snapshot: Omit<OfflineSnapshot, "savedAt">,
  storage?: StorageLike,
): void {
  if (!userId) return;
  const full: OfflineSnapshot = {
    ...snapshot,
    savedAt: new Date().toISOString(),
  };
  safeWriteJson(snapshotKey(userId), full, storage);
}

export function loadOfflineSnapshot(
  userId: string,
  storage?: StorageLike,
): OfflineSnapshot | null {
  if (!userId) return null;
  const data = safeReadJson<OfflineSnapshot>(snapshotKey(userId), storage);
  if (!data || !Array.isArray(data.myPlans) || !Array.isArray(data.myLogs)) {
    return null;
  }
  return data;
}

export function clearOfflineSnapshot(
  userId: string,
  storage?: StorageLike,
): void {
  if (!userId) return;
  safeRemove(snapshotKey(userId), storage);
}

// ============================================================
// Fila de treinos pendentes de sincronização (FIFO por usuário)
// ============================================================
export function loadPendingWorkouts(
  userId: string,
  storage?: StorageLike,
): PendingWorkoutSync[] {
  if (!userId) return [];
  const list = safeReadJson<PendingWorkoutSync[]>(queueKey(userId), storage);
  if (!Array.isArray(list)) return [];
  return list.filter((item) => item && item.localId && item.payload);
}

function savePendingWorkouts(
  userId: string,
  list: PendingWorkoutSync[],
  storage?: StorageLike,
): void {
  if (!userId) return;
  if (list.length === 0) {
    safeRemove(queueKey(userId), storage);
    return;
  }
  safeWriteJson(queueKey(userId), list, storage);
}

export function enqueuePendingWorkout(
  user: UserProfile,
  payload: OfflineWorkoutPayload,
  storage?: StorageLike,
): PendingWorkoutSync {
  const localId = generateLocalId();
  const createdAt = new Date().toISOString();

  const optimisticLog: WorkoutLog = {
    id: localId,
    userId: user.id,
    userName: user.displayName,
    userUsername: user.username,
    userAvatarColor: user.avatarColor,
    planId: payload.planId,
    planTitle: payload.planTitle,
    dayName: payload.dayName,
    performedDate: payload.performedDate,
    durationMinutes: payload.durationMinutes,
    totalVolumeKg: payload.totalVolumeKg,
    completedSets: payload.completedSets,
    totalSets: payload.totalSets,
    notes: payload.notes,
    mood: payload.mood,
    sharedToFeed: payload.sharedToFeed,
    photoUrl: payload.offlinePhotoDataUrl || null,
    photoSharedToFeed: Boolean(payload.photoSharedToFeed),
    completedExercises: payload.completedExercises,
    kudos: [],
    createdAt,
  };

  const entry: PendingWorkoutSync = {
    localId,
    userId: user.id,
    createdAt,
    payload,
    optimisticLog,
  };

  const current = loadPendingWorkouts(user.id, storage);
  current.push(entry);
  savePendingWorkouts(user.id, current, storage);
  return entry;
}

export function removePendingWorkout(
  userId: string,
  localId: string,
  storage?: StorageLike,
): PendingWorkoutSync[] {
  const next = loadPendingWorkouts(userId, storage).filter(
    (item) => item.localId !== localId,
  );
  savePendingWorkouts(userId, next, storage);
  return next;
}

export function updatePendingWorkoutError(
  userId: string,
  localId: string,
  message: string,
  storage?: StorageLike,
): PendingWorkoutSync[] {
  const next = loadPendingWorkouts(userId, storage).map((item) =>
    item.localId === localId ? { ...item, lastError: message } : item,
  );
  savePendingWorkouts(userId, next, storage);
  return next;
}

export function mergeLogsWithPending(
  serverLogs: WorkoutLog[],
  pending: PendingWorkoutSync[],
): WorkoutLog[] {
  const byId = new Map<string, WorkoutLog>();
  for (const log of serverLogs) {
    byId.set(log.id, log);
  }
  for (const item of pending) {
    byId.set(item.optimisticLog.id, item.optimisticLog);
  }
  return Array.from(byId.values()).sort(
    (a, b) =>
      b.performedDate.localeCompare(a.performedDate) ||
      (b.createdAt || "").localeCompare(a.createdAt || ""),
  );
}

export async function flushPendingWorkouts(
  userId: string,
  options?: {
    fetchFn?: typeof fetch;
    today?: string;
    storage?: StorageLike;
  },
): Promise<FlushPendingResult> {
  const store = options?.storage;
  const doFetch = options?.fetchFn ?? (typeof fetch !== "undefined" ? fetch : undefined);
  let queue = loadPendingWorkouts(userId, store);

  if (!doFetch || queue.length === 0) {
    return {
      syncedCount: 0,
      remaining: queue,
      authExpired: false,
      networkFailed: false,
    };
  }

  let syncedCount = 0;
  let authExpired = false;
  let networkFailed = false;
  const today = options?.today || getLocalDateString();

  // Envia em ordem FIFO (mais antigo primeiro)
  const snapshot = [...queue];
  for (const item of snapshot) {
    // Itens que já retornaram 4xx aguardam ação manual (evita loop infinito)
    if (item.lastError) continue;

    try {
      let resolvedPhotoPath = item.payload.photoPath || null;

      // Se a foto foi capturada offline, faz upload antes de gravar o treino
      if (!resolvedPhotoPath && item.payload.offlinePhotoDataUrl) {
        const blob = dataUrlToBlob(item.payload.offlinePhotoDataUrl);
        const formData = new FormData();
        const ext = blob.type.includes("jpeg") ? "jpg" : "webp";
        formData.append("file", blob, `evolucao.${ext}`);

        const uploadRes = await doFetch("/api/workouts/photos", {
          method: "POST",
          body: formData,
        });
        if (uploadRes.status === 401) {
          authExpired = true;
          break;
        }
        if (uploadRes.ok) {
          const uploadData = (await uploadRes.json().catch(() => ({}))) as {
            photoPath?: string;
          };
          resolvedPhotoPath = uploadData.photoPath || null;
        } else if (uploadRes.status >= 500) {
          networkFailed = true;
          break;
        } else {
          queue = updatePendingWorkoutError(
            userId,
            item.localId,
            "Não foi possível enviar a foto offline deste registro.",
            store,
          );
          continue;
        }
      }

      const { offlinePhotoDataUrl: _omit, ...logPayload } = item.payload;
      void _omit;

      const res = await doFetch("/api/workouts/logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...logPayload,
          photoPath: resolvedPhotoPath,
          today,
        }),
      });

      if (res.ok) {
        queue = removePendingWorkout(userId, item.localId, store);
        syncedCount += 1;
        continue;
      }

      if (res.status === 401) {
        authExpired = true;
        break;
      }

      if (res.status >= 400 && res.status < 500) {
        const data = (await res.json().catch(() => ({}))) as {
          erro?: string;
          error?: string;
        };
        queue = updatePendingWorkoutError(
          userId,
          item.localId,
          data.erro ||
            data.error ||
            "Não foi possível sincronizar este registro.",
          store,
        );
        continue;
      }

      // 5xx: mantém na fila e interrompe o lote para tentar mais tarde
      networkFailed = true;
      break;
    } catch {
      networkFailed = true;
      break;
    }
  }

  return {
    syncedCount,
    remaining: queue,
    authExpired,
    networkFailed,
  };
}
