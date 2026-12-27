import { DEFAULT_TIMEZONE } from "@/domain/constants";
import type { StreakStats, WeekDayStatus, WorkoutLog } from "@/domain/types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const WEEK_LABELS = [
  { label: "Seg", shortLabel: "S" },
  { label: "Ter", shortLabel: "T" },
  { label: "Qua", shortLabel: "Q" },
  { label: "Qui", shortLabel: "Q" },
  { label: "Sex", shortLabel: "S" },
  { label: "Sáb", shortLabel: "S" },
  { label: "Dom", shortLabel: "D" },
] as const;

// Valida data real de calendário (rejeita 2026-02-31, 2026-02-29, 0050-01-01, etc.)
export function isValidDateString(input?: string | null): input is string {
  if (!input || !DATE_RE.test(input)) return false;
  const [y, m, d] = input.split("-").map(Number);
  if (y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  dt.setUTCFullYear(y);
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function isValidTimeZone(tz?: string | null): tz is string {
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function normalizeTimeZone(tz?: string | null): string {
  return isValidTimeZone(tz) ? tz : DEFAULT_TIMEZONE;
}

// Data local no navegador (uso no client)
export function getLocalDateString(date: Date = new Date()): string {
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// Data atual em um fuso horário IANA específico (seguro em servidores UTC como Vercel)
export function getDateInTimeZone(
  timeZone: string = DEFAULT_TIMEZONE,
  date: Date = new Date(),
): string {
  const safeTz = normalizeTimeZone(timeZone);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

// Desloca YYYY-MM-DD usando meio-dia UTC (imune a horário de verão e virada de ano/bissexto)
export function shiftDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  dt.setUTCFullYear(y, m - 1, d);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const year = String(dt.getUTCFullYear()).padStart(4, "0");
  const month = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const day = String(dt.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// Aceita a data enviada pelo cliente somente dentro do envelope global UTC±1 dia
export function resolveClientToday(
  clientToday?: string | null,
  fallbackTimeZone: string = DEFAULT_TIMEZONE,
  now: Date = new Date(),
): string {
  const utcToday = getDateInTimeZone("UTC", now);
  const minAllowed = shiftDateString(utcToday, -1);
  const maxAllowed = shiftDateString(utcToday, 1);

  if (
    isValidDateString(clientToday) &&
    clientToday >= minAllowed &&
    clientToday <= maxAllowed
  ) {
    return clientToday;
  }

  return getDateInTimeZone(fallbackTimeZone, now);
}

// Valida performedDate contra forjamento de ofensiva:
// permite apenas o dia atual do usuário ou o dia anterior (para treinos que cruzam a meia-noite)
export function validatePerformedDate(
  performedDate: string,
  clientToday: string,
): { valid: boolean; reason?: string } {
  if (!isValidDateString(performedDate)) {
    return { valid: false, reason: "Data do treino inválida." };
  }
  const yesterday = shiftDateString(clientToday, -1);
  if (performedDate > clientToday) {
    return {
      valid: false,
      reason: "Não é permitido registrar treino em uma data futura.",
    };
  }
  if (performedDate < yesterday) {
    return {
      valid: false,
      reason: "Só é possível registrar treinos de hoje ou de ontem (virada de meia-noite).",
    };
  }
  return { valid: true };
}

function getDayOfWeekMonZero(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  dt.setUTCFullYear(y, m - 1, d);
  return (dt.getUTCDay() + 6) % 7; // 0 = Seg ... 6 = Dom
}

// Regra da ofensiva estilo Duolingo:
// - Treinou hoje: conta dias consecutivos até hoje (ofensiva garantida)
// - Não treinou hoje mas treinou ontem: sequência continua ativa ("em risco")
// - Faltou ontem e hoje: sequência reinicia em 0
// - Múltiplos treinos no mesmo dia contam como 1 único dia na sequência
// - Datas inválidas ou futuras são descartadas antes do cálculo
export function calculateStreakStats(
  logs: Pick<WorkoutLog, "performedDate" | "totalVolumeKg">[],
  todayInput?: string | null,
): StreakStats {
  const todayStr = isValidDateString(todayInput)
    ? todayInput
    : getDateInTimeZone(DEFAULT_TIMEZONE);
  const yesterdayStr = shiftDateString(todayStr, -1);

  const validLogs = logs.filter(
    (log) =>
      isValidDateString(log.performedDate) && log.performedDate <= todayStr,
  );

  const uniqueDatesSet = new Set<string>();
  let totalVolumeKg = 0;

  for (const log of validLogs) {
    uniqueDatesSet.add(log.performedDate);
    totalVolumeKg += Number(log.totalVolumeKg || 0);
  }

  const sortedAsc = Array.from(uniqueDatesSet).sort();
  const trainedDates = [...sortedAsc].reverse();

  const trainedToday = uniqueDatesSet.has(todayStr);
  const trainedYesterday = uniqueDatesSet.has(yesterdayStr);

  let currentStreak = 0;
  let streakAtRisk = false;

  if (trainedToday) {
    let cursor = todayStr;
    while (uniqueDatesSet.has(cursor)) {
      currentStreak += 1;
      cursor = shiftDateString(cursor, -1);
    }
  } else if (trainedYesterday) {
    streakAtRisk = true;
    let cursor = yesterdayStr;
    while (uniqueDatesSet.has(cursor)) {
      currentStreak += 1;
      cursor = shiftDateString(cursor, -1);
    }
  }

  let bestStreak = 0;
  let running = 0;
  let prevDate: string | null = null;
  for (const d of sortedAsc) {
    if (prevDate && shiftDateString(prevDate, 1) === d) {
      running += 1;
    } else {
      running = 1;
    }
    if (running > bestStreak) {
      bestStreak = running;
    }
    prevDate = d;
  }

  // Semana atual: Segunda (0) até Domingo (6)
  const monOffset = getDayOfWeekMonZero(todayStr);
  const mondayStr = shiftDateString(todayStr, -monOffset);
  const weekDays: WeekDayStatus[] = WEEK_LABELS.map((meta, idx) => {
    const date = shiftDateString(mondayStr, idx);
    const isFuture = date > todayStr;
    return {
      date,
      label: meta.label,
      shortLabel: meta.shortLabel,
      trained: !isFuture && uniqueDatesSet.has(date),
      isToday: date === todayStr,
      isFuture,
    };
  });

  const sundayStr = shiftDateString(mondayStr, 6);
  const monthPrefix = todayStr.slice(0, 7);

  let workoutsThisWeek = 0;
  let workoutsThisMonth = 0;
  for (const log of validLogs) {
    if (log.performedDate >= mondayStr && log.performedDate <= sundayStr) {
      workoutsThisWeek += 1;
    }
    if (log.performedDate.startsWith(monthPrefix)) {
      workoutsThisMonth += 1;
    }
  }

  const trainedDaysThisWeek = weekDays.filter((d) => d.trained).length;

  return {
    currentStreak,
    bestStreak,
    trainedToday,
    streakAtRisk,
    totalWorkouts: validLogs.length,
    workoutsThisWeek,
    trainedDaysThisWeek,
    workoutsThisMonth,
    totalVolumeKg: Math.round(totalVolumeKg),
    weekDays,
    trainedDates,
  };
}

export function formatDatePtBr(dateStr: string): string {
  if (!isValidDateString(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split("-");
  return `${d}/${m}/${y}`;
}
