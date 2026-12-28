"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CalendarDays,
  Check,
  CloudUpload,
  Dumbbell,
  Flame,
  Home,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Users,
  WifiOff,
} from "lucide-react";
import { ActiveWorkoutModal } from "@/components/ActiveWorkoutModal";
import { Avatar } from "@/components/Avatar";
import { FriendsTab } from "@/components/FriendsTab";
import { GeneratorTab } from "@/components/GeneratorTab";
import { HistoryTab } from "@/components/HistoryTab";
import { HomeTab } from "@/components/HomeTab";
import { MemberProfileModal } from "@/components/MemberProfileModal";
import { PlansTab } from "@/components/PlansTab";
import { ProfileModal } from "@/components/ProfileModal";
import type {
  ConnectionsOverview,
  FriendGroup,
  FriendSummary,
  StreakStats,
  SystemCapabilities,
  UserProfile,
  WorkoutDay,
  WorkoutLog,
  WorkoutPlan,
} from "@/domain/types";
import { useLocalToday } from "@/hooks/useMobileUx";
import {
  clearOfflineSession,
  clearOfflineSnapshot,
  enqueuePendingWorkout,
  flushPendingWorkouts,
  isOfflineLogId,
  loadOfflineSnapshot,
  loadPendingWorkouts,
  mergeLogsWithPending,
  removePendingWorkout,
  saveOfflineSnapshot,
  type OfflineWorkoutPayload,
  type PendingWorkoutSync,
} from "@/services/OfflineStore";
import { calculateStreakStats, getLocalDateString } from "@/services/StreakService";

type ActiveTab = "home" | "plans" | "generator" | "friends" | "history";

interface AppShellProps {
  user: UserProfile;
  capabilities: SystemCapabilities;
  onUserChange: (user: UserProfile | null) => void;
}

export const AppShell: React.FC<AppShellProps> = ({
  user,
  capabilities,
  onUserChange,
}) => {
  const initialSnapshot = useMemo(() => loadOfflineSnapshot(user.id), [user.id]);
  const [tab, setTab] = useState<ActiveTab>("home");
  const [loadingData, setLoadingData] = useState(!initialSnapshot);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );
  const [syncing, setSyncing] = useState(false);
  const [syncToast, setSyncToast] = useState<string | null>(null);

  const [myPlans, setMyPlans] = useState<WorkoutPlan[]>(
    () => initialSnapshot?.myPlans ?? [],
  );
  const [sharedWithMe, setSharedWithMe] = useState<WorkoutPlan[]>(
    () => initialSnapshot?.sharedWithMe ?? [],
  );
  const [myLogs, setMyLogs] = useState<WorkoutLog[]>(
    () => initialSnapshot?.myLogs ?? [],
  );
  const [pendingQueue, setPendingQueue] = useState<PendingWorkoutSync[]>(() =>
    loadPendingWorkouts(user.id),
  );
  const [friendsFeed, setFriendsFeed] = useState<WorkoutLog[]>(
    () => initialSnapshot?.friendsFeed ?? [],
  );
  const [friends, setFriends] = useState<FriendSummary[]>(
    () => initialSnapshot?.friends ?? [],
  );
  const [allUsers, setAllUsers] = useState<FriendSummary[]>(
    () => initialSnapshot?.allUsers ?? [],
  );
  const [connections, setConnections] = useState<ConnectionsOverview>(
    () =>
      initialSnapshot?.connections ?? {
        accepted: [],
        incoming: [],
        outgoing: [],
      },
  );
  const [groups, setGroups] = useState<FriendGroup[]>(
    () => initialSnapshot?.groups ?? [],
  );
  const [streak, setStreak] = useState<StreakStats>(() =>
    calculateStreakStats(initialSnapshot?.myLogs ?? [], getLocalDateString()),
  );

  const [profileOpen, setProfileOpen] = useState(false);
  const [homeMemberId, setHomeMemberId] = useState<string | null>(null);
  const [activeSession, setActiveSession] = useState<{
    plan: WorkoutPlan;
    day: WorkoutDay;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const kudoInFlightRef = useRef<Set<string>>(new Set());
  const syncInFlightRef = useRef(false);
  const hasCachedDataRef = useRef(Boolean(initialSnapshot));
  const syncToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchAllData = useCallback(
    async (explicitToday?: string) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoadError(null);

      const today = explicitToday || getLocalDateString();
      try {
        const [plansRes, logsRes, profilesRes, connectionsRes, groupsRes] =
          await Promise.all([
            fetch("/api/plans", { cache: "no-store", signal: controller.signal }),
            fetch(`/api/workouts/logs?today=${today}`, {
              cache: "no-store",
              signal: controller.signal,
            }),
            fetch("/api/profiles", {
              cache: "no-store",
              signal: controller.signal,
            }),
            fetch("/api/connections", {
              cache: "no-store",
              signal: controller.signal,
            }),
            fetch("/api/groups", {
              cache: "no-store",
              signal: controller.signal,
            }),
          ]);

        // Sessão expirada: redireciona imediatamente para a tela de login
        if (
          plansRes.status === 401 ||
          logsRes.status === 401 ||
          profilesRes.status === 401 ||
          connectionsRes.status === 401 ||
          groupsRes.status === 401
        ) {
          onUserChange(null);
          return;
        }

        if (
          !plansRes.ok ||
          !logsRes.ok ||
          !profilesRes.ok ||
          !connectionsRes.ok ||
          !groupsRes.ok
        ) {
          setLoadError("Não foi possível carregar todos os dados agora.");
        }

        let nextMyPlans = myPlans;
        let nextSharedWithMe = sharedWithMe;
        let nextMyLogs = myLogs;
        let nextFriendsFeed = friendsFeed;
        let nextFriends = friends;
        let nextAllUsers = allUsers;
        let nextConnections = connections;
        let nextGroups = groups;

        if (plansRes.ok) {
          const pData = await plansRes.json();
          nextMyPlans = pData.myPlans || [];
          nextSharedWithMe = pData.sharedWithMe || [];
          setMyPlans(nextMyPlans);
          setSharedWithMe(nextSharedWithMe);
        }
        if (logsRes.ok) {
          const lData = await logsRes.json();
          nextMyLogs = lData.myLogs || [];
          nextFriendsFeed = lData.friendsFeed || [];
          setMyLogs(nextMyLogs);
          setFriendsFeed(nextFriendsFeed);
          if (lData.streak) setStreak(lData.streak);
        }
        if (profilesRes.ok) {
          const prData = await profilesRes.json();
          nextFriends = prData.profiles || [];
          nextAllUsers = prData.allUsers || [];
          setFriends(nextFriends);
          setAllUsers(nextAllUsers);
        }
        if (connectionsRes.ok) {
          const cData = await connectionsRes.json();
          nextConnections = {
            accepted: cData.accepted || [],
            incoming: cData.incoming || [],
            outgoing: cData.outgoing || [],
          };
          setConnections(nextConnections);
        }
        if (groupsRes.ok) {
          const gData = await groupsRes.json();
          nextGroups = gData.groups || [];
          setGroups(nextGroups);
        }

        setIsOffline(false);
        hasCachedDataRef.current = true;
        saveOfflineSnapshot(user.id, {
          myPlans: nextMyPlans,
          sharedWithMe: nextSharedWithMe,
          myLogs: nextMyLogs,
          friendsFeed: nextFriendsFeed,
          friends: nextFriends,
          allUsers: nextAllUsers,
          connections: nextConnections,
          groups: nextGroups,
        });
      } catch (err) {
        if ((err as Error)?.name === "AbortError") return;
        setIsOffline(true);
        if (!hasCachedDataRef.current) {
          setLoadError(
            "Sem conexão com o servidor. Conecte-se à internet para carregar suas planilhas pela primeira vez.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingData(false);
        }
      }
    },
    [
      onUserChange,
      user.id,
      myPlans,
      sharedWithMe,
      myLogs,
      friendsFeed,
      friends,
      allUsers,
      connections,
      groups,
    ],
  );

  const showSyncToast = useCallback((msg: string) => {
    setSyncToast(msg);
    if (syncToastTimerRef.current) clearTimeout(syncToastTimerRef.current);
    syncToastTimerRef.current = setTimeout(() => setSyncToast(null), 4000);
  }, []);

  const syncPendingQueue = useCallback(async () => {
    if (syncInFlightRef.current) return;
    const currentQueue = loadPendingWorkouts(user.id);
    if (currentQueue.length === 0) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setIsOffline(true);
      return;
    }

    syncInFlightRef.current = true;
    setSyncing(true);
    try {
      const result = await flushPendingWorkouts(user.id, {
        today: getLocalDateString(),
      });
      setPendingQueue(result.remaining);
      if (result.authExpired) {
        onUserChange(null);
        return;
      }
      if (result.networkFailed) {
        setIsOffline(true);
      } else {
        setIsOffline(false);
      }
      if (result.syncedCount > 0) {
        await fetchAllData(getLocalDateString());
        showSyncToast(
          result.syncedCount === 1
            ? "1 treino offline sincronizado."
            : `${result.syncedCount} treinos offline sincronizados.`,
        );
      }
    } finally {
      syncInFlightRef.current = false;
      setSyncing(false);
    }
  }, [user.id, fetchAllData, onUserChange, showSyncToast]);

  const todayStr = useLocalToday(
    useCallback(() => {
      fetchAllData(getLocalDateString());
    }, [fetchAllData]),
  );

  const effectiveLogs = useMemo(
    () => mergeLogsWithPending(myLogs, pendingQueue),
    [myLogs, pendingQueue],
  );

  const effectiveStreak = useMemo(
    () =>
      pendingQueue.length > 0
        ? calculateStreakStats(effectiveLogs, todayStr)
        : streak,
    [pendingQueue.length, effectiveLogs, todayStr, streak],
  );

  useEffect(() => {
    fetchAllData(todayStr);
    return () => {
      abortRef.current?.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayStr]);

  // Monitoramento online/offline + retomada do PWA (essencial no iOS Safari)
  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      syncPendingQueue();
      fetchAllData(getLocalDateString());
    };
    const handleOffline = () => {
      setIsOffline(true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        syncPendingQueue();
      }
    };

    if (typeof navigator !== "undefined" && navigator.onLine) {
      syncPendingQueue();
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibility);
      if (syncToastTimerRef.current) clearTimeout(syncToastTimerRef.current);
    };
  }, [syncPendingQueue, fetchAllData]);

  // Sincroniza fuso horário do navegador com o perfil (usado na liga dos amigos)
  useEffect(() => {
    try {
      const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (browserTz && browserTz !== user.timezone) {
        fetch("/api/auth/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ timezone: browserTz }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data?.user) onUserChange(data.user);
          })
          .catch(() => {});
      }
    } catch {
      // Ignora ambientes sem suporte a resolvedOptions
    }
  }, [user.timezone, onUserChange]);

  // Proteção multi-aba: revalida se o perfil logado mudou em outra aba
  useEffect(() => {
    const handleFocus = () => {
      fetch("/api/auth/me", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data) return;
          if (!data.user || data.user.id !== user.id) {
            onUserChange(data.user || null);
          }
        })
        .catch(() => {});
    };
    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [user.id, onUserChange]);

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Garante saída local mesmo sem rede
    } finally {
      clearOfflineSession();
      clearOfflineSnapshot(user.id);
      setProfileOpen(false);
      onUserChange(null);
    }
  };

  const handleSaveOfflineWorkout = useCallback(
    (payload: OfflineWorkoutPayload): StreakStats => {
      enqueuePendingWorkout(user, payload);
      const nextQueue = loadPendingWorkouts(user.id);
      setPendingQueue(nextQueue);
      setIsOffline(true);
      const merged = mergeLogsWithPending(myLogs, nextQueue);
      const nextStreak = calculateStreakStats(merged, getLocalDateString());
      setStreak(nextStreak);
      return nextStreak;
    },
    [user, myLogs],
  );

  const handleQuickCheckIn = async (
    title: string,
    durationMinutes: number,
    notes: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    const today = getLocalDateString();
    const payload: OfflineWorkoutPayload = {
      planId: null,
      planTitle: "Treino Avulso",
      dayName: title,
      performedDate: today,
      today,
      durationMinutes,
      totalVolumeKg: 0,
      completedSets: 1,
      totalSets: 1,
      notes,
      mood: "fire",
      sharedToFeed: true,
      completedExercises: [],
    };

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      handleSaveOfflineWorkout(payload);
      showSyncToast("Salvo offline. Sincroniza ao voltar a conexão.");
      return { ok: true };
    }

    try {
      const res = await fetch("/api/workouts/logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          error: data.erro || data.error || "Não foi possível salvar o treino.",
        };
      }
      await fetchAllData(today);
      return { ok: true };
    } catch {
      handleSaveOfflineWorkout(payload);
      showSyncToast("Sem internet: salvo offline para sincronizar depois.");
      return { ok: true };
    }
  };

  const handleDeleteLog = async (
    logId: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    if (isOfflineLogId(logId)) {
      const remaining = removePendingWorkout(user.id, logId);
      setPendingQueue(remaining);
      return { ok: true };
    }

    try {
      const res = await fetch(`/api/workouts/logs/${logId}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          error: data.erro || data.error || "Não foi possível excluir o registro.",
        };
      }
      await fetchAllData();
      return { ok: true };
    } catch {
      return { ok: false, error: "Erro de conexão ao excluir registro." };
    }
  };

  // Kudo otimista com trava de concorrência e rollback se falhar
  const handleToggleKudo = async (
    logId: string,
    emoji: "🔥" | "💪",
  ): Promise<{ ok: boolean; error?: string }> => {
    const lockKey = `${logId}:${emoji}`;
    if (kudoInFlightRef.current.has(lockKey)) return { ok: true };
    kudoInFlightRef.current.add(lockKey);

    const prevFeed = friendsFeed;
    const toggleList = (list: WorkoutLog[]) =>
      list.map((item) => {
        if (item.id !== logId) return item;
        const exists = item.kudos.some(
          (k) => k.userId === user.id && k.emoji === emoji,
        );
        return {
          ...item,
          kudos: exists
            ? item.kudos.filter(
                (k) => !(k.userId === user.id && k.emoji === emoji),
              )
            : [
                ...item.kudos,
                { userId: user.id, displayName: user.displayName, emoji },
              ],
        };
      });

    setFriendsFeed(toggleList);
    setMyLogs(toggleList);

    try {
      const res = await fetch(`/api/workouts/logs/${logId}/kudos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ emoji }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFriendsFeed(prevFeed);
        return {
          ok: false,
          error: data.erro || data.error || "Não foi possível reagir ao treino.",
        };
      }
      if (data.log) {
        setFriendsFeed((prev) =>
          prev.map((item) => (item.id === logId ? data.log : item)),
        );
        setMyLogs((prev) =>
          prev.map((item) => (item.id === logId ? data.log : item)),
        );
      }
      return { ok: true };
    } catch {
      setFriendsFeed(prevFeed);
      return { ok: false, error: "Erro de conexão ao enviar reação." };
    } finally {
      kudoInFlightRef.current.delete(lockKey);
    }
  };

  const handleClonePlan = async (
    planId: string,
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await fetch(`/api/plans/${planId}/clone`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          error: data.erro || data.error || "Não foi possível copiar esta ficha.",
        };
      }
      await fetchAllData();
      return { ok: true };
    } catch {
      return { ok: false, error: "Erro de conexão ao copiar planilha." };
    }
  };

  const NAV_ITEMS: {
    id: ActiveTab;
    label: string;
    icon: typeof Home;
    badge?: number;
  }[] = [
    { id: "home", label: "Início", icon: Home },
    {
      id: "plans",
      label: "Planilhas",
      icon: Dumbbell,
      badge: sharedWithMe.length > 0 ? sharedWithMe.length : undefined,
    },
    { id: "generator", label: "Gerar", icon: SlidersHorizontal },
    {
      id: "friends",
      label: "Amigos",
      icon: Users,
      badge:
        connections.incoming.length > 0
          ? connections.incoming.length
          : undefined,
    },
    { id: "history", label: "Histórico", icon: CalendarDays },
  ];

  const streakPillClass = effectiveStreak.trainedToday
    ? "streak-pill streak-pill--done"
    : effectiveStreak.streakAtRisk
      ? "streak-pill streak-pill--risk"
      : "streak-pill";

  const formattedStreak = `${String(effectiveStreak.currentStreak).padStart(2, "0")}d`;
  const failedPending = pendingQueue.filter((item) => Boolean(item.lastError));

  return (
    <div className="app-shell">
      {/* Cabeçalho técnico fixo */}
      <header className="top-header safe-pt">
        <div className="app-container top-header-inner">
          <button
            type="button"
            onClick={() => setTab("home")}
            className="brand-wordmark"
            aria-label="RepUp — ir para Início"
          >
            <span>RepUp</span>
            <span className="brand-dot" aria-hidden="true" />
          </button>

          <div className="header-actions">
            <button
              type="button"
              onClick={() => setTab("home")}
              className={streakPillClass}
              title={
                streak.trainedToday
                  ? `Sequência ativa: ${streak.currentStreak}d (concluído hoje)`
                  : streak.streakAtRisk
                    ? `Sequência pendente hoje: ${streak.currentStreak}d`
                    : `Sequência atual: ${streak.currentStreak}d`
              }
            >
              <Flame size={14} strokeWidth={1.5} />
              <span className="num">{formattedStreak}</span>
            </button>

            <button
              type="button"
              onClick={() => setProfileOpen(true)}
              className="profile-chip"
              aria-label="Abrir perfil"
            >
              <Avatar
                name={user.displayName}
                color={user.avatarColor}
                size="xs"
                ring={streak.trainedToday}
              />
              <span className="mono">@{user.username}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Conteúdo principal */}
      <main className="app-container app-main">
        {syncToast && (
          <div className="success-box offline-banner--sync" role="status">
            <span className="inline-icon-text">
              <Check size={14} strokeWidth={2.25} />
              {syncToast}
            </span>
          </div>
        )}

        {(isOffline || pendingQueue.length > 0) && (
          <div
            className="offline-banner offline-banner--warning"
            role="status"
          >
            <div className="offline-banner-main">
              {isOffline ? (
                <WifiOff size={15} strokeWidth={1.75} className="shrink-0" />
              ) : (
                <CloudUpload size={15} strokeWidth={1.75} className="shrink-0" />
              )}
              <span>
                {isOffline
                  ? pendingQueue.length > 0
                    ? `Modo offline · ${pendingQueue.length} ${pendingQueue.length === 1 ? "treino aguardando conexão" : "treinos aguardando conexão"}`
                    : "Modo offline · Planilhas e treino disponíveis"
                  : `${pendingQueue.length} ${pendingQueue.length === 1 ? "treino pendente de sincronização" : "treinos pendentes de sincronização"}`}
              </span>
            </div>
            {!isOffline && pendingQueue.length > 0 && (
              <button
                type="button"
                disabled={syncing}
                onClick={syncPendingQueue}
                className="btn btn--primary btn--sm shrink-0"
              >
                <RefreshCw
                  size={12}
                  strokeWidth={2}
                  className={syncing ? "spin" : ""}
                />
                {syncing ? "Sincronizando..." : "Sincronizar"}
              </button>
            )}
          </div>
        )}

        {failedPending.length > 0 && (
          <div className="error-box stack-sm" role="alert">
            <span>
              {failedPending[0].lastError} ({failedPending[0].optimisticLog.dayName})
            </span>
            <button
              type="button"
              onClick={() => {
                const remaining = removePendingWorkout(
                  user.id,
                  failedPending[0].localId,
                );
                setPendingQueue(remaining);
              }}
              className="btn btn--secondary btn--sm"
            >
              Descartar registro pendente
            </button>
          </div>
        )}

        {loadError && (
          <div className="error-box row-between app-error-banner" role="alert">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => fetchAllData()}
              className="btn btn--secondary btn--sm"
            >
              <RefreshCw size={13} strokeWidth={1.75} />
              Tentar novamente
            </button>
          </div>
        )}

        {loadingData ? (
          <div className="app-loading">
            <Loader2 size={22} strokeWidth={1.75} className="spin" />
            <span>Carregando treinos...</span>
          </div>
        ) : (
          <>
            {tab === "home" && (
              <HomeTab
                user={user}
                todayStr={todayStr}
                streak={effectiveStreak}
                myPlans={myPlans}
                friends={friends}
                onStartWorkout={(plan, day) => setActiveSession({ plan, day })}
                onQuickCheckIn={handleQuickCheckIn}
                onNavigateTab={setTab}
                onOpenMemberProfile={(id) => setHomeMemberId(id)}
              />
            )}
            {tab === "plans" && (
              <PlansTab
                user={user}
                myPlans={myPlans}
                sharedWithMe={sharedWithMe}
                friends={
                  user.role === "ADMIN" && allUsers.length > 0
                    ? allUsers
                    : friends
                }
                onStartWorkout={(plan, day) => setActiveSession({ plan, day })}
                onRefresh={() => fetchAllData()}
                onNavigateToGenerator={() => setTab("generator")}
                onOpenMemberProfile={(id) => setHomeMemberId(id)}
              />
            )}
            {tab === "generator" && (
              <GeneratorTab
                user={user}
                capabilities={capabilities}
                onPlanSaved={() => fetchAllData()}
                onUserUpdated={(patch) => onUserChange({ ...user, ...patch })}
                onNavigateToPlans={() => setTab("plans")}
              />
            )}
            {tab === "friends" && (
              <FriendsTab
                user={user}
                friends={friends}
                friendsFeed={friendsFeed}
                sharedPlans={sharedWithMe}
                myPlans={myPlans}
                connections={connections}
                groups={groups}
                onRefresh={() => fetchAllData()}
                onToggleKudo={handleToggleKudo}
                onClonePlan={handleClonePlan}
                onDeleteLog={handleDeleteLog}
                onStartWorkout={(plan, day) => setActiveSession({ plan, day })}
                onNavigateToPlans={() => setTab("plans")}
              />
            )}
            {tab === "history" && (
              <HistoryTab
                todayStr={todayStr}
                myLogs={effectiveLogs}
                streak={effectiveStreak}
                onDeleteLog={handleDeleteLog}
              />
            )}
          </>
        )}
      </main>

      {/* Navegação inferior mobile-first */}
      <nav className="bottom-nav safe-pb" aria-label="Navegação principal">
        <div className="app-container bottom-nav-inner">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`nav-item ${active ? "active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <div className="nav-icon-wrap">
                  <Icon size={19} strokeWidth={active ? 2 : 1.5} />
                  {item.badge !== undefined && !active && (
                    <span className="nav-badge num">{item.badge}</span>
                  )}
                </div>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modal treino em andamento */}
      {activeSession && (
        <ActiveWorkoutModal
          userId={user.id}
          plan={activeSession.plan}
          day={activeSession.day}
          previousLogs={effectiveLogs}
          onClose={() => setActiveSession(null)}
          onSaveOffline={handleSaveOfflineWorkout}
          onCompleted={async (newStreak) => {
            setStreak(newStreak);
            if (typeof navigator === "undefined" || navigator.onLine) {
              await fetchAllData();
            }
          }}
        />
      )}

      {/* Modal perfil */}
      {profileOpen && (
        <ProfileModal
          user={user}
          friends={
            user.role === "ADMIN" && allUsers.length > 0 ? allUsers : friends
          }
          capabilities={capabilities}
          onClose={() => setProfileOpen(false)}
          onUpdated={async (updated) => {
            onUserChange(updated);
            await fetchAllData();
          }}
          onRolesUpdated={() => fetchAllData()}
          onLogout={handleLogout}
        />
      )}

      {/* Modal perfil de membro aberto pela aba Início */}
      {homeMemberId && (
        <MemberProfileModal
          currentUser={user}
          memberId={homeMemberId}
          myPlans={myPlans}
          onClose={() => setHomeMemberId(null)}
          onClonePlan={handleClonePlan}
          onStartWorkout={(plan, day) => setActiveSession({ plan, day })}
          onToggleKudo={handleToggleKudo}
          onRefresh={() => fetchAllData()}
          onNavigateToPlans={() => setTab("plans")}
        />
      )}
    </div>
  );
};
