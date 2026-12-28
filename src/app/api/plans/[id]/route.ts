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
  name: z.string().trim().min(1).max(100),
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
  name: z.string().trim().min(1).max(80),
  focus: z.string().trim().min(1).max(100).default("Geral"),
  estimatedMinutes: z.number().int().min(5).max(240).default(45),
  exercises: z.array(exerciseSchema).min(1).max(MAX_EXERCISES_PER_DAY),
});

const updatePlanSchema = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(400).optional(),
  goal: z
    .enum([
      "hypertrophy",
      "fat_loss",
      "conditioning",
      "strength",
      "beginner_health",
    ])
    .optional(),
  visibility: z.enum(["private", "friends", "selected"]).optional(),
  sharedWithUserIds: z.array(z.string().max(64)).max(MAX_SHARED_TARGETS).optional(),
  days: z.array(daySchema).min(1).max(MAX_DAYS_PER_PLAN).optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();
    const { id } = await context.params;
    const body = await parseJsonBody(req);
    const parsed = updatePlanSchema.safeParse(body);
    if (!parsed.success) throw fromZodError(parsed.error);

    const normalizedDays = parsed.data.days?.map((d) => ({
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
    const plan = await repo.updatePlan(user.id, id, {
      ...parsed.data,
      days: normalizedDays,
    });
    return privateJsonResponse({ plan });
  } catch (err) {
    return handleApiException(err);
  }
}

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();
    const { id } = await context.params;
    const repo = getRepository();
    await repo.deletePlan(user.id, id);
    return privateJsonResponse({ ok: true });
  } catch (err) {
    return handleApiException(err);
  }
}
