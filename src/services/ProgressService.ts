import { resolveExerciseIdentity } from "@/domain/exerciseCatalog";
import type { WorkoutLog } from "@/domain/types";

export interface ExerciseProgressPoint {
  logId: string;
  date: string;
  createdAt: string;
  minWeightKg: number;
  maxWeightKg: number;
  bestReps: number;
  estimated1RmKg: number;
  volumeKg: number;
  sets: number;
}

export interface ExerciseProgressSummary {
  key: string;
  name: string;
  muscleGroup: string;
  catalogId?: string;
  isStandardized: boolean;
  prWeightKg: number;
  prDate: string;
  currentMaxKg: number;
  previousMaxKg: number | null;
  firstMaxKg: number;
  best1RmKg: number;
  deltaKg: number;
  deltaPct: number;
  sessionsCount: number;
  lastPerformedDate: string;
  lastBestReps: number;
  points: ExerciseProgressPoint[];
}

export interface SessionVolumePoint {
  date: string;
  dayName: string;
  volumeKg: number;
}

export interface LastExercisePerformance {
  maxWeightKg: number;
  reps: number;
  prWeightKg: number;
  performedDate: string;
}

// Fórmula de Epley limitada a 30 reps para evitar distorção em séries muito longas
export function calculateEstimated1Rm(weightKg: number, reps: number): number {
  if (!Number.isFinite(weightKg) || weightKg <= 0) return 0;
  if (!Number.isFinite(reps) || reps <= 1) {
    return Number(weightKg.toFixed(1));
  }
  const cappedReps = Math.min(Math.round(reps), 30);
  return Number((weightKg * (1 + cappedReps / 30)).toFixed(1));
}

export function buildExerciseProgressReport(
  logs: WorkoutLog[],
): ExerciseProgressSummary[] {
  const byExercise = new Map<
    string,
    {
      name: string;
      muscleGroup: string;
      catalogId?: string;
      isStandardized: boolean;
      bySession: Map<string, ExerciseProgressPoint>;
    }
  >();

  for (const log of logs) {
    for (const ex of log.completedExercises || []) {
      if (ex.trackingType === "minutes" || ex.trackingType === "seconds") {
        continue;
      }

      const validSets = (ex.sets || []).filter(
        (s) => s.completed && Number(s.weightKg) > 0,
      );
      if (validSets.length === 0) continue;

      const identity = resolveExerciseIdentity(
        ex.name,
        ex.catalogId,
        ex.muscleGroup,
      );
      let entry = byExercise.get(identity.key);
      if (!entry) {
        entry = {
          name: identity.name,
          muscleGroup: identity.muscleGroup,
          catalogId: identity.catalogId,
          isStandardized: identity.isStandardized,
          bySession: new Map(),
        };
        byExercise.set(identity.key, entry);
      }

      // Indexa por log.id para manter sessões separadas mesmo quando realizadas no mesmo dia
      const sessionKey = log.id;
      const existing = entry.bySession.get(sessionKey) ?? {
        logId: log.id,
        date: log.performedDate,
        createdAt: log.createdAt || `${log.performedDate}T00:00:00Z`,
        minWeightKg: Infinity,
        maxWeightKg: 0,
        bestReps: 0,
        estimated1RmKg: 0,
        volumeKg: 0,
        sets: 0,
      };

      for (const s of validSets) {
        const weight = Number(s.weightKg);
        const reps = Math.max(0, Number(s.reps) || 0);
        const e1rm = calculateEstimated1Rm(weight, reps);

        if (weight < existing.minWeightKg) {
          existing.minWeightKg = weight;
        }
        if (
          weight > existing.maxWeightKg ||
          (weight === existing.maxWeightKg && reps > existing.bestReps)
        ) {
          existing.maxWeightKg = weight;
          existing.bestReps = reps;
        }
        if (e1rm > existing.estimated1RmKg) {
          existing.estimated1RmKg = e1rm;
        }
        existing.volumeKg = Math.round(
          existing.volumeKg + weight * (reps > 0 ? reps : 1),
        );
        existing.sets += 1;
      }

      if (!Number.isFinite(existing.minWeightKg)) {
        existing.minWeightKg = existing.maxWeightKg;
      }

      entry.bySession.set(sessionKey, existing);
    }
  }

  const summaries: ExerciseProgressSummary[] = [];
  for (const [key, entry] of byExercise.entries()) {
    const points = Array.from(entry.bySession.values()).sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.createdAt.localeCompare(b.createdAt),
    );
    if (points.length === 0) continue;

    let prWeightKg = 0;
    let prDate = points[0].date;
    let best1RmKg = 0;
    for (const p of points) {
      if (p.maxWeightKg >= prWeightKg) {
        prWeightKg = p.maxWeightKg;
        prDate = p.date;
      }
      if (p.estimated1RmKg > best1RmKg) {
        best1RmKg = p.estimated1RmKg;
      }
    }

    const firstPoint = points[0];
    const lastPoint = points[points.length - 1];
    const prevPoint = points.length >= 2 ? points[points.length - 2] : null;
    const deltaKg = Number(
      (lastPoint.maxWeightKg - firstPoint.maxWeightKg).toFixed(1),
    );
    const deltaPct =
      firstPoint.maxWeightKg > 0
        ? Math.round((deltaKg / firstPoint.maxWeightKg) * 100)
        : 0;

    summaries.push({
      key,
      name: entry.name,
      muscleGroup: entry.muscleGroup,
      catalogId: entry.catalogId,
      isStandardized: entry.isStandardized,
      prWeightKg,
      prDate,
      currentMaxKg: lastPoint.maxWeightKg,
      previousMaxKg: prevPoint ? prevPoint.maxWeightKg : null,
      firstMaxKg: firstPoint.maxWeightKg,
      best1RmKg,
      deltaKg,
      deltaPct,
      sessionsCount: points.length,
      lastPerformedDate: lastPoint.date,
      lastBestReps: lastPoint.bestReps,
      points,
    });
  }

  summaries.sort(
    (a, b) =>
      b.sessionsCount - a.sessionsCount ||
      b.lastPerformedDate.localeCompare(a.lastPerformedDate) ||
      a.name.localeCompare(b.name, "pt-BR"),
  );

  return summaries;
}

export function buildOverallVolumeSeries(
  logs: WorkoutLog[],
  limit = 12,
): SessionVolumePoint[] {
  return [...logs]
    .filter((l) => l.totalVolumeKg > 0)
    .sort(
      (a, b) =>
        a.performedDate.localeCompare(b.performedDate) ||
        (a.createdAt || "").localeCompare(b.createdAt || ""),
    )
    .slice(-limit)
    .map((l) => ({
      date: l.performedDate,
      dayName: l.dayName,
      volumeKg: Math.round(l.totalVolumeKg),
    }));
}

export function getLastExercisePerformanceMap(
  logs: WorkoutLog[],
): Map<string, LastExercisePerformance> {
  const summaries = buildExerciseProgressReport(logs);
  const map = new Map<string, LastExercisePerformance>();
  for (const s of summaries) {
    map.set(s.key, {
      maxWeightKg: s.currentMaxKg,
      reps: s.lastBestReps,
      prWeightKg: s.prWeightKg,
      performedDate: s.lastPerformedDate,
    });
  }
  return map;
}
