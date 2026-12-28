"use client";

import React, { useState } from "react";
import { Check, ChevronRight, Play, Plus, X } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { FrequencyCalendar } from "@/components/FrequencyCalendar";
import {
  ClearableTextInput,
  ClearOnFocusInput,
} from "@/components/SmartInputs";
import { GOAL_META } from "@/domain/constants";
import type {
  FriendSummary,
  StreakStats,
  UserProfile,
  WorkoutDay,
  WorkoutPlan,
} from "@/domain/types";

interface HomeTabProps {
  user: UserProfile;
  todayStr: string;
  streak: StreakStats;
  myPlans: WorkoutPlan[];
  friends: FriendSummary[];
  onStartWorkout: (plan: WorkoutPlan, day: WorkoutDay) => void;
  onQuickCheckIn: (
    title: string,
    durationMinutes: number,
    notes: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  onNavigateTab: (
    tab: "home" | "plans" | "generator" | "friends" | "history",
  ) => void;
  onOpenMemberProfile?: (memberId: string) => void;
}

export const HomeTab: React.FC<HomeTabProps> = ({
  user,
  todayStr,
  streak,
  myPlans,
  friends,
  onStartWorkout,
  onQuickCheckIn,
  onNavigateTab,
  onOpenMemberProfile,
}) => {
  const [selectedPlanId, setSelectedPlanId] = useState<string>("");
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickTitle, setQuickTitle] = useState("");
  const [quickMinutes, setQuickMinutes] = useState("40");
  const [quickNotes, setQuickNotes] = useState("");
  const [quickError, setQuickError] = useState("");
  const [submittingQuick, setSubmittingQuick] = useState(false);

  const primaryPlan =
    myPlans.find((p) => p.id === selectedPlanId) || myPlans[0] || null;
  const featuredDay = primaryPlan?.days[0] ?? null;
  const otherDays = primaryPlan ? primaryPlan.days.slice(1) : [];
  const topFriends = friends.slice(0, 3);

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuickError("");
    const mins = Number(quickMinutes);
    if (!Number.isFinite(mins) || mins < 1 || mins > 360) {
      setQuickError("Informe uma duração válida entre 1 e 360 min.");
      return;
    }

    setSubmittingQuick(true);
    try {
      const result = await onQuickCheckIn(
        quickTitle.trim() || "Treino avulso",
        Math.round(mins),
        quickNotes.trim(),
      );
      if (!result.ok) {
        setQuickError(
          result.error || "Não foi possível salvar o registro rápido.",
        );
        return;
      }
      setQuickOpen(false);
      setQuickTitle("");
      setQuickNotes("");
    } finally {
      setSubmittingQuick(false);
    }
  };

  const streakFormatted = String(streak.currentStreak).padStart(2, "0");
  const recordFormatted = String(streak.bestStreak).padStart(2, "0");

  return (
    <div className="stack-md">
      {/* BLOCO 1 — TREINO DO DIA (hierarquia assimétrica principal) */}
      <section className="stack-sm">
        {myPlans.length > 1 && primaryPlan && (
          <div className="home-plan-switcher">
            <label htmlFor="home-plan-select" className="section-kicker">
              Ficha ativa
            </label>
            <select
              id="home-plan-select"
              value={primaryPlan.id}
              onChange={(e) => setSelectedPlanId(e.target.value)}
              className="input-control home-plan-select"
            >
              {myPlans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.days.length}{" "}
                  {p.days.length === 1 ? "dia" : "dias"})
                </option>
              ))}
            </select>
          </div>
        )}

        {primaryPlan && featuredDay ? (
          <div className="panel-featured stack-md">
            <div className="row-between">
              <span className="section-kicker home-featured-kicker">
                <span className="status-dot status-dot--accent" aria-hidden="true" />
                Treino do dia
              </span>
              <span className="badge badge--muted">
                {GOAL_META[user.goal].shortLabel}
              </span>
            </div>

            <div className="home-featured-body">
              <p className="muted-text">{primaryPlan.title}</p>
              <h1 className="home-featured-title">{featuredDay.name}</h1>
              <p className="mono home-featured-meta">
                {String(featuredDay.exercises.length).padStart(2, "0")}{" "}
                {featuredDay.exercises.length === 1
                  ? "EXERCÍCIO"
                  : "EXERCÍCIOS"}{" "}
                · ~{featuredDay.estimatedMinutes} MIN ·{" "}
                {featuredDay.focus.toUpperCase()}
              </p>
            </div>

            <div className="home-featured-actions">
              <button
                type="button"
                onClick={() => onStartWorkout(primaryPlan, featuredDay)}
                className="btn btn--primary"
              >
                <Play size={14} fill="currentColor" strokeWidth={1.75} />
                Iniciar treino
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuickOpen((v) => !v);
                  setQuickError("");
                }}
                className="btn btn--secondary"
              >
                {quickOpen ? (
                  <X size={14} strokeWidth={1.75} />
                ) : (
                  <Plus size={14} strokeWidth={1.75} />
                )}
                Registro rápido
              </button>
            </div>
          </div>
        ) : (
          <div className="panel-featured stack-md">
            <span className="section-kicker home-featured-kicker">
              <span className="status-dot status-dot--accent" aria-hidden="true" />
              Treino do dia
            </span>
            <div>
              <h1 className="home-featured-title">Nenhuma planilha ativa</h1>
              <p className="muted-text home-empty-desc">
                Crie sua divisão manualmente ou gere uma planilha baseada nas
                suas medidas.
              </p>
            </div>
            <div className="row-wrap">
              <button
                type="button"
                onClick={() => onNavigateTab("generator")}
                className="btn btn--primary"
              >
                Gerar planilha
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab("plans")}
                className="btn btn--secondary"
              >
                Montar ficha
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuickOpen((v) => !v);
                  setQuickError("");
                }}
                className="btn btn--ghost"
              >
                Registro rápido
              </button>
            </div>
          </div>
        )}

        {/* Formulário expansível de registro rápido */}
        {quickOpen && (
          <form onSubmit={handleQuickSubmit} className="surface-card stack-sm">
            <div className="row-between">
              <span className="section-kicker">Registro rápido</span>
              <button
                type="button"
                onClick={() => setQuickOpen(false)}
                className="icon-btn icon-btn--compact"
                aria-label="Fechar registro rápido"
              >
                <X size={14} strokeWidth={1.75} />
              </button>
            </div>

            {quickError && (
              <div className="error-box" role="alert">
                {quickError}
              </div>
            )}

            <div className="home-quick-grid">
              <div className="field-group">
                <label htmlFor="quick-title">Atividade</label>
                <ClearableTextInput
                  id="quick-title"
                  type="text"
                  value={quickTitle}
                  onValueChange={setQuickTitle}
                  placeholder="Ex.: Corrida 5 km"
                  className="input-control"
                />
              </div>
              <div className="field-group">
                <label htmlFor="quick-minutes">Duração (min)</label>
                <ClearOnFocusInput
                  id="quick-minutes"
                  type="text"
                  inputMode="numeric"
                  numericMode="integer"
                  value={quickMinutes}
                  onValueChange={(next) => setQuickMinutes(next)}
                  placeholder="40"
                  className="input-control num"
                />
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="quick-notes">Observação</label>
              <ClearableTextInput
                id="quick-notes"
                type="text"
                value={quickNotes}
                onValueChange={setQuickNotes}
                placeholder="Observação opcional"
                className="input-control"
              />
            </div>

            <button
              type="submit"
              disabled={submittingQuick}
              className="btn btn--primary btn--full"
            >
              {submittingQuick ? "Salvando..." : "Registrar treino"}
            </button>
          </form>
        )}

        {/* Demais dias da ficha em lista tabular compacta */}
        {primaryPlan && otherDays.length > 0 && (
          <div className="tabular-list">
            {otherDays.map((day) => (
              <div key={day.id} className="tabular-row">
                <div className="tabular-row-main">
                  <strong className="tabular-row-title">{day.name}</strong>
                  <span className="muted-text mono tabular-row-sub">
                    {day.focus} · {String(day.exercises.length).padStart(2, "0")}{" "}
                    ex · ~{day.estimatedMinutes} min
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onStartWorkout(primaryPlan, day)}
                  className="btn btn--secondary btn--sm"
                >
                  <Play size={12} fill="currentColor" />
                  Iniciar
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* BLOCO 2 — FREQUÊNCIA COMPACTA */}
      <section className="surface-card streak-compact">
        <div className="streak-compact-head">
          <div className="streak-compact-metric">
            <strong className="num">{streakFormatted}</strong>
            <div>
              <span className="section-kicker">
                {streak.currentStreak === 1
                  ? "Dia consecutivo"
                  : "Dias consecutivos"}
              </span>
              <div className="muted-text mono">
                {streak.trainedDaysThisWeek}/7 nesta semana
                {streak.workoutsThisWeek > streak.trainedDaysThisWeek
                  ? ` · ${streak.workoutsThisWeek} sessões`
                  : ""}
              </div>
            </div>
          </div>

          <div className="streak-compact-status">
            <span className="mono streak-record-label">
              RECORDE {recordFormatted}d
            </span>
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
                ? "Concluído hoje"
                : streak.streakAtRisk
                  ? "Pendente hoje"
                  : "Sem treino hoje"}
            </span>
          </div>
        </div>

        <div className="week-grid week-grid--compact">
          {streak.weekDays.map((day) => {
            const cellClass = [
              "week-cell",
              "num",
              day.trained ? "trained" : "",
              day.isToday && day.trained
                ? "today-trained"
                : day.isToday
                  ? "today-pending"
                  : "",
              day.isFuture ? "future" : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <div key={day.date} className="week-day">
                <span
                  className={`week-label mono ${day.isToday ? "today" : ""}`}
                >
                  {day.label.slice(0, 3).toUpperCase()}
                </span>
                <div className={cellClass}>
                  {day.trained ? (
                    <Check size={14} strokeWidth={2.5} />
                  ) : (
                    day.shortLabel
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* BLOCO 3 — CALENDÁRIO MENSAL */}
      <FrequencyCalendar trainedDates={streak.trainedDates} todayStr={todayStr} />

      {/* BLOCO 4 — CONSISTÊNCIA DO GRUPO */}
      <section className="stack-sm">
        <div className="row-between home-section-head">
          <span className="section-kicker">Consistência do grupo</span>
          <button
            type="button"
            onClick={() => onNavigateTab("friends")}
            className="btn btn--ghost btn--sm"
          >
            Ver grupo
            <ChevronRight size={14} strokeWidth={1.75} />
          </button>
        </div>

        <div className="tabular-list">
          {topFriends.map((friend, idx) => (
            <button
              key={friend.id}
              type="button"
              onClick={() => onOpenMemberProfile?.(friend.id)}
              className={`tabular-row tabular-row--clickable ${friend.id === user.id ? "tabular-row--highlight" : ""}`}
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
                  <strong className="tabular-row-title">
                    {friend.displayName}
                    {friend.id === user.id ? " (Você)" : ""}
                  </strong>
                  <span className="group-status-line muted-text">
                    <span
                      className={`status-dot ${
                        friend.trainedToday ? "status-dot--success" : ""
                      }`}
                      aria-hidden="true"
                    />
                    {friend.trainedToday ? "Concluído hoje" : "Pendente"}
                  </span>
                </div>
              </div>

              <span className="num rank-streak">
                {String(friend.currentStreak).padStart(2, "0")}d
              </span>
              <ChevronRight
                size={15}
                strokeWidth={1.75}
                className="row-chevron"
              />
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
