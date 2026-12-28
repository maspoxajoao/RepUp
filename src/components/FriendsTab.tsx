"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  Flame,
  KeyRound,
  LogOut,
  Play,
  Plus,
  ThumbsUp,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { MemberProfileModal } from "@/components/MemberProfileModal";
import { ClearableTextInput } from "@/components/SmartInputs";
import { GOAL_META, ROLE_META } from "@/domain/constants";
import type {
  ConnectionsOverview,
  ConnectionType,
  FriendGroup,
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
  myPlans: WorkoutPlan[];
  connections: ConnectionsOverview;
  groups: FriendGroup[];
  onRefresh: () => Promise<void>;
  onToggleKudo: (
    logId: string,
    emoji: "🔥" | "💪",
  ) => Promise<{ ok: boolean; error?: string }>;
  onClonePlan: (planId: string) => Promise<{ ok: boolean; error?: string }>;
  onDeleteLog?: (logId: string) => Promise<{ ok: boolean; error?: string }>;
  onStartWorkout: (plan: WorkoutPlan, day: WorkoutDay) => void;
  onNavigateToPlans: () => void;
}

type FriendsSubTab = "groups" | "friends" | "students";

export const FriendsTab: React.FC<FriendsTabProps> = ({
  user,
  friends,
  friendsFeed,
  sharedPlans,
  myPlans,
  connections,
  groups,
  onRefresh,
  onToggleKudo,
  onClonePlan,
  onDeleteLog,
  onStartWorkout,
  onNavigateToPlans,
}) => {
  const isCoach = user.role === "PERSONAL" || user.role === "ADMIN";
  const [subTab, setSubTab] = useState<FriendsSubTab>("groups");
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);

  const [clonedId, setClonedId] = useState<string | null>(null);
  const [expandedPlanId, setExpandedPlanId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);

  // Adicionar amigo / aluno
  const [friendUsername, setFriendUsername] = useState("");
  const [studentUsername, setStudentUsername] = useState("");
  const [sendingConn, setSendingConn] = useState(false);
  const [busyConnId, setBusyConnId] = useState<string | null>(null);

  // Modais de grupo
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [groupDesc, setGroupDesc] = useState("");
  const [groupInitialIds, setGroupInitialIds] = useState<string[]>([]);
  const [savingGroup, setSavingGroup] = useState(false);

  const [joinGroupOpen, setJoinGroupOpen] = useState(false);
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [joiningGroup, setJoiningGroup] = useState(false);

  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [addMemberTargetId, setAddMemberTargetId] = useState("");
  const [addingMember, setAddingMember] = useState(false);

  const [confirmGroupAction, setConfirmGroupAction] = useState<
    "leave" | "delete" | null
  >(null);
  const [busyGroupAction, setBusyGroupAction] = useState(false);

  // Moderação (ADMIN)
  const [moderateTarget, setModerateTarget] = useState<WorkoutLog | null>(null);
  const [moderating, setModerating] = useState(false);

  const cloneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeGroup = useMemo(() => {
    if (groups.length === 0) return null;
    return groups.find((g) => g.id === selectedGroupId) ?? groups[0];
  }, [groups, selectedGroupId]);

  const anyLocalModal = Boolean(
    moderateTarget || createGroupOpen || joinGroupOpen || confirmGroupAction,
  );
  useBodyScrollLock(anyLocalModal);
  useEscapeKey(anyLocalModal, () => {
    if (moderating || savingGroup || joiningGroup || busyGroupAction) return;
    setModerateTarget(null);
    setCreateGroupOpen(false);
    setJoinGroupOpen(false);
    setConfirmGroupAction(null);
  });

  useEffect(() => {
    return () => {
      if (cloneTimerRef.current) clearTimeout(cloneTimerRef.current);
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    };
  }, []);

  const flashStatus = (msg: string) => {
    setErrorMsg("");
    setStatusMsg(msg);
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    statusTimerRef.current = setTimeout(() => setStatusMsg(""), 3000);
  };

  const friendsById = useMemo(
    () => new Map(friends.map((f) => [f.id, f])),
    [friends],
  );

  const acceptedFriends = useMemo(
    () => connections.accepted.filter((c) => c.relationType === "friend"),
    [connections.accepted],
  );

  const myStudents = useMemo(
    () =>
      connections.accepted.filter(
        (c) => c.relationType === "coach_student" && c.direction === "outgoing",
      ),
    [connections.accepted],
  );

  const myCoaches = useMemo(
    () =>
      connections.accepted.filter(
        (c) => c.relationType === "coach_student" && c.direction === "incoming",
      ),
    [connections.accepted],
  );

  const outgoingFriendPending = useMemo(
    () => connections.outgoing.filter((c) => c.relationType === "friend"),
    [connections.outgoing],
  );

  const outgoingStudentPending = useMemo(
    () => connections.outgoing.filter((c) => c.relationType === "coach_student"),
    [connections.outgoing],
  );

  const otherConnectedProfiles = useMemo(
    () => friends.filter((f) => f.id !== user.id),
    [friends, user.id],
  );

  const groupEligibleToAdd = useMemo(() => {
    if (!activeGroup) return [];
    const currentSet = new Set(activeGroup.memberIds);
    return otherConnectedProfiles.filter((p) => !currentSet.has(p.id));
  }, [activeGroup, otherConnectedProfiles]);

  const groupFeed = useMemo(() => {
    if (!activeGroup) return [];
    const memberSet = new Set(activeGroup.memberIds);
    return friendsFeed.filter((log) => memberSet.has(log.userId));
  }, [activeGroup, friendsFeed]);

  const handleRequestConnection = async (
    e: React.FormEvent,
    relationType: ConnectionType,
  ) => {
    e.preventDefault();
    const raw = relationType === "friend" ? friendUsername : studentUsername;
    const username = raw.trim().replace(/^@/, "");
    if (username.length < 2) {
      setErrorMsg("Informe o @usuário corretamente.");
      return;
    }

    setSendingConn(true);
    setErrorMsg("");
    try {
      const res = await fetch("/api/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, relationType }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          data.erro || data.error || "Não foi possível enviar solicitação.",
        );
        return;
      }
      if (relationType === "friend") setFriendUsername("");
      else setStudentUsername("");
      const accepted = data.connection?.status === "accepted";
      flashStatus(
        accepted
          ? "Conexão aceita automaticamente."
          : relationType === "coach_student"
            ? "Solicitação de acompanhamento enviada."
            : "Convite de amizade enviado.",
      );
      await onRefresh();
    } catch {
      setErrorMsg("Erro de conexão ao enviar convite.");
    } finally {
      setSendingConn(false);
    }
  };

  const handleRespondConnection = async (
    connectionId: string,
    action: "accept" | "decline",
  ) => {
    setBusyConnId(connectionId);
    setErrorMsg("");
    try {
      const res = await fetch(`/api/connections/${connectionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          data.erro || data.error || "Não foi possível atualizar solicitação.",
        );
        return;
      }
      flashStatus(action === "accept" ? "Conexão confirmada." : "Convite removido.");
      await onRefresh();
    } catch {
      setErrorMsg("Erro de conexão ao responder convite.");
    } finally {
      setBusyConnId(null);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (groupName.trim().length < 2) {
      setErrorMsg("Informe um nome com pelo menos 2 caracteres.");
      return;
    }
    setSavingGroup(true);
    setErrorMsg("");
    try {
      const res = await fetch("/api/groups", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: groupName.trim(),
          description: groupDesc.trim(),
          initialMemberIds: groupInitialIds,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          data.erro || data.error || "Não foi possível criar o grupo.",
        );
        return;
      }
      setCreateGroupOpen(false);
      setGroupName("");
      setGroupDesc("");
      setGroupInitialIds([]);
      if (data.group?.id) setSelectedGroupId(data.group.id);
      flashStatus("Grupo criado.");
      await onRefresh();
    } catch {
      setErrorMsg("Erro de conexão ao criar grupo.");
    } finally {
      setSavingGroup(false);
    }
  };

  const handleJoinGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inviteCodeInput.trim().length < 4) {
      setErrorMsg("Informe o código de convite do grupo.");
      return;
    }
    setJoiningGroup(true);
    setErrorMsg("");
    try {
      const res = await fetch("/api/groups/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ inviteCode: inviteCodeInput.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          data.erro || data.error || "Código inválido ou grupo não encontrado.",
        );
        return;
      }
      setJoinGroupOpen(false);
      setInviteCodeInput("");
      if (data.group?.id) setSelectedGroupId(data.group.id);
      flashStatus(`Você entrou em ${data.group?.name || "grupo"}.`);
      await onRefresh();
    } catch {
      setErrorMsg("Erro de conexão ao entrar no grupo.");
    } finally {
      setJoiningGroup(false);
    }
  };

  const handleAddMemberToGroup = async () => {
    if (!activeGroup || !addMemberTargetId) return;
    setAddingMember(true);
    setErrorMsg("");
    try {
      const res = await fetch(`/api/groups/${activeGroup.id}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetUserId: addMemberTargetId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          data.erro || data.error || "Não foi possível adicionar membro.",
        );
        return;
      }
      setAddMemberOpen(false);
      setAddMemberTargetId("");
      flashStatus("Membro adicionado ao grupo.");
      await onRefresh();
    } catch {
      setErrorMsg("Erro de conexão ao adicionar membro.");
    } finally {
      setAddingMember(false);
    }
  };

  const handleConfirmGroupAction = async () => {
    if (!activeGroup || !confirmGroupAction) return;
    setBusyGroupAction(true);
    setErrorMsg("");
    try {
      const url =
        confirmGroupAction === "delete"
          ? `/api/groups/${activeGroup.id}`
          : `/api/groups/${activeGroup.id}/members/${user.id}`;
      const res = await fetch(url, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          data.erro || data.error || "Não foi possível concluir a ação.",
        );
        return;
      }
      setConfirmGroupAction(null);
      setSelectedGroupId("");
      flashStatus(
        confirmGroupAction === "delete"
          ? "Grupo excluído."
          : "Você saiu do grupo.",
      );
      await onRefresh();
    } catch {
      setErrorMsg("Erro de conexão ao atualizar grupo.");
    } finally {
      setBusyGroupAction(false);
    }
  };

  const handleRemoveGroupMember = async (
    groupId: string,
    targetUserId: string,
  ) => {
    setErrorMsg("");
    try {
      const res = await fetch(`/api/groups/${groupId}/members/${targetUserId}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(
          data.erro || data.error || "Não foi possível remover membro.",
        );
        return;
      }
      flashStatus("Membro removido do grupo.");
      await onRefresh();
    } catch {
      setErrorMsg("Erro de conexão ao remover membro.");
    }
  };

  const handleCopyInvite = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      flashStatus(`Código do grupo: ${code}`);
    }
  };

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

  const handleClone = async (planId: string) => {
    setErrorMsg("");
    const result = await onClonePlan(planId);
    if (!result.ok) {
      setErrorMsg(
        result.error || "Não foi possível copiar esta planilha no momento.",
      );
      return result;
    }
    setClonedId(planId);
    if (cloneTimerRef.current) clearTimeout(cloneTimerRef.current);
    cloneTimerRef.current = setTimeout(() => setClonedId(null), 4000);
    return result;
  };

  const handleKudo = async (logId: string, emoji: "🔥" | "💪") => {
    setErrorMsg("");
    const res = await onToggleKudo(logId, emoji);
    if (!res.ok) {
      setErrorMsg(res.error || "Não foi possível enviar reação.");
    }
    return res;
  };

  const renderFeedCards = (feedList: WorkoutLog[]) => {
    if (feedList.length === 0) {
      return (
        <div className="empty-state">
          <p>Nenhuma atividade compartilhada ainda.</p>
        </div>
      );
    }

    return feedList.map((log) => {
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
            <button
              type="button"
              onClick={() => setSelectedMemberId(log.userId)}
              className="group-row-left feed-author-btn"
              aria-label={`Abrir perfil de ${log.userName}`}
            >
              <Avatar
                name={log.userName}
                color={log.userAvatarColor}
                size="sm"
              />
              <div className="tabular-row-main">
                <strong className="tabular-row-title">{log.userName}</strong>
                <span className="muted-text mono tabular-row-sub">
                  @{log.userUsername} · {formatDatePtBr(log.performedDate)}
                </span>
              </div>
            </button>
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
            {log.notes && <p className="muted-text feed-note">{log.notes}</p>}
            {log.photoUrl && (
              <img
                src={log.photoUrl}
                alt={`Foto de evolução de ${log.userName}`}
                className="feed-workout-photo"
                loading="lazy"
              />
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
    });
  };

  return (
    <div className="stack-lg">
      {errorMsg && (
        <div className="error-box" role="alert">
          {errorMsg}
        </div>
      )}
      {statusMsg && (
        <div className="success-box" role="status">
          <span className="inline-icon-text">
            <Check size={14} strokeWidth={2.25} />
            {statusMsg}
          </span>
        </div>
      )}

      {/* Convites recebidos pendentes */}
      {connections.incoming.length > 0 && (
        <section className="surface-card stack-sm">
          <div className="row-between">
            <span className="section-kicker">Solicitações pendentes</span>
            <span className="badge badge--brand mono">
              {String(connections.incoming.length).padStart(2, "0")}
            </span>
          </div>
          <div className="stack-sm">
            {connections.incoming.map((conn) => (
              <div key={conn.id} className="invite-card">
                <div className="group-row-left">
                  <Avatar
                    name={conn.otherUser.displayName}
                    color={conn.otherUser.avatarColor}
                    size="sm"
                  />
                  <div className="tabular-row-main">
                    <strong className="tabular-row-title">
                      {conn.otherUser.displayName}
                    </strong>
                    <span className="muted-text mono tabular-row-sub">
                      @{conn.otherUser.username} ·{" "}
                      {conn.relationType === "coach_student"
                        ? "Quer acompanhar você como Personal"
                        : "Convite de amizade"}
                    </span>
                  </div>
                </div>
                <div className="row-wrap shrink-0">
                  <button
                    type="button"
                    disabled={busyConnId === conn.id}
                    onClick={() => handleRespondConnection(conn.id, "accept")}
                    className="btn btn--primary btn--sm"
                  >
                    Aceitar
                  </button>
                  <button
                    type="button"
                    disabled={busyConnId === conn.id}
                    onClick={() => handleRespondConnection(conn.id, "decline")}
                    className="btn btn--secondary btn--sm"
                  >
                    Recusar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Cabeçalho da comunidade com atalho rápido + Amigo */}
      <div className="row-between">
        <h1 className="section-title-lg">Comunidade</h1>
        <button
          type="button"
          onClick={() => {
            setSubTab("friends");
            setTimeout(() => {
              document.getElementById("add-friend-username")?.focus();
            }, 40);
          }}
          className="btn btn--secondary btn--sm"
        >
          <UserPlus size={13} strokeWidth={1.75} />
          Adicionar amigo
        </button>
      </div>

      {/* Sub-abas: Grupos | Amigos | Alunos */}
      <div className="subtab-bar" role="tablist" aria-label="Comunidade">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "groups"}
          onClick={() => setSubTab("groups")}
          className={`subtab-item ${subTab === "groups" ? "active" : ""}`}
        >
          Grupos ({String(groups.length).padStart(2, "0")})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === "friends"}
          onClick={() => setSubTab("friends")}
          className={`subtab-item ${subTab === "friends" ? "active" : ""}`}
        >
          Amigos ({String(acceptedFriends.length).padStart(2, "0")})
        </button>
        {isCoach && (
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "students"}
            onClick={() => setSubTab("students")}
            className={`subtab-item ${subTab === "students" ? "active" : ""}`}
          >
            Alunos ({String(myStudents.length).padStart(2, "0")})
          </button>
        )}
      </div>

      {/* ============================================================
          ABA 1 — GRUPOS SEPARADOS
          ============================================================ */}
      {subTab === "groups" && (
        <div className="stack-lg">
          <div className="row-between group-toolbar">
            {groups.length > 0 && (
              <div className="group-chip-row" role="tablist" aria-label="Meus grupos">
                {groups.map((group) => (
                  <button
                    key={group.id}
                    type="button"
                    role="tab"
                    aria-selected={activeGroup?.id === group.id}
                    onClick={() => {
                      setSelectedGroupId(group.id);
                      setAddMemberOpen(false);
                    }}
                    className={`group-chip ${activeGroup?.id === group.id ? "active" : ""}`}
                  >
                    <Users size={12} strokeWidth={1.75} />
                    <span>{group.name}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="row-wrap shrink-0">
              <button
                type="button"
                onClick={() => {
                  setCreateGroupOpen(true);
                  setErrorMsg("");
                }}
                className="btn btn--primary btn--sm"
              >
                <Plus size={13} strokeWidth={2} />
                Criar grupo
              </button>
              <button
                type="button"
                onClick={() => {
                  setJoinGroupOpen(true);
                  setErrorMsg("");
                }}
                className="btn btn--secondary btn--sm"
              >
                <KeyRound size={13} strokeWidth={1.75} />
                Entrar
              </button>
            </div>
          </div>

          {!activeGroup ? (
            <div className="empty-state stack-sm">
              <h3>Nenhum grupo ainda</h3>
              <p>
                Crie um grupo separado para sua turma de academia ou entre
                usando um código de convite.
              </p>
            </div>
          ) : (
            <>
              <section className="surface-card stack-sm">
                <div className="row-between">
                  <div className="tabular-row-main">
                    <h1 className="section-title-lg">{activeGroup.name}</h1>
                    {activeGroup.description && (
                      <p className="muted-text">{activeGroup.description}</p>
                    )}
                  </div>
                  <span className="badge badge--muted mono">
                    {String(activeGroup.members.length).padStart(2, "0")}{" "}
                    {activeGroup.members.length === 1 ? "perfil" : "perfis"}
                  </span>
                </div>

                <div className="group-meta-bar">
                  <button
                    type="button"
                    onClick={() => handleCopyInvite(activeGroup.inviteCode)}
                    className="group-code-box mono"
                    aria-label="Copiar código do grupo"
                  >
                    <span className="muted-text">Código</span>
                    <strong>{activeGroup.inviteCode}</strong>
                    {copiedCode ? (
                      <Check size={13} strokeWidth={2.25} />
                    ) : (
                      <Copy size={13} strokeWidth={1.75} />
                    )}
                  </button>

                  <div className="row-wrap">
                    {activeGroup.ownerId === user.id &&
                      groupEligibleToAdd.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setAddMemberOpen((v) => !v);
                            if (!addMemberTargetId && groupEligibleToAdd[0]) {
                              setAddMemberTargetId(groupEligibleToAdd[0].id);
                            }
                          }}
                          className="btn btn--secondary btn--sm"
                        >
                          <UserPlus size={13} strokeWidth={1.75} />
                          Adicionar
                        </button>
                      )}
                    {activeGroup.ownerId === user.id ? (
                      <button
                        type="button"
                        onClick={() => setConfirmGroupAction("delete")}
                        className="icon-btn icon-btn--compact icon-btn--danger"
                        aria-label="Excluir grupo"
                      >
                        <Trash2 size={14} strokeWidth={1.75} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmGroupAction("leave")}
                        className="btn btn--secondary btn--sm"
                      >
                        <LogOut size={13} strokeWidth={1.75} />
                        Sair
                      </button>
                    )}
                  </div>
                </div>

                {addMemberOpen && activeGroup.ownerId === user.id && (
                  <div className="inner-card member-inline-form">
                    <select
                      aria-label="Escolher amigo ou aluno para adicionar"
                      value={addMemberTargetId}
                      onChange={(e) => setAddMemberTargetId(e.target.value)}
                      className="input-control"
                    >
                      {groupEligibleToAdd.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.displayName} (@{p.username})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={addingMember || !addMemberTargetId}
                      onClick={handleAddMemberToGroup}
                      className="btn btn--primary btn--sm shrink-0"
                    >
                      {addingMember ? "Adicionando..." : "Incluir"}
                    </button>
                  </div>
                )}
              </section>

              {/* CONSISTÊNCIA DO GRUPO */}
              <section className="stack-sm">
                <div className="row-between">
                  <span className="section-kicker">Consistência do grupo</span>
                  <span className="muted-text mono">
                    Toque para abrir perfil
                  </span>
                </div>

                <div className="tabular-list">
                  {activeGroup.members.map((member, idx) => (
                    <div
                      key={member.id}
                      className={`group-member-row-wrap ${
                        member.id === user.id ? "tabular-row--highlight" : ""
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedMemberId(member.id)}
                        className="tabular-row tabular-row--clickable"
                      >
                        <div className="group-row-left">
                          <span className="num rank-index">
                            {String(idx + 1).padStart(2, "0")}
                          </span>
                          <Avatar
                            name={member.displayName}
                            color={member.avatarColor}
                            size="sm"
                            ring={member.trainedToday}
                          />
                          <div className="tabular-row-main">
                            <div className="friend-name-line">
                              <strong className="tabular-row-title">
                                {member.displayName}
                                {member.id === user.id ? " (Você)" : ""}
                              </strong>
                              {member.role !== "MEMBER" && (
                                <span
                                  className={`badge role-badge-inline mono ${
                                    member.role === "ADMIN"
                                      ? "badge--flame"
                                      : "badge--emerald"
                                  }`}
                                >
                                  {ROLE_META[member.role].shortLabel}
                                </span>
                              )}
                            </div>
                            <span className="group-status-line muted-text">
                              <span className="mono group-status-handle">
                                @{member.username}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`status-dot ${
                                  member.trainedToday ? "status-dot--success" : ""
                                }`}
                                aria-hidden="true"
                              />
                              <span className="group-status-label">
                                {member.trainedToday ? "Hoje" : "Pendente"}
                              </span>
                            </span>
                          </div>
                        </div>

                        <div className="rank-right num">
                          <strong className="rank-streak">
                            {String(member.currentStreak).padStart(2, "0")}d
                          </strong>
                          <span className="muted-text rank-sub">
                            Rec {String(member.bestStreak).padStart(2, "0")}d ·{" "}
                            {member.totalWorkouts}
                          </span>
                        </div>
                        <ChevronRight
                          size={15}
                          strokeWidth={1.75}
                          className="row-chevron"
                        />
                      </button>

                      {activeGroup.ownerId === user.id &&
                        member.id !== user.id && (
                          <button
                            type="button"
                            onClick={() =>
                              handleRemoveGroupMember(activeGroup.id, member.id)
                            }
                            className="icon-btn icon-btn--compact icon-btn--danger member-remove-btn"
                            aria-label={`Remover ${member.displayName} do grupo`}
                          >
                            <X size={14} strokeWidth={1.75} />
                          </button>
                        )}
                    </div>
                  ))}
                </div>
              </section>

              {/* ATIVIDADES DO GRUPO */}
              <section className="stack-sm">
                <div className="row-between">
                  <span className="section-kicker">Atividades do grupo</span>
                  <span className="muted-text mono">
                    {String(groupFeed.length).padStart(2, "0")} registros
                  </span>
                </div>
                {renderFeedCards(groupFeed)}
              </section>
            </>
          )}
        </div>
      )}

      {/* ============================================================
          ABA 2 — AMIGOS E PLANILHAS COMPARTILHADAS
          ============================================================ */}
      {subTab === "friends" && (
        <div className="stack-lg">
          <form
            onSubmit={(e) => handleRequestConnection(e, "friend")}
            className="surface-card stack-sm"
          >
            <label htmlFor="add-friend-username" className="section-kicker">
              Adicionar amigo por @usuário
            </label>
            <div className="member-inline-form">
              <ClearableTextInput
                id="add-friend-username"
                type="text"
                value={friendUsername}
                onValueChange={setFriendUsername}
                placeholder="Ex.: @nome_usuario"
                className="input-control mono"
              />
              <button
                type="submit"
                disabled={sendingConn}
                className="btn btn--primary btn--sm shrink-0"
              >
                <UserPlus size={13} strokeWidth={1.75} />
                Adicionar
              </button>
            </div>
          </form>

          {/* Meus Personais (se o usuário for aluno de alguém) */}
          {myCoaches.length > 0 && (
            <section className="stack-sm">
              <span className="section-kicker">Seu personal</span>
              <div className="tabular-list">
                {myCoaches.map((conn) => (
                  <button
                    key={conn.id}
                    type="button"
                    onClick={() => setSelectedMemberId(conn.otherUser.id)}
                    className="tabular-row tabular-row--clickable"
                  >
                    <div className="group-row-left">
                      <Avatar
                        name={conn.otherUser.displayName}
                        color={conn.otherUser.avatarColor}
                        size="sm"
                      />
                      <div className="tabular-row-main">
                        <div className="friend-name-line">
                          <strong className="tabular-row-title">
                            {conn.otherUser.displayName}
                          </strong>
                          <span className="badge role-badge-inline badge--emerald mono">
                            PERSONAL
                          </span>
                        </div>
                        <span className="muted-text mono tabular-row-sub">
                          @{conn.otherUser.username}
                        </span>
                      </div>
                    </div>
                    <ChevronRight
                      size={15}
                      strokeWidth={1.75}
                      className="row-chevron"
                    />
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Lista de amigos */}
          <section className="stack-sm">
            <div className="row-between">
              <span className="section-kicker">Meus amigos</span>
              <span className="badge badge--muted mono">
                {String(acceptedFriends.length).padStart(2, "0")} perfis
              </span>
            </div>

            {acceptedFriends.length === 0 ? (
              <div className="empty-state">
                <p>Adicione amigos pelo @usuário para acompanhar os treinos.</p>
              </div>
            ) : (
              <div className="tabular-list">
                {acceptedFriends.map((conn) => {
                  const stats = friendsById.get(conn.otherUser.id);
                  return (
                    <button
                      key={conn.id}
                      type="button"
                      onClick={() => setSelectedMemberId(conn.otherUser.id)}
                      className="tabular-row tabular-row--clickable"
                    >
                      <div className="group-row-left">
                        <Avatar
                          name={conn.otherUser.displayName}
                          color={conn.otherUser.avatarColor}
                          size="sm"
                          ring={Boolean(stats?.trainedToday)}
                        />
                        <div className="tabular-row-main">
                          <div className="friend-name-line">
                            <strong className="tabular-row-title">
                              {conn.otherUser.displayName}
                            </strong>
                            {conn.otherUser.role !== "MEMBER" && (
                              <span
                                className={`badge role-badge-inline mono ${
                                  conn.otherUser.role === "ADMIN"
                                    ? "badge--flame"
                                    : "badge--emerald"
                                }`}
                              >
                                {ROLE_META[conn.otherUser.role].shortLabel}
                              </span>
                            )}
                          </div>
                          <span className="group-status-line muted-text">
                            <span className="mono group-status-handle">
                              @{conn.otherUser.username}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="group-status-label">
                              {stats?.trainedToday ? "Hoje" : "Pendente"}
                            </span>
                          </span>
                        </div>
                      </div>
                      <div className="rank-right num">
                        <strong className="rank-streak">
                          {String(stats?.currentStreak ?? 0).padStart(2, "0")}d
                        </strong>
                        <span className="muted-text rank-sub">
                          Rec {String(stats?.bestStreak ?? 0).padStart(2, "0")}d
                        </span>
                      </div>
                      <ChevronRight
                        size={15}
                        strokeWidth={1.75}
                        className="row-chevron"
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Convites de amizade enviados */}
          {outgoingFriendPending.length > 0 && (
            <section className="stack-sm">
              <span className="section-kicker">Convites enviados</span>
              <div className="tabular-list">
                {outgoingFriendPending.map((conn) => (
                  <div key={conn.id} className="tabular-row">
                    <div className="group-row-left">
                      <Avatar
                        name={conn.otherUser.displayName}
                        color={conn.otherUser.avatarColor}
                        size="sm"
                      />
                      <div className="tabular-row-main">
                        <strong className="tabular-row-title">
                          {conn.otherUser.displayName}
                        </strong>
                        <span className="muted-text mono tabular-row-sub">
                          @{conn.otherUser.username} · Aguardando aceite
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyConnId === conn.id}
                      onClick={() => handleRespondConnection(conn.id, "decline")}
                      className="btn btn--secondary btn--sm"
                    >
                      Cancelar
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Planilhas compartilhadas */}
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
                          <strong className="tabular-row-title">
                            {plan.title}
                          </strong>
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
                                  {String(day.exercises.length).padStart(2, "0")}{" "}
                                  ex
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

          {/* Feed recente */}
          <section className="stack-sm">
            <div className="row-between">
              <span className="section-kicker">Atividades recentes</span>
              <span className="muted-text mono">
                {String(friendsFeed.length).padStart(2, "0")} registros
              </span>
            </div>
            {renderFeedCards(friendsFeed)}
          </section>
        </div>
      )}

      {/* ============================================================
          ABA 3 — MEUS ALUNOS (PERSONAL / ADMIN)
          ============================================================ */}
      {subTab === "students" && isCoach && (
        <div className="stack-lg">
          <form
            onSubmit={(e) => handleRequestConnection(e, "coach_student")}
            className="surface-card stack-sm"
          >
            <label htmlFor="add-student-username" className="section-kicker">
              Vincular aluno por @usuário
            </label>
            <div className="member-inline-form">
              <ClearableTextInput
                id="add-student-username"
                type="text"
                value={studentUsername}
                onValueChange={setStudentUsername}
                placeholder="Ex.: @nome_aluno"
                className="input-control mono"
              />
              <button
                type="submit"
                disabled={sendingConn}
                className="btn btn--primary btn--sm shrink-0"
              >
                <UserPlus size={13} strokeWidth={1.75} />
                Vincular
              </button>
            </div>
            <p className="muted-text">
              Após o aluno aceitar, você poderá visualizar todas as planilhas,
              histórico completo e evolução de cargas dele.
            </p>
          </form>

          <section className="stack-sm">
            <div className="row-between">
              <span className="section-kicker">Meus alunos</span>
              <span className="badge badge--emerald mono">
                {String(myStudents.length).padStart(2, "0")} alunos
              </span>
            </div>

            {myStudents.length === 0 ? (
              <div className="empty-state">
                <p>Nenhum aluno vinculado ainda.</p>
              </div>
            ) : (
              <div className="tabular-list">
                {myStudents.map((conn) => {
                  const stats = friendsById.get(conn.otherUser.id);
                  return (
                    <button
                      key={conn.id}
                      type="button"
                      onClick={() => setSelectedMemberId(conn.otherUser.id)}
                      className="tabular-row tabular-row--clickable"
                    >
                      <div className="group-row-left">
                        <Avatar
                          name={conn.otherUser.displayName}
                          color={conn.otherUser.avatarColor}
                          size="sm"
                          ring={Boolean(stats?.trainedToday)}
                        />
                        <div className="tabular-row-main">
                          <strong className="tabular-row-title">
                            {conn.otherUser.displayName}
                          </strong>
                          <span className="group-status-line muted-text">
                            <span className="mono group-status-handle">
                              @{conn.otherUser.username}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="group-status-label">
                              {GOAL_META[conn.otherUser.goal].shortLabel}
                            </span>
                          </span>
                        </div>
                      </div>
                      <div className="rank-right num">
                        <strong className="rank-streak">
                          {String(stats?.currentStreak ?? 0).padStart(2, "0")}d
                        </strong>
                        <span className="muted-text rank-sub">
                          {stats?.totalWorkouts ?? 0} sessões
                        </span>
                      </div>
                      <ChevronRight
                        size={15}
                        strokeWidth={1.75}
                        className="row-chevron"
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {outgoingStudentPending.length > 0 && (
            <section className="stack-sm">
              <span className="section-kicker">Convites de acompanhamento enviados</span>
              <div className="tabular-list">
                {outgoingStudentPending.map((conn) => (
                  <div key={conn.id} className="tabular-row">
                    <div className="group-row-left">
                      <Avatar
                        name={conn.otherUser.displayName}
                        color={conn.otherUser.avatarColor}
                        size="sm"
                      />
                      <div className="tabular-row-main">
                        <strong className="tabular-row-title">
                          {conn.otherUser.displayName}
                        </strong>
                        <span className="muted-text mono tabular-row-sub">
                          @{conn.otherUser.username} · Pendente
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyConnId === conn.id}
                      onClick={() => handleRespondConnection(conn.id, "decline")}
                      className="btn btn--secondary btn--sm"
                    >
                      Cancelar
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Modal: Criar Grupo */}
      {createGroupOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Criar grupo"
          onClick={(e) => {
            if (e.target === e.currentTarget && !savingGroup) {
              setCreateGroupOpen(false);
            }
          }}
        >
          <form onSubmit={handleCreateGroup} className="modal-sheet stack-md">
            <div className="row-between">
              <h3 className="modal-title">Criar grupo</h3>
              <button
                type="button"
                onClick={() => setCreateGroupOpen(false)}
                className="icon-btn icon-btn--compact"
                aria-label="Fechar"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>

            <div className="field-group">
              <label htmlFor="group-name-input">Nome do grupo</label>
              <ClearableTextInput
                id="group-name-input"
                type="text"
                required
                maxLength={60}
                value={groupName}
                onValueChange={setGroupName}
                placeholder="Ex.: Turma das 7h"
                className="input-control"
              />
            </div>

            <div className="field-group">
              <label htmlFor="group-desc-input">Descrição (opcional)</label>
              <ClearableTextInput
                id="group-desc-input"
                type="text"
                maxLength={200}
                value={groupDesc}
                onValueChange={setGroupDesc}
                placeholder="Ex.: Meta de 4 treinos por semana"
                className="input-control"
              />
            </div>

            {otherConnectedProfiles.length > 0 && (
              <div className="field-group">
                <label>Incluir amigos/alunos conectados</label>
                <div className="group-select-list">
                  {otherConnectedProfiles.map((p) => {
                    const checked = groupInitialIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setGroupInitialIds((prev) =>
                            checked
                              ? prev.filter((id) => id !== p.id)
                              : [...prev, p.id],
                          )
                        }
                        className={`group-select-item ${checked ? "active" : ""}`}
                      >
                        <Avatar
                          name={p.displayName}
                          color={p.avatarColor}
                          size="xs"
                        />
                        <span>{p.displayName}</span>
                        {checked && <Check size={14} strokeWidth={2.25} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid-2">
              <button
                type="button"
                disabled={savingGroup}
                onClick={() => setCreateGroupOpen(false)}
                className="btn btn--secondary"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingGroup}
                className="btn btn--primary"
              >
                {savingGroup ? "Criando..." : "Criar grupo"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Entrar com Código */}
      {joinGroupOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Entrar em grupo"
          onClick={(e) => {
            if (e.target === e.currentTarget && !joiningGroup) {
              setJoinGroupOpen(false);
            }
          }}
        >
          <form onSubmit={handleJoinGroup} className="modal-sheet stack-md">
            <div className="row-between">
              <h3 className="modal-title">Entrar em um grupo</h3>
              <button
                type="button"
                onClick={() => setJoinGroupOpen(false)}
                className="icon-btn icon-btn--compact"
                aria-label="Fechar"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>

            <div className="field-group">
              <label htmlFor="invite-code-input">Código de convite</label>
              <ClearableTextInput
                id="invite-code-input"
                type="text"
                required
                maxLength={16}
                value={inviteCodeInput}
                onValueChange={(next) => setInviteCodeInput(next.toUpperCase())}
                placeholder="Ex.: A7K9P2"
                className="input-control mono"
              />
            </div>

            <div className="grid-2">
              <button
                type="button"
                disabled={joiningGroup}
                onClick={() => setJoinGroupOpen(false)}
                className="btn btn--secondary"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={joiningGroup}
                className="btn btn--primary"
              >
                {joiningGroup ? "Entrando..." : "Entrar"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Sair / Excluir grupo */}
      {confirmGroupAction && activeGroup && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar ação no grupo"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busyGroupAction) {
              setConfirmGroupAction(null);
            }
          }}
        >
          <div className="modal-sheet stack-md">
            <h3 className="modal-title">
              {confirmGroupAction === "delete"
                ? `Excluir grupo "${activeGroup.name}"?`
                : `Sair do grupo "${activeGroup.name}"?`}
            </h3>
            <p className="muted-text">
              {confirmGroupAction === "delete"
                ? "Todos os membros serão removidos deste grupo."
                : "Você poderá voltar depois usando o código de convite."}
            </p>
            <div className="grid-2">
              <button
                type="button"
                disabled={busyGroupAction}
                onClick={() => setConfirmGroupAction(null)}
                className="btn btn--secondary"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busyGroupAction}
                onClick={handleConfirmGroupAction}
                className="btn btn--danger"
              >
                {busyGroupAction
                  ? "Processando..."
                  : confirmGroupAction === "delete"
                    ? "Excluir"
                    : "Sair"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Moderação de log (ADMIN) */}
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

      {/* Modal: Perfil do Amigo / Aluno */}
      {selectedMemberId && (
        <MemberProfileModal
          currentUser={user}
          memberId={selectedMemberId}
          myPlans={myPlans}
          onClose={() => setSelectedMemberId(null)}
          onClonePlan={handleClone}
          onStartWorkout={onStartWorkout}
          onToggleKudo={handleKudo}
          onRefresh={onRefresh}
          onNavigateToPlans={onNavigateToPlans}
        />
      )}
    </div>
  );
};
