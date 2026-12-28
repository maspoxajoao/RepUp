import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { ApiError } from "@google/genai";
import type {
  EquipmentType,
  ExperienceLevel,
  FitnessGoal,
  WorkoutLog,
} from "@/domain/types";
import {
  findCatalogExercise,
  resolveExerciseIdentity,
  searchExerciseCatalog,
} from "@/domain/exerciseCatalog";
import {
  ConfigurationException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  RateLimitException,
  UnauthorizedException,
  ValidationException,
} from "@/exceptions/RepUpException";
import { getPwaIconBuffer } from "@/infrastructure/pwa/IconRenderer";
import { LocalFileRepository } from "@/infrastructure/repositories/LocalFileRepository";
import {
  isValidOwnedPhotoPath,
  validateImageSignature,
} from "@/infrastructure/storage/PhotoStorage";
import {
  createSessionToken,
  hashPassword,
  verifyPassword,
  verifySessionToken,
} from "@/infrastructure/security/SessionManager";
import { hasRole, requireRole } from "@/services/AuthGuard";
import {
  generateSmartFallbackPlan,
  generateWorkoutPlan,
  type GeminiContentClient,
} from "@/services/GeminiPlanService";
import { calculateImc, parseBrNumber } from "@/services/ImcService";
import {
  clearOfflineSession,
  enqueuePendingWorkout,
  flushPendingWorkouts,
  loadOfflineSession,
  loadOfflineSnapshot,
  loadPendingWorkouts,
  mergeLogsWithPending,
  saveOfflineSession,
  saveOfflineSnapshot,
  type StorageLike,
} from "@/services/OfflineStore";
import {
  buildExerciseProgressReport,
  buildOverallVolumeSeries,
  calculateEstimated1Rm,
  getLastExercisePerformanceMap,
} from "@/services/ProgressService";
import {
  enforceRateLimit,
  resetRateLimiterForTests,
} from "@/services/RateLimiter";
import {
  calculateStreakStats,
  getDateInTimeZone,
  isValidDateString,
  resolveClientToday,
  shiftDateString,
  validatePerformedDate,
} from "@/services/StreakService";
import {
  getSupersetLabel,
  groupExercisesIntoBlocks,
  normalizeSupersetGroup,
} from "@/services/WorkoutBlockService";

// Helper para criação de logs de treino nos testes de ofensiva
function makeLogs(dates: string[], volumePerLog = 1000) {
  return dates.map((performedDate) => ({
    performedDate,
    totalVolumeKg: volumePerLog,
  }));
}

describe("StreakService — Ofensiva estilo Duolingo & Fuso Horário", () => {
  it("calculaOfensivaAtivaQuandoTreinouHoje", () => {
    const stats = calculateStreakStats(
      makeLogs(["2026-12-27", "2026-12-26", "2026-12-25", "2026-12-20"]),
      "2026-12-27",
    );
    assert.equal(stats.currentStreak, 3);
    assert.equal(stats.bestStreak, 3);
    assert.equal(stats.trainedToday, true);
    assert.equal(stats.streakAtRisk, false);
  });

  it("mantemOfensivaEmRiscoQuandoTreinouOntemENaoHoje", () => {
    const stats = calculateStreakStats(
      makeLogs(["2026-12-26", "2026-12-25", "2026-12-24", "2026-12-23"]),
      "2026-12-27",
    );
    assert.equal(stats.currentStreak, 4);
    assert.equal(stats.trainedToday, false);
    assert.equal(stats.streakAtRisk, true);
  });

  it("zeraOfensivaQuandoFaltouOntemEHojeMantendoRecorde", () => {
    const stats = calculateStreakStats(
      makeLogs(["2026-12-25", "2026-12-24", "2026-12-23"]),
      "2026-12-27",
    );
    assert.equal(stats.currentStreak, 0);
    assert.equal(stats.bestStreak, 3);
    assert.equal(stats.trainedToday, false);
    assert.equal(stats.streakAtRisk, false);
  });

  it("naoDuplicaOfensivaNemDiasDaSemanaComMultiplosTreinosNoMesmoDia", () => {
    const stats = calculateStreakStats(
      makeLogs(["2026-12-27", "2026-12-27", "2026-12-27", "2026-12-26"]),
      "2026-12-27",
    );
    assert.equal(stats.currentStreak, 2);
    assert.equal(stats.bestStreak, 2);
    assert.equal(stats.trainedDaysThisWeek, 2);
    assert.equal(stats.workoutsThisWeek, 4);
    assert.equal(stats.totalWorkouts, 4);
  });

  it("atravessaViradaDeAnoEAnoBissextoCorretamente", () => {
    const viradaAno = calculateStreakStats(
      makeLogs(["2026-01-01", "2025-12-31", "2025-12-30"]),
      "2026-01-01",
    );
    assert.equal(viradaAno.currentStreak, 3);
    assert.equal(viradaAno.bestStreak, 3);

    const bissexto = calculateStreakStats(
      makeLogs(["2024-03-01", "2024-02-29", "2024-02-28"]),
      "2024-03-01",
    );
    assert.equal(bissexto.currentStreak, 3);
    assert.equal(bissexto.bestStreak, 3);
    assert.equal(shiftDateString("2024-02-28", 1), "2024-02-29");
    assert.equal(shiftDateString("2026-02-28", 1), "2026-03-01");
  });

  it("rejeitaDatasImpossiveisDeCalendarioSemOverflow", () => {
    assert.equal(isValidDateString("2026-02-31"), false);
    assert.equal(isValidDateString("2026-02-29"), false); // 2026 não é bissexto
    assert.equal(isValidDateString("2024-02-29"), true); // 2024 é bissexto
    assert.equal(isValidDateString("2026-13-01"), false);
    assert.equal(isValidDateString("0050-01-01"), false);

    // Garante que 2026-02-29 + 2026-03-02 não gera sequência fantasma
    const stats = calculateStreakStats(
      makeLogs(["2026-02-29", "2026-03-02"]),
      "2026-03-02",
    );
    assert.equal(stats.currentStreak, 1);
    assert.equal(stats.bestStreak, 1);
    assert.equal(stats.totalWorkouts, 1);
  });

  it("descartaTreinosFuturosParaNaoCorromperRecordeSemanaNemCalendario", () => {
    const stats = calculateStreakStats(
      makeLogs(["2026-12-27", "2026-12-28", "2026-12-29", "2099-01-01"]),
      "2026-12-27",
    );
    assert.equal(stats.currentStreak, 1);
    assert.equal(stats.bestStreak, 1);
    assert.equal(stats.totalWorkouts, 1);
    assert.equal(stats.trainedDates[0], "2026-12-27");
    assert.equal(
      stats.weekDays.some((d) => d.isFuture && d.trained),
      false,
    );
  });

  it("bloqueiaForjamentoDeOfensivaComPerformedDateForaDaJanela", () => {
    assert.equal(validatePerformedDate("2026-12-27", "2026-12-27").valid, true);
    // Permite ontem para treino iniciado antes da meia-noite
    assert.equal(validatePerformedDate("2026-12-26", "2026-12-27").valid, true);
    // Bloqueia retroativo de 2+ dias e datas futuras
    assert.equal(validatePerformedDate("2026-12-25", "2026-12-27").valid, false);
    assert.equal(validatePerformedDate("2026-12-28", "2026-12-27").valid, false);
    assert.equal(validatePerformedDate("2026-02-31", "2026-12-27").valid, false);
  });

  it("resolveClientTodayRespeitaFusoBrasilEmServidorUtcEImpedeSpoofing", () => {
    // 22:30 BRT em 27/12/2026 == 01:30 UTC em 28/12/2026
    const noiteBrt = new Date("2026-12-28T01:30:00Z");
    assert.equal(getDateInTimeZone("UTC", noiteBrt), "2026-12-28");
    assert.equal(getDateInTimeZone("America/Sao_Paulo", noiteBrt), "2026-12-27");

    // Cliente brasileiro enviando 2026-12-27 é aceito (dentro de UTC±1)
    assert.equal(
      resolveClientToday("2026-12-27", "America/Sao_Paulo", noiteBrt),
      "2026-12-27",
    );
    // Cliente tentando forjar ano passado ou futuro cai no fuso do perfil (nunca UTC cru)
    assert.equal(
      resolveClientToday("2020-01-01", "America/Sao_Paulo", noiteBrt),
      "2026-12-27",
    );
    assert.equal(
      resolveClientToday("2099-12-31", "America/Sao_Paulo", noiteBrt),
      "2026-12-27",
    );
  });
});

describe("ImcService — Classificação Oficial de 8 Faixas OMS", () => {
  it("classificaTodasAsOitoFaixasDaOmsENormalizaVirgulaBrasileira", () => {
    assert.equal(parseBrNumber("74,5"), 74.5);
    assert.equal(calculateImc(175, 45).category, "Magreza grave");
    assert.equal(calculateImc(175, 50).category, "Magreza moderada");
    assert.equal(calculateImc(175, 55).category, "Magreza leve");
    assert.equal(calculateImc(175, 70).category, "Peso normal");
    assert.equal(calculateImc(175, 85).category, "Sobrepeso");
    assert.equal(calculateImc(175, 100).category, "Obesidade grau I");
    assert.equal(calculateImc(175, 115).category, "Obesidade grau II (severa)");
    assert.equal(calculateImc(175, 130).category, "Obesidade grau III (mórbida)");
  });

  it("trataNaNEValoresForaDaFaixaSemClassificarComoObesidade", () => {
    const nanRes = calculateImc(Number.NaN, 70);
    assert.equal(nanRes.bmi, 0);
    assert.equal(nanRes.category, "Não informado");

    const overRes = calculateImc(280, 350);
    assert.equal(overRes.bmi, 0);
    assert.equal(overRes.category, "Fora da faixa");
  });
});

describe("SessionManager & LocalFileRepository — Segurança, Auth e Isolamento de Perfis", () => {
  it("geraEValidaHashScryptAssincronoERejeitaSenhaIncorreta", async () => {
    const hash = await hashPassword("SenhaForte123!");
    assert.equal(hash.startsWith("scrypt$32768$8$1$"), true);
    assert.equal(await verifyPassword("SenhaForte123!", hash), true);
    assert.equal(await verifyPassword("SenhaErrada", hash), false);
    assert.equal(await verifyPassword("SenhaForte123!", "hash-corrompido"), false);
  });

  it("rejeitaTokenAdulteradoExpiradoOuMalformado", () => {
    const valid = createSessionToken("user-123", 3600);
    assert.equal(verifySessionToken(valid), "user-123");

    // Payload adulterado mantendo assinatura original
    const [, sig] = valid.split(".");
    const forgedPayload = Buffer.from(
      JSON.stringify({ uid: "victim-999", exp: Math.floor(Date.now() / 1000) + 3600 }),
    ).toString("base64url");
    assert.equal(verifySessionToken(`${forgedPayload}.${sig}`), null);

    // Token expirado
    const expired = createSessionToken("user-123", -10);
    assert.equal(verifySessionToken(expired), null);

    // Malformado
    assert.equal(verifySessionToken("invalido"), null);
  });

  it("falhaFechadoEmProducaoSemAuthSecretValido", () => {
    const prevEnv = process.env.NODE_ENV;
    const prevSecret = process.env.AUTH_SECRET;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      process.env.AUTH_SECRET = "troque-por-uma-chave-secreta-longa-em-producao";
      assert.throws(() => createSessionToken("user-1"), ConfigurationException);

      process.env.AUTH_SECRET = "curta";
      assert.throws(() => createSessionToken("user-1"), ConfigurationException);

      process.env.AUTH_SECRET = "a".repeat(40);
      const token = createSessionToken("user-1");
      assert.equal(verifySessionToken(token), "user-1");
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
      if (prevSecret === undefined) delete process.env.AUTH_SECRET;
      else process.env.AUTH_SECRET = prevSecret;
    }
  });

  it("isolaPerfisBloqueiaIdorEmTreinoPrivadoEProtegePlanilhaExcluida", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "repup-test-"));
    const dbPath = path.join(tmpDir, "db.json");
    const repo = new LocalFileRepository({ filePath: dbPath, seedDemoUsers: false });

    try {
      const alice = await repo.register({
        displayName: "Alice Souza",
        username: "alice",
        email: "alice@repup.app",
        password: "Password123",
        heightCm: 165,
        weightKg: 60,
        timezone: "America/Sao_Paulo",
      });
      const bob = await repo.register({
        displayName: "Bob Lima",
        username: "bob",
        email: "bob@repup.app",
        password: "Password123",
        heightCm: 180,
        weightKg: 82,
        timezone: "Europe/Lisbon",
      });
      const carla = await repo.register({
        displayName: "Carla Dias",
        username: "carla",
        email: "carla@repup.app",
        password: "Password123",
      });

      // Cadastro duplicado lança 409 ConflictException
      await assert.rejects(
        () =>
          repo.register({
            displayName: "Outro",
            username: "alice",
            email: "outro@repup.app",
            password: "Password123",
          }),
        ConflictException,
      );

      // Login por @username e rejeição de senha incorreta
      const loggedAlice = await repo.login("@alice", "Password123");
      assert.equal(loggedAlice.id, alice.id);
      await assert.rejects(
        () => repo.login("alice", "errada"),
        UnauthorizedException,
      );

      // Alice cria ficha privada e ficha selecionada apenas para Bob
      const privatePlan = await repo.createPlan(alice.id, {
        title: "Ficha Secreta da Alice",
        description: "Privada",
        goal: "hypertrophy",
        visibility: "private",
        source: "manual",
        days: [
          {
            id: "d1",
            name: "Dia A",
            focus: "Geral",
            estimatedMinutes: 40,
            exercises: [
              { id: "e1", name: "Supino", muscleGroup: "Peito", sets: 3, reps: "10", restSeconds: 60 },
            ],
          },
        ],
      });

      const selectedPlan = await repo.createPlan(alice.id, {
        title: "Ficha Só para o Bob",
        description: "Restrita",
        goal: "strength",
        visibility: "selected",
        sharedWithUserIds: [bob.id],
        source: "manual",
        days: privatePlan.days,
      });

      // Bob NÃO pode editar, excluir ou clonar a ficha privada de Alice
      await assert.rejects(
        () => repo.updatePlan(bob.id, privatePlan.id, { title: "Hackeada" }),
        NotFoundException,
      );
      await assert.rejects(
        () => repo.deletePlan(bob.id, privatePlan.id),
        NotFoundException,
      );
      await assert.rejects(
        () => repo.clonePlan(bob.id, privatePlan.id),
        NotFoundException,
      );

      // Bob vê a ficha selecionada (sem vazar sharedWithUserIds), Carla NÃO vê nem clona
      const bobPlans = await repo.listPlansForUser(bob.id);
      assert.equal(bobPlans.sharedWithMe.length, 1);
      assert.equal(bobPlans.sharedWithMe[0].id, selectedPlan.id);
      assert.deepEqual(bobPlans.sharedWithMe[0].sharedWithUserIds, []);

      const carlaPlans = await repo.listPlansForUser(carla.id);
      assert.equal(carlaPlans.sharedWithMe.length, 0);
      await assert.rejects(
        () => repo.clonePlan(carla.id, selectedPlan.id),
        NotFoundException,
      );

      // Isolamento: Bob não pode reagir nem acessar treino privado de Alice
      const alicePrivateLog = await repo.createWorkoutLog(alice.id, {
        planId: privatePlan.id,
        planTitle: privatePlan.title,
        dayName: "Dia A",
        performedDate: "2026-12-27",
        durationMinutes: 45,
        totalVolumeKg: 3000,
        completedSets: 3,
        totalSets: 3,
        notes: "Anotação privada sigilosa",
        mood: "strong",
        sharedToFeed: false,
        completedExercises: [],
      });

      await assert.rejects(
        () => repo.toggleKudo(bob.id, alicePrivateLog.id, "🔥"),
        NotFoundException,
      );

      // Alice apaga a ficha compartilhada enquanto Bob estava treinando -> log salva com planId null sem erro!
      await repo.deletePlan(alice.id, selectedPlan.id);
      const bobLogAfterDelete = await repo.createWorkoutLog(bob.id, {
        planId: selectedPlan.id,
        planTitle: selectedPlan.title,
        dayName: "Dia A",
        performedDate: "2026-12-27",
        durationMinutes: 50,
        totalVolumeKg: 4000,
        completedSets: 3,
        totalSets: 3,
        notes: "Treino salvo mesmo após exclusão da ficha",
        mood: "fire",
        sharedToFeed: true,
        completedExercises: [],
      });
      assert.equal(bobLogAfterDelete.planId, null);

      // Privacidade: listFriendsWithStreaks não expõe biometria (heightCm/weightKg)
      const leaderboard = await repo.listFriendsWithStreaks(
        new Date("2026-12-27T15:00:00Z"),
      );
      assert.equal(leaderboard.length, 3);
      for (const friend of leaderboard) {
        assert.equal("heightCm" in friend, false);
        assert.equal("weightKg" in friend, false);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("provisionaPerfilOAuthDoGoogleComIdempotenciaEColisaoDeUsername", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "repup-oauth-"));
    const dbPath = path.join(tmpDir, "db.json");
    const repo = new LocalFileRepository({ filePath: dbPath, seedDemoUsers: false });

    try {
      const first = await repo.findOrCreateOAuthProfile({
        id: "google-uid-1",
        email: "joao.victor@gmail.com",
        displayName: "João Victor",
      });
      assert.equal(first.username, "joao.victor");

      // Segundo login com o mesmo perfil Google retorna o mesmo usuário sem duplicar
      const repeat = await repo.findOrCreateOAuthProfile({
        id: "google-uid-1",
        email: "joao.victor@gmail.com",
        displayName: "João Victor",
      });
      assert.equal(repeat.id, first.id);

      // Outro usuário Google com o mesmo prefixo de e-mail gera @usuário único automaticamente
      const second = await repo.findOrCreateOAuthProfile({
        id: "google-uid-2",
        email: "joao.victor@outlook.com",
        displayName: "João Outro",
      });
      assert.notEqual(second.username, first.username);
      assert.equal(second.username, "joao.victor1");
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("bloqueiaRajadaNoRateLimiter", () => {
    resetRateLimiterForTests();
    enforceRateLimit("test:user", 2, 60_000);
    enforceRateLimit("test:user", 2, 60_000);
    assert.throws(
      () => enforceRateLimit("test:user", 2, 60_000),
      RateLimitException,
    );
    resetRateLimiterForTests();
  });
});

describe("GeminiPlanService — Integração API Gratuita do Gemini & Motor Fallback", () => {
  it("aceitaRespostaDoGeminiComCercasMarkdownCoercaoETruncamentoDeTamanho", async () => {
    const mockClient: GeminiContentClient = {
      async generateContent() {
        return {
          text:
            "```json\n" +
            JSON.stringify({
              title: "T".repeat(140),
              description: "D".repeat(450),
              rationale: "Plano montado sob medida para hipertrofia progressiva.",
              tips: ["Mantenha boa técnica"],
              days: [
                {
                  name: "A",
                  focus: "Empurrar",
                  estimatedMinutes: 50,
                  exercises: [
                    {
                      name: "Supino reto",
                      muscleGroup: "Peito",
                      sets: 4,
                      reps: 10, // numérico coagido para string
                      restSeconds: 75,
                      notes: null, // null tratado por .nullish()
                    },
                  ],
                },
                {
                  name: "B",
                  focus: "Puxar",
                  estimatedMinutes: 45,
                  exercises: [
                    {
                      name: "Puxada alta",
                      muscleGroup: "Costas",
                      sets: 4,
                      reps: "10-12",
                      restSeconds: 60,
                      notes: "Controle a descida",
                    },
                  ],
                },
              ],
            }) +
            "\n```",
        };
      },
    };

    const res = await generateWorkoutPlan(
      {
        goal: "hypertrophy",
        heightCm: 178,
        weightKg: 78,
        daysPerWeek: 2,
        level: "intermediate",
        equipment: "full_gym",
      },
      mockClient,
    );

    assert.equal(res.source, "gemini");
    assert.equal(res.title.length, 120);
    assert.equal(res.description.length, 400);
    assert.equal(res.days.length, 2);
    assert.equal(res.days[0].name, "Treino A");
    assert.equal(res.days[0].exercises[0].reps, "10");
    assert.equal(res.days[0].exercises[0].notes, "");
    assert.equal(res.tips.length >= 2, true);
  });

  it("fazFallbackLimpoQuandoGeminiRetorna429TimeoutJsonInvalidoOuDiasErrados", async () => {
    const failingClients: GeminiContentClient[] = [
      {
        async generateContent() {
          throw new ApiError({
            message: JSON.stringify({ error: { code: 429, status: "RESOURCE_EXHAUSTED" } }),
            status: 429,
          });
        },
      },
      {
        async generateContent() {
          const err = new Error("The operation was aborted due to timeout");
          err.name = "TimeoutError";
          throw err;
        },
      },
      {
        async generateContent() {
          return { text: "{json quebrado" };
        },
      },
      {
        // Retorna apenas 2 dias quando usuário pediu 4
        async generateContent() {
          return {
            text: JSON.stringify({
              title: "Curto",
              description: "Só dois dias",
              rationale: "Explicação válida de teste.",
              tips: ["Dica 1", "Dica 2"],
              days: [
                {
                  name: "A",
                  focus: "Peito",
                  estimatedMinutes: 40,
                  exercises: [{ name: "Supino", muscleGroup: "Peito", sets: 3, reps: "10", restSeconds: 60 }],
                },
                {
                  name: "B",
                  focus: "Costas",
                  estimatedMinutes: 40,
                  exercises: [{ name: "Remada", muscleGroup: "Costas", sets: 3, reps: "10", restSeconds: 60 }],
                },
              ],
            }),
          };
        },
      },
    ];

    for (const client of failingClients) {
      const res = await generateWorkoutPlan(
        {
          goal: "fat_loss",
          heightCm: 170,
          weightKg: 75,
          daysPerWeek: 4,
          level: "beginner",
          equipment: "full_gym",
          focusNotes: "evitar dor no joelho",
        },
        client,
      );

      assert.equal(res.source, "smart_engine");
      assert.equal(res.days.length, 4);
      assert.equal(res.notesIgnoredInFallback, true);
      assert.ok(res.fallbackNotice);
      // Nunca vazar JSON bruto da Google API ao usuário
      assert.equal(res.fallbackNotice.includes("RESOURCE_EXHAUSTED"), false);
    }
  });

  it("motorFallbackGeraTodasAs225CombinacoesSemDuplicatasEComBaixoImpactoParaImcAlto", () => {
    const goals: FitnessGoal[] = [
      "hypertrophy",
      "fat_loss",
      "conditioning",
      "strength",
      "beginner_health",
    ];
    const daysOptions = [2, 3, 4, 5, 6];
    const levels: ExperienceLevel[] = ["beginner", "intermediate", "advanced"];
    const equipments: EquipmentType[] = [
      "full_gym",
      "dumbbells_home",
      "bodyweight",
    ];

    let count = 0;
    for (const goal of goals) {
      for (const daysPerWeek of daysOptions) {
        for (const level of levels) {
          for (const equipment of equipments) {
            const plan = generateSmartFallbackPlan({
              goal,
              heightCm: 175,
              weightKg: 78,
              daysPerWeek,
              level,
              equipment,
            });
            count += 1;
            assert.equal(plan.days.length, daysPerWeek);
            assert.ok(plan.title.length <= 120);
            assert.ok(plan.description.length <= 400);

            for (const day of plan.days) {
              assert.ok(day.exercises.length >= 3);
              const names = day.exercises.map((e) => e.name);
              assert.equal(
                new Set(names).size,
                names.length,
                `Duplicata encontrada em ${goal}/${daysPerWeek}/${level}/${equipment} -> ${day.name}`,
              );
            }
          }
        }
      }
    }
    assert.equal(count, 225);

    // IMC >= 35 recebe cardio de baixo impacto (sem Burpees/Polichinelo) e aviso de segurança
    const highImcPlan = generateSmartFallbackPlan({
      goal: "fat_loss",
      heightCm: 170,
      weightKg: 120,
      daysPerWeek: 3,
      level: "intermediate",
      equipment: "bodyweight",
    });
    const allExerciseNames = highImcPlan.days
      .flatMap((d) => d.exercises)
      .map((e) => e.name.toLowerCase());
    assert.equal(
      allExerciseNames.some((n) => n.includes("burpee") || n.includes("polichinelo")),
      false,
    );

    // Variação offline gera combinação diferente ao clicar "Gerar outra variação"
    const v0 = generateSmartFallbackPlan({
      goal: "hypertrophy",
      heightCm: 175,
      weightKg: 75,
      daysPerWeek: 3,
      level: "intermediate",
      equipment: "full_gym",
      variation: 0,
    });
    const v1 = generateSmartFallbackPlan({
      goal: "hypertrophy",
      heightCm: 175,
      weightKg: 75,
      daysPerWeek: 3,
      level: "intermediate",
      equipment: "full_gym",
      variation: 1,
    });
    assert.notDeepEqual(
      v0.days[0].exercises.map((e) => e.name),
      v1.days[0].exercises.map((e) => e.name),
    );
  });
});

describe("RBAC — Controle de Acesso por Papéis (ADMIN, PERSONAL, MEMBER)", () => {
  it("atribuiAdminAoPrimeiroUsuarioEMemberAosDemaisERespeitaAdminEmails", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "repup-rbac-init-"));
    const dbPath = path.join(tmpDir, "db.json");
    const prevAdminEmails = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = "chefe@repup.app";
    const repo = new LocalFileRepository({ filePath: dbPath, seedDemoUsers: false });

    try {
      const first = await repo.register({
        displayName: "Primeiro Perfil",
        username: "primeiro",
        email: "primeiro@repup.app",
        password: "Password123",
      });
      const second = await repo.register({
        displayName: "Segundo Perfil",
        username: "segundo",
        email: "segundo@repup.app",
        password: "Password123",
      });
      const fromEnv = await repo.register({
        displayName: "Admin Configurado",
        username: "chefe",
        email: "chefe@repup.app",
        password: "Password123",
      });

      // Com ADMIN_EMAILS definido, o 1º usuário comum entra como MEMBER (Atleta)
      assert.equal(first.role, "MEMBER");
      assert.equal(second.role, "MEMBER");
      assert.equal(fromEnv.role, "ADMIN");

      // Em base vazia SEM ADMIN_EMAILS, o 1º cadastro vira ADMIN local
      delete process.env.ADMIN_EMAILS;
      const tmpLocal = fs.mkdtempSync(path.join(os.tmpdir(), "repup-rbac-empty-"));
      try {
        const localRepo = new LocalFileRepository({
          filePath: path.join(tmpLocal, "db.json"),
          seedDemoUsers: false,
        });
        const localFirst = await localRepo.register({
          displayName: "Local Admin",
          username: "localadmin",
          email: "localadmin@repup.app",
          password: "Password123",
        });
        const localSecond = await localRepo.register({
          displayName: "Local Member",
          username: "localmember",
          email: "localmember@repup.app",
          password: "Password123",
        });
        assert.equal(localFirst.role, "ADMIN");
        assert.equal(localSecond.role, "MEMBER");
      } finally {
        fs.rmSync(tmpLocal, { recursive: true, force: true });
      }
    } finally {
      if (prevAdminEmails === undefined) delete process.env.ADMIN_EMAILS;
      else process.env.ADMIN_EMAILS = prevAdminEmails;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("validaHasRoleERequireRoleLancando403ParaPapelNaoAutorizado", () => {
    const baseUser = {
      id: "u1",
      username: "atleta",
      displayName: "Atleta",
      email: "atleta@repup.app",
      avatarColor: "#D4FF00",
      heightCm: 175,
      weightKg: 75,
      goal: "hypertrophy" as const,
      timezone: "America/Sao_Paulo",
      createdAt: new Date().toISOString(),
    };

    const member = { ...baseUser, role: "MEMBER" as const };
    const personal = { ...baseUser, role: "PERSONAL" as const };
    const admin = { ...baseUser, role: "ADMIN" as const };

    assert.equal(hasRole(member, ["ADMIN"]), false);
    assert.equal(hasRole(personal, ["ADMIN", "PERSONAL"]), true);
    assert.equal(hasRole(admin, ["ADMIN"]), true);

    assert.throws(() => requireRole(member, ["ADMIN"]), (err: unknown) => {
      return err instanceof ForbiddenException && err.statusCode === 403;
    });
    assert.throws(
      () => requireRole(member, ["ADMIN", "PERSONAL"]),
      ForbiddenException,
    );
    assert.throws(() => requireRole(personal, ["ADMIN"]), ForbiddenException);

    assert.doesNotThrow(() => requireRole(personal, ["ADMIN", "PERSONAL"]));
    assert.doesNotThrow(() => requireRole(admin, ["ADMIN"]));
  });

  it("promovePapeisEImpedeRebaixarUltimoAdministrador", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "repup-rbac-role-"));
    const dbPath = path.join(tmpDir, "db.json");
    const repo = new LocalFileRepository({ filePath: dbPath, seedDemoUsers: false });

    try {
      const admin = await repo.register({
        displayName: "Admin Unico",
        username: "admin",
        email: "admin@repup.app",
        password: "Password123",
      });
      const member = await repo.register({
        displayName: "Atleta Base",
        username: "atleta",
        email: "atleta@repup.app",
        password: "Password123",
      });

      // Não pode rebaixar o último ADMIN do sistema
      await assert.rejects(
        () => repo.updateUserRole(admin.id, admin.id, "MEMBER"),
        ConflictException,
      );

      // Promove MEMBER para PERSONAL e depois para ADMIN
      const asPersonal = await repo.updateUserRole(
        admin.id,
        member.id,
        "PERSONAL",
      );
      assert.equal(asPersonal.role, "PERSONAL");

      const asAdmin = await repo.updateUserRole(admin.id, member.id, "ADMIN");
      assert.equal(asAdmin.role, "ADMIN");

      // Agora com 2 admins, o primeiro pode ser rebaixado sem deixar o sistema órfão
      const demoted = await repo.updateUserRole(admin.id, admin.id, "PERSONAL");
      assert.equal(demoted.role, "PERSONAL");

      // Usuário inexistente retorna 404
      await assert.rejects(
        () => repo.updateUserRole(member.id, "id-inexistente", "MEMBER"),
        NotFoundException,
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("permiteAtribuicaoDiretaDePlanilhaEModeracaoAdminApenasEmLogsPublicos", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "repup-rbac-mod-"));
    const dbPath = path.join(tmpDir, "db.json");
    const repo = new LocalFileRepository({ filePath: dbPath, seedDemoUsers: false });

    try {
      const admin = await repo.register({
        displayName: "Admin",
        username: "admin",
        email: "admin@repup.app",
        password: "Password123",
      });
      const personal = await repo.register({
        displayName: "Personal Trainer",
        username: "coach",
        email: "coach@repup.app",
        password: "Password123",
      });
      const athlete = await repo.register({
        displayName: "Atleta",
        username: "atleta",
        email: "atleta@repup.app",
        password: "Password123",
      });

      await repo.updateUserRole(admin.id, personal.id, "PERSONAL");

      const basePlan = await repo.createPlan(personal.id, {
        title: "Bloco Força Base",
        description: "Prescrição semanal",
        goal: "strength",
        visibility: "private",
        source: "manual",
        days: [
          {
            id: "d1",
            name: "Treino A",
            focus: "Superiores",
            estimatedMinutes: 45,
            exercises: [
              {
                id: "e1",
                name: "Supino reto com barra",
                muscleGroup: "Peito",
                sets: 4,
                reps: "6-8",
                restSeconds: 120,
              },
            ],
          },
        ],
      });

      // Personal atribui a ficha diretamente para o atleta
      const assigned = await repo.assignPlanToUser(
        personal.id,
        basePlan.id,
        athlete.id,
      );
      assert.equal(assigned.ownerId, athlete.id);
      assert.equal(assigned.visibility, "private");
      assert.equal(assigned.clonedFromAuthor, personal.displayName);

      const athletePlans = await repo.listPlansForUser(athlete.id);
      assert.equal(athletePlans.myPlans.length, 1);
      assert.equal(athletePlans.myPlans[0].id, assigned.id);

      // Atleta registra 1 treino público no feed e 1 treino privado
      const publicLog = await repo.createWorkoutLog(athlete.id, {
        planId: assigned.id,
        planTitle: assigned.title,
        dayName: "Treino A",
        performedDate: "2026-12-27",
        durationMinutes: 45,
        totalVolumeKg: 2400,
        completedSets: 4,
        totalSets: 4,
        notes: "Treino publicado no feed",
        mood: "strong",
        sharedToFeed: true,
        completedExercises: [],
      });
      const privateLog = await repo.createWorkoutLog(athlete.id, {
        planId: assigned.id,
        planTitle: assigned.title,
        dayName: "Treino A",
        performedDate: "2026-12-27",
        durationMinutes: 30,
        totalVolumeKg: 1500,
        completedSets: 4,
        totalSets: 4,
        notes: "Registro estritamente privado",
        mood: "tired",
        sharedToFeed: false,
        completedExercises: [],
      });

      // Personal (não-admin) não pode excluir log público de outro perfil
      await assert.rejects(
        () => repo.deleteWorkoutLog(personal.id, publicLog.id, "PERSONAL"),
        NotFoundException,
      );

      // Admin NÃO pode excluir log privado de outro perfil (preserva privacidade)
      await assert.rejects(
        () => repo.deleteWorkoutLog(admin.id, privateLog.id, "ADMIN"),
        NotFoundException,
      );

      // Admin pode moderar e remover log público do feed
      await repo.deleteWorkoutLog(admin.id, publicLog.id, "ADMIN");
      const feedAfter = await repo.listFriendsFeed(20);
      assert.equal(
        feedAfter.some((log) => log.id === publicLog.id),
        false,
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("IconRenderer — Ícones PNG do PWA", () => {
  it("geraPngValidoComDimensoesCorretasERejeitaNomeDesconhecido", () => {
    const icon192 = getPwaIconBuffer("icon-192.png");
    assert.ok(icon192);
    // Assinatura oficial PNG: 89 50 4E 47 0D 0A 1A 0A
    assert.deepEqual(
      Array.from(icon192.subarray(0, 8)),
      [137, 80, 78, 71, 13, 10, 26, 10],
    );
    assert.equal(icon192.readUInt32BE(16), 192);
    assert.equal(icon192.readUInt32BE(20), 192);

    const appleIcon = getPwaIconBuffer("apple-touch-icon.png");
    assert.ok(appleIcon);
    assert.equal(appleIcon.readUInt32BE(16), 180);
    assert.equal(appleIcon.readUInt32BE(20), 180);

    assert.equal(getPwaIconBuffer("inexistente.png"), null);
  });
});

describe("WorkoutBlockService — Exercícios Combinados (Bi-set / Tri-set)", () => {
  it("normalizaGrupoERotulaBiSetTriSetEConjugado", () => {
    assert.equal(normalizeSupersetGroup(" a "), "A");
    assert.equal(normalizeSupersetGroup("b1"), undefined);
    assert.equal(normalizeSupersetGroup(""), undefined);
    assert.equal(normalizeSupersetGroup(null), undefined);

    assert.equal(getSupersetLabel(2), "Bi-set");
    assert.equal(getSupersetLabel(3), "Tri-set");
    assert.equal(getSupersetLabel(4), "Conjugado");
  });

  it("agrupaCombinadosPreservandoIndicesOriginaisEOrfaosComoIndividual", () => {
    const blocks = groupExercisesIntoBlocks([
      { id: "e0", name: "Supino reto", supersetGroup: undefined },
      { id: "e1", name: "Face Pull", supersetGroup: "a" },
      { id: "e2", name: "Desenvolvimento", supersetGroup: "B" },
      { id: "e3", name: "Elevação Lateral", supersetGroup: "A" },
      { id: "e4", name: "Pulldown", supersetGroup: "C" },
      { id: "e5", name: "Crucifixo", supersetGroup: "C" },
      { id: "e6", name: "Tríceps Corda", supersetGroup: "C" },
    ]);

    assert.equal(blocks.length, 4);
    assert.equal(blocks[0].kind, "single");
    assert.equal(blocks[0].items[0].index, 0);

    // Grupo A agrupado mesmo com exercício B intercalado, mantendo índices 1 e 3
    assert.equal(blocks[1].kind, "superset");
    assert.equal(blocks[1].group, "A");
    assert.equal(blocks[1].label, "Bi-set");
    assert.deepEqual(
      blocks[1].items.map((item) => item.index),
      [1, 3],
    );

    // B ficou sozinho -> exibido como exercício individual
    assert.equal(blocks[2].kind, "single");
    assert.equal(blocks[2].items[0].index, 2);

    // Grupo C com 3 itens -> Tri-set
    assert.equal(blocks[3].kind, "superset");
    assert.equal(blocks[3].group, "C");
    assert.equal(blocks[3].label, "Tri-set");
    assert.deepEqual(
      blocks[3].items.map((item) => item.index),
      [4, 5, 6],
    );
  });

  it("persisteEClonaPlanilhaComSupersetGroupEDescansoZero", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "repup-superset-"));
    const dbPath = path.join(tmpDir, "db.json");
    const repo = new LocalFileRepository({ filePath: dbPath, seedDemoUsers: false });

    try {
      const coach = await repo.register({
        displayName: "Personal",
        username: "personal",
        email: "personal@repup.app",
        password: "Password123",
      });
      const athlete = await repo.register({
        displayName: "Atleta",
        username: "atleta",
        email: "atleta@repup.app",
        password: "Password123",
      });
      const req = await repo.requestConnection(coach.id, athlete.username, "friend");
      await repo.respondConnection(athlete.id, req.id, "accept");

      const plan = await repo.createPlan(coach.id, {
        title: "Ombro Conjugado",
        description: "Bi-set de deltoides",
        goal: "hypertrophy",
        visibility: "friends",
        source: "manual",
        days: [
          {
            id: "d1",
            name: "Treino A",
            focus: "Ombros",
            estimatedMinutes: 45,
            exercises: [
              {
                id: "e1",
                name: "Face Pull",
                muscleGroup: "Ombros",
                sets: 3,
                reps: "12",
                restSeconds: 0,
                supersetGroup: "A",
              },
              {
                id: "e2",
                name: "Elevação lateral",
                muscleGroup: "Ombros",
                sets: 3,
                reps: "15",
                restSeconds: 60,
                supersetGroup: "A",
              },
            ],
          },
        ],
      });

      assert.equal(plan.days[0].exercises[0].supersetGroup, "A");
      assert.equal(plan.days[0].exercises[0].restSeconds, 0);

      const cloned = await repo.clonePlan(athlete.id, plan.id);
      assert.equal(cloned.days[0].exercises[0].supersetGroup, "A");
      assert.equal(cloned.days[0].exercises[0].restSeconds, 0);
      assert.equal(cloned.days[0].exercises[1].supersetGroup, "A");

      const assigned = await repo.assignPlanToUser(
        coach.id,
        plan.id,
        athlete.id,
      );
      assert.equal(assigned.days[0].exercises[0].supersetGroup, "A");
      assert.equal(assigned.days[0].exercises[0].restSeconds, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("ExerciseCatalog & ProgressService — Padronização estilo Hevy e Evolução", () => {
  it("unificaSinonimosEAcentosNoCatalogoEReservaPersonalizados", () => {
    const byAlias = findCatalogExercise("terra");
    assert.ok(byAlias);
    assert.equal(byAlias.id, "levantamento-terra");

    const id1 = resolveExerciseIdentity("Terra");
    const id2 = resolveExerciseIdentity("Levantamento Terra", "levantamento-terra");
    const id3 = resolveExerciseIdentity("deadlift");
    assert.equal(id1.key, id2.key);
    assert.equal(id2.key, id3.key);
    assert.equal(id1.isStandardized, true);

    const custom1 = resolveExerciseIdentity("Agachamento Zercher");
    const custom2 = resolveExerciseIdentity("agachamento zercher ");
    assert.equal(custom1.isStandardized, false);
    assert.equal(custom1.key, custom2.key);

    const shoulderHits = searchExerciseCatalog("lateral", 5, "Ombros");
    assert.ok(shoulderHits.length >= 1);
    assert.ok(shoulderHits.every((ex) => ex.muscleGroup === "Ombros"));
  });

  it("calculaPr1RmDeltaVolumeEMapaDeUltimaCargaUnificandoNomes", () => {
    assert.equal(calculateEstimated1Rm(100, 1), 100);
    assert.equal(calculateEstimated1Rm(100, 6), 120);
    assert.equal(calculateEstimated1Rm(0, 10), 0);

    const baseLog = (
      id: string,
      performedDate: string,
      exName: string,
      weightKg: number,
      reps: number,
      totalVolumeKg: number,
      catalogId?: string,
    ): WorkoutLog => ({
      id,
      userId: "u1",
      userName: "Atleta",
      userUsername: "atleta",
      userAvatarColor: "#D4FF00",
      planId: "p1",
      planTitle: "ABC",
      dayName: "Costas",
      performedDate,
      durationMinutes: 50,
      totalVolumeKg,
      completedSets: 2,
      totalSets: 2,
      notes: "",
      mood: "strong",
      sharedToFeed: true,
      completedExercises: [
        {
          exerciseId: `ex-${id}`,
          catalogId,
          name: exName,
          muscleGroup: "Costas",
          trackingType: "reps",
          sets: [
            { setNumber: 1, weightKg, reps, completed: true },
            { setNumber: 2, weightKg, reps, completed: true },
          ],
        },
        {
          exerciseId: `cardio-${id}`,
          name: "Prancha abdominal",
          muscleGroup: "Core",
          trackingType: "seconds",
          sets: [{ setNumber: 1, weightKg: 20, reps: 60, completed: true }],
        },
      ],
      kudos: [],
      createdAt: `${performedDate}T18:00:00Z`,
    });

    const logs: WorkoutLog[] = [
      baseLog("1", "2026-12-01", "terra", 80, 8, 1280),
      baseLog("2", "2026-12-08", "Levantamento terra", 100, 6, 1200, "levantamento-terra"),
      baseLog("3", "2026-12-15", "Deadlift", 90, 8, 1440),
    ];

    const report = buildExerciseProgressReport(logs);
    // "terra", "Levantamento terra" e "Deadlift" foram unificados em 1 único exercício; prancha (seconds) ignorada
    assert.equal(report.length, 1);
    const terra = report[0];
    assert.equal(terra.key, "levantamento-terra");
    assert.equal(terra.sessionsCount, 3);
    assert.equal(terra.prWeightKg, 100);
    assert.equal(terra.prDate, "2026-12-08");
    assert.equal(terra.firstMaxKg, 80);
    assert.equal(terra.currentMaxKg, 90);
    assert.equal(terra.deltaKg, 10);
    assert.equal(terra.deltaPct, 13);
    assert.equal(terra.best1RmKg, 120);

    const lastMap = getLastExercisePerformanceMap(logs);
    const lastTerra = lastMap.get("levantamento-terra");
    assert.ok(lastTerra);
    assert.equal(lastTerra.maxWeightKg, 90);
    assert.equal(lastTerra.reps, 8);
    assert.equal(lastTerra.prWeightKg, 100);

    const volSeries = buildOverallVolumeSeries(logs, 10);
    assert.equal(volSeries.length, 3);
    assert.equal(volSeries[2].volumeKg, 1440);
  });

  it("separaDuasSessoesNoMesmoDiaEOrdenaPorHorarioSemFundirCargas", () => {
    const makeLog = (
      id: string,
      createdAt: string,
      weightKg: number,
      totalVolumeKg: number,
    ): WorkoutLog => ({
      id,
      userId: "u1",
      userName: "Atleta",
      userUsername: "atleta",
      userAvatarColor: "#D4FF00",
      planId: "p1",
      planTitle: "Planilha A",
      dayName: "Treino 1",
      performedDate: "2026-12-27",
      durationMinutes: 45,
      totalVolumeKg,
      completedSets: 3,
      totalSets: 3,
      notes: "",
      mood: "strong",
      sharedToFeed: true,
      completedExercises: [
        {
          exerciseId: "ex-1",
          name: "Crucifixo inverso halteres",
          muscleGroup: "Ombros",
          trackingType: "reps",
          sets: [
            { setNumber: 1, weightKg, reps: 8, completed: true },
            { setNumber: 2, weightKg, reps: 8, completed: true },
            { setNumber: 3, weightKg, reps: 8, completed: true },
          ],
        },
      ],
      kudos: [],
      createdAt,
    });

    const sameDayLogs: WorkoutLog[] = [
      makeLog("log-2", "2026-12-27T10:05:00Z", 12, 288),
      makeLog("log-1", "2026-12-27T10:00:00Z", 10, 240),
    ];

    const report = buildExerciseProgressReport(sameDayLogs);
    assert.equal(report.length, 1);
    const ex = report[0];
    assert.equal(ex.sessionsCount, 2);
    assert.equal(ex.points.length, 2);
    assert.equal(ex.points[0].logId, "log-1");
    assert.equal(ex.points[0].maxWeightKg, 10);
    assert.equal(ex.points[1].logId, "log-2");
    assert.equal(ex.points[1].maxWeightKg, 12);
    assert.equal(ex.firstMaxKg, 10);
    assert.equal(ex.currentMaxKg, 12);
    assert.equal(ex.prWeightKg, 12);
    assert.equal(ex.deltaKg, 2);
    assert.equal(ex.deltaPct, 20);

    const volSeries = buildOverallVolumeSeries(sameDayLogs, 10);
    assert.equal(volSeries.length, 2);
    assert.equal(volSeries[0].volumeKg, 240);
    assert.equal(volSeries[1].volumeKg, 288);
  });
});

describe("Conexões, Grupos de Amigos e Acompanhamento de Personal", () => {
  it("gerenciaAmizadesVinculoPersonalNiveisDeAcessoEGruposSeparados", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "repup-social-"));
    const dbPath = path.join(tmpDir, "db.json");
    const repo = new LocalFileRepository({ filePath: dbPath, seedDemoUsers: false });

    try {
      const admin = await repo.register({
        email: "admin@repup.test",
        password: "Password123!",
        displayName: "Admin Teste",
        username: "admin_t",
      });
      const coach = await repo.register({
        email: "coach@repup.test",
        password: "Password123!",
        displayName: "Personal Teste",
        username: "coach_t",
      });
      await repo.updateUserRole(admin.id, coach.id, "PERSONAL");

      const alice = await repo.register({
        email: "alice@repup.test",
        password: "Password123!",
        displayName: "Alice Teste",
        username: "alice_t",
      });
      const bob = await repo.register({
        email: "bob@repup.test",
        password: "Password123!",
        displayName: "Bob Teste",
        username: "bob_t",
      });
      const stranger = await repo.register({
        email: "stranger@repup.test",
        password: "Password123!",
        displayName: "Estranho Teste",
        username: "stranger_t",
      });

      // MEMBER não pode enviar solicitação coach_student
      await assert.rejects(
        () => repo.requestConnection(alice.id, bob.username, "coach_student"),
        ForbiddenException,
      );

      // Pedido cruzado de amizade aceita automaticamente
      await repo.requestConnection(alice.id, bob.username, "friend");
      const autoAccepted = await repo.requestConnection(
        bob.id,
        alice.username,
        "friend",
      );
      assert.equal(autoAccepted.status, "accepted");

      // Personal solicita vínculo com Alice e ela aceita
      const coachReq = await repo.requestConnection(
        coach.id,
        alice.username,
        "coach_student",
      );
      assert.equal(coachReq.status, "pending");
      const coachAcc = await repo.respondConnection(
        alice.id,
        coachReq.id,
        "accept",
      );
      assert.equal(coachAcc?.status, "accepted");

      // Alice cria 1 ficha privada e 1 ficha para amigos; 1 log privado e 1 público
      await repo.createPlan(alice.id, {
        title: "Ficha Privada Alice",
        description: "Privada",
        goal: "hypertrophy",
        visibility: "private",
        source: "manual",
        days: [
          {
            id: "d1",
            name: "Dia A",
            focus: "Peito",
            estimatedMinutes: 45,
            exercises: [
              {
                id: "e1",
                name: "Supino reto",
                muscleGroup: "Peito",
                sets: 4,
                reps: "8-10",
                restSeconds: 90,
              },
            ],
          },
        ],
      });
      await repo.createPlan(alice.id, {
        title: "Ficha Amigos Alice",
        description: "Compartilhada",
        goal: "strength",
        visibility: "friends",
        source: "manual",
        days: [
          {
            id: "d2",
            name: "Dia B",
            focus: "Costas",
            estimatedMinutes: 50,
            exercises: [
              {
                id: "e2",
                name: "Remada curvada",
                muscleGroup: "Costas",
                sets: 4,
                reps: "8-10",
                restSeconds: 90,
              },
            ],
          },
        ],
      });
      await repo.createWorkoutLog(alice.id, {
        planTitle: "Ficha Privada Alice",
        dayName: "Dia A",
        performedDate: "2026-12-27",
        durationMinutes: 40,
        totalVolumeKg: 2000,
        completedSets: 4,
        totalSets: 4,
        notes: "Privado",
        mood: "strong",
        sharedToFeed: false,
        completedExercises: [],
      });
      await repo.createWorkoutLog(alice.id, {
        planTitle: "Ficha Amigos Alice",
        dayName: "Dia B",
        performedDate: "2026-12-27",
        durationMinutes: 45,
        totalVolumeKg: 2500,
        completedSets: 4,
        totalSets: 4,
        notes: "Público",
        mood: "fire",
        sharedToFeed: true,
        completedExercises: [],
      });

      // Estranho não consegue abrir perfil nem vê feed/planilhas de Alice
      await assert.rejects(
        () => repo.getMemberProfileDetail(stranger.id, alice.id),
        NotFoundException,
      );
      const strangerFeed = await repo.listFriendsFeed(30, stranger.id);
      assert.equal(strangerFeed.length, 0);
      const strangerPlans = await repo.listPlansForUser(stranger.id);
      assert.equal(strangerPlans.sharedWithMe.length, 0);

      // Amigo (Bob) vê apenas accessLevel "friend", fichas compartilhadas e logs públicos (sem allLogs)
      const bobView = await repo.getMemberProfileDetail(bob.id, alice.id);
      assert.equal(bobView.accessLevel, "friend");
      assert.equal(bobView.plans.length, 1);
      assert.equal(bobView.plans[0].title, "Ficha Amigos Alice");
      assert.equal(bobView.recentLogs.length, 1);
      assert.equal(bobView.allLogs, undefined);

      // Personal (coach) vê accessLevel "full": todas as planilhas, todos os logs e allLogs
      const coachView = await repo.getMemberProfileDetail(coach.id, alice.id);
      assert.equal(coachView.accessLevel, "full");
      assert.equal(coachView.plans.length, 2);
      assert.equal(coachView.recentLogs.length, 2);
      assert.equal(coachView.allLogs?.length, 2);

      // Grupos separados: Grupo 1 (Alice + Bob), Grupo 2 (Stranger)
      const g1 = await repo.createGroup(alice.id, {
        name: "Turma da Manhã",
        initialMemberIds: [bob.id, stranger.id], // stranger não está conectado -> ignorado
      });
      assert.deepEqual(g1.memberIds.sort(), [alice.id, bob.id].sort());

      const g2 = await repo.createGroup(stranger.id, {
        name: "Turma da Noite",
      });
      assert.deepEqual(g2.memberIds, [stranger.id]);

      const bobGroups = await repo.listGroupsForUser(bob.id);
      assert.equal(bobGroups.length, 1);
      assert.equal(bobGroups[0].id, g1.id);

      // Entrar via inviteCode em g2
      const joined = await repo.joinGroupByCode(bob.id, g2.inviteCode);
      assert.equal(joined.id, g2.id);
      assert.equal(joined.members.length, 2);

      // Remover membro e excluir grupo
      await repo.removeGroupMember(stranger.id, g2.id, bob.id);
      const bobGroupsAfterLeave = await repo.listGroupsForUser(bob.id);
      assert.equal(bobGroupsAfterLeave.length, 1);

      await repo.deleteGroup(alice.id, g1.id);
      const aliceGroups = await repo.listGroupsForUser(alice.id);
      assert.equal(aliceGroups.length, 0);

      // Desfazer amizade
      await repo.removeConnection(alice.id, autoAccepted.id);
      await assert.rejects(
        () => repo.getMemberProfileDetail(bob.id, alice.id),
        NotFoundException,
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("OfflineStore — Cache Local e Fila de Sincronização Offline", () => {
  function createMemoryStorage(): StorageLike {
    const map = new Map<string, string>();
    return {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v);
      },
      removeItem: (k) => {
        map.delete(k);
      },
    };
  }

  const baseUser = {
    id: "u-off-1",
    email: "atleta@repup.app",
    username: "atleta_off",
    displayName: "Atleta Offline",
    avatarColor: "#D4FF00",
    heightCm: 175,
    weightKg: 75,
    goal: "hypertrophy" as const,
    role: "MEMBER" as const,
    timezone: "America/Sao_Paulo",
    createdAt: "2026-12-27T12:00:00Z",
  };

  const baseCaps = {
    storageMode: "supabase" as const,
    aiMode: "gemini" as const,
    geminiModel: "gemini-2.5-flash",
  };

  it("salvaSessaoESnapshotIsoladosPorUsuario", () => {
    const store = createMemoryStorage();
    saveOfflineSession(baseUser, baseCaps, store);
    assert.equal(loadOfflineSession(store)?.user.id, "u-off-1");

    saveOfflineSnapshot(
      "u-off-1",
      {
        myPlans: [],
        sharedWithMe: [],
        myLogs: [],
        friendsFeed: [],
        friends: [],
        allUsers: [],
        connections: { accepted: [], incoming: [], outgoing: [] },
        groups: [],
      },
      store,
    );

    assert.ok(loadOfflineSnapshot("u-off-1", store));
    assert.equal(loadOfflineSnapshot("u-outro", store), null);

    clearOfflineSession(store);
    assert.equal(loadOfflineSession(store), null);
  });

  it("enfileiraMesclaNoStreakESincronizaFifoTratandoRede401E400", async () => {
    const store = createMemoryStorage();
    const makePayload = (dayName: string) => ({
      planId: null,
      planTitle: "Treino Offline",
      dayName,
      performedDate: "2026-12-27",
      today: "2026-12-27",
      durationMinutes: 45,
      totalVolumeKg: 1200,
      completedSets: 3,
      totalSets: 3,
      notes: "",
      mood: "strong" as const,
      sharedToFeed: true,
      completedExercises: [],
    });

    enqueuePendingWorkout(baseUser, makePayload("Treino 1"), store);
    enqueuePendingWorkout(baseUser, makePayload("Treino 2"), store);

    const pending = loadPendingWorkouts(baseUser.id, store);
    assert.equal(pending.length, 2);

    const merged = mergeLogsWithPending([], pending);
    assert.equal(merged.length, 2);
    const streak = calculateStreakStats(merged, "2026-12-27");
    assert.equal(streak.currentStreak, 1);
    assert.equal(streak.trainedToday, true);
    assert.equal(streak.totalWorkouts, 2);

    // Erro de rede preserva toda a fila
    const netFail = await flushPendingWorkouts(baseUser.id, {
      storage: store,
      today: "2026-12-27",
      fetchFn: async () => {
        throw new Error("offline");
      },
    });
    assert.equal(netFail.networkFailed, true);
    assert.equal(netFail.syncedCount, 0);
    assert.equal(netFail.remaining.length, 2);

    // 401 pausa sem apagar a fila
    const authFail = await flushPendingWorkouts(baseUser.id, {
      storage: store,
      today: "2026-12-27",
      fetchFn: async () => new Response("{}", { status: 401 }),
    });
    assert.equal(authFail.authExpired, true);
    assert.equal(authFail.remaining.length, 2);

    // 1º item retorna 201 (removido FIFO) e 2º retorna 400 (grava lastError e permanece)
    const sentNames: string[] = [];
    const mixed = await flushPendingWorkouts(baseUser.id, {
      storage: store,
      today: "2026-12-27",
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as { dayName: string };
        sentNames.push(body.dayName);
        if (body.dayName === "Treino 1") {
          return new Response("{}", { status: 201 });
        }
        return new Response(JSON.stringify({ erro: "Data inválida." }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      },
    });
    assert.deepEqual(sentNames, ["Treino 1", "Treino 2"]);
    assert.equal(mixed.syncedCount, 1);
    assert.equal(mixed.remaining.length, 1);
    assert.equal(mixed.remaining[0].lastError, "Data inválida.");

    // Próximo flush não entra em loop no item com lastError
    let retried = false;
    await flushPendingWorkouts(baseUser.id, {
      storage: store,
      today: "2026-12-27",
      fetchFn: async () => {
        retried = true;
        return new Response("{}", { status: 201 });
      },
    });
    assert.equal(retried, false);
  });
});

describe("PhotoStorage — Fotos de Evolução e Privacidade", () => {
  it("validaAssinaturaDeImagemEBloqueiaPathTraversalOuOutroUsuario", () => {
    const jpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
    ]);
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    ]);
    const webp = Buffer.concat([
      Buffer.from("RIFF", "ascii"),
      Buffer.from([0x24, 0x00, 0x00, 0x00]),
      Buffer.from("WEBP", "ascii"),
    ]);
    const fakeSvg = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>");

    assert.equal(validateImageSignature(jpeg)?.ext, "jpg");
    assert.equal(validateImageSignature(png)?.ext, "png");
    assert.equal(validateImageSignature(webp)?.ext, "webp");
    assert.equal(validateImageSignature(fakeSvg), null);

    const uuid = "11111111-2222-3333-4444-555555555555";
    assert.equal(isValidOwnedPhotoPath("user_a", `user_a/${uuid}.webp`), true);
    assert.equal(isValidOwnedPhotoPath("user_a", `user_b/${uuid}.webp`), false);
    assert.equal(isValidOwnedPhotoPath("user_a", `../user_a/${uuid}.webp`), false);
  });

  it("respeitaPrivacidadePadraoDaFotoBloqueiaIdorEFazUploadOffline", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "repup-photo-"));
    const dbPath = path.join(tmpDir, "db.json");
    const repo = new LocalFileRepository({ filePath: dbPath, seedDemoUsers: false });

    try {
      const alice = await repo.register({
        email: "alice@photo.test",
        password: "Password123!",
        displayName: "Alice Foto",
        username: "alice_f",
      });
      const bob = await repo.register({
        email: "bob@photo.test",
        password: "Password123!",
        displayName: "Bob Foto",
        username: "bob_f",
      });
      const stranger = await repo.register({
        email: "stranger@photo.test",
        password: "Password123!",
        displayName: "Estranho",
        username: "stranger_f",
      });

      const req = await repo.requestConnection(alice.id, bob.username, "friend");
      await repo.respondConnection(bob.id, req.id, "accept");

      const alicePhoto = `${alice.id}/11111111-2222-3333-4444-555555555555.webp`;
      const bobPhoto = `${bob.id}/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.webp`;

      // IDOR: Alice não pode anexar caminho pertencente ao Bob
      await assert.rejects(
        () =>
          repo.createWorkoutLog(alice.id, {
            planTitle: "Ficha A",
            dayName: "Treino 1",
            performedDate: "2026-12-27",
            durationMinutes: 45,
            totalVolumeKg: 1000,
            completedSets: 3,
            totalSets: 3,
            notes: "",
            mood: "strong",
            sharedToFeed: true,
            photoPath: bobPhoto,
            photoSharedToFeed: true,
            completedExercises: [],
          }),
        ValidationException,
      );

      // Foto privada por padrão (photoSharedToFeed = false) mesmo com log no feed
      const privatePhotoLog = await repo.createWorkoutLog(alice.id, {
        planTitle: "Ficha A",
        dayName: "Treino Privado Foto",
        performedDate: "2026-12-27",
        durationMinutes: 45,
        totalVolumeKg: 1000,
        completedSets: 3,
        totalSets: 3,
        notes: "",
        mood: "strong",
        sharedToFeed: true,
        photoPath: alicePhoto,
        photoSharedToFeed: false,
        completedExercises: [],
      });
      assert.ok(privatePhotoLog.photoUrl);

      // Dono acessa; amigo e estranho NÃO acessam
      assert.ok(await repo.getWorkoutLogPhotoAccess(alice.id, privatePhotoLog.id));
      assert.equal(await repo.getWorkoutLogPhotoAccess(bob.id, privatePhotoLog.id), null);
      assert.equal(
        await repo.getWorkoutLogPhotoAccess(stranger.id, privatePhotoLog.id),
        null,
      );

      // No feed do Bob, photoUrl deve vir null
      const bobFeedPriv = await repo.listFriendsFeed(20, bob.id);
      assert.equal(bobFeedPriv[0].photoUrl, null);

      // Foto compartilhada no feed (photoSharedToFeed = true)
      const sharedPhotoLog = await repo.createWorkoutLog(alice.id, {
        planTitle: "Ficha A",
        dayName: "Treino Público Foto",
        performedDate: "2026-12-27",
        durationMinutes: 45,
        totalVolumeKg: 1200,
        completedSets: 3,
        totalSets: 3,
        notes: "",
        mood: "fire",
        sharedToFeed: true,
        photoPath: alicePhoto,
        photoSharedToFeed: true,
        completedExercises: [],
      });
      assert.ok(await repo.getWorkoutLogPhotoAccess(bob.id, sharedPhotoLog.id));
      assert.equal(
        await repo.getWorkoutLogPhotoAccess(stranger.id, sharedPhotoLog.id),
        null,
      );

      const bobFeedPub = await repo.listFriendsFeed(20, bob.id);
      assert.equal(bobFeedPub[0].photoUrl, `/api/workouts/photos/${sharedPhotoLog.id}`);

      // OfflineStore: envia upload da foto antes de gravar o treino
      const storeMap = new Map<string, string>();
      const store: StorageLike = {
        getItem: (k) => storeMap.get(k) ?? null,
        setItem: (k, v) => {
          storeMap.set(k, v);
        },
        removeItem: (k) => {
          storeMap.delete(k);
        },
      };
      enqueuePendingWorkout(
        alice,
        {
          planId: null,
          planTitle: "Offline",
          dayName: "Treino Offline Foto",
          performedDate: "2026-12-27",
          today: "2026-12-27",
          durationMinutes: 40,
          totalVolumeKg: 800,
          completedSets: 2,
          totalSets: 2,
          notes: "",
          mood: "strong",
          sharedToFeed: true,
          photoSharedToFeed: false,
          offlinePhotoDataUrl: "data:image/webp;base64,UklGRhIAAABXRUJQ",
          completedExercises: [],
        },
        store,
      );

      const calls: string[] = [];
      let sentPhotoPath: string | null = null;
      const flushed = await flushPendingWorkouts(alice.id, {
        storage: store,
        today: "2026-12-27",
        fetchFn: async (url, init) => {
          calls.push(String(url));
          if (String(url) === "/api/workouts/photos") {
            return new Response(JSON.stringify({ photoPath: alicePhoto }), {
              status: 201,
              headers: { "Content-Type": "application/json" },
            });
          }
          const body = JSON.parse(String(init?.body)) as { photoPath?: string | null };
          sentPhotoPath = body.photoPath || null;
          return new Response("{}", { status: 201 });
        },
      });
      assert.deepEqual(calls, ["/api/workouts/photos", "/api/workouts/logs"]);
      assert.equal(sentPhotoPath, alicePhoto);
      assert.equal(flushed.syncedCount, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
