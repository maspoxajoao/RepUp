"use client";

import React, { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Clock, Flame, Trash2 } from "lucide-react";
import { FrequencyCalendar } from "@/components/FrequencyCalendar";
import { PhotoEvolutionPanel } from "@/components/PhotoEvolutionPanel";
import { ProgressReportPanel } from "@/components/ProgressReportPanel";
import { MOOD_META } from "@/domain/constants";
import type {
  CompletedExerciseLog,
  StreakStats,
  WorkoutLog,
} from "@/domain/types";
import { useBodyScrollLock, useEscapeKey } from "@/hooks/useMobileUx";
import { isOfflineLogId } from "@/services/OfflineStore";
import { buildExerciseProgressReport } from "@/services/ProgressService";
import { formatDatePtBr } from "@/services/StreakService";

interface HistoryTabProps {
  todayStr: string;
  myLogs: WorkoutLog[];
  streak: StreakStats;
  onDeleteLog: (logId: string) => Promise<{ ok: boolean; error?: string }>;
}

function formatSetMetrics(
  ex: CompletedExerciseLog,
  s: CompletedExerciseLog["sets"][number],
): string {
  if (ex.trackingType === "minutes") {
    return `${s.reps} min`;
  }
  if (ex.trackingType === "seconds") {
    return `${s.reps}s`;
  }
  return s.weightKg > 0 ? `${s.weightKg} kg × ${s.reps}` : `${s.reps} reps`;
}

export const HistoryTab: React.FC<HistoryTabProps> = ({
  todayStr,
  myLogs,
  streak,
  onDeleteLog,
}) => {
  const [subTab, setSubTab] = useState<"history" | "progress">("history");
  const [evolutionTab, setEvolutionTab] = useState<"loads" | "photos">("loads");
  const [expandedLogId, setExpandedLogId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WorkoutLog | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const trackedExercisesCount = useMemo(
    () => buildExerciseProgressReport(myLogs).length,
    [myLogs],
  );
  const photosCount = useMemo(
    () => myLogs.filter((l) => Boolean(l.photoUrl)).length,
    [myLogs],
  );

  useBodyScrollLock(Boolean(deleteTarget));
  useEscapeKey(Boolean(deleteTarget), () => {
    if (!deleting) setDeleteTarget(null);
  });

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setErrorMsg("");
    try {
      const res = await onDeleteLog(deleteTarget.id);
      if (!res.ok) {
        setErrorMsg(res.error || "Não foi possível excluir este registro.");
      }
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const formattedVolume =
    streak.totalVolumeKg >= 1000
      ? `${(streak.totalVolumeKg / 1000).toFixed(1)}t`
      : `${streak.totalVolumeKg} kg`;

  return (
    <div className="stack-md">
      {errorMsg && (
        <div className="error-box" role="alert">
          {errorMsg}
        </div>
      )}

      {/* FAIXA ASSIMÉTRICA DE TELEMETRIA */}
      <section className="surface-card telemetry-strip">
        <div className="telemetry-primary">
          <div className="row-between">
            <span className="section-kicker">Sequência atual</span>
            <span className="streak-today-state">
              <span
                className={`status-dot ${
                  streak.trainedToday
                    ? "status-dot--success"
                    : streak.streakAtRisk
                      ? "status-dot--warning"
                      : ""
                }`}
                aria-hidden="true"
              />
              {streak.trainedToday
                ? "Ativa hoje"
                : streak.streakAtRisk
                  ? "Pendente hoje"
                  : "Sem registro hoje"}
            </span>
          </div>
          <div className="telemetry-primary-value">
            <strong className="num">
              {String(streak.currentStreak).padStart(2, "0")}d
            </strong>
            <span className="muted-text">
              {streak.currentStreak === 1 ? "dia seguido" : "dias seguidos"}
            </span>
          </div>
        </div>

        <div className="telemetry-triad">
          <div className="telemetry-cell">
            <span className="section-kicker">Recorde</span>
            <strong className="num">
              {String(streak.bestStreak).padStart(2, "0")}d
            </strong>
          </div>
          <div className="telemetry-cell">
            <span className="section-kicker">Sessões</span>
            <strong className="num">
              {String(streak.totalWorkouts).padStart(2, "0")}
            </strong>
          </div>
          <div className="telemetry-cell">
            <span className="section-kicker">Volume</span>
            <strong className="num">{formattedVolume}</strong>
          </div>
        </div>
      </section>

      <FrequencyCalendar trainedDates={streak.trainedDates} todayStr={todayStr} />

      <div className="segmented-tabs">
        <button
          type="button"
          className={subTab === "history" ? "active" : ""}
          onClick={() => setSubTab("history")}
        >
          Histórico <span className="num">({myLogs.length})</span>
        </button>
        <button
          type="button"
          className={subTab === "progress" ? "active" : ""}
          onClick={() => setSubTab("progress")}
        >
          Evolução <span className="num">({trackedExercisesCount})</span>
        </button>
      </div>

      {subTab === "progress" ? (
        <div className="stack-md">
          <div className="subtab-bar" role="tablist" aria-label="Evolução">
            <button
              type="button"
              role="tab"
              aria-selected={evolutionTab === "loads"}
              onClick={() => setEvolutionTab("loads")}
              className={`subtab-item ${evolutionTab === "loads" ? "active" : ""}`}
            >
              Cargas ({String(trackedExercisesCount).padStart(2, "0")})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={evolutionTab === "photos"}
              onClick={() => setEvolutionTab("photos")}
              className={`subtab-item ${evolutionTab === "photos" ? "active" : ""}`}
            >
              Fotos ({String(photosCount).padStart(2, "0")})
            </button>
          </div>
          {evolutionTab === "loads" ? (
            <ProgressReportPanel myLogs={myLogs} />
          ) : (
            <PhotoEvolutionPanel myLogs={myLogs} />
          )}
        </div>
      ) : (
      /* HISTÓRICO CRONOLÓGICO TABULAR */
      <section className="stack-sm">
        <div className="row-between">
          <h2 className="section-title-lg">Histórico de sessões</h2>
          <span className="muted-text mono">
            {String(myLogs.length).padStart(2, "0")}{" "}
            {myLogs.length === 1 ? "registro" : "registros"}
          </span>
        </div>

        {myLogs.length === 0 ? (
          <div className="empty-state">
            <p>Nenhuma sessão finalizada ainda.</p>
          </div>
        ) : (
          <div className="tabular-list">
            {myLogs.map((log) => {
              const isExpanded = expandedLogId === log.id;
              const visibleExercises = log.completedExercises.filter((ex) =>
                ex.sets.some((s) => s.completed),
              );
              const moodLabel = MOOD_META[log.mood]?.label;

              return (
                <article key={log.id} className="history-entry">
                  <div className="history-entry-head">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedLogId(isExpanded ? null : log.id)
                      }
                      className="history-entry-trigger"
                    >
                      <div className="row-wrap history-meta-top">
                        <span className="num history-date">
                          {formatDatePtBr(log.performedDate)}
                        </span>
                        <span className="muted-text">· {log.planTitle}</span>
                        {isOfflineLogId(log.id) && (
                          <span className="badge badge--warning mono">
                            Pendente sync
                          </span>
                        )}
                        {moodLabel && (
                          <span className="badge badge--muted">{moodLabel}</span>
                        )}
                      </div>

                      <h3 className="history-day-title">{log.dayName}</h3>

                      <div className="row-wrap muted-text mono history-metrics">
                        <span className="inline-icon-text">
                          <Clock size={12} strokeWidth={1.6} />
                          {log.durationMinutes} min
                        </span>
                        {log.totalSets > 0 && (
                          <span>
                            {log.completedSets}/{log.totalSets} séries
                          </span>
                        )}
                        {log.totalVolumeKg > 0 && (
                          <span>
                            {log.totalVolumeKg.toLocaleString("pt-BR")} kg
                          </span>
                        )}
                        {log.kudos.length > 0 && (
                          <span className="inline-icon-text history-kudo-count">
                            <Flame size={12} strokeWidth={1.6} />
                            {log.kudos.length}
                          </span>
                        )}
                      </div>

                      {log.notes && (
                        <p className="muted-text history-note">{log.notes}</p>
                      )}
                    </button>

                    <div className="row-wrap shrink-0">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(log)}
                        className="icon-btn icon-btn--compact icon-btn--danger"
                        aria-label="Excluir registro de treino"
                      >
                        <Trash2 size={14} strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedLogId(isExpanded ? null : log.id)
                        }
                        className="icon-btn icon-btn--compact"
                        aria-label="Expandir detalhes da sessão"
                      >
                        {isExpanded ? (
                          <ChevronUp size={15} strokeWidth={1.75} />
                        ) : (
                          <ChevronDown size={15} strokeWidth={1.75} />
                        )}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="history-entry-details">
                      {log.photoUrl && (
                        <img
                          src={log.photoUrl}
                          alt={`Foto do treino ${log.dayName}`}
                          className="feed-workout-photo"
                          loading="lazy"
                        />
                      )}
                      {visibleExercises.length === 0 ? (
                        <p className="muted-text">
                          Registro resumido (sem séries detalhadas).
                        </p>
                      ) : (
                        <div className="stack-sm">
                          {visibleExercises.map((ex, exIdx) => (
                            <div
                              key={ex.exerciseId}
                              className="history-exercise-block"
                            >
                              <div className="exercise-title-line">
                                <span className="num rank-index">
                                  {String(exIdx + 1).padStart(2, "0")}
                                </span>
                                <strong className="history-exercise-name">
                                  {ex.name}
                                </strong>
                              </div>

                              <div className="history-sets-table">
                                {ex.sets
                                  .filter((s) => s.completed)
                                  .map((s) => (
                                    <div
                                      key={s.setNumber}
                                      className="history-set-line mono"
                                    >
                                      <span className="muted-text">
                                        S{String(s.setNumber).padStart(2, "0")}
                                      </span>
                                      <strong>{formatSetMetrics(ex, s)}</strong>
                                    </div>
                                  ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
      )}

      {/* Modal de confirmação de exclusão */}
      {deleteTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Excluir registro"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) {
              setDeleteTarget(null);
            }
          }}
        >
          <div className="modal-sheet stack-md">
            <h3 className="modal-title">Excluir registro do histórico?</h3>
            <p className="muted-text">
              A sessão{" "}
              <strong className="text-primary">{deleteTarget.dayName}</strong> (
              <span className="num">
                {formatDatePtBr(deleteTarget.performedDate)}
              </span>
              ) será removida e sua sequência será recalculada.
            </p>
            <div className="grid-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="btn btn--secondary"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="btn btn--danger"
              >
                {deleting ? "Excluindo..." : "Excluir"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
