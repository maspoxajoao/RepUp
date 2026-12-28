import { z } from "zod";
import { MAX_VOLUME_KG } from "@/domain/constants";
import {
  assertSameOrigin,
  fromZodError,
  handleApiException,
  parseJsonBody,
  privateJsonResponse,
} from "@/exceptions/apiExceptionHandler";
import { ValidationException } from "@/exceptions/RepUpException";
import { getRepository } from "@/infrastructure/repositories";
import { requireAuthUser } from "@/services/AuthGuard";
import {
  calculateStreakStats,
  isValidDateString,
  resolveClientToday,
  validatePerformedDate,
} from "@/services/StreakService";

const setLogSchema = z.object({
  setNumber: z.number().int().min(1).max(30),
  reps: z.number().int().min(0).max(1000),
  weightKg: z.number().min(0).max(2000),
  completed: z.boolean(),
});

const exerciseLogSchema = z.object({
  exerciseId: z.string().max(64),
  catalogId: z.string().trim().max(80).optional(),
  name: z.string().trim().min(1).max(100),
  muscleGroup: z.string().trim().min(1).max(60),
  trackingType: z.enum(["reps", "seconds", "minutes"]).optional(),
  sets: z.array(setLogSchema).max(30),
});

const createLogSchema = z.object({
  planId: z.string().max(64).nullable().optional(),
  planTitle: z.string().trim().min(1, "Informe o nome da planilha.").max(120),
  dayName: z.string().trim().min(1, "Informe o nome do treino.").max(120),
  performedDate: z
    .string()
    .refine(isValidDateString, "Data do treino inválida."),
  today: z
    .string()
    .refine(isValidDateString, "Data atual inválida.")
    .optional(),
  durationMinutes: z.number().min(1).max(360).default(45),
  totalVolumeKg: z.number().min(0).max(MAX_VOLUME_KG).default(0),
  completedSets: z.number().int().min(0).max(500).default(0),
  totalSets: z.number().int().min(0).max(500).default(0),
  notes: z.string().trim().max(500).default(""),
  mood: z.enum(["fire", "strong", "tired", "proud"]).default("strong"),
  sharedToFeed: z.boolean().default(true),
  photoPath: z.string().trim().max(260).nullable().optional(),
  photoSharedToFeed: z.boolean().default(false),
  completedExercises: z.array(exerciseLogSchema).max(50).default([]),
});

export async function GET(req: Request) {
  try {
    const user = await requireAuthUser();
    const { searchParams } = new URL(req.url);
    const today = resolveClientToday(searchParams.get("today"), user.timezone);

    const repo = getRepository();
    const [myLogs, friendsFeed] = await Promise.all([
      repo.listUserLogs(user.id),
      repo.listFriendsFeed(30, user.id),
    ]);

    const streak = calculateStreakStats(myLogs, today);
    return privateJsonResponse({ myLogs, streak, friendsFeed, today });
  } catch (err) {
    return handleApiException(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();
    const body = await parseJsonBody(req);
    const parsed = createLogSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const actualToday = resolveClientToday(parsed.data.today, user.timezone);
    const dateCheck = validatePerformedDate(
      parsed.data.performedDate,
      actualToday,
    );
    if (!dateCheck.valid) {
      throw new ValidationException(
        dateCheck.reason || "Data do treino inválida.",
      );
    }

    const repo = getRepository();
    const log = await repo.createWorkoutLog(user.id, parsed.data);
    const myLogs = await repo.listUserLogs(user.id);
    // Ofensiva sempre ancorada no 'today' real do usuário (nunca em performedDate)
    const streak = calculateStreakStats(myLogs, actualToday);

    return privateJsonResponse({ log, streak }, 201);
  } catch (err) {
    return handleApiException(err);
  }
}
