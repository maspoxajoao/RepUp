"use client";

import React, { useMemo, useState } from "react";
import { Camera, Globe, Lock, X } from "lucide-react";
import type { WorkoutLog } from "@/domain/types";
import { useBodyScrollLock, useEscapeKey } from "@/hooks/useMobileUx";
import { isOfflineLogId } from "@/services/OfflineStore";
import { formatDatePtBr } from "@/services/StreakService";

interface PhotoEvolutionPanelProps {
  myLogs: WorkoutLog[];
}

function diffDaysBetween(dateA: string, dateB: string): number {
  const a = new Date(`${dateA}T12:00:00Z`).getTime();
  const b = new Date(`${dateB}T12:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.abs(Math.round((b - a) / 86_400_000));
}

export const PhotoEvolutionPanel: React.FC<PhotoEvolutionPanelProps> = ({
  myLogs,
}) => {
  const photoLogs = useMemo(
    () =>
      myLogs
        .filter((l) => Boolean(l.photoUrl))
        .sort(
          (a, b) =>
            b.performedDate.localeCompare(a.performedDate) ||
            (b.createdAt || "").localeCompare(a.createdAt || ""),
        ),
    [myLogs],
  );

  const [beforeId, setBeforeId] = useState<string>("");
  const [afterId, setAfterId] = useState<string>("");
  const [lightboxLog, setLightboxLog] = useState<WorkoutLog | null>(null);

  useBodyScrollLock(Boolean(lightboxLog));
  useEscapeKey(Boolean(lightboxLog), () => setLightboxLog(null));

  if (photoLogs.length === 0) {
    return (
      <div className="empty-state stack-sm">
        <Camera size={20} strokeWidth={1.75} />
        <h3>Nenhuma foto de evolução ainda</h3>
        <p>
          Ao finalizar um treino, você pode anexar uma foto opcional. Elas ficam
          privadas por padrão e aparecem aqui para você comparar sua evolução.
        </p>
      </div>
    );
  }

  const oldest = photoLogs[photoLogs.length - 1];
  const newest = photoLogs[0];
  const beforeLog = photoLogs.find((l) => l.id === beforeId) ?? oldest;
  const afterLog = photoLogs.find((l) => l.id === afterId) ?? newest;
  const daysGap = diffDaysBetween(beforeLog.performedDate, afterLog.performedDate);

  return (
    <div className="stack-md">
      {/* Comparador Antes × Depois */}
      {photoLogs.length >= 2 && (
        <section className="surface-card stack-sm">
          <div className="row-between">
            <span className="section-kicker">Comparador Antes × Depois</span>
            <span className="badge badge--muted mono">
              {daysGap === 0 ? "Mesmo dia" : `${daysGap} dias`}
            </span>
          </div>

          <div className="grid-2">
            <div className="field-group">
              <label htmlFor="compare-before">Antes</label>
              <select
                id="compare-before"
                value={beforeLog.id}
                onChange={(e) => setBeforeId(e.target.value)}
                className="input-control mono"
              >
                {photoLogs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {formatDatePtBr(l.performedDate)} · {l.dayName}
                  </option>
                ))}
              </select>
            </div>
            <div className="field-group">
              <label htmlFor="compare-after">Depois</label>
              <select
                id="compare-after"
                value={afterLog.id}
                onChange={(e) => setAfterId(e.target.value)}
                className="input-control mono"
              >
                {photoLogs.map((l) => (
                  <option key={l.id} value={l.id}>
                    {formatDatePtBr(l.performedDate)} · {l.dayName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="photo-compare-grid">
            <button
              type="button"
              onClick={() => setLightboxLog(beforeLog)}
              className="photo-card"
            >
              <img
                src={beforeLog.photoUrl!}
                alt={`Foto de ${formatDatePtBr(beforeLog.performedDate)}`}
                className="photo-card-img"
              />
              <div className="photo-card-meta">
                <span className="mono">{formatDatePtBr(beforeLog.performedDate)}</span>
                <span className="muted-text">Antes</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setLightboxLog(afterLog)}
              className="photo-card"
            >
              <img
                src={afterLog.photoUrl!}
                alt={`Foto de ${formatDatePtBr(afterLog.performedDate)}`}
                className="photo-card-img"
              />
              <div className="photo-card-meta">
                <span className="mono">{formatDatePtBr(afterLog.performedDate)}</span>
                <span className="photo-card-accent">Depois</span>
              </div>
            </button>
          </div>
        </section>
      )}

      {/* Linha do tempo visual */}
      <section className="stack-sm">
        <div className="row-between">
          <span className="section-kicker">Linha do tempo</span>
          <span className="muted-text mono">
            {String(photoLogs.length).padStart(2, "0")}{" "}
            {photoLogs.length === 1 ? "foto" : "fotos"}
          </span>
        </div>

        <div className="photo-timeline-grid">
          {photoLogs.map((log) => (
            <button
              key={log.id}
              type="button"
              onClick={() => setLightboxLog(log)}
              className="photo-card"
            >
              <div className="photo-card-frame">
                <img
                  src={log.photoUrl!}
                  alt={`Registro de ${formatDatePtBr(log.performedDate)}`}
                  className="photo-card-img"
                  loading="lazy"
                />
                <span
                  className={`badge photo-card-badge mono ${
                    isOfflineLogId(log.id)
                      ? "badge--warning"
                      : log.photoSharedToFeed
                        ? "badge--emerald"
                        : "badge--muted"
                  }`}
                >
                  {isOfflineLogId(log.id) ? (
                    "Pendente"
                  ) : log.photoSharedToFeed ? (
                    <>
                      <Globe size={10} strokeWidth={1.75} />
                      Feed
                    </>
                  ) : (
                    <>
                      <Lock size={10} strokeWidth={1.75} />
                      Privada
                    </>
                  )}
                </span>
              </div>
              <div className="photo-card-meta">
                <strong className="mono">
                  {formatDatePtBr(log.performedDate)}
                </strong>
                <span className="muted-text photo-card-day">{log.dayName}</span>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Lightbox ampliado */}
      {lightboxLog && lightboxLog.photoUrl && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Foto de evolução"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxLog(null);
          }}
        >
          <div className="modal-sheet photo-lightbox stack-sm">
            <div className="row-between">
              <div className="tabular-row-main">
                <strong className="tabular-row-title">
                  {lightboxLog.dayName}
                </strong>
                <span className="muted-text mono tabular-row-sub">
                  {formatDatePtBr(lightboxLog.performedDate)} ·{" "}
                  {lightboxLog.planTitle}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLightboxLog(null)}
                className="icon-btn icon-btn--compact"
                aria-label="Fechar foto"
              >
                <X size={16} strokeWidth={1.75} />
              </button>
            </div>

            <img
              src={lightboxLog.photoUrl}
              alt={`Foto ampliada de ${formatDatePtBr(lightboxLog.performedDate)}`}
              className="photo-lightbox-img"
            />

            <div className="row-wrap muted-text mono feed-metrics">
              <span>{lightboxLog.durationMinutes} min</span>
              {lightboxLog.totalSets > 0 && (
                <span>
                  {lightboxLog.completedSets}/{lightboxLog.totalSets} séries
                </span>
              )}
              {lightboxLog.totalVolumeKg > 0 && (
                <span>
                  {lightboxLog.totalVolumeKg.toLocaleString("pt-BR")} kg
                </span>
              )}
            </div>

            {lightboxLog.notes && (
              <p className="muted-text feed-note">{lightboxLog.notes}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
