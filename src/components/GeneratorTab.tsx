"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Info,
  Loader2,
  RefreshCw,
  Share2,
} from "lucide-react";
import {
  ClearableTextInput,
  ClearOnFocusInput,
} from "@/components/SmartInputs";
import {
  ALTURA_MAXIMA_CM,
  ALTURA_MINIMA_CM,
  EQUIPMENT_LABELS,
  GOAL_META,
  LEVEL_LABELS,
  PESO_MAXIMO_KG,
  PESO_MINIMO_KG,
} from "@/domain/constants";
import type {
  EquipmentType,
  ExperienceLevel,
  FitnessGoal,
  GeneratedPlanResult,
  SystemCapabilities,
  UserProfile,
} from "@/domain/types";
import { calculateImc, parseBrNumber } from "@/services/ImcService";

interface GeneratorTabProps {
  user: UserProfile;
  capabilities: SystemCapabilities;
  onPlanSaved: () => Promise<void>;
  onUserUpdated: (patch: Partial<UserProfile>) => void;
  onNavigateToPlans: () => void;
}

export const GeneratorTab: React.FC<GeneratorTabProps> = ({
  user,
  onPlanSaved,
  onUserUpdated,
  onNavigateToPlans,
}) => {
  const [goal, setGoal] = useState<FitnessGoal>(user.goal || "hypertrophy");
  const [heightCm, setHeightCm] = useState<string>(
    user.heightCm ? String(user.heightCm) : "",
  );
  const [weightKg, setWeightKg] = useState<string>(
    user.weightKg ? String(user.weightKg) : "",
  );
  const [daysPerWeek, setDaysPerWeek] = useState<number>(4);
  const [level, setLevel] = useState<ExperienceLevel>("beginner");
  const [equipment, setEquipment] = useState<EquipmentType>("full_gym");
  const [focusNotes, setFocusNotes] = useState("");
  const [syncProfileMetrics, setSyncProfileMetrics] = useState(true);
  const [variation, setVariation] = useState(0);

  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [result, setResult] = useState<GeneratedPlanResult | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const savingLockRef = useRef(false);

  // Sincroniza caso o usuário atualize o perfil no modal
  useEffect(() => {
    if (user.heightCm) setHeightCm(String(user.heightCm));
    if (user.weightKg) setWeightKg(String(user.weightKg));
    if (user.goal) setGoal(user.goal);
  }, [user.heightCm, user.weightKg, user.goal]);

  const parsedHeight = parseBrNumber(heightCm);
  const parsedWeight = parseBrNumber(weightKg);
  const imcPreview = calculateImc(parsedHeight, parsedWeight);

  const triggerGenerate = async (nextVariation: number) => {
    setFormError("");
    setSaveError("");
    setSavedNotice(null);

    if (
      !Number.isFinite(parsedHeight) ||
      parsedHeight < ALTURA_MINIMA_CM ||
      parsedHeight > ALTURA_MAXIMA_CM
    ) {
      setFormError(
        `Informe uma altura válida entre ${ALTURA_MINIMA_CM} e ${ALTURA_MAXIMA_CM} cm.`,
      );
      return;
    }

    if (
      !Number.isFinite(parsedWeight) ||
      parsedWeight < PESO_MINIMO_KG ||
      parsedWeight > PESO_MAXIMO_KG
    ) {
      setFormError(
        `Informe um peso válido entre ${PESO_MINIMO_KG} e ${PESO_MAXIMO_KG} kg.`,
      );
      return;
    }

    setGenerating(true);
    try {
      const res = await fetch("/api/workouts/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal,
          heightCm: Math.round(parsedHeight),
          weightKg: Number(parsedWeight.toFixed(1)),
          daysPerWeek,
          level,
          equipment,
          focusNotes: focusNotes.trim() || undefined,
          variation: nextVariation,
          syncProfileMetrics,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(
          data.erro || data.error || "Não foi possível gerar a planilha agora.",
        );
        return;
      }
      setResult(data.generated);
      setVariation(nextVariation);
      if (data.profileSynced) {
        onUserUpdated({
          heightCm: Math.round(parsedHeight),
          weightKg: Number(parsedWeight.toFixed(1)),
          goal,
        });
      }
    } catch {
      setFormError("Erro de conexão ao gerar a planilha. Tente novamente.");
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await triggerGenerate(0);
  };

  const handleSavePlan = async (visibility: "private" | "friends") => {
    if (!result || savingLockRef.current || generating) return;
    savingLockRef.current = true;
    setSaving(true);
    setSaveError("");

    try {
      const res = await fetch("/api/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: result.title,
          description: result.description,
          goal: result.goal,
          visibility,
          source: result.source,
          days: result.days,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSaveError(
          data.erro || data.error || "Não foi possível salvar a planilha.",
        );
        return;
      }
      await onPlanSaved();
      setSavedNotice(
        visibility === "friends"
          ? "Planilha salva e compartilhada."
          : "Planilha salva como privada.",
      );
    } catch {
      setSaveError("Erro de conexão ao salvar a planilha.");
    } finally {
      savingLockRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="stack-md">
      {/* Cabeçalho técnico limpo */}
      <header className="screen-head">
        <div className="row-between">
          <h1>Gerar planilha</h1>
          <span className="badge badge--muted mono">OMS · IMC</span>
        </div>
        <p className="muted-text">
          Defina objetivo, medidas e frequência semanal para montar a divisão.
        </p>
      </header>

      {/* Formulário em seções numeradas */}
      <form onSubmit={handleSubmit} className="surface-card stack-lg" noValidate>
        {formError && (
          <div className="error-box" role="alert">
            {formError}
          </div>
        )}

        <div className="field-group">
          <span className="section-kicker">01 Objetivo</span>
          <div className="goal-grid">
            {(Object.keys(GOAL_META) as FitnessGoal[]).map((key) => {
              const meta = GOAL_META[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setGoal(key)}
                  className={`choice-card ${goal === key ? "active" : ""}`}
                >
                  <strong>{meta.shortLabel}</strong>
                  <span>{meta.description}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="field-group">
          <span className="section-kicker">02 Dados antropométricos</span>
          <div className="grid-2">
            <div className="metric-box">
              <label htmlFor="gen-height" className="metric-label">
                Altura (cm)
              </label>
              <ClearOnFocusInput
                id="gen-height"
                type="text"
                inputMode="numeric"
                numericMode="integer"
                value={heightCm}
                onValueChange={(next) => setHeightCm(next)}
                placeholder="178"
                className="num"
              />
            </div>
            <div className="metric-box">
              <label htmlFor="gen-weight" className="metric-label">
                Peso (kg)
              </label>
              <ClearOnFocusInput
                id="gen-weight"
                type="text"
                inputMode="decimal"
                numericMode="decimal"
                value={weightKg}
                onValueChange={(next) => setWeightKg(next)}
                placeholder="75"
                className="num"
              />
            </div>
          </div>

          {imcPreview.bmi > 0 && (
            <div className="inner-card row-between imc-telemetry-bar">
              <span className="section-kicker">IMC (OMS)</span>
              <span className="mono imc-telemetry-value">
                <strong>{imcPreview.formatted}</strong>
                <span className="muted-text"> · {imcPreview.category}</span>
              </span>
            </div>
          )}

          {imcPreview.isExtremeLow && goal === "fat_loss" && (
            <div className="warning-box">
              <AlertTriangle size={15} strokeWidth={1.75} className="shrink-0" />
              <span>
                IMC na faixa de <strong>{imcPreview.category}</strong>.
                Considere priorizar força ou base e avaliação profissional antes
                de déficit calórico.
              </span>
            </div>
          )}

          {imcPreview.isExtremeHigh && (
            <div className="warning-box">
              <AlertTriangle size={15} strokeWidth={1.75} className="shrink-0" />
              <span>
                Para IMC <strong className="num">{imcPreview.formatted}</strong>{" "}
                ({imcPreview.category}), priorizaremos movimentos de baixo
                impacto articular. Recomenda-se avaliação médica prévia.
              </span>
            </div>
          )}
        </div>

        <div className="field-group">
          <span className="section-kicker">03 Frequência semanal</span>
          <div className="days-selector days-selector--connected">
            {[2, 3, 4, 5, 6].map((d) => (
              <button
                key={d}
                type="button"
                className={`num ${daysPerWeek === d ? "active" : ""}`}
                onClick={() => setDaysPerWeek(d)}
              >
                {d}x
              </button>
            ))}
          </div>
        </div>

        <div className="grid-2">
          <div className="field-group">
            <label htmlFor="gen-level">Nível</label>
            <select
              id="gen-level"
              value={level}
              onChange={(e) => setLevel(e.target.value as ExperienceLevel)}
              className="input-control"
            >
              {(Object.keys(LEVEL_LABELS) as ExperienceLevel[]).map((l) => (
                <option key={l} value={l}>
                  {LEVEL_LABELS[l]}
                </option>
              ))}
            </select>
          </div>
          <div className="field-group">
            <label htmlFor="gen-equip">Equipamento</label>
            <select
              id="gen-equip"
              value={equipment}
              onChange={(e) => setEquipment(e.target.value as EquipmentType)}
              className="input-control"
            >
              {(Object.keys(EQUIPMENT_LABELS) as EquipmentType[]).map((eq) => (
                <option key={eq} value={eq}>
                  {EQUIPMENT_LABELS[eq]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field-group">
          <div className="row-between">
            <label htmlFor="gen-notes">Observações (opcional)</label>
            <span className="muted-text mono">{focusNotes.length}/250</span>
          </div>
          <ClearableTextInput
            id="gen-notes"
            type="text"
            maxLength={250}
            value={focusNotes}
            onValueChange={setFocusNotes}
            placeholder="Ex.: Foco em dorsais, treinos de até 45 min"
            className="input-control"
          />
        </div>

        <label className="inner-card row-between check-row-label">
          <span className="check-row-sub">
            Atualizar altura, peso e objetivo no perfil
          </span>
          <input
            type="checkbox"
            checked={syncProfileMetrics}
            onChange={(e) => setSyncProfileMetrics(e.target.checked)}
            className="accent-checkbox"
          />
        </label>

        <div className="stack-sm">
          <button
            type="submit"
            disabled={generating || saving}
            className="btn btn--primary btn--full"
          >
            {generating && <Loader2 size={15} className="spin" />}
            {generating ? "Gerando planilha..." : "Gerar planilha"}
          </button>

          <p className="muted-text generator-disclaimer">
            Sugestão automatizada. Não substitui avaliação médica ou
            acompanhamento de profissional de Educação Física (CREF).
          </p>
        </div>
      </form>

      {/* Pré-visualização da planilha gerada */}
      {result && (
        <section className="surface-card stack-md">
          <div className="stack-sm">
            <div className="row-wrap">
              <span className="badge badge--muted mono">
                IMC {result.bmi.toFixed(2).replace(".", ",")} ·{" "}
                {result.bmiCategory}
              </span>
              <span className="badge badge--brand">
                {result.source === "gemini"
                  ? "Gerada por IA"
                  : "Divisão calculada"}
              </span>
            </div>
            <h2 className="preview-title">{result.title}</h2>
            <p className="muted-text">{result.rationale}</p>
          </div>

          {result.safetyWarning && (
            <div className="warning-box">
              <AlertTriangle size={15} strokeWidth={1.75} className="shrink-0" />
              <span>{result.safetyWarning}</span>
            </div>
          )}

          {result.fallbackNotice && (
            <div className="notice-box">
              <Info size={15} strokeWidth={1.75} className="shrink-0" />
              <span>{result.fallbackNotice}</span>
            </div>
          )}

          {result.notesIgnoredInFallback && (
            <div className="warning-box">
              <Info size={15} strokeWidth={1.75} className="shrink-0" />
              <span>
                Observações livres não foram aplicadas automaticamente. Você
                pode editar exercícios e cargas após salvar.
              </span>
            </div>
          )}

          <div className="inner-card stack-sm">
            <span className="section-kicker">Diretrizes da divisão</span>
            {result.tips.map((tip, i) => (
              <p key={i} className="muted-text">
                — {tip}
              </p>
            ))}
          </div>

          <div className="stack-md">
            {result.days.map((day) => (
              <div key={day.id} className="stack-sm">
                <div className="row-between">
                  <div>
                    <h3 className="day-block-title">{day.name}</h3>
                    <p className="muted-text mono">
                      {day.focus} · ~{day.estimatedMinutes} min
                    </p>
                  </div>
                </div>

                <div className="tabular-list">
                  {day.exercises.map((ex, idx) => (
                    <div key={ex.id} className="tabular-row">
                      <div className="exercise-list-left">
                        <span className="num rank-index">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <div className="tabular-row-main">
                          <strong className="tabular-row-title">
                            {ex.name}
                          </strong>
                          {ex.notes && (
                            <span className="muted-text tabular-row-sub">
                              {ex.notes}
                            </span>
                          )}
                        </div>
                      </div>
                      <span className="num prescription-cell">
                        {ex.sets}x{ex.reps} · {ex.restSeconds}s
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {saveError && (
            <div className="error-box" role="alert">
              {saveError}
            </div>
          )}

          {savedNotice ? (
            <div className="success-box">
              <span className="inline-icon-text">
                <Check size={15} strokeWidth={2.25} />
                {savedNotice}
              </span>
              <button
                type="button"
                onClick={onNavigateToPlans}
                className="btn btn--secondary btn--sm"
              >
                Abrir planilhas
                <ArrowRight size={13} strokeWidth={1.75} />
              </button>
            </div>
          ) : (
            <div className="grid-2">
              <button
                type="button"
                disabled={saving || generating}
                onClick={() => handleSavePlan("friends")}
                className="btn btn--primary"
              >
                {saving ? (
                  <Loader2 size={14} className="spin" />
                ) : (
                  <Share2 size={14} strokeWidth={1.75} />
                )}
                Salvar pública
              </button>
              <button
                type="button"
                disabled={saving || generating}
                onClick={() => handleSavePlan("private")}
                className="btn btn--secondary"
              >
                <Check size={14} strokeWidth={1.75} />
                Salvar privada
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={generating || saving}
            onClick={() => triggerGenerate(variation + 1)}
            className="btn btn--ghost btn--full"
          >
            <RefreshCw size={13} strokeWidth={1.75} />
            Gerar outra variação
          </button>
        </section>
      )}
    </div>
  );
};
