"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  Clock,
  Image as ImageIcon,
  Link2,
  Minus,
  Plus,
  SkipForward,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { MOOD_META } from "@/domain/constants";
import { resolveExerciseIdentity } from "@/domain/exerciseCatalog";
import type {
  CompletedExerciseLog,
  ExerciseTrackingType,
  StreakStats,
  WorkoutDay,
  WorkoutLog,
  WorkoutMood,
  WorkoutPlan,
} from "@/domain/types";
import {
  ClearOnFocusInput,
  propagateSetWeight,
} from "@/components/SmartInputs";
import { useBodyScrollLock, useWakeLock } from "@/hooks/useMobileUx";
import {
  blobToDataUrl,
  compressWorkoutPhoto,
  type CompressedPhotoResult,
} from "@/services/ImageCompressor";
import { parseBrNumber } from "@/services/ImcService";
import type { OfflineWorkoutPayload } from "@/services/OfflineStore";
import { getLastExercisePerformanceMap } from "@/services/ProgressService";
import { formatDatePtBr, getLocalDateString } from "@/services/StreakService";
import { groupExercisesIntoBlocks } from "@/services/WorkoutBlockService";

interface ActiveWorkoutModalProps {
  userId: string;
  plan: WorkoutPlan;
  day: WorkoutDay;
  previousLogs?: WorkoutLog[];
  onClose: () => void;
  onSaveOffline?: (payload: OfflineWorkoutPayload) => StreakStats;
  onCompleted: (newStreak: StreakStats) => Promise<void>;
}

interface EditableSet {
  setNumber: number;
  reps: string;
  weightKg: string;
  completed: boolean;
  isExtra?: boolean;
  manualWeightEdited?: boolean;
}

interface EditableExercise {
  exerciseId: string;
  catalogId?: string;
  name: string;
  muscleGroup: string;
  trackingType: ExerciseTrackingType;
  targetLabel: string;
  restSeconds: number;
  notes?: string;
  supersetGroup?: string;
  sets: EditableSet[];
}

function detectTrackingType(repsStr: string): ExerciseTrackingType {
  if (/min/i.test(repsStr)) return "minutes";
  if (/(seg|\ds\b)/i.test(repsStr)) return "seconds";
  return "reps";
}

function parseDefaultNumber(repsStr: string): string {
  const match = repsStr.match(/\d+/);
  return match ? match[0] : "10";
}

function formatElapsedHms(sec: number): string {
  const hours = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function formatRestMs(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

// Sinal sonoro curto via Web Audio API + vibração ao encerrar o descanso
function triggerRestCompleteCue(): void {
  try {
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      navigator.vibrate?.([180, 90, 180]);
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Ignora se autoplay estiver bloqueado no dispositivo
  }
}

export const ActiveWorkoutModal: React.FC<ActiveWorkoutModalProps> = ({
  userId,
  plan,
  day,
  previousLogs = [],
  onClose,
  onSaveOffline,
  onCompleted,
}) => {
  const draftKey = `repup:draft:${userId}:${plan.id}:${day.id}`;

  const lastPerfMap = useMemo(
    () => getLastExercisePerformanceMap(previousLogs),
    [previousLogs],
  );

  const startedAtRef = useRef<number>(Date.now());
  const [startedDate] = useState<string>(() => getLocalDateString());
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [restEndsAt, setRestEndsAt] = useState<number | null>(null);
  const [restSecondsLeft, setRestSecondsLeft] = useState(0);
  const [restDoneBanner, setRestDoneBanner] = useState(false);

  const [exercises, setExercises] = useState<EditableExercise[]>(() => {
    // Tenta restaurar rascunho em andamento salvo localmente
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(draftKey);
        if (raw) {
          const parsed = JSON.parse(raw) as {
            startedAt: number;
            exercises: EditableExercise[];
          };
          if (Array.isArray(parsed.exercises) && parsed.exercises.length > 0) {
            startedAtRef.current = parsed.startedAt || Date.now();
            return parsed.exercises;
          }
        }
      } catch {
        // Ignora rascunho corrompido
      }
    }

    return day.exercises.map((ex) => {
      const trackingType = detectTrackingType(ex.reps);
      const defaultNum = parseDefaultNumber(ex.reps);
      const identity = resolveExerciseIdentity(
        ex.name,
        ex.catalogId,
        ex.muscleGroup,
      );
      const prevPerf = lastPerfMap.get(identity.key);
      const defaultWeight =
        ex.suggestedWeightKg !== undefined
          ? String(ex.suggestedWeightKg)
          : prevPerf && prevPerf.maxWeightKg > 0
            ? String(prevPerf.maxWeightKg)
            : "0";
      return {
        exerciseId: ex.id,
        catalogId: ex.catalogId ?? identity.catalogId,
        name: ex.name,
        muscleGroup: ex.muscleGroup,
        trackingType,
        targetLabel: `${ex.sets}x${ex.reps}`,
        restSeconds: ex.restSeconds,
        notes: ex.notes,
        supersetGroup: ex.supersetGroup,
        sets: Array.from({ length: ex.sets }, (_, i) => ({
          setNumber: i + 1,
          reps: defaultNum,
          weightKg: defaultWeight,
          completed: false,
        })),
      };
    });
  });

  const [finishStep, setFinishStep] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [mood, setMood] = useState<WorkoutMood>("fire");
  const [notes, setNotes] = useState("");
  const [sharedToFeed, setSharedToFeed] = useState(true);
  const [selectedPhoto, setSelectedPhoto] =
    useState<CompressedPhotoResult | null>(null);
  const [photoSharedToFeed, setPhotoSharedToFeed] = useState(false);
  const [compressingPhoto, setCompressingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const repsInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [useStartDateOnCrossMidnight, setUseStartDateOnCrossMidnight] =
    useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [celebrationStreak, setCelebrationStreak] =
    useState<StreakStats | null>(null);
  const [savedOffline, setSavedOffline] = useState(false);

  useBodyScrollLock(true);
  useWakeLock(!celebrationStreak);

  useEffect(() => {
    return () => {
      if (selectedPhoto?.previewUrl) {
        URL.revokeObjectURL(selectedPhoto.previewUrl);
      }
    };
  }, [selectedPhoto?.previewUrl]);

  const handlePhotoPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoError("");
    setCompressingPhoto(true);
    try {
      const compressed = await compressWorkoutPhoto(file, 1080);
      setSelectedPhoto((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return compressed;
      });
    } catch (err) {
      setPhotoError(
        err instanceof Error
          ? err.message
          : "Não foi possível processar a imagem.",
      );
    } finally {
      setCompressingPhoto(false);
    }
  };

  const handleRemovePhoto = () => {
    setSelectedPhoto((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    setPhotoSharedToFeed(false);
    setPhotoError("");
  };

  // Salva rascunho automaticamente para proteger contra refresh acidental
  useEffect(() => {
    if (celebrationStreak) return;
    try {
      localStorage.setItem(
        draftKey,
        JSON.stringify({ startedAt: startedAtRef.current, exercises }),
      );
    } catch {
      // Ignora indisponibilidade de storage
    }
  }, [draftKey, exercises, celebrationStreak]);

  // Relógios baseados em Date.now() (não congelam quando a tela bloqueia)
  useEffect(() => {
    if (celebrationStreak) return;
    const tick = () => {
      setElapsedSeconds(
        Math.max(0, Math.floor((Date.now() - startedAtRef.current) / 1000)),
      );
      if (restEndsAt !== null) {
        const remaining = Math.ceil((restEndsAt - Date.now()) / 1000);
        if (remaining <= 0) {
          setRestEndsAt(null);
          setRestSecondsLeft(0);
          setRestDoneBanner(true);
          triggerRestCompleteCue();
        } else {
          setRestSecondsLeft(remaining);
        }
      }
    };

    tick();
    const id = setInterval(tick, 500);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [restEndsAt, celebrationStreak]);

  useEffect(() => {
    if (!restDoneBanner) return;
    const id = setTimeout(() => setRestDoneBanner(false), 5000);
    return () => clearTimeout(id);
  }, [restDoneBanner]);

  const { completedSets, totalSets, totalVolumeKg } = useMemo(() => {
    let done = 0;
    let total = 0;
    let vol = 0;
    for (const ex of exercises) {
      for (const s of ex.sets) {
        total += 1;
        if (s.completed) {
          done += 1;
          // Exercícios baseados em tempo não inflam tonelagem
          if (ex.trackingType === "reps") {
            const w = parseBrNumber(s.weightKg);
            const r = parseBrNumber(s.reps);
            if (Number.isFinite(w) && Number.isFinite(r) && w > 0 && r > 0) {
              vol += w * r;
            }
          }
        }
      }
    }
    return {
      completedSets: done,
      totalSets: total,
      totalVolumeKg: Math.round(vol),
    };
  }, [exercises]);

  const progressPct =
    totalSets > 0 ? Math.round((completedSets / totalSets) * 100) : 0;

  const adjustRestTimer = (deltaSeconds: number) => {
    const baseEndsAt = restEndsAt ?? Date.now();
    const nextEndsAt = baseEndsAt + deltaSeconds * 1000;
    const remaining = Math.ceil((nextEndsAt - Date.now()) / 1000);
    if (remaining <= 0) {
      setRestEndsAt(null);
      setRestSecondsLeft(0);
      setRestDoneBanner(true);
      triggerRestCompleteCue();
    } else {
      setRestDoneBanner(false);
      setRestEndsAt(nextEndsAt);
      setRestSecondsLeft(remaining);
    }
  };

  // Updater puro (dispara timer de descanso fora do callback do setState)
  const toggleSet = (exIdx: number, setIdx: number) => {
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
    ) {
      document.activeElement.blur();
    }

    const targetEx = exercises[exIdx];
    const targetSet = targetEx?.sets[setIdx];
    if (!targetEx || !targetSet) return;
    const willComplete = !targetSet.completed;

    setExercises((prev) =>
      prev.map((ex, i) =>
        i !== exIdx
          ? ex
          : {
              ...ex,
              sets: ex.sets.map((s, j) =>
                j === setIdx ? { ...s, completed: willComplete } : s,
              ),
            },
      ),
    );

    if (willComplete && targetEx.restSeconds > 0) {
      setRestDoneBanner(false);
      setRestEndsAt(Date.now() + targetEx.restSeconds * 1000);
      setRestSecondsLeft(targetEx.restSeconds);
    }
  };

  const updateSetField = (
    exIdx: number,
    setIdx: number,
    field: "weightKg" | "reps",
    value: string,
    isUserInput = true,
  ) => {
    setExercises((prev) =>
      prev.map((ex, i) => {
        if (i !== exIdx) return ex;
        if (field === "weightKg") {
          return {
            ...ex,
            sets: propagateSetWeight(ex.sets, setIdx, value, isUserInput),
          };
        }
        return {
          ...ex,
          sets: ex.sets.map((s, j) =>
            j === setIdx ? { ...s, reps: value } : s,
          ),
        };
      }),
    );
  };

  const addExtraSet = (exIdx: number) => {
    setExercises((prev) =>
      prev.map((ex, i) => {
        if (i !== exIdx) return ex;
        const last = ex.sets[ex.sets.length - 1];
        return {
          ...ex,
          sets: [
            ...ex.sets,
            {
              setNumber: ex.sets.length + 1,
              reps: last?.reps ?? "10",
              weightKg: last?.weightKg ?? "0",
              completed: false,
              isExtra: true,
              manualWeightEdited: false,
            },
          ],
        };
      }),
    );
  };

  const removeExtraSet = (exIdx: number, setIdx: number) => {
    setExercises((prev) =>
      prev.map((ex, i) =>
        i !== exIdx
          ? ex
          : {
              ...ex,
              sets: ex.sets
                .filter((_, j) => j !== setIdx)
                .map((s, idx) => ({ ...s, setNumber: idx + 1 })),
            },
      ),
    );
  };

  const handleRequestClose = () => {
    if (completedSets > 0 || elapsedSeconds > 30) {
      setDiscardConfirmOpen(true);
    } else {
      localStorage.removeItem(draftKey);
      onClose();
    }
  };

  const handleConfirmDiscard = () => {
    localStorage.removeItem(draftKey);
    onClose();
  };

  const nowTodayStr = getLocalDateString();
  const crossedMidnight = nowTodayStr !== startedDate;

  const handleConfirmFinish = async () => {
    if (completedSets === 0) {
      setSaveError("Marque pelo menos 1 série concluída antes de finalizar.");
      return;
    }

    setSaving(true);
    setSaveError("");

    const completedExercises: CompletedExerciseLog[] = exercises
      .map((ex) => ({
        exerciseId: ex.exerciseId,
        catalogId: ex.catalogId,
        name: ex.name,
        muscleGroup: ex.muscleGroup,
        trackingType: ex.trackingType,
        sets: ex.sets
          .filter((s) => s.completed)
          .map((s) => ({
            setNumber: s.setNumber,
            reps: Math.max(0, Math.round(parseBrNumber(s.reps) || 0)),
            weightKg: Math.max(
              0,
              Number((parseBrNumber(s.weightKg) || 0).toFixed(1)),
            ),
            completed: true,
          })),
      }))
      .filter((ex) => ex.sets.length > 0);

    const performedDate =
      crossedMidnight && useStartDateOnCrossMidnight
        ? startedDate
        : nowTodayStr;

    const durationMinutes = Math.max(1, Math.round(elapsedSeconds / 60));
    const saveOfflineWithPhoto = async (
      basePayload: OfflineWorkoutPayload,
    ) => {
      if (!onSaveOffline) return null;
      let offlinePhotoDataUrl: string | null = null;
      if (selectedPhoto && selectedPhoto.blob.size <= 350 * 1024) {
        offlinePhotoDataUrl = await blobToDataUrl(selectedPhoto.blob).catch(
          () => null,
        );
      }
      const offlineStreak = onSaveOffline({
        ...basePayload,
        photoPath: null,
        photoSharedToFeed: Boolean(offlinePhotoDataUrl && photoSharedToFeed),
        offlinePhotoDataUrl,
      });
      localStorage.removeItem(draftKey);
      setSavedOffline(true);
      setCelebrationStreak(offlineStreak);
      await onCompleted(offlineStreak);
      return offlineStreak;
    };

    const payload: OfflineWorkoutPayload = {
      planId: plan.id,
      planTitle: plan.title,
      dayName: day.name,
      performedDate,
      today: nowTodayStr,
      durationMinutes,
      totalVolumeKg,
      completedSets,
      totalSets,
      notes: notes.trim(),
      mood,
      sharedToFeed,
      photoPath: null,
      photoSharedToFeed: Boolean(selectedPhoto && photoSharedToFeed),
      completedExercises,
    };

    if (typeof navigator !== "undefined" && !navigator.onLine && onSaveOffline) {
      await saveOfflineWithPhoto(payload);
      setSaving(false);
      return;
    }

    try {
      let uploadedPhotoPath: string | null = null;
      if (selectedPhoto) {
        const formData = new FormData();
        formData.append("file", selectedPhoto.file);
        const upRes = await fetch("/api/workouts/photos", {
          method: "POST",
          body: formData,
        });
        const upData = await upRes.json().catch(() => ({}));
        if (!upRes.ok) {
          setSaveError(
            upData.erro ||
              upData.error ||
              "Não foi possível enviar a foto de evolução.",
          );
          return;
        }
        uploadedPhotoPath = upData.photoPath || null;
      }

      const res = await fetch("/api/workouts/logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          photoPath: uploadedPhotoPath,
          photoSharedToFeed: Boolean(uploadedPhotoPath && photoSharedToFeed),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveError(
          data.erro || data.error || "Não foi possível registrar seu treino.",
        );
        return;
      }

      localStorage.removeItem(draftKey);
      if (data.streak) {
        setSavedOffline(false);
        setCelebrationStreak(data.streak);
        await onCompleted(data.streak);
      } else {
        onClose();
      }
    } catch {
      if (onSaveOffline) {
        await saveOfflineWithPhoto(payload);
        return;
      }
      setSaveError(
        "Erro de conexão ao salvar. Seu progresso local foi preservado.",
      );
    } finally {
      setSaving(false);
    }
  };

  // Tela técnica pós-conclusão
  if (celebrationStreak) {
    return (
      <div className="modal-backdrop" role="dialog" aria-modal="true">
        <div className="celebration-card stack-md">
          <div className="celebration-header">
            <span className="section-kicker">
              <span
                className={`status-dot ${
                  savedOffline ? "status-dot--warning" : "status-dot--success"
                }`}
                aria-hidden="true"
              />
              {savedOffline
                ? "Salvo offline · aguardando conexão"
                : "Sessão registrada"}
            </span>
          </div>

          <div className="celebration-metric">
            <strong className="num">
              {String(celebrationStreak.currentStreak).padStart(2, "0")}d
            </strong>
            <span className="muted-text">Sequência atual</span>
          </div>

          <p className="muted-text mono">
            {String(completedSets).padStart(2, "0")}/
            {String(totalSets).padStart(2, "0")} séries
            {totalVolumeKg > 0
              ? ` · ${totalVolumeKg.toLocaleString("pt-BR")} kg`
              : ""}
          </p>

          <div className="grid-2">
            <div className="inner-card celebration-stat">
              <span className="section-kicker">Recorde</span>
              <strong className="num">
                {String(celebrationStreak.bestStreak).padStart(2, "0")}d
              </strong>
            </div>
            <div className="inner-card celebration-stat">
              <span className="section-kicker">Mês atual</span>
              <strong className="num">
                {String(celebrationStreak.workoutsThisMonth).padStart(2, "0")}
              </strong>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="btn btn--primary btn--full"
          >
            Concluir
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="workout-fullscreen"
      role="dialog"
      aria-modal="true"
      aria-label="Treino em andamento"
    >
      {/* Topo sticky com relógio mono e barra de progresso 2px */}
      <header className="workout-header safe-pt">
        <div className="app-container stack-sm">
          <div className="row-between">
            <div className="workout-title-wrap">
              <span className="section-kicker">{plan.title}</span>
              <h2>{day.name}</h2>
            </div>

            <div className="workout-header-right">
              <span className="workout-clock num">
                <Clock size={13} strokeWidth={1.75} />
                {formatElapsedHms(elapsedSeconds)}
              </span>
              <button
                type="button"
                onClick={handleRequestClose}
                className="icon-btn icon-btn--compact"
                aria-label="Fechar treino"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <div className="row-between workout-progress-row">
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <span className="num workout-sets-counter">
              {String(completedSets).padStart(2, "0")}/
              {String(totalSets).padStart(2, "0")} SÉRIES
            </span>
          </div>
        </div>
      </header>

      {/* Faixa de descanso ativo */}
      {restSecondsLeft > 0 && (
        <div className="rest-banner">
          <div className="app-container row-between">
            <div className="rest-banner-left">
              <span className="section-kicker rest-kicker">
                <Timer size={13} strokeWidth={1.75} />
                Descanso ativo
              </span>
              <strong className="num rest-clock">
                {formatRestMs(restSecondsLeft)}
              </strong>
            </div>
            <div className="row-wrap">
              <button
                type="button"
                onClick={() => adjustRestTimer(-15)}
                className="btn btn--secondary btn--sm num"
                aria-label="Reduzir descanso em 15 segundos"
              >
                <Minus size={12} strokeWidth={2} />
                15s
              </button>
              <button
                type="button"
                onClick={() => adjustRestTimer(15)}
                className="btn btn--secondary btn--sm num"
                aria-label="Aumentar descanso em 15 segundos"
              >
                <Plus size={12} strokeWidth={2} />
                15s
              </button>
              <button
                type="button"
                onClick={() => {
                  setRestEndsAt(null);
                  setRestSecondsLeft(0);
                }}
                className="btn btn--primary btn--sm"
              >
                <SkipForward size={13} strokeWidth={1.75} />
                Pular
              </button>
            </div>
          </div>
        </div>
      )}

      {restDoneBanner && (
        <div className="rest-banner rest-banner--done">
          <div className="app-container row-between">
            <strong className="rest-done-text">
              Descanso concluído. Próxima série.
            </strong>
            <button
              type="button"
              onClick={() => setRestDoneBanner(false)}
              className="btn btn--secondary btn--sm"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* Corpo rolável */}
      <div className="workout-body">
        <div className="app-container stack-md">
          {!finishStep ? (
            groupExercisesIntoBlocks(exercises).map((block) => {
              const renderExerciseCard = (
                ex: EditableExercise,
                exIdx: number,
                badgeText: string,
                isSupersetItem: boolean,
              ) => {
                const isTimeBased = ex.trackingType !== "reps";
                const unitLabel =
                  ex.trackingType === "minutes"
                    ? "TEMPO (MIN)"
                    : ex.trackingType === "seconds"
                      ? "TEMPO (SEG)"
                      : "REPS";
                const identity = resolveExerciseIdentity(
                  ex.name,
                  ex.catalogId,
                  ex.muscleGroup,
                );
                const prevPerf = !isTimeBased
                  ? lastPerfMap.get(identity.key)
                  : undefined;
                const currentBestDone = ex.sets.reduce((max, s) => {
                  if (!s.completed) return max;
                  const w = parseBrNumber(s.weightKg);
                  return Number.isFinite(w) && w > max ? w : max;
                }, 0);
                const hitNewPr = Boolean(
                  prevPerf &&
                    prevPerf.prWeightKg > 0 &&
                    currentBestDone > prevPerf.prWeightKg,
                );

                return (
                  <article
                    key={ex.exerciseId}
                    className={`exercise-block ${
                      isSupersetItem ? "exercise-block--superset" : ""
                    }`}
                  >
                    <div className="exercise-block-head">
                      <div className="row-between">
                        <div className="exercise-title-line">
                          <span
                            className={`num ${
                              isSupersetItem
                                ? "superset-sub-index"
                                : "exercise-index"
                            }`}
                          >
                            {badgeText}
                          </span>
                          <h3>{ex.name}</h3>
                        </div>
                        {hitNewPr && (
                          <span className="pr-live-badge mono">NOVO PR</span>
                        )}
                      </div>
                      <p className="muted-text mono exercise-meta">
                        {ex.muscleGroup} · Meta: {ex.targetLabel} · Descanso:{" "}
                        {ex.restSeconds === 0
                          ? "0s (direto)"
                          : `${ex.restSeconds}s`}
                      </p>
                      {prevPerf && prevPerf.maxWeightKg > 0 && (
                        <p className="exercise-prev-line mono">
                          <span>
                            Anterior:{" "}
                            <strong>
                              {prevPerf.maxWeightKg} kg × {prevPerf.reps}
                            </strong>
                          </span>
                          <span>·</span>
                          <span>
                            PR: <strong>{prevPerf.prWeightKg} kg</strong>
                          </span>
                        </p>
                      )}
                      {ex.notes && (
                        <p className="muted-text exercise-note">{ex.notes}</p>
                      )}
                    </div>

                    {/* Tabela densa de séries */}
                    <div className="set-table">
                      <div
                        className={`set-table-head set-grid ${
                          isTimeBased ? "set-grid--time" : ""
                        }`}
                      >
                        <div>SÉRIE</div>
                        {!isTimeBased && <div>CARGA (KG)</div>}
                        <div>{unitLabel}</div>
                        <div>OK</div>
                      </div>

                      {ex.sets.map((s, setIdx) => (
                        <div
                          key={s.setNumber}
                          className={`set-row set-grid ${
                            isTimeBased ? "set-grid--time" : ""
                          } ${s.completed ? "done" : ""}`}
                        >
                          <div className="set-index-cell num">
                            <span>{String(s.setNumber).padStart(2, "0")}</span>
                            {s.isExtra && !s.completed && (
                              <button
                                type="button"
                                onClick={() => removeExtraSet(exIdx, setIdx)}
                                aria-label="Remover série extra"
                                className="set-remove-btn"
                              >
                                <Trash2 size={12} strokeWidth={1.75} />
                              </button>
                            )}
                          </div>

                          {!isTimeBased && (
                            <ClearOnFocusInput
                              type="text"
                              inputMode="decimal"
                              enterKeyHint="next"
                              numericMode="decimal"
                              value={s.weightKg}
                              onValueChange={(next, meta) =>
                                updateSetField(
                                  exIdx,
                                  setIdx,
                                  "weightKg",
                                  next,
                                  meta.reason === "input",
                                )
                              }
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  repsInputRefs.current[
                                    `${exIdx}-${setIdx}`
                                  ]?.focus();
                                }
                              }}
                              aria-label={`Carga da série ${s.setNumber}`}
                              className="input-control set-input num"
                            />
                          )}

                          <ClearOnFocusInput
                            ref={(el) => {
                              repsInputRefs.current[`${exIdx}-${setIdx}`] = el;
                            }}
                            type="text"
                            inputMode="numeric"
                            enterKeyHint="done"
                            numericMode="integer"
                            value={s.reps}
                            onValueChange={(next, meta) =>
                              updateSetField(
                                exIdx,
                                setIdx,
                                "reps",
                                next,
                                meta.reason === "input",
                              )
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                e.currentTarget.blur();
                              }
                            }}
                            aria-label={`${unitLabel} da série ${s.setNumber}`}
                            className="input-control set-input num"
                          />

                          <button
                            type="button"
                            onClick={() => toggleSet(exIdx, setIdx)}
                            className={`set-check-btn ${s.completed ? "done" : ""}`}
                            aria-label={`Marcar série ${s.setNumber}`}
                          >
                            <Check size={16} strokeWidth={2.5} />
                          </button>
                        </div>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => addExtraSet(exIdx)}
                      className="add-set-btn"
                    >
                      <Plus size={13} strokeWidth={1.75} />
                      Adicionar série
                    </button>
                  </article>
                );
              };

              if (block.kind === "superset" && block.group) {
                return (
                  <section
                    key={`superset-workout-${block.group}-${block.items[0].index}`}
                    className="superset-workout-group"
                  >
                    <header className="superset-workout-head">
                      <span className="superset-badge mono">{block.group}</span>
                      <div className="tabular-row-main">
                        <strong className="superset-workout-title">
                          <Link2 size={13} strokeWidth={1.75} />
                          {block.label}
                        </strong>
                        <span className="muted-text superset-workout-sub">
                          Alterne 1 série de cada exercício
                        </span>
                      </div>
                    </header>
                    <div className="superset-workout-items">
                      {block.items.map((item, pos) =>
                        renderExerciseCard(
                          item.exercise,
                          item.index,
                          `${block.group}${pos + 1}`,
                          true,
                        ),
                      )}
                    </div>
                  </section>
                );
              }

              const singleItem = block.items[0];
              return renderExerciseCard(
                singleItem.exercise,
                singleItem.index,
                String(singleItem.index + 1).padStart(2, "0"),
                false,
              );
            })
          ) : (
            <section className="surface-card stack-md">
              <div>
                <span className="section-kicker">Finalização</span>
                <h3 className="finish-title">Registrar sessão</h3>
                <p className="muted-text mono">
                  {String(completedSets).padStart(2, "0")}/
                  {String(totalSets).padStart(2, "0")} séries
                  {totalVolumeKg > 0
                    ? ` · Volume: ${totalVolumeKg.toLocaleString("pt-BR")} kg`
                    : ""}
                </p>
              </div>

              {saveError && (
                <div className="error-box" role="alert">
                  {saveError}
                </div>
              )}

              {crossedMidnight && (
                <label className="warning-box check-row-label">
                  <input
                    type="checkbox"
                    checked={useStartDateOnCrossMidnight}
                    onChange={(e) =>
                      setUseStartDateOnCrossMidnight(e.target.checked)
                    }
                    className="accent-checkbox"
                  />
                  <span>
                    Sessão iniciada antes da meia-noite (
                    {formatDatePtBr(startedDate)}). Manter data de início para
                    preservar a sequência de ontem?
                  </span>
                </label>
              )}

              <div className="field-group">
                <label>Percepção da sessão</label>
                <div className="grid-2">
                  {(Object.keys(MOOD_META) as WorkoutMood[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setMood(m)}
                      className={`choice-card choice-card--center ${mood === m ? "active" : ""}`}
                    >
                      <strong>{MOOD_META[m].label}</strong>
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-group">
                <label htmlFor="finish-notes">Observações da sessão</label>
                <textarea
                  id="finish-notes"
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Ex.: Última carga 60 kg, execução controlada"
                  className="input-control"
                />
              </div>

              {/* Foto de evolução opcional (privada por padrão) */}
              <div className="photo-picker-box stack-sm">
                <div className="row-between">
                  <div>
                    <strong className="check-row-title">
                      Foto de evolução (opcional)
                    </strong>
                    <p className="muted-text">
                      Comprimida no celular (~120 KB) antes do envio
                    </p>
                  </div>
                  {selectedPhoto && (
                    <span className="badge badge--muted mono">
                      {selectedPhoto.sizeKb} KB
                    </span>
                  )}
                </div>

                {photoError && (
                  <div className="error-box" role="alert">
                    {photoError}
                  </div>
                )}

                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handlePhotoPicked}
                  className="sr-only-input"
                  aria-label="Tirar foto com a câmera"
                />
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoPicked}
                  className="sr-only-input"
                  aria-label="Escolher foto da galeria"
                />

                {selectedPhoto ? (
                  <div className="stack-sm">
                    <div className="photo-preview-wrap">
                      <img
                        src={selectedPhoto.previewUrl}
                        alt="Pré-visualização da foto de evolução"
                        className="photo-preview-img"
                      />
                      <button
                        type="button"
                        onClick={handleRemovePhoto}
                        className="btn btn--danger btn--sm photo-remove-btn"
                      >
                        <X size={12} strokeWidth={2} />
                        Remover
                      </button>
                    </div>

                    <label className="inner-card row-between check-row-label">
                      <div>
                        <strong className="check-row-title">
                          Mostrar foto no feed dos amigos
                        </strong>
                        <p className="muted-text">
                          Desmarcado = privada, visível só na sua aba Evolução
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={photoSharedToFeed}
                        onChange={(e) => setPhotoSharedToFeed(e.target.checked)}
                        className="accent-checkbox"
                      />
                    </label>
                  </div>
                ) : (
                  <div className="grid-2">
                    <button
                      type="button"
                      disabled={compressingPhoto}
                      onClick={() => cameraInputRef.current?.click()}
                      className="btn btn--secondary btn--sm"
                    >
                      <Camera size={14} strokeWidth={1.75} />
                      {compressingPhoto ? "Otimizando..." : "Câmera"}
                    </button>
                    <button
                      type="button"
                      disabled={compressingPhoto}
                      onClick={() => galleryInputRef.current?.click()}
                      className="btn btn--secondary btn--sm"
                    >
                      <ImageIcon size={14} strokeWidth={1.75} />
                      Galeria
                    </button>
                  </div>
                )}
              </div>

              <label className="inner-card row-between check-row-label">
                <div>
                  <strong className="check-row-title">
                    Compartilhar no feed do grupo
                  </strong>
                  <p className="muted-text">
                    Exibe este registro nas atividades recentes
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={sharedToFeed}
                  onChange={(e) => setSharedToFeed(e.target.checked)}
                  className="accent-checkbox"
                />
              </label>

              <div className="grid-2">
                <button
                  type="button"
                  onClick={() => {
                    setFinishStep(false);
                    setSaveError("");
                  }}
                  className="btn btn--secondary"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleConfirmFinish}
                  className="btn btn--primary"
                >
                  {saving ? "Salvando..." : "Confirmar registro"}
                </button>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Rodapé sticky com volume mono e CTA */}
      {!finishStep && (
        <footer className="workout-footer">
          <div className="app-container row-between">
            <div className="workout-volume mono">
              <span className="muted-text">VOLUME:</span>{" "}
              <strong>{totalVolumeKg.toLocaleString("pt-BR")} KG</strong>
            </div>
            <button
              type="button"
              disabled={completedSets === 0}
              onClick={() => {
                setSaveError("");
                setFinishStep(true);
              }}
              className="btn btn--primary"
            >
              Finalizar treino
            </button>
          </div>
        </footer>
      )}

      {/* Modal de confirmação antes de descartar treino em andamento */}
      {discardConfirmOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Descartar treino"
        >
          <div className="modal-sheet stack-md">
            <div className="row-wrap">
              <AlertTriangle size={18} strokeWidth={1.75} className="text-warning" />
              <h3 className="modal-title">Descartar sessão em andamento?</h3>
            </div>
            <p className="muted-text">
              Você marcou <span className="num">{completedSets}</span>{" "}
              {completedSets === 1 ? "série" : "séries"}. Sair agora descarta o
              progresso desta sessão.
            </p>
            <div className="grid-2">
              <button
                type="button"
                onClick={() => setDiscardConfirmOpen(false)}
                className="btn btn--primary"
              >
                Continuar treino
              </button>
              <button
                type="button"
                onClick={handleConfirmDiscard}
                className="btn btn--danger"
              >
                Descartar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
