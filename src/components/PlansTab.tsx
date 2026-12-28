"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  Globe,
  Link2,
  Lock,
  Play,
  Plus,
  Send,
  Share2,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { ExercisePickerInput } from "@/components/ExercisePickerInput";
import {
  ClearableTextInput,
  ClearOnFocusInput,
} from "@/components/SmartInputs";
import { GOAL_META, ROLE_META } from "@/domain/constants";
import type {
  FitnessGoal,
  FriendSummary,
  PlanVisibility,
  UserProfile,
  WorkoutDay,
  WorkoutPlan,
} from "@/domain/types";
import { useBodyScrollLock, useEscapeKey } from "@/hooks/useMobileUx";
import {
  SUPERSET_GROUPS,
  groupExercisesIntoBlocks,
  normalizeSupersetGroup,
} from "@/services/WorkoutBlockService";

interface PlansTabProps {
  user: UserProfile;
  myPlans: WorkoutPlan[];
  sharedWithMe: WorkoutPlan[];
  friends: FriendSummary[];
  onStartWorkout: (plan: WorkoutPlan, day: WorkoutDay) => void;
  onRefresh: () => Promise<void>;
  onNavigateToGenerator: () => void;
  onOpenMemberProfile?: (memberId: string) => void;
}

interface DraftExercise {
  id?: string;
  catalogId?: string;
  name: string;
  muscleGroup: string;
  sets: string;
  reps: string;
  restSeconds: string;
  notes: string;
  supersetGroup: string;
}

interface DraftDay {
  id?: string;
  name: string;
  focus: string;
  exercises: DraftExercise[];
}

function createInitialDays(): DraftDay[] {
  return [
    {
      name: "",
      focus: "",
      exercises: [
        {
          name: "",
          muscleGroup: "",
          sets: "4",
          reps: "8-10",
          restSeconds: "90",
          notes: "",
          supersetGroup: "",
        },
      ],
    },
  ];
}

const LETTERS = ["A", "B", "C", "D", "E", "F", "G"];

export const PlansTab: React.FC<PlansTabProps> = ({
  user,
  myPlans,
  sharedWithMe,
  friends,
  onStartWorkout,
  onRefresh,
  onNavigateToGenerator,
  onOpenMemberProfile,
}) => {
  const [subTab, setSubTab] = useState<"mine" | "shared">("mine");
  const [expandedPlanId, setExpandedPlanId] = useState<string | null>(
    myPlans[0]?.id ?? null,
  );
  const [toast, setToast] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Modal de compartilhamento
  const [sharingPlan, setSharingPlan] = useState<WorkoutPlan | null>(null);
  const [shareVisibility, setShareVisibility] =
    useState<PlanVisibility>("friends");
  const [shareTargets, setShareTargets] = useState<string[]>([]);
  const [shareError, setShareError] = useState("");
  const [savingShare, setSavingShare] = useState(false);

  // Modal de atribuição direta (PERSONAL / ADMIN)
  const [assigningPlan, setAssigningPlan] = useState<WorkoutPlan | null>(null);
  const [assignTargetId, setAssignTargetId] = useState("");
  const [assignError, setAssignError] = useState("");
  const [assigning, setAssigning] = useState(false);

  // Modal de confirmação de exclusão
  const [deleteTarget, setDeleteTarget] = useState<WorkoutPlan | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Modal de criar / editar planilha multi-dias
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formGoal, setFormGoal] = useState<FitnessGoal>(user.goal);
  const [formVisibility, setFormVisibility] =
    useState<PlanVisibility>("friends");
  const [formDays, setFormDays] = useState<DraftDay[]>(createInitialDays);
  const [formError, setFormError] = useState("");
  const [savingPlan, setSavingPlan] = useState(false);

  const canAssignPlans = user.role === "ADMIN" || user.role === "PERSONAL";
  const otherFriends = friends.filter((f) => f.id !== user.id);
  const friendsById = new Map(friends.map((f) => [f.id, f]));

  const anyModalOpen = Boolean(
    sharingPlan || assigningPlan || deleteTarget || editorOpen,
  );
  useBodyScrollLock(anyModalOpen);
  useEscapeKey(anyModalOpen, () => {
    setSharingPlan(null);
    setAssigningPlan(null);
    setDeleteTarget(null);
    setEditorOpen(false);
  });

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = (msg: string) => {
    setActionError(null);
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  };

  const openCreateModal = () => {
    setEditingPlanId(null);
    setFormTitle("");
    setFormDesc("");
    setFormGoal(user.goal);
    setFormVisibility("friends");
    setFormDays(createInitialDays());
    setFormError("");
    setEditorOpen(true);
  };

  const openEditModal = (plan: WorkoutPlan) => {
    setEditingPlanId(plan.id);
    setFormTitle(plan.title);
    setFormDesc(plan.description);
    setFormGoal(plan.goal);
    setFormVisibility(plan.visibility);
    setFormDays(
      plan.days.map((d) => ({
        id: d.id,
        name: d.name,
        focus: d.focus,
        exercises: d.exercises.map((ex) => ({
          id: ex.id,
          catalogId: ex.catalogId,
          name: ex.name,
          muscleGroup: ex.muscleGroup,
          sets: String(ex.sets),
          reps: ex.reps,
          restSeconds: String(ex.restSeconds),
          notes: ex.notes || "",
          supersetGroup: ex.supersetGroup || "",
        })),
      })),
    );
    setFormError("");
    setEditorOpen(true);
  };

  const openShareModal = (plan: WorkoutPlan) => {
    setSharingPlan(plan);
    setShareVisibility(plan.visibility);
    setShareTargets(plan.sharedWithUserIds || []);
    setShareError("");
  };

  const openAssignModal = (plan: WorkoutPlan) => {
    setAssigningPlan(plan);
    setAssignTargetId(otherFriends[0]?.id ?? "");
    setAssignError("");
  };

  const handleAssignPlan = async () => {
    if (!assigningPlan || !assignTargetId) {
      setAssignError("Selecione o perfil que receberá a planilha.");
      return;
    }

    setAssigning(true);
    setAssignError("");
    try {
      const res = await fetch(`/api/plans/${assigningPlan.id}/assign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId: assignTargetId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAssignError(
          data.erro || data.error || "Não foi possível atribuir a planilha.",
        );
        return;
      }
      const targetName =
        friendsById.get(assignTargetId)?.displayName || "o perfil selecionado";
      setAssigningPlan(null);
      await onRefresh();
      showToast(`Planilha atribuída para ${targetName}.`);
    } catch {
      setAssignError("Erro de conexão ao atribuir planilha.");
    } finally {
      setAssigning(false);
    }
  };

  const handleSaveShare = async () => {
    if (!sharingPlan) return;
    if (shareVisibility === "selected" && shareTargets.length === 0) {
      setShareError(
        "Selecione pelo menos 1 perfil ou altere para 'Somente eu (Privada)'.",
      );
      return;
    }

    setSavingShare(true);
    setShareError("");
    try {
      const res = await fetch(`/api/plans/${sharingPlan.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          visibility: shareVisibility,
          sharedWithUserIds: shareVisibility === "selected" ? shareTargets : [],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setShareError(
          data.erro ||
            data.error ||
            "Não foi possível atualizar o compartilhamento.",
        );
        return;
      }
      await onRefresh();
      setSharingPlan(null);
      showToast("Compartilhamento atualizado.");
    } catch {
      setShareError("Erro de conexão ao salvar compartilhamento.");
    } finally {
      setSavingShare(false);
    }
  };

  const handleClone = async (planId: string) => {
    setActionError(null);
    try {
      const res = await fetch(`/api/plans/${planId}/clone`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(
          data.erro || data.error || "Não foi possível copiar esta planilha.",
        );
        return;
      }
      await onRefresh();
      setSubTab("mine");
      setExpandedPlanId(data.plan?.id ?? null);
      showToast("Planilha copiada para suas fichas.");
    } catch {
      setActionError("Erro de conexão ao copiar planilha.");
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/plans/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(
          data.erro || data.error || "Não foi possível excluir a planilha.",
        );
        setDeleteTarget(null);
        return;
      }
      setDeleteTarget(null);
      await onRefresh();
      showToast("Planilha excluída.");
    } catch {
      setActionError("Erro de conexão ao excluir planilha.");
    } finally {
      setDeleting(false);
    }
  };

  const handleSaveManualPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    if (formTitle.trim().length < 2) {
      setFormError("Informe um nome para a planilha (mínimo 2 letras).");
      return;
    }

    const normalizedDays = formDays.map((day, dIdx) => ({
      id: day.id,
      name: day.name.trim() || `Treino ${LETTERS[dIdx] || dIdx + 1}`,
      focus: day.focus.trim() || "Geral",
      estimatedMinutes: Math.max(25, day.exercises.length * 10),
      exercises: day.exercises
        .filter((ex) => ex.name.trim().length > 0)
        .map((ex) => {
          const parsedRest =
            ex.restSeconds.trim() === "" ? 60 : Number(ex.restSeconds);
          return {
            id: ex.id,
            catalogId: ex.catalogId,
            name: ex.name.trim(),
            muscleGroup: ex.muscleGroup.trim() || "Geral",
            sets: Math.min(12, Math.max(1, Number(ex.sets) || 3)),
            reps: ex.reps.trim() || "10",
            restSeconds: Math.min(
              600,
              Math.max(
                0,
                Number.isFinite(parsedRest) ? Math.round(parsedRest) : 60,
              ),
            ),
            notes: ex.notes.trim() || undefined,
            supersetGroup: normalizeSupersetGroup(ex.supersetGroup),
          };
        }),
    }));

    if (normalizedDays.some((d) => d.exercises.length === 0)) {
      setFormError("Cada dia precisa ter pelo menos 1 exercício com nome.");
      return;
    }

    setSavingPlan(true);
    try {
      const isEdit = Boolean(editingPlanId);
      const url = isEdit ? `/api/plans/${editingPlanId}` : "/api/plans";
      const method = isEdit ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: formTitle.trim(),
          description: formDesc.trim() || "Planilha montada manualmente.",
          goal: formGoal,
          visibility: formVisibility,
          ...(isEdit ? {} : { source: "manual" }),
          days: normalizedDays,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(
          data.erro || data.error || "Não foi possível salvar a planilha.",
        );
        return;
      }

      await onRefresh();
      setEditorOpen(false);
      setExpandedPlanId(data.plan?.id ?? null);
      showToast(isEdit ? "Planilha atualizada." : "Planilha criada.");
    } catch {
      setFormError("Erro de conexão ao salvar planilha.");
    } finally {
      setSavingPlan(false);
    }
  };

  const displayedPlans = subTab === "mine" ? myPlans : sharedWithMe;

  return (
    <div className="stack-md">
      {toast && (
        <div className="success-box" role="status">
          <span className="inline-icon-text">
            <Check size={15} strokeWidth={2.25} />
            {toast}
          </span>
        </div>
      )}

      {actionError && (
        <div className="error-box" role="alert">
          {actionError}
        </div>
      )}

      {/* Sub-abas + ação nova planilha */}
      <div className="plans-toolbar">
        <div className="segmented-tabs plans-subtabs">
          <button
            type="button"
            className={subTab === "mine" ? "active" : ""}
            onClick={() => setSubTab("mine")}
          >
            Minhas <span className="num">({myPlans.length})</span>
          </button>
          <button
            type="button"
            className={subTab === "shared" ? "active" : ""}
            onClick={() => setSubTab("shared")}
          >
            Compartilhadas <span className="num">({sharedWithMe.length})</span>
          </button>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="btn btn--secondary"
        >
          <Plus size={15} strokeWidth={1.75} />
          Nova planilha
        </button>
      </div>

      {displayedPlans.length === 0 ? (
        <div className="empty-state">
          <h3>
            {subTab === "mine"
              ? "Nenhuma planilha salva"
              : "Nenhuma planilha compartilhada"}
          </h3>
          <p>
            {subTab === "mine"
              ? "Crie uma divisão manual ou gere uma planilha na aba Gerar."
              : "Quando outro perfil compartilhar uma planilha com você, ela aparecerá aqui."}
          </p>
          {subTab === "mine" && (
            <div className="row-wrap empty-state-actions">
              <button
                type="button"
                onClick={openCreateModal}
                className="btn btn--secondary btn--sm"
              >
                <Plus size={14} strokeWidth={1.75} />
                Nova planilha
              </button>
              <button
                type="button"
                onClick={onNavigateToGenerator}
                className="btn btn--primary btn--sm"
              >
                Gerar planilha
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="stack-md">
          {displayedPlans.map((plan) => {
            const isOwner = plan.ownerId === user.id;
            const isExpanded = expandedPlanId === plan.id;
            const goalMeta = GOAL_META[plan.goal];
            const selectedNames = plan.sharedWithUserIds
              .map((id) => friendsById.get(id)?.displayName.split(" ")[0])
              .filter(Boolean);

            return (
              <article key={plan.id} className="surface-card stack-sm">
                <div className="row-between plan-card-top">
                  <div className="tabular-row-main">
                    <div className="row-wrap plan-card-badges">
                      <span className={`badge badge--${goalMeta.tone}`}>
                        {goalMeta.shortLabel}
                      </span>
                      {plan.source === "gemini" && (
                        <span className="badge badge--brand">IA</span>
                      )}
                      {plan.source === "smart_engine" && (
                        <span className="badge badge--muted">Calculada</span>
                      )}
                      {plan.clonedFromAuthor && (
                        <span className="badge badge--emerald">
                          Cópia · {plan.clonedFromAuthor}
                        </span>
                      )}
                    </div>

                    <h2 className="plan-card-title">{plan.title}</h2>
                    {plan.description && (
                      <p className="muted-text plan-card-desc">
                        {plan.description}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedPlanId(isExpanded ? null : plan.id)
                    }
                    className="icon-btn icon-btn--compact"
                    aria-label={
                      isExpanded ? "Recolher planilha" : "Expandir planilha"
                    }
                  >
                    {isExpanded ? (
                      <ChevronUp size={16} strokeWidth={1.75} />
                    ) : (
                      <ChevronDown size={16} strokeWidth={1.75} />
                    )}
                  </button>
                </div>

                {/* Rodapé de visibilidade e ações */}
                <div className="row-between plan-card-footer">
                  <div className="row-wrap muted-text plan-meta-line">
                    {!isOwner ? (
                      <button
                        type="button"
                        onClick={() => onOpenMemberProfile?.(plan.ownerId)}
                        className="plan-owner-btn"
                        aria-label={`Abrir perfil de ${plan.ownerName}`}
                      >
                        <Avatar
                          name={plan.ownerName}
                          color={plan.ownerAvatarColor}
                          size="xs"
                        />
                        <strong className="plan-owner-name">
                          {plan.ownerName}
                        </strong>
                      </button>
                    ) : plan.visibility === "private" ? (
                      <span className="inline-icon-text">
                        <Lock size={13} strokeWidth={1.6} /> Privada
                      </span>
                    ) : plan.visibility === "friends" ? (
                      <span className="inline-icon-text">
                        <Globe size={13} strokeWidth={1.6} /> Pública
                      </span>
                    ) : (
                      <span className="inline-icon-text">
                        <UserCheck size={13} strokeWidth={1.6} />
                        {selectedNames.length > 0
                          ? selectedNames.join(", ")
                          : `${plan.sharedWithUserIds.length} perfil(is)`}
                      </span>
                    )}
                    <span>·</span>
                    <span className="mono">
                      {String(plan.days.length).padStart(2, "0")}{" "}
                      {plan.days.length === 1 ? "treino" : "treinos"}
                    </span>
                  </div>

                  <div className="row-wrap">
                    {isOwner ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(plan)}
                          className="btn btn--secondary btn--sm"
                        >
                          <Edit3 size={13} strokeWidth={1.75} />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => openShareModal(plan)}
                          className="btn btn--secondary btn--sm"
                        >
                          <Share2 size={13} strokeWidth={1.75} />
                          Compartilhar
                        </button>
                        {canAssignPlans && otherFriends.length > 0 && (
                          <button
                            type="button"
                            onClick={() => openAssignModal(plan)}
                            className="btn btn--secondary btn--sm"
                          >
                            <Send size={13} strokeWidth={1.75} />
                            Atribuir
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(plan)}
                          className="icon-btn icon-btn--compact icon-btn--danger"
                          aria-label={`Excluir ${plan.title}`}
                        >
                          <Trash2 size={14} strokeWidth={1.75} />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleClone(plan.id)}
                        className="btn btn--secondary btn--sm"
                      >
                        <Copy size={13} strokeWidth={1.75} />
                        Copiar ficha
                      </button>
                    )}
                  </div>
                </div>

                {/* Dias e exercícios expandidos em lista tabular */}
                {isExpanded && (
                  <div className="stack-md plan-expanded-body">
                    {plan.days.map((day) => (
                      <div key={day.id} className="stack-sm">
                        <div className="row-between">
                          <div className="tabular-row-main">
                            <h3 className="day-block-title">{day.name}</h3>
                            <p className="muted-text mono">
                              {day.focus} · ~{day.estimatedMinutes} min
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onStartWorkout(plan, day)}
                            className="btn btn--primary btn--sm"
                          >
                            <Play size={12} fill="currentColor" />
                            Iniciar
                          </button>
                        </div>

                        <div className="tabular-list">
                          {groupExercisesIntoBlocks(day.exercises).map(
                            (block) => {
                              if (block.kind === "superset" && block.group) {
                                return (
                                  <div
                                    key={`superset-${block.group}-${block.items[0].index}`}
                                    className="superset-group"
                                  >
                                    <div className="superset-group-head">
                                      <span className="superset-badge mono">
                                        {block.group}
                                      </span>
                                      <span className="superset-group-label">
                                        {block.label} · Alterne os exercícios
                                      </span>
                                    </div>
                                    {block.items.map((item, pos) => (
                                      <div
                                        key={item.exercise.id}
                                        className="tabular-row superset-group-row"
                                      >
                                        <div className="exercise-list-left">
                                          <span className="num superset-sub-index">
                                            {block.group}
                                            {pos + 1}
                                          </span>
                                          <div className="tabular-row-main">
                                            <strong className="tabular-row-title">
                                              {item.exercise.name}
                                            </strong>
                                            <span className="muted-text tabular-row-sub">
                                              {item.exercise.muscleGroup}
                                              {item.exercise.notes
                                                ? ` · ${item.exercise.notes}`
                                                : ""}
                                            </span>
                                          </div>
                                        </div>
                                        <div className="prescription-stack num">
                                          <strong>
                                            {item.exercise.sets}x
                                            {item.exercise.reps}
                                          </strong>
                                          <span className="muted-text">
                                            {item.exercise.restSeconds === 0
                                              ? "0s (direto)"
                                              : `${item.exercise.restSeconds}s`}
                                          </span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                );
                              }

                              const item = block.items[0];
                              return (
                                <div
                                  key={item.exercise.id}
                                  className="tabular-row"
                                >
                                  <div className="exercise-list-left">
                                    <span className="num rank-index">
                                      {String(item.index + 1).padStart(2, "0")}
                                    </span>
                                    <div className="tabular-row-main">
                                      <strong className="tabular-row-title">
                                        {item.exercise.name}
                                      </strong>
                                      <span className="muted-text tabular-row-sub">
                                        {item.exercise.muscleGroup}
                                        {item.exercise.notes
                                          ? ` · ${item.exercise.notes}`
                                          : ""}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="prescription-stack num">
                                    <strong>
                                      {item.exercise.sets}x{item.exercise.reps}
                                    </strong>
                                    <span className="muted-text">
                                      {item.exercise.restSeconds === 0
                                        ? "0s (direto)"
                                        : `${item.exercise.restSeconds}s`}
                                    </span>
                                  </div>
                                </div>
                              );
                            },
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Modal de compartilhamento */}
      {sharingPlan && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Compartilhar planilha"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSharingPlan(null);
          }}
        >
          <div className="modal-sheet stack-md">
            <div className="row-between">
              <div className="tabular-row-main">
                <h3 className="modal-title">Compartilhar planilha</h3>
                <p className="muted-text">{sharingPlan.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setSharingPlan(null)}
                className="icon-btn icon-btn--compact"
                aria-label="Fechar"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>

            {shareError && (
              <div className="error-box" role="alert">
                {shareError}
              </div>
            )}

            <div className="stack-sm">
              {(
                [
                  {
                    value: "friends",
                    title: "Todos os perfis do grupo",
                    desc: "Qualquer perfil pode visualizar e copiar esta divisão.",
                    icon: Globe,
                  },
                  {
                    value: "selected",
                    title: "Perfis específicos",
                    desc: "Defina manualmente quem terá acesso à ficha.",
                    icon: UserCheck,
                  },
                  {
                    value: "private",
                    title: "Somente eu (Privada)",
                    desc: "Apenas sua conta visualiza esta planilha.",
                    icon: Lock,
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = shareVisibility === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      setShareVisibility(opt.value);
                      setShareError("");
                    }}
                    className={`choice-card choice-card--icon ${active ? "active" : ""}`}
                  >
                    <Icon size={16} strokeWidth={1.6} className="shrink-0" />
                    <div>
                      <strong>{opt.title}</strong>
                      <span>{opt.desc}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            {shareVisibility === "selected" && (
              <div className="inner-card stack-sm">
                <span className="section-kicker">Selecionar perfis</span>
                {otherFriends.length === 0 ? (
                  <p className="muted-text">
                    Nenhum outro perfil cadastrado.
                  </p>
                ) : (
                  otherFriends.map((friend) => {
                    const checked = shareTargets.includes(friend.id);
                    return (
                      <label
                        key={friend.id}
                        className="row-between share-friend-row"
                      >
                        <div className="group-row-left">
                          <Avatar
                            name={friend.displayName}
                            color={friend.avatarColor}
                            size="xs"
                          />
                          <div className="tabular-row-main">
                            <strong className="tabular-row-title">
                              {friend.displayName}
                            </strong>
                            <span className="muted-text mono">
                              @{friend.username}
                            </span>
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setShareError("");
                            if (e.target.checked) {
                              setShareTargets((prev) => [...prev, friend.id]);
                            } else {
                              setShareTargets((prev) =>
                                prev.filter((id) => id !== friend.id),
                              );
                            }
                          }}
                          className="accent-checkbox"
                        />
                      </label>
                    );
                  })
                )}
              </div>
            )}

            <button
              type="button"
              disabled={
                savingShare ||
                (shareVisibility === "selected" && shareTargets.length === 0)
              }
              onClick={handleSaveShare}
              className="btn btn--primary btn--full"
            >
              {savingShare ? "Salvando..." : "Salvar compartilhamento"}
            </button>
          </div>
        </div>
      )}

      {/* Modal de atribuição direta (Personal / Admin) */}
      {assigningPlan && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Atribuir planilha"
          onClick={(e) => {
            if (e.target === e.currentTarget && !assigning) {
              setAssigningPlan(null);
            }
          }}
        >
          <div className="modal-sheet stack-md">
            <div className="row-between">
              <div className="tabular-row-main">
                <h3 className="modal-title">Atribuir planilha</h3>
                <p className="muted-text">{assigningPlan.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setAssigningPlan(null)}
                className="icon-btn icon-btn--compact"
                aria-label="Fechar"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>

            <p className="muted-text">
              Uma cópia privada desta planilha será enviada diretamente para as
              fichas do perfil selecionado.
            </p>

            {assignError && (
              <div className="error-box" role="alert">
                {assignError}
              </div>
            )}

            <div className="inner-card stack-sm">
              <span className="section-kicker">Selecionar destinatário</span>
              {otherFriends.length === 0 ? (
                <p className="muted-text">Nenhum outro perfil cadastrado.</p>
              ) : (
                otherFriends.map((friend) => (
                  <label
                    key={friend.id}
                    className="row-between share-friend-row"
                  >
                    <div className="group-row-left">
                      <Avatar
                        name={friend.displayName}
                        color={friend.avatarColor}
                        size="xs"
                      />
                      <div className="tabular-row-main">
                        <div className="friend-name-line">
                          <strong className="tabular-row-title">
                            {friend.displayName}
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
                        <span className="muted-text mono">
                          @{friend.username}
                        </span>
                      </div>
                    </div>
                    <input
                      type="radio"
                      name="assign-target"
                      checked={assignTargetId === friend.id}
                      onChange={() => {
                        setAssignTargetId(friend.id);
                        setAssignError("");
                      }}
                      className="assign-radio"
                    />
                  </label>
                ))
              )}
            </div>

            <button
              type="button"
              disabled={assigning || !assignTargetId}
              onClick={handleAssignPlan}
              className="btn btn--primary btn--full"
            >
              <Send size={14} strokeWidth={1.75} />
              {assigning ? "Atribuindo..." : "Atribuir planilha"}
            </button>
          </div>
        </div>
      )}

      {/* Modal de confirmação de exclusão */}
      {deleteTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar exclusão"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) {
              setDeleteTarget(null);
            }
          }}
        >
          <div className="modal-sheet stack-md">
            <h3 className="modal-title">Excluir planilha?</h3>
            <p className="muted-text">
              A planilha{" "}
              <strong className="text-primary">{deleteTarget.title}</strong>{" "}
              será removida. Sessões já registradas no histórico permanecem
              salvas.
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

      {/* Modal de criar / editar planilha multi-dias */}
      {editorOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={editingPlanId ? "Editar planilha" : "Nova planilha"}
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingPlan) {
              setEditorOpen(false);
            }
          }}
        >
          <div className="modal-sheet stack-md">
            <div className="row-between">
              <h3 className="modal-title">
                {editingPlanId ? "Editar planilha" : "Nova planilha"}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="icon-btn icon-btn--compact"
                aria-label="Fechar"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>

            {formError && (
              <div className="error-box" role="alert">
                {formError}
              </div>
            )}

            <form onSubmit={handleSaveManualPlan} className="stack-md">
              <div className="field-group">
                <label htmlFor="plan-title">Nome da planilha</label>
                <ClearableTextInput
                  id="plan-title"
                  type="text"
                  required
                  value={formTitle}
                  onValueChange={setFormTitle}
                  placeholder="Ex.: Treino ABC — Hipertrofia"
                  className="input-control"
                />
              </div>

              <div className="grid-2">
                <div className="field-group">
                  <label htmlFor="plan-goal">Objetivo</label>
                  <select
                    id="plan-goal"
                    value={formGoal}
                    onChange={(e) => setFormGoal(e.target.value as FitnessGoal)}
                    className="input-control"
                  >
                    {(Object.keys(GOAL_META) as FitnessGoal[]).map((g) => (
                      <option key={g} value={g}>
                        {GOAL_META[g].shortLabel}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="plan-vis">Visibilidade</label>
                  <select
                    id="plan-vis"
                    value={formVisibility}
                    onChange={(e) =>
                      setFormVisibility(e.target.value as PlanVisibility)
                    }
                    className="input-control"
                  >
                    <option value="friends">Pública (visível no perfil)</option>
                    <option value="private">Privada (somente eu)</option>
                    {editingPlanId && formVisibility === "selected" && (
                      <option value="selected">Pessoas específicas</option>
                    )}
                  </select>
                </div>
              </div>

              <div className="field-group">
                <label htmlFor="plan-desc">Descrição (opcional)</label>
                <ClearableTextInput
                  id="plan-desc"
                  type="text"
                  value={formDesc}
                  onValueChange={setFormDesc}
                  placeholder="Observações gerais da divisão"
                  className="input-control"
                />
              </div>

              {/* Editor de múltiplos dias */}
              <div className="stack-md">
                <div className="row-between">
                  <span className="section-kicker">
                    Dias de treino ({String(formDays.length).padStart(2, "0")})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setFormDays((prev) => [
                        ...prev,
                        {
                          name: "",
                          focus: "",
                          exercises: [
                            {
                              name: "",
                              muscleGroup: "",
                              sets: "4",
                              reps: "8-10",
                              restSeconds: "90",
                              notes: "",
                              supersetGroup: "",
                            },
                          ],
                        },
                      ])
                    }
                    className="btn btn--ghost btn--sm"
                  >
                    <Plus size={13} strokeWidth={1.75} />
                    Adicionar dia
                  </button>
                </div>

                {formDays.map((day, dIdx) => (
                  <div key={dIdx} className="inner-card stack-sm">
                    <div className="row-between">
                      <span className="section-kicker mono">
                        Dia {String(dIdx + 1).padStart(2, "0")}
                      </span>
                      {formDays.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setFormDays((prev) =>
                              prev.filter((_, i) => i !== dIdx),
                            )
                          }
                          className="btn btn--danger-ghost btn--sm"
                        >
                          Remover dia
                        </button>
                      )}
                    </div>

                    <div className="grid-2">
                      <ClearableTextInput
                        type="text"
                        value={day.name}
                        onValueChange={(val) => {
                          setFormDays((prev) =>
                            prev.map((d, i) =>
                              i === dIdx ? { ...d, name: val } : d,
                            ),
                          );
                        }}
                        placeholder={`Ex.: Treino ${LETTERS[dIdx] || dIdx + 1} — Peito e Tríceps`}
                        className="input-control"
                      />
                      <ClearableTextInput
                        type="text"
                        value={day.focus}
                        onValueChange={(val) => {
                          setFormDays((prev) =>
                            prev.map((d, i) =>
                              i === dIdx ? { ...d, focus: val } : d,
                            ),
                          );
                        }}
                        placeholder="Ex.: Peito e Tríceps"
                        className="input-control"
                      />
                    </div>

                    <div className="stack-sm">
                      {day.exercises.map((ex, eIdx) => (
                        <div
                          key={eIdx}
                          className={`editor-exercise-card stack-sm ${
                            ex.supersetGroup
                              ? "editor-exercise-card--superset"
                              : ""
                          }`}
                        >
                          <div className="row-between editor-exercise-row">
                            <ExercisePickerInput
                              value={ex.name}
                              catalogId={ex.catalogId}
                              onChange={(next) => {
                                setFormDays((prev) =>
                                  prev.map((d, i) =>
                                    i === dIdx
                                      ? {
                                          ...d,
                                          exercises: d.exercises.map(
                                            (item, j) =>
                                              j === eIdx
                                                ? {
                                                    ...item,
                                                    name: next.name,
                                                    catalogId: next.catalogId,
                                                    muscleGroup:
                                                      next.muscleGroup ??
                                                      item.muscleGroup,
                                                  }
                                                : item,
                                          ),
                                        }
                                      : d,
                                  ),
                                );
                              }}
                              placeholder="Ex.: Levantamento terra, Supino..."
                            />
                            {day.exercises.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setFormDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            exercises: d.exercises.filter(
                                              (_, j) => j !== eIdx,
                                            ),
                                          }
                                        : d,
                                    ),
                                  )
                                }
                                className="icon-btn icon-btn--compact icon-btn--danger"
                                aria-label="Remover exercício"
                              >
                                <X size={14} strokeWidth={1.75} />
                              </button>
                            )}
                          </div>

                          <div className="editor-metrics-grid">
                            <div className="field-group">
                              <label>Séries</label>
                              <ClearOnFocusInput
                                type="text"
                                inputMode="numeric"
                                numericMode="integer"
                                value={ex.sets}
                                onValueChange={(val) => {
                                  setFormDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            exercises: d.exercises.map(
                                              (item, j) =>
                                                j === eIdx
                                                  ? { ...item, sets: val }
                                                  : item,
                                            ),
                                          }
                                        : d,
                                    ),
                                  );
                                }}
                                placeholder="4"
                                className="input-control num"
                              />
                            </div>
                            <div className="field-group">
                              <label>Reps / Tempo</label>
                              <ClearOnFocusInput
                                type="text"
                                numericMode="free"
                                value={ex.reps}
                                onValueChange={(val) => {
                                  setFormDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            exercises: d.exercises.map(
                                              (item, j) =>
                                                j === eIdx
                                                  ? { ...item, reps: val }
                                                  : item,
                                            ),
                                          }
                                        : d,
                                    ),
                                  );
                                }}
                                placeholder="8-10"
                                className="input-control num"
                              />
                            </div>
                            <div className="field-group">
                              <label>Descanso (s)</label>
                              <ClearOnFocusInput
                                type="text"
                                inputMode="numeric"
                                numericMode="integer"
                                value={ex.restSeconds}
                                onValueChange={(val) => {
                                  setFormDays((prev) =>
                                    prev.map((d, i) =>
                                      i === dIdx
                                        ? {
                                            ...d,
                                            exercises: d.exercises.map(
                                              (item, j) =>
                                                j === eIdx
                                                  ? { ...item, restSeconds: val }
                                                  : item,
                                            ),
                                          }
                                        : d,
                                    ),
                                  );
                                }}
                                placeholder="90"
                                className="input-control num"
                              />
                            </div>
                          </div>

                          <div className="editor-superset-bar">
                            <select
                              aria-label="Agrupamento do exercício"
                              value={ex.supersetGroup}
                              onChange={(e) => {
                                const val = e.target.value;
                                setFormDays((prev) =>
                                  prev.map((d, i) =>
                                    i === dIdx
                                      ? {
                                          ...d,
                                          exercises: d.exercises.map(
                                            (item, j) =>
                                              j === eIdx
                                                ? { ...item, supersetGroup: val }
                                                : item,
                                          ),
                                        }
                                      : d,
                                  ),
                                );
                              }}
                              className="input-control superset-select mono"
                            >
                              <option value="">Individual</option>
                              {SUPERSET_GROUPS.map((g) => (
                                <option key={g} value={g}>
                                  Conjugado {g}
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              onClick={() =>
                                setFormDays((prev) =>
                                  prev.map((d, i) => {
                                    if (i !== dIdx) return d;
                                    const usedGroups = new Set(
                                      d.exercises
                                        .map((item) => item.supersetGroup)
                                        .filter(Boolean),
                                    );
                                    const nextFree =
                                      SUPERSET_GROUPS.find(
                                        (g) => !usedGroups.has(g),
                                      ) ?? "A";
                                    const targetGroup =
                                      ex.supersetGroup || nextFree;

                                    const nextExercises = [...d.exercises];
                                    nextExercises[eIdx] = {
                                      ...nextExercises[eIdx],
                                      supersetGroup: targetGroup,
                                      restSeconds:
                                        nextExercises[eIdx].restSeconds === "90"
                                          ? "0"
                                          : nextExercises[eIdx].restSeconds,
                                    };
                                    nextExercises.splice(eIdx + 1, 0, {
                                      name: "",
                                      muscleGroup: ex.muscleGroup,
                                      sets: ex.sets || "4",
                                      reps: ex.reps || "8-10",
                                      restSeconds: "90",
                                      notes: "",
                                      supersetGroup: targetGroup,
                                    });
                                    return { ...d, exercises: nextExercises };
                                  }),
                                )
                              }
                              className="btn btn--ghost btn--sm"
                            >
                              <Link2 size={13} strokeWidth={1.75} />
                              Conjugar com próximo
                            </button>
                          </div>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={() =>
                          setFormDays((prev) =>
                            prev.map((d, i) =>
                              i === dIdx
                                ? {
                                    ...d,
                                    exercises: [
                                      ...d.exercises,
                                      {
                                        name: "",
                                        muscleGroup: "",
                                        sets: "4",
                                        reps: "8-10",
                                        restSeconds: "90",
                                        notes: "",
                                        supersetGroup: "",
                                      },
                                    ],
                                  }
                                : d,
                            ),
                          )
                        }
                        className="add-set-btn"
                      >
                        <Plus size={13} strokeWidth={1.75} />
                        Adicionar exercício ao Dia{" "}
                        {String(dIdx + 1).padStart(2, "0")}
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <button
                type="submit"
                disabled={savingPlan}
                className="btn btn--primary btn--full"
              >
                {savingPlan
                  ? "Salvando..."
                  : editingPlanId
                    ? "Salvar alterações"
                    : "Criar planilha"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
