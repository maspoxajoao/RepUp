import crypto from "crypto";
import { z } from "zod";
import {
  MAX_DAYS_PER_PLAN,
  MAX_EXERCISES_PER_DAY,
  MAX_SETS_PER_EXERCISE,
  MAX_SHARED_TARGETS,
} from "@/domain/constants";
import {
  assertSameOrigin,
  fromZodError,
  handleApiException,
  parseJsonBody,
  privateJsonResponse,
} from "@/exceptions/apiExceptionHandler";
import { getRepository } from "@/infrastructure/repositories";
import { requireAuthUser } from "@/services/AuthGuard";

const exerciseSchema = z.object({
  id: z.string().max(64).optional(),
  catalogId: z.string().trim().max(80).optional(),
  name: z.string().trim().min(1, "Informe o nome do exercício.").max(100),
  muscleGroup: z.string().trim().min(1).max(60).default("Geral"),
  sets: z.number().int().min(1).max(MAX_SETS_PER_EXERCISE),
  reps: z.string().trim().min(1).max(30),
  restSeconds: z.number().int().min(0).max(600),
  suggestedWeightKg: z.number().min(0).max(500).optional(),
  notes: z.string().trim().max(220).optional(),
  supersetGroup: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{1,2}$/, "Grupo conjugado inválido (use A–F).")
    .optional(),
});

const daySchema = z.object({
  id: z.string().max(64).optional(),
  name: z.string().trim().min(1, "Informe o nome do treino.").max(80),
  focus: z.string().trim().min(1).max(100).default("Geral"),
  estimatedMinutes: z.number().int().min(5).max(240).default(45),
  exercises: z
    .array(exerciseSchema)
    .min(1, "Adicione pelo menos 1 exercício em cada dia.")
    .max(MAX_EXERCISES_PER_DAY),
});

const createPlanSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Informe um nome para a planilha (mínimo 2 caracteres).")
    .max(120, "Título muito longo (máximo 120 caracteres)."),
  description: z.string().trim().max(400).default(""),
  goal: z
    .enum([
      "hypertrophy",
      "fat_loss",
      "conditioning",
      "strength",
      "beginner_health",
    ])
    .default("hypertrophy"),
  visibility: z.enum(["private", "friends", "selected"]).default("friends"),
  sharedWithUserIds: z.array(z.string().max(64)).max(MAX_SHARED_TARGETS).optional(),
  source: z
    .enum(["manual", "gemini", "smart_engine", "cloned"])
    .default("manual"),
  days: z
    .array(daySchema)
    .min(1, "Adicione pelo menos 1 dia de treino.")
    .max(MAX_DAYS_PER_PLAN),
});

export async function GET() {
  try {
    const user = await requireAuthUser();
    const repo = getRepository();
    const data = await repo.listPlansForUser(user.id);
    return privateJsonResponse(data);
  } catch (err) {
    return handleApiException(err);
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();
    const body = await parseJsonBody(req);
    const parsed = createPlanSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const normalizedDays = parsed.data.days.map((d) => ({
      ...d,
      id: d.id || crypto.randomUUID(),
      exercises: d.exercises.map((ex) => ({
        ...ex,
        id: ex.id || crypto.randomUUID(),
        catalogId: ex.catalogId || undefined,
        supersetGroup: ex.supersetGroup || undefined,
      })),
    }));

    const repo = getRepository();
    const plan = await repo.createPlan(user.id, {
      ...parsed.data,
      days: normalizedDays,
    });
    return privateJsonResponse({ plan }, 201);
  } catch (err) {
    return handleApiException(err);
  }
}
