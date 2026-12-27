"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Flame,
  Play,
  ThumbsUp,
  Trash2,
} from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { ROLE_META } from "@/domain/constants";
import type {
  FriendSummary,
  UserProfile,
  WorkoutDay,
  WorkoutLog,
  WorkoutPlan,
} from "@/domain/types";
import { useBodyScrollLock, useEscapeKey } from "@/hooks/useMobileUx";
import { formatDatePtBr } from "@/services/StreakService";

interface FriendsTabProps {
  user: UserProfile;
  friends: FriendSummary[];
  friendsFeed: WorkoutLog[];
  sharedPlans: WorkoutPlan[];
  onToggleKudo: (
    logId: string,
    emoji: "🔥" | "💪",
  ) => Promise<{ ok: boolean; error?: string }>;
  onClonePlan: (planId: string) => Promise<{ ok: boolean; error?: string }>;
  onDeleteLog?: (logId: string) => Promise<{ ok: boolean; error?: string }>;
  onStartWorkout: (plan: WorkoutPlan, day: WorkoutDay) => void;
  onNavigateToPlans: () => void;
}

export const FriendsTab: React.FC<FriendsTabProps> = ({
  user,
  friends,
  friendsFeed,
  sharedPlans,
  onToggleKudo,
  onClonePlan,
  onDeleteLog,
  onStartWorkout,
  onNavigateToPlans,
}) => {
  const [clonedId, setClonedId] = useState<string | null>(null);
  const [expandedPlanId, setExpandedPlanId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [moderateTarget, setModerateTarget] = useState<WorkoutLog | null>(null);
  const [moderating, setModerating] = useState(false);
  const cloneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useBodyScrollLock(Boolean(moderateTarget));
  useEscapeKey(Boolean(moderateTarget), () => {
    if (!moderating) setModerateTarget(null);
  });

  const handleConfirmModerate = async () => {
    if (!moderateTarget || !onDeleteLog) return;
    setModerating(true);
    setErrorMsg("");
    try {
      const res = await onDeleteLog(moderateTarget.id);
      if (!res.ok) {
        setErrorMsg(
          res.error || "Não foi possível remover este registro do feed.",
        );
      }
      setModerateTarget(null);
    } finally {
      setModerating(false);
    }
  };

  useEffect(() => {
    return () => {
      if (cloneTimerRef.current) clearTimeout(cloneTimerRef.current);
    };
  }, []);

  const handleClone = async (planId: string) => {
    setErrorMsg("");
    const result = await onClonePlan(planId);
    if (!result.ok) {
      setErrorMsg(
        result.error || "Não foi possível copiar esta planilha no momento.",
      );
      return;
    }
    setClonedId(planId);
    if (cloneTimerRef.current) clearTimeout(cloneTimerRef.current);
    cloneTimerRef.current = setTimeout(() => setClonedId(null), 4000);
  };

  const handleKudo = async (logId: string, emoji: "🔥" | "💪") => {
    setErrorMsg("");
    const res = await onToggleKudo(logId, emoji);
    if (!res.ok) {
      setErrorMsg(res.error || "Não foi possível enviar reação.");
    }
  };

  return (
    <div className="stack-lg">
      {errorMsg && (
        <div className="error-box" role="alert">
          {errorMsg}
        </div>
      )}

      {/* CONSISTÊNCIA DO GRUPO */}
      <section className="stack-sm">
        <div className="row-between">
          <div>
            <h1 className="section-title-lg">Consistência do Grupo</h1>
            <p className="muted-text">
              Sequência ativa e status diário dos perfis conectados.
            </p>
          </div>
          <span className="badge badge--muted mono">
            {String(friends.length).padStart(2, "0")} perfis
          </span>
        </div>

        <div className="tabular-list">
          {friends.map((friend, idx) => (
            <div
              key={friend.id}
              className={`tabular-row ${friend.id === user.id ? "tabular-row--highlight" : ""}`}
            >
              <div className="group-row-left">
                <span className="num rank-index">
                  {String(idx + 1).padStart(2, "0")}
                </span>
                <Avatar
                  name={friend.displayName}
                  color={friend.avatarColor}
                  size="sm"
                  ring={friend.trainedToday}
                />
                <div className="tabular-row-main">
                  <div className="friend-name-line">
                    <strong className="tabular-row-title">
                      {friend.displayName}
                      {friend.id === user.id ? " (Você)" : ""}
                    </strong>
                    {friend.role !== "MEMBER" && (
                      <span
                        className={`badge role-badge-inline mono ${
                          friend.role === "ADMIN"
                            ? "badge--flame"
                            : "badge--emerald"
                        }`}
                      >
                        {ROLE_META[friend.role].shortLabel}
                      </span>
                    )}
                  </div>
                  <span className="group-status-line muted-text">
                    <span className="mono">@{friend.username}</span>
                    <span>·</span>
                    <span
                      className={`status-dot ${
                        friend.trainedToday ? "status-dot--success" : ""
                      }`}
                      aria-hidden="true"
                    />
                    <span>
                      {friend.trainedToday ? "Concluído hoje" : "Pendente"}
                    </span>
                  </span>
                </div>
              </div>

              <div className="rank-right num">
                <strong className="rank-streak">
                  {String(friend.currentStreak).padStart(2, "0")}d
                </strong>
                <span className="muted-text rank-sub">
                  Rec {String(friend.bestStreak).padStart(2, "0")}d ·{" "}
                  {friend.totalWorkouts} sessões
                </span>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* PLANILHAS COMPARTILHADAS */}
      {sharedPlans.length > 0 && (
        <section className="stack-sm">
          <div className="row-between">
            <span className="section-kicker">Planilhas compartilhadas</span>
            <span className="muted-text mono">
              {String(sharedPlans.length).padStart(2, "0")} fichas
            </span>
          </div>

          <div className="stack-sm">
            {sharedPlans.map((plan) => {
              const isExpanded = expandedPlanId === plan.id;
              const wasCloned = clonedId === plan.id;

              return (
                <div key={plan.id} className="surface-card stack-sm">
                  <div className="row-between">
                    <div className="tabular-row-main">
                      <strong className="tabular-row-title">{plan.title}</strong>
                      <span className="muted-text mono tabular-row-sub">
                        {plan.ownerName} ·{" "}
                        {String(plan.days.length).padStart(2, "0")}{" "}
                        {plan.days.length === 1 ? "treino" : "treinos"}
                      </span>
                    </div>

                    <div className="row-wrap shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPlanId(isExpanded ? null : plan.id)
                        }
                        className="icon-btn icon-btn--compact"
                        aria-label="Ver treinos da planilha"
                      >
                        {isExpanded ? (
                          <ChevronUp size={15} strokeWidth={1.75} />
                        ) : (
                          <ChevronDown size={15} strokeWidth={1.75} />
                        )}
                      </button>

                      {wasCloned ? (
                        <button
                          type="button"
                          onClick={onNavigateToPlans}
                          className="btn btn--primary btn--sm"
                        >
                          <Check size={13} strokeWidth={2.25} />
                          Abrir
                          <ArrowRight size={12} strokeWidth={1.75} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleClone(plan.id)}
                          className="btn btn--secondary btn--sm"
                        >
                          <Copy size={13} strokeWidth={1.75} />
                          Copiar
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="tabular-list">
                      {plan.days.map((day) => (
                        <div key={day.id} className="tabular-row">
                          <div className="tabular-row-main">
                            <strong className="tabular-row-title">
                              {day.name}
                            </strong>
                            <span className="muted-text mono tabular-row-sub">
                              {day.focus} ·{" "}
                              {String(day.exercises.length).padStart(2, "0")} ex
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => onStartWorkout(plan, day)}
                            className="btn btn--primary btn--sm"
                          >
                            <Play size={12} fill="currentColor" />
                            Treinar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ATIVIDADES RECENTES */}
      <section className="stack-sm">
        <div className="row-between">
          <span className="section-kicker">Atividades recentes</span>
          <span className="muted-text mono">
            {String(friendsFeed.length).padStart(2, "0")} registros
          </span>
        </div>

        {friendsFeed.length === 0 ? (
          <div className="empty-state">
            <p>Nenhuma atividade compartilhada ainda.</p>
          </div>
        ) : (
          friendsFeed.map((log) => {
            const fireUsers = log.kudos.filter((k) => k.emoji === "🔥");
            const muscleUsers = log.kudos.filter((k) => k.emoji === "💪");
            const iFired = fireUsers.some((k) => k.userId === user.id);
            const iMuscled = muscleUsers.some((k) => k.userId === user.id);
            const reactorNames = Array.from(
              new Set(log.kudos.map((k) => k.displayName.split(" ")[0])),
            );

            return (
              <article key={log.id} className="surface-card stack-sm">
                <div className="row-between">
                  <div className="group-row-left">
                    <Avatar
                      name={log.userName}
                      color={log.userAvatarColor}
                      size="sm"
                    />
                    <div className="tabular-row-main">
                      <strong className="tabular-row-title">
                        {log.userName}
                      </strong>
                      <span className="muted-text mono tabular-row-sub">
                        @{log.userUsername} · {formatDatePtBr(log.performedDate)}
                      </span>
                    </div>
                  </div>
                  <div className="feed-header-right">
                    <span className="badge badge--muted mono">
                      <Clock size={12} strokeWidth={1.6} />
                      {log.durationMinutes} min
                    </span>
                    {user.role === "ADMIN" &&
                      log.userId !== user.id &&
                      onDeleteLog && (
                        <button
                          type="button"
                          onClick={() => setModerateTarget(log)}
                          className="icon-btn icon-btn--compact icon-btn--danger"
                          aria-label={`Remover atividade de ${log.userName}`}
                        >
                          <Trash2 size={14} strokeWidth={1.75} />
                        </button>
                      )}
                  </div>
                </div>

                <div className="inner-card stack-sm">
                  <span className="section-kicker">{log.planTitle}</span>
                  <strong className="feed-day-title">{log.dayName}</strong>
                  <div className="row-wrap muted-text mono feed-metrics">
                    {log.totalSets > 0 && (
                      <span>
                        Séries{" "}
                        <strong className="text-primary">
                          {log.completedSets}/{log.totalSets}
                        </strong>
                      </span>
                    )}
                    {log.totalVolumeKg > 0 && (
                      <span>
                        Volume{" "}
                        <strong className="text-primary">
                          {log.totalVolumeKg.toLocaleString("pt-BR")} kg
                        </strong>
                      </span>
                    )}
                  </div>
                  {log.notes && (
                    <p className="muted-text feed-note">{log.notes}</p>
                  )}
                </div>

                {/* Reações vetoriais mantendo contrato de API ("🔥" | "💪") */}
                <div className="row-between feed-kudos-row">
                  <div className="row-wrap">
                    <button
                      type="button"
                      onClick={() => handleKudo(log.id, "🔥")}
                      className={`kudo-btn ${iFired ? "active-flame" : ""}`}
                      aria-label={`Destacar ritmo (${fireUsers.length})`}
                    >
                      <Flame size={14} strokeWidth={1.6} />
                      <span className="num">{fireUsers.length}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleKudo(log.id, "💪")}
                      className={`kudo-btn ${iMuscled ? "active-emerald" : ""}`}
                      aria-label={`Reconhecer força (${muscleUsers.length})`}
                    >
                      <ThumbsUp size={14} strokeWidth={1.6} />
                      <span className="num">{muscleUsers.length}</span>
                    </button>
                  </div>

                  {reactorNames.length > 0 && (
                    <span className="muted-text">
                      {reactorNames.slice(0, 3).join(", ")}
                      {reactorNames.length > 3
                        ? ` +${reactorNames.length - 3}`
                        : ""}
                    </span>
                  )}
                </div>
              </article>
            );
          })
        )}
      </section>

      {moderateTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar remoção de registro"
          onClick={(e) => {
            if (e.target === e.currentTarget && !moderating) {
              setModerateTarget(null);
            }
          }}
        >
          <div className="modal-sheet stack-md">
            <h3 className="modal-title">Remover atividade do feed?</h3>
            <p className="muted-text">
              O registro de{" "}
              <strong className="text-primary">
                {moderateTarget.userName}
              </strong>{" "}
              ({moderateTarget.dayName}) será removido permanentemente.
            </p>
            <div className="grid-2">
              <button
                type="button"
                disabled={moderating}
                onClick={() => setModerateTarget(null)}
                className="btn btn--secondary"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={moderating}
                onClick={handleConfirmModerate}
                className="btn btn--danger"
              >
                {moderating ? "Removendo..." : "Remover"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
