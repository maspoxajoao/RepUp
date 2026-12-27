"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { formatDatePtBr } from "@/services/StreakService";

interface FrequencyCalendarProps {
  trainedDates: string[];
  todayStr: string;
}

const MONTH_NAMES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

const WEEK_HEADERS = ["S", "T", "Q", "Q", "S", "S", "D"];

export const FrequencyCalendar: React.FC<FrequencyCalendarProps> = ({
  trainedDates,
  todayStr,
}) => {
  const [todayYear, todayMonth] = todayStr.split("-").map(Number);
  const [viewYear, setViewYear] = useState(todayYear);
  const [viewMonth, setViewMonth] = useState(todayMonth - 1);
  const prevMonthRef = useRef(`${todayYear}-${todayMonth - 1}`);

  // Avança automaticamente o calendário na virada de mês se o usuário estava no mês atual
  useEffect(() => {
    const currentKey = `${todayYear}-${todayMonth - 1}`;
    if (prevMonthRef.current !== currentKey) {
      const [prevY, prevM] = prevMonthRef.current.split("-").map(Number);
      if (viewYear === prevY && viewMonth === prevM) {
        setViewYear(todayYear);
        setViewMonth(todayMonth - 1);
      }
      prevMonthRef.current = currentKey;
    }
  }, [todayYear, todayMonth, viewYear, viewMonth]);

  // Ignora datas futuras por segurança
  const trainedSet = useMemo(
    () => new Set(trainedDates.filter((d) => d <= todayStr)),
    [trainedDates, todayStr],
  );

  // Usa meio-dia UTC para evitar deslocamentos por horário de verão (DST)
  const { cells, trainedCountInMonth } = useMemo(() => {
    const firstDayUtc = new Date(Date.UTC(viewYear, viewMonth, 1, 12, 0, 0));
    const daysInMonth = new Date(
      Date.UTC(viewYear, viewMonth + 1, 0, 12, 0, 0),
    ).getUTCDate();
    const startOffset = (firstDayUtc.getUTCDay() + 6) % 7;

    const grid: Array<{ day: number | null; dateStr?: string }> = [];
    for (let i = 0; i < startOffset; i++) {
      grid.push({ day: null });
    }
    let count = 0;
    for (let day = 1; day <= daysInMonth; day++) {
      const m = String(viewMonth + 1).padStart(2, "0");
      const d = String(day).padStart(2, "0");
      const dateStr = `${viewYear}-${m}-${d}`;
      if (dateStr <= todayStr && trainedSet.has(dateStr)) count += 1;
      grid.push({ day, dateStr });
    }
    return { cells: grid, trainedCountInMonth: count };
  }, [viewYear, viewMonth, trainedSet, todayStr]);

  const handlePrev = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNext = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const formattedCount = String(trainedCountInMonth).padStart(2, "0");

  return (
    <section className="surface-card calendar-card">
      <div className="section-header calendar-header">
        <div>
          <h3>
            <CalendarDays size={15} strokeWidth={1.5} />
            Frequência mensal
          </h3>
          <p className="muted-text calendar-subtitle">
            <span className="num calendar-count">{formattedCount}</span>{" "}
            {trainedCountInMonth === 1 ? "sessão" : "sessões"} em{" "}
            {MONTH_NAMES[viewMonth]}
          </p>
        </div>

        <div className="calendar-nav">
          <button
            type="button"
            onClick={handlePrev}
            className="icon-btn icon-btn--compact"
            aria-label="Mês anterior"
          >
            <ChevronLeft size={15} strokeWidth={1.75} />
          </button>
          <span className="num calendar-month-label">
            {MONTH_NAMES[viewMonth].slice(0, 3)} {viewYear}
          </span>
          <button
            type="button"
            onClick={handleNext}
            className="icon-btn icon-btn--compact"
            aria-label="Próximo mês"
          >
            <ChevronRight size={15} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="calendar-grid">
        {WEEK_HEADERS.map((h, i) => (
          <div key={i} className="cal-head">
            {h}
          </div>
        ))}

        {cells.map((cell, idx) => {
          if (!cell.day || !cell.dateStr) {
            return <div key={`empty-${idx}`} />;
          }

          const isToday = cell.dateStr === todayStr;
          const isFuture = cell.dateStr > todayStr;
          const isTrained = !isFuture && trainedSet.has(cell.dateStr);

          const classes = [
            "cal-cell",
            "num",
            isTrained ? "trained" : "",
            isToday && isTrained ? "today-trained" : isToday ? "today" : "",
            isFuture ? "future" : "",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <div
              key={cell.dateStr}
              className={classes}
              title={
                isTrained
                  ? `${formatDatePtBr(cell.dateStr)} — Treino concluído`
                  : formatDatePtBr(cell.dateStr)
              }
            >
              {cell.day}
            </div>
          );
        })}
      </div>

      <div className="calendar-legend">
        <span className="calendar-legend-item">
          <span className="status-dot status-dot--success" aria-hidden="true" />
          Concluído
        </span>
        <span className="calendar-legend-item">
          <span className="status-dot status-dot--accent" aria-hidden="true" />
          Hoje
        </span>
      </div>
    </section>
  );
};
