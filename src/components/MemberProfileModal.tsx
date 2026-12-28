"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Globe,
  Loader2,
  Lock,
  Play,
  Send,
  ThumbsUp,
  UserMinus,
  UserPlus,
  X,
  Copy,
} from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { ProgressReportPanel } from "@/components/ProgressReportPanel";
import { GOAL_META, ROLE_META } from "@/domain/constants";
import type {
  MemberProfileDetail,
  UserProfile,
  WorkoutDay,
  WorkoutPlan,
} from "@/domain/types";
import { useBodyScrollLock, useEscapeKey } from "@/hooks/useMobileUx";
import { formatDatePtBr } from "@/services/StreakService";
import { groupExercisesIntoBlocks } from "@/services/WorkoutBlockService";

interface MemberProfileModalProps {
  currentUser: UserProfile;
  memberId: string;
  myPlans: WorkoutPlan[];
  onClose: () => void;
  onClonePlan: (planId: string) => Promise<{ ok: boolean; error?: string }>;
  onStartWorkout: (plan: WorkoutPlan, day: WorkoutDay) => void;
  onToggleKudo: (
    logId: string,
    emoji: "🔥" | "💪",
  ) => Promise<{ ok: boolean; error?: string }>;
  onRefresh: () => Promise<void>;
  onNavigateToPlans: () => void;
}

type ModalTab = "plans" | "activities" | "progress";

export const MemberProfileModal: React.FC<MemberProfileModalProps> = ({
  currentUser,
  memberId,
  myPlans,
  onClose,
  onClonePlan,
  onStartWorkout,
  onToggleKudo,
  onRefresh,
  onNavigateToPlans,
}) => {
  const [detail, setDetail] = useState<MemberProfileDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionMsg, setActionMsg] = useState("");
  const [activeTab, setActiveTab] = useState<ModalTab>("plans");
  const [expandedPlanId, setExpandedPlanId] = useState<string | null>(null);
  const [clonedId, setClonedId] = useState<string | null>(null);

  // Atribuição rápida de planilha (PERSONAL / ADMIN)
  const [assignOpen, setAssignOpen] = useState(false);
  const [selectedAssignPlanId, setSelectedAssignPlanId] = useState(
    myPlans[0]?.id ?? "",
  );
  const [assigning, setAssigning] = useState(false);

  // Confirmação inline para desvincular amizade / aluno
  const [confirmRemove, setConfirmRemove] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [addingFriend, setAddingFriend] = useState(false);

  useBodyScrollLock(true);
  useEscapeKey(true, onClose);

  const loadDetail = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError("");
      try {
        const res = await fetch(`/api/profiles/${memberId}`, {
          cache: "no-store",
          signal,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(
            data.erro ||
              data.error ||
              "Não foi possível carregar este perfil.",
          );
          return;
        }
        setDetail(data as MemberProfileDetail);
        if (data.plans?.[0]?.id) {
          setExpandedPlanId((prev) => prev || data.plans[0].id);
        }
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        setError("Erro de conexão ao carregar perfil.");
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [memberId],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadDetail(controller.signal);
    return () => controller.abort();
  }, [loadDetail]);

  const canAssign =
    (currentUser.role === "PERSONAL" || currentUser.role === "ADMIN") &&
    detail &&
    !detail.relationship.isSelf;

  const handleAssign = async () => {
    if (!selectedAssignPlanId || !detail) return;
    setAssigning(true);
    setError("");
    setActionMsg("");
    try {
      const res = await fetch(`/api/plans/${selectedAssignPlanId}/assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId: detail.profile.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          data.erro || data.error || "Não foi possível atribuir a planilha.",
        );
        return;
      }
      setAssignOpen(false);
      setActionMsg("Planilha atribuída com sucesso.");
      await Promise.all([loadDetail(), onRefresh()]);
    } catch {
      setError("Erro de conexão ao atribuir planilha.");
    } finally {
      setAssigning(false);
    }
  };

  const handleAddFriend = async () => {
    if (!detail) return;
    setAddingFriend(true);
    setError("");
    setActionMsg("");
    try {
      const res = await fetch("/api/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: detail.profile.username,
          relationType: "friend",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          data.erro || data.error || "Não foi possível enviar convite de amizade.",
        );
        return;
      }
      setActionMsg(
        data.connection?.status === "accepted"
          ? "Conexão aceita."
          : "Convite de amizade enviado.",
      );
      await Promise.all([loadDetail(), onRefresh()]);
    } catch {
      setError("Erro de conexão ao enviar convite.");
    } finally {
      setAddingFriend(false);
    }
  };

  const handleRemoveConnection = async () => {
    if (!confirmRemove) return;
    setRemoving(true);
    setError("");
    try {
      const res = await fetch(`/api/connections/${confirmRemove.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.erro || data.error || "Não foi possível remover vínculo.");
        return;
      }
      setConfirmRemove(null);
      await onRefresh();
      onClose();
    } catch {
      setError("Erro de conexão ao remover vínculo.");
    } finally {
      setRemoving(false);
    }
  };

  const handleClone = async (planId: string) => {
    setError("");
    const res = await onClonePlan(planId);
    if (!res.ok) {
      setError(res.error || "Não foi possível copiar esta planilha.");
      return;
    }
    setClonedId(planId);
    setActionMsg("Planilha copiada para suas fichas.");
  };

  const handleKudo = async (logId: string, emoji: "🔥" | "💪") => {
    setError("");
    const res = await onToggleKudo(logId, emoji);
    if (!res.ok) {
      setError(res.error || "Não foi possível enviar reação.");
      return;
    }
    await loadDetail();
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Perfil do usuário"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet modal-sheet--wide stack-md">
        <div className="row-between">
          <span className="section-kicker">Perfil</span>
          <button
            type="button"
            onClick={onClose}
            className="icon-btn icon-btn--compact"
            aria-label="Fechar perfil"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        {loading ? (
          <div className="app-loading">
            <Loader2 size={20} strokeWidth={1.75} className="spin" />
            <span>Carregando perfil...</span>
          </div>
        ) : !detail ? (
          <div className="error-box" role="alert">
            {error || "Perfil não encontrado."}
          </div>
        ) : (
          <>
            {/* Identidade */}
            <div className="profile-modal-identity">
              <Avatar
                name={detail.profile.displayName}
                color={detail.profile.avatarColor}
                size="md"
                ring={detail.profile.trainedToday}
              />
              <div className="profile-modal-meta">
                <div className="row-wrap profile-name-row">
                  <h2>{detail.profile.displayName}</h2>
                  {detail.profile.role !== "MEMBER" && (
                    <span
                      className={`badge role-badge-inline mono ${
                        detail.profile.role === "ADMIN"
                          ? "badge--flame"
                          : "badge--emerald"
                      }`}
                    >
                      {ROLE_META[detail.profile.role].shortLabel}
                    </span>
                  )}
                </div>
                <p className="muted-text mono">
                  @{detail.profile.username} ·{" "}
                  {GOAL_META[detail.profile.goal].shortLabel}
                </p>
                <div className="row-wrap member-relation-badges">
                  {detail.relationship.isMyStudent && (
                    <span className="badge badge--emerald">Seu aluno</span>
                  )}
                  {detail.relationship.isMyCoach && (
                    <span className="badge badge--brand">Seu personal</span>
                  )}
                  {detail.relationship.isFriend && (
                    <span className="badge badge--muted">Amigo</span>
                  )}
                  {detail.relationship.sharedGroupNames.slice(0, 2).map((g) => (
                    <span key={g} className="badge badge--muted">
                      {g}
                    </span>
                  ))}
                  {detail.relationship.sharedGroupNames.length > 2 && (
                    <span className="badge badge--muted mono">
                      +{detail.relationship.sharedGroupNames.length - 2}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {error && (
              <div className="error-box" role="alert">
                {error}
              </div>
            )}
            {actionMsg && (
              <div className="success-box" role="status">
                <span className="inline-icon-text">
                  <Check size={14} strokeWidth={2.25} />
                  {actionMsg}
                </span>
              </div>
            )}

            {/* KPIs */}
            <div className="progress-kpi-grid">
              <div className="progress-kpi-cell">
                <span className="section-kicker">Sequência</span>
                <strong className="num">
                  {String(detail.profile.currentStreak).padStart(2, "0")}d
                </strong>
                <span className="muted-text mono">
                  {detail.profile.trainedToday ? "Feito hoje" : "Pendente"}
                </span>
              </div>
              <div className="progress-kpi-cell">
                <span className="section-kicker">Recorde</span>
                <strong className="num">
                  {String(detail.profile.bestStreak).padStart(2, "0")}d
                </strong>
                <span className="muted-text mono">Consecutivos</span>
              </div>
              <div className="progress-kpi-cell">
                <span className="section-kicker">Sessões</span>
                <strong className="num">
                  {String(detail.profile.totalWorkouts).padStart(2, "0")}
                </strong>
                <span className="muted-text mono">
                  {detail.profile.lastWorkoutDate
                    ? formatDatePtBr(detail.profile.lastWorkoutDate)
                    : "Sem registros"}
                </span>
              </div>
            </div>

            {/* Ações rápidas */}
            {(canAssign ||
              (!detail.relationship.isSelf && !detail.relationship.isFriend) ||
              detail.relationship.friendConnectionId ||
              detail.relationship.studentConnectionId) && (
              <div className="row-wrap member-quick-actions">
                {!detail.relationship.isSelf &&
                  !detail.relationship.isFriend && (
                    <button
                      type="button"
                      disabled={addingFriend}
                      onClick={handleAddFriend}
                      className="btn btn--primary btn--sm"
                    >
                      <UserPlus size={13} strokeWidth={1.75} />
                      {addingFriend ? "Enviando..." : "Adicionar amigo"}
                    </button>
                  )}

                {canAssign && (
                  <button
                    type="button"
                    onClick={() => {
                      setAssignOpen((v) => !v);
                      setConfirmRemove(null);
                      if (!selectedAssignPlanId && myPlans[0]) {
                        setSelectedAssignPlanId(myPlans[0].id);
                      }
                    }}
                    className="btn btn--primary btn--sm"
                  >
                    <Send size={13} strokeWidth={1.75} />
                    Atribuir planilha
                  </button>
                )}

                {detail.relationship.studentConnectionId && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmRemove({
                        id: detail.relationship.studentConnectionId!,
                        label: "Remover vínculo de aluno?",
                      });
                      setAssignOpen(false);
                    }}
                    className="btn btn--secondary btn--sm"
                  >
                    <UserMinus size={13} strokeWidth={1.75} />
                    Desvincular aluno
                  </button>
                )}

                {detail.relationship.friendConnectionId && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmRemove({
                        id: detail.relationship.friendConnectionId!,
                        label: "Desfazer amizade?",
                      });
                      setAssignOpen(false);
                    }}
                    className="btn btn--secondary btn--sm"
                  >
                    <UserMinus size={13} strokeWidth={1.75} />
                    Remover amigo
                  </button>
                )}
              </div>
            )}

            {/* Painel inline de atribuição */}
            {assignOpen && (
              <div className="inner-card stack-sm">
                <span className="section-kicker">
                  Enviar uma cópia da sua planilha
                </span>
                {myPlans.length === 0 ? (
                  <p className="muted-text">
                    Crie uma planilha na aba Planilhas antes de atribuir.
                  </p>
                ) : (
                  <div className="member-inline-form">
                    <select
                      aria-label="Selecionar planilha"
                      value={selectedAssignPlanId}
                      onChange={(e) => setSelectedAssignPlanId(e.target.value)}
                      className="input-control"
                    >
                      {myPlans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.title} ({p.days.length}{" "}
                          {p.days.length === 1 ? "dia" : "dias"})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={assigning || !selectedAssignPlanId}
                      onClick={handleAssign}
                      className="btn btn--primary btn--sm shrink-0"
                    >
                      {assigning ? "Enviando..." : "Enviar"}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Confirmação inline de remoção de vínculo */}
            {confirmRemove && (
              <div className="inner-card stack-sm">
                <p className="muted-text">
                  <strong className="text-primary">
                    {confirmRemove.label}
                  </strong>{" "}
                  Você deixará de ver os dados compartilhados deste vínculo.
                </p>
                <div className="row-wrap">
                  <button
                    type="button"
                    disabled={removing}
                    onClick={() => setConfirmRemove(null)}
                    className="btn btn--secondary btn--sm"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={removing}
                    onClick={handleRemoveConnection}
                    className="btn btn--danger btn--sm"
                  >
                    {removing ? "Removendo..." : "Confirmar"}
                  </button>
                </div>
              </div>
            )}

            {/* Abas internas */}
            <div className="subtab-bar" role="tablist" aria-label="Detalhes do perfil">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "plans"}
                onClick={() => setActiveTab("plans")}
                className={`subtab-item ${activeTab === "plans" ? "active" : ""}`}
              >
                Planilhas ({String(detail.plans.length).padStart(2, "0")})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "activities"}
                onClick={() => setActiveTab("activities")}
                className={`subtab-item ${activeTab === "activities" ? "active" : ""}`}
              >
                Atividades ({String(detail.recentLogs.length).padStart(2, "0")})
              </button>
              {detail.accessLevel === "full" && (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "progress"}
                  onClick={() => setActiveTab("progress")}
                  className={`subtab-item ${activeTab === "progress" ? "active" : ""}`}
                >
                  Evolução
                </button>
              )}
            </div>

            {/* Conteúdo: PLANILHAS */}
            {activeTab === "plans" && (
              <div className="stack-sm">
                {detail.plans.length === 0 ? (
                  <div className="empty-state">
                    <p>
                      {detail.accessLevel === "full"
                        ? "Este perfil ainda não possui planilhas cadastradas."
                        : "Nenhuma planilha pública neste perfil."}
                    </p>
                  </div>
                ) : (
                  detail.plans.map((plan) => {
                    const isExpanded = expandedPlanId === plan.id;
                    const wasCloned = clonedId === plan.id;
                    return (
                      <div key={plan.id} className="surface-card stack-sm">
                        <div className="row-between">
                          <div className="tabular-row-main">
                            <div className="row-wrap">
                              <strong className="tabular-row-title">
                                {plan.title}
                              </strong>
                              {plan.visibility === "friends" && (
                                <span className="badge badge--emerald">
                                  <Globe size={10} strokeWidth={1.75} />
                                  Pública
                                </span>
                              )}
                              {plan.visibility === "private" &&
                                detail.accessLevel === "full" && (
                                  <span className="badge badge--muted">
                                    <Lock size={10} strokeWidth={1.75} />
                                    Privada
                                  </span>
                                )}
                            </div>
                            <span className="muted-text mono tabular-row-sub">
                              {GOAL_META[plan.goal].shortLabel} ·{" "}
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
                              aria-label="Expandir treinos da planilha"
                            >
                              {isExpanded ? (
                                <ChevronUp size={15} strokeWidth={1.75} />
                              ) : (
                                <ChevronDown size={15} strokeWidth={1.75} />
                              )}
                            </button>
                            {!detail.relationship.isSelf &&
                              (wasCloned ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onNavigateToPlans();
                                  }}
                                  className="btn btn--primary btn--sm"
                                >
                                  <Check size={12} strokeWidth={2.25} />
                                  Abrir
                                  <ArrowRight size={12} strokeWidth={1.75} />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleClone(plan.id)}
                                  className="btn btn--secondary btn--sm"
                                >
                                  <Copy size={12} strokeWidth={1.75} />
                                  Copiar
                                </button>
                              ))}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="stack-sm">
                            {plan.days.map((day) => {
                              const blocks = groupExercisesIntoBlocks(
                                day.exercises,
                              );
                              return (
                                <div key={day.id} className="inner-card stack-sm">
                                  <div className="row-between">
                                    <div className="tabular-row-main">
                                      <strong className="tabular-row-title">
                                        {day.name}
                                      </strong>
                                      <span className="muted-text mono tabular-row-sub">
                                        {day.focus} ·{" "}
                                        {String(day.exercises.length).padStart(
                                          2,
                                          "0",
                                        )}{" "}
                                        ex
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onClose();
                                        onStartWorkout(plan, day);
                                      }}
                                      className="btn btn--primary btn--sm"
                                    >
                                      <Play size={11} fill="currentColor" />
                                      Treinar
                                    </button>
                                  </div>

                                  <div className="tabular-list">
                                    {blocks.map((block, bIdx) =>
                                      block.kind === "superset" ? (
                                        <div
                                          key={`${block.group}-${bIdx}`}
                                          className="superset-group"
                                        >
                                          <div className="superset-group-head">
                                            <span className="superset-badge mono">
                                              {block.group}
                                            </span>
                                            <span className="superset-group-label">
                                              {block.label}
                                            </span>
                                          </div>
                                          {block.items.map((item, sIdx) => (
                                            <div
                                              key={item.exercise.id}
                                              className="tabular-row superset-group-row"
                                            >
                                              <span className="superset-sub-index mono">
                                                {`${block.group}${sIdx + 1}`}
                                              </span>
                                              <div className="tabular-row-main">
                                                <strong className="tabular-row-title">
                                                  {item.exercise.name}
                                                </strong>
                                                <span className="muted-text mono tabular-row-sub">
                                                  {item.exercise.sets}x
                                                  {item.exercise.reps} ·{" "}
                                                  {item.exercise.restSeconds}s
                                                </span>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      ) : (
                                        <div
                                          key={block.items[0].exercise.id}
                                          className="tabular-row"
                                        >
                                          <div className="tabular-row-main">
                                            <strong className="tabular-row-title">
                                              {block.items[0].exercise.name}
                                            </strong>
                                            <span className="muted-text mono tabular-row-sub">
                                              {block.items[0].exercise.sets}x
                                              {block.items[0].exercise.reps} ·{" "}
                                              {block.items[0].exercise.restSeconds}s
                                            </span>
                                          </div>
                                        </div>
                                      ),
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* Conteúdo: ATIVIDADES */}
            {activeTab === "activities" && (
              <div className="stack-sm">
                {detail.recentLogs.length === 0 ? (
                  <div className="empty-state">
                    <p>Nenhuma atividade disponível ainda.</p>
                  </div>
                ) : (
                  detail.recentLogs.map((log) => {
                    const fireUsers = log.kudos.filter((k) => k.emoji === "🔥");
                    const muscleUsers = log.kudos.filter(
                      (k) => k.emoji === "💪",
                    );
                    const iFired = fireUsers.some(
                      (k) => k.userId === currentUser.id,
                    );
                    const iMuscled = muscleUsers.some(
                      (k) => k.userId === currentUser.id,
                    );

                    return (
                      <article key={log.id} className="surface-card stack-sm">
                        <div className="row-between">
                          <div className="tabular-row-main">
                            <span className="section-kicker">
                              {log.planTitle}
                            </span>
                            <strong className="feed-day-title">
                              {log.dayName}
                            </strong>
                            <span className="muted-text mono tabular-row-sub">
                              {formatDatePtBr(log.performedDate)}
                              {!log.sharedToFeed ? " · Privado" : ""}
                            </span>
                          </div>
                          <span className="badge badge--muted mono">
                            <Clock size={12} strokeWidth={1.6} />
                            {log.durationMinutes} min
                          </span>
                        </div>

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
                        {log.photoUrl && (
                          <img
                            src={log.photoUrl}
                            alt={`Foto do treino ${log.dayName}`}
                            className="feed-workout-photo"
                            loading="lazy"
                          />
                        )}

                        {log.sharedToFeed && (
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
                        )}
                      </article>
                    );
                  })
                )}
              </div>
            )}

            {/* Conteúdo: EVOLUÇÃO (exclusivo próprio perfil ou Personal do aluno) */}
            {activeTab === "progress" && detail.accessLevel === "full" && (
              <ProgressReportPanel myLogs={detail.allLogs || []} />
            )}
          </>
        )}
      </div>
    </div>
  );
};
