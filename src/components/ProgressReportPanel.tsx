"use client";

import React, { useMemo, useState } from "react";
import { Award, TrendingUp } from "lucide-react";
import type { WorkoutLog } from "@/domain/types";
import {
  buildExerciseProgressReport,
  buildOverallVolumeSeries,
  type ExerciseProgressPoint,
} from "@/services/ProgressService";
import { formatDatePtBr } from "@/services/StreakService";

interface ProgressReportPanelProps {
  myLogs: WorkoutLog[];
}

type MetricKey = "maxWeightKg" | "estimated1RmKg" | "volumeKg";

function formatShortDate(dateStr: string): string {
  const parts = dateStr.split("-");
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}`;
}

function formatMetricValue(value: number, metric: MetricKey): string {
  if (metric === "volumeKg") {
    return value >= 1000
      ? `${(value / 1000).toFixed(1)}t`
      : `${Math.round(value)} kg`;
  }
  return `${value} kg`;
}

function getPointValue(p: ExerciseProgressPoint, metric: MetricKey): number {
  return p[metric];
}

export const ProgressReportPanel: React.FC<ProgressReportPanelProps> = ({
  myLogs,
}) => {
  const summaries = useMemo(
    () => buildExerciseProgressReport(myLogs),
    [myLogs],
  );
  const volumeSeries = useMemo(
    () => buildOverallVolumeSeries(myLogs, 10),
    [myLogs],
  );

  const [selectedKey, setSelectedKey] = useState<string>("");
  const [metric, setMetric] = useState<MetricKey>("maxWeightKg");

  const activeSummary = useMemo(() => {
    if (summaries.length === 0) return null;
    return summaries.find((s) => s.key === selectedKey) ?? summaries[0];
  }, [summaries, selectedKey]);

  if (summaries.length === 0) {
    return (
      <div className="empty-state">
        <TrendingUp size={20} strokeWidth={1.75} />
        <h3>Sem dados de carga ainda</h3>
        <p>
          Registre treinos com carga maior que 0 kg para acompanhar a evolução
          por exercício, 1RM estimado e recordes pessoais (PRs).
        </p>
      </div>
    );
  }

  const points = activeSummary ? activeSummary.points.slice(-12) : [];
  const dateTotals = new Map<string, number>();
  for (const p of points) {
    dateTotals.set(p.date, (dateTotals.get(p.date) || 0) + 1);
  }
  const dateSeen = new Map<string, number>();
  const pointLabels = points.map((p) => {
    const total = dateTotals.get(p.date) || 1;
    const seq = (dateSeen.get(p.date) || 0) + 1;
    dateSeen.set(p.date, seq);
    const short = formatShortDate(p.date);
    return total > 1 ? `${short} #${seq}` : short;
  });
  const chartW = 340;
  const chartH = 160;
  const padL = 38;
  const padR = 14;
  const padT = 20;
  const padB = 26;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const rawValues = points.map((p) => getPointValue(p, metric));
  const minRaw = Math.min(...rawValues);
  const maxRaw = Math.max(...rawValues);
  const span = maxRaw === minRaw ? Math.max(4, maxRaw * 0.15) : maxRaw - minRaw;
  const yMin = Math.max(0, minRaw - span * 0.2);
  const yMax = maxRaw + span * 0.2;
  const yRange = yMax - yMin || 1;

  const toX = (idx: number) =>
    points.length <= 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
  const toY = (val: number) => padT + plotH - ((val - yMin) / yRange) * plotH;

  const polylinePts = points
    .map((p, idx) => `${toX(idx).toFixed(1)},${toY(getPointValue(p, metric)).toFixed(1)}`)
    .join(" ");

  const gridTicks = [yMin, (yMin + yMax) / 2, yMax];

  const volMax = Math.max(...volumeSeries.map((v) => v.volumeKg), 1);

  return (
    <div className="stack-md">
      {/* Chips rápidos dos exercícios mais treinados */}
      <div className="progress-chips" role="tablist" aria-label="Exercícios">
        {summaries.slice(0, 8).map((item) => {
          const active = activeSummary?.key === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelectedKey(item.key)}
              className={`progress-chip ${active ? "active" : ""}`}
            >
              <span>{item.name}</span>
              <span className="progress-chip-pr mono">{item.prWeightKg}kg</span>
            </button>
          );
        })}
      </div>

      {/* Seletor completo para acessar todos os exercícios */}
      {summaries.length > 1 && (
        <div className="field-group">
          <label htmlFor="progress-exercise-select">
            Exercício ({String(summaries.length).padStart(2, "0")} rastreados)
          </label>
          <select
            id="progress-exercise-select"
            value={activeSummary?.key ?? ""}
            onChange={(e) => setSelectedKey(e.target.value)}
            className="input-control"
          >
            {summaries.map((item) => (
              <option key={item.key} value={item.key}>
                {item.name} ({item.muscleGroup}) — PR {item.prWeightKg} kg
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Card principal do exercício selecionado */}
      {activeSummary && (
        <section className="surface-card stack-md">
          <div className="row-between">
            <div className="tabular-row-main">
              <div className="row-wrap">
                <span className="badge badge--muted">
                  {activeSummary.muscleGroup}
                </span>
                {activeSummary.isStandardized ? (
                  <span className="badge badge--brand">Padronizado</span>
                ) : (
                  <span className="badge badge--muted">Personalizado</span>
                )}
              </div>
              <h2 className="preview-title">{activeSummary.name}</h2>
              <p className="muted-text mono">
                {String(activeSummary.sessionsCount).padStart(2, "0")}{" "}
                {activeSummary.sessionsCount === 1 ? "sessão" : "sessões"} ·
                Última: {formatDatePtBr(activeSummary.lastPerformedDate)}
              </p>
            </div>
            <span className="pr-live-badge mono">
              <Award size={12} strokeWidth={2} />
              PR {activeSummary.prWeightKg} kg
            </span>
          </div>

          <div className="progress-kpi-grid">
            <div className="progress-kpi-cell">
              <span className="section-kicker">Recorde (PR)</span>
              <strong className="num">{activeSummary.prWeightKg} kg</strong>
              <span className="muted-text mono">
                {formatShortDate(activeSummary.prDate)}
              </span>
            </div>
            <div className="progress-kpi-cell">
              <span className="section-kicker">Última carga</span>
              <strong className="num">{activeSummary.currentMaxKg} kg</strong>
              <span
                className={`progress-delta mono ${
                  activeSummary.deltaKg > 0
                    ? "progress-delta--up"
                    : activeSummary.deltaKg < 0
                      ? "progress-delta--down"
                      : "progress-delta--flat"
                }`}
              >
                {activeSummary.sessionsCount < 2
                  ? "Base inicial"
                  : `${activeSummary.deltaKg > 0 ? "+" : ""}${activeSummary.deltaKg} kg (${activeSummary.deltaPct > 0 ? "+" : ""}${activeSummary.deltaPct}%)`}
              </span>
            </div>
            <div className="progress-kpi-cell">
              <span className="section-kicker">1RM Est.</span>
              <strong className="num">{activeSummary.best1RmKg} kg</strong>
              <span className="muted-text mono">Epley</span>
            </div>
          </div>

          <div className="metric-switcher" role="group" aria-label="Métrica do gráfico">
            <button
              type="button"
              className={metric === "maxWeightKg" ? "active" : ""}
              onClick={() => setMetric("maxWeightKg")}
            >
              Maior peso
            </button>
            <button
              type="button"
              className={metric === "estimated1RmKg" ? "active" : ""}
              onClick={() => setMetric("estimated1RmKg")}
            >
              1RM Est.
            </button>
            <button
              type="button"
              className={metric === "volumeKg" ? "active" : ""}
              onClick={() => setMetric("volumeKg")}
            >
              Volume
            </button>
          </div>

          {metric === "estimated1RmKg" && (
            <p className="muted-text">
              Estimativa de 1 repetição máxima (Epley) calculada a partir da
              carga e repetições — não é o peso levantado.
            </p>
          )}

          <div className="progress-chart-box">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="progress-chart-svg"
              role="img"
              aria-label={`Gráfico de evolução de ${activeSummary.name}`}
            >
              {gridTicks.map((tick, idx) => {
                const y = toY(tick);
                return (
                  <g key={idx}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      stroke="#272C33"
                      strokeWidth="1"
                      strokeDasharray={idx === 1 ? "3 3" : undefined}
                    />
                    <text
                      x={padL - 6}
                      y={y + 3}
                      textAnchor="end"
                      className="chart-axis-label"
                    >
                      {metric === "volumeKg" && tick >= 1000
                        ? `${(tick / 1000).toFixed(1)}t`
                        : Math.round(tick)}
                    </text>
                  </g>
                );
              })}

              {points.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#D4FF00"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={polylinePts}
                />
              )}

              {points.map((p, idx) => {
                const cx = toX(idx);
                const val = getPointValue(p, metric);
                const cy = toY(val);
                const isLast = idx === points.length - 1;
                const showDate =
                  points.length <= 6 ||
                  idx === 0 ||
                  isLast ||
                  idx === Math.floor(points.length / 2);

                return (
                  <g key={p.logId}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isLast ? 4 : 3}
                      fill={isLast ? "#D4FF00" : "#0E1012"}
                      stroke="#D4FF00"
                      strokeWidth="1.75"
                    />
                    {(points.length <= 6 || isLast) && (
                      <text
                        x={cx}
                        y={Math.max(11, cy - 8)}
                        textAnchor="middle"
                        className="chart-point-label"
                      >
                        {metric === "volumeKg" && val >= 1000
                          ? `${(val / 1000).toFixed(1)}t`
                          : val}
                      </text>
                    )}
                    {showDate && (
                      <text
                        x={cx}
                        y={chartH - 7}
                        textAnchor="middle"
                        className="chart-axis-label"
                      >
                        {pointLabels[idx]}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="tabular-list">
            {[...points]
              .map((p, idx) => ({ p, label: pointLabels[idx] }))
              .reverse()
              .slice(0, 6)
              .map(({ p, label }) => {
                const hasRange =
                  p.minWeightKg > 0 && p.minWeightKg < p.maxWeightKg;
                return (
                  <div key={p.logId} className="tabular-row progress-session-row">
                    <span className="mono muted-text">
                      {(dateTotals.get(p.date) || 1) > 1
                        ? label
                        : formatDatePtBr(p.date)}
                    </span>
                    <span className="mono">
                      {hasRange ? (
                        <>
                          <span className="muted-text">
                            {p.minWeightKg}–{p.maxWeightKg} kg · máx{" "}
                          </span>
                          <strong>
                            {formatMetricValue(p.maxWeightKg, "maxWeightKg")}
                          </strong>{" "}
                        </>
                      ) : (
                        <>
                          <strong>
                            {formatMetricValue(p.maxWeightKg, "maxWeightKg")}
                          </strong>{" "}
                        </>
                      )}
                      <span className="muted-text">
                        × {p.bestReps} · {p.sets}{" "}
                        {p.sets === 1 ? "série" : "séries"}
                      </span>
                    </span>
                    <span className="mono muted-text">
                      Vol: {formatMetricValue(p.volumeKg, "volumeKg")}
                    </span>
                  </div>
                );
              })}
          </div>
        </section>
      )}

      {/* Volume por sessão */}
      {volumeSeries.length > 0 && (
        <section className="surface-card stack-sm">
          <div className="row-between">
            <span className="section-kicker">Volume total por sessão</span>
            <span className="muted-text mono">
              Últimas {String(volumeSeries.length).padStart(2, "0")}
            </span>
          </div>

          <div className="progress-chart-box">
            <svg
              viewBox={`0 0 ${chartW} 130`}
              className="progress-chart-svg"
              role="img"
              aria-label="Volume total por sessão"
            >
              {volumeSeries.map((v, idx) => {
                const slotW = (chartW - 24) / volumeSeries.length;
                const barW = Math.max(10, slotW * 0.62);
                const x = 12 + idx * slotW + (slotW - barW) / 2;
                const h = Math.max(6, (v.volumeKg / volMax) * 86);
                const y = 104 - h;
                const isLast = idx === volumeSeries.length - 1;
                return (
                  <g key={`${v.date}-${idx}`}>
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={h}
                      rx={2}
                      fill={isLast ? "#D4FF00" : "#272C33"}
                    />
                    <text
                      x={x + barW / 2}
                      y={120}
                      textAnchor="middle"
                      className="chart-axis-label"
                    >
                      {formatShortDate(v.date)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </section>
      )}

      {/* Recordes pessoais (PRs) clicáveis */}
      <section className="stack-sm">
        <div className="row-between">
          <h2 className="section-title-lg">Recordes pessoais (PRs)</h2>
          <span className="muted-text mono">
            {String(summaries.length).padStart(2, "0")}
          </span>
        </div>

        <div className="tabular-list">
          {summaries.map((item) => {
            const active = activeSummary?.key === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSelectedKey(item.key)}
                className={`tabular-row pr-list-row ${active ? "active" : ""}`}
              >
                <div className="tabular-row-main">
                  <strong className="tabular-row-title">{item.name}</strong>
                  <span className="muted-text mono tabular-row-sub">
                    {item.muscleGroup} · {item.sessionsCount}x · 1RM est.{" "}
                    {item.best1RmKg} kg
                  </span>
                </div>
                <div className="prescription-stack num">
                  <strong>{item.prWeightKg} kg</strong>
                  <span
                    className={`progress-delta ${
                      item.deltaKg > 0
                        ? "progress-delta--up"
                        : item.deltaKg < 0
                          ? "progress-delta--down"
                          : "progress-delta--flat"
                    }`}
                  >
                    {item.sessionsCount < 2
                      ? formatShortDate(item.prDate)
                      : `${item.deltaKg > 0 ? "+" : ""}${item.deltaKg} kg`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
