"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import {
  CATALOG_MUSCLE_GROUPS,
  findCatalogExercise,
  searchExerciseCatalog,
  type CatalogExercise,
} from "@/domain/exerciseCatalog";

interface ExercisePickerInputProps {
  value: string;
  catalogId?: string;
  onChange: (next: {
    name: string;
    muscleGroup?: string;
    catalogId?: string;
  }) => void;
  placeholder?: string;
}

const FILTER_GROUPS = ["Todos", ...CATALOG_MUSCLE_GROUPS] as const;

export const ExercisePickerInput: React.FC<ExercisePickerInputProps> = ({
  value,
  catalogId,
  onChange,
  placeholder = "Buscar ou digitar exercício (ex.: Terra, Supino...)",
}) => {
  const [open, setOpen] = useState(false);
  const [isTypingFilter, setIsTypingFilter] = useState(false);
  const [muscleFilter, setMuscleFilter] = useState<string>("Todos");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const matchedStandard = useMemo(
    () => findCatalogExercise(value, catalogId),
    [value, catalogId],
  );

  const suggestions = useMemo(() => {
    const query = !isTypingFilter && matchedStandard ? "" : value;
    return searchExerciseCatalog(query, 12, muscleFilter);
  }, [value, muscleFilter, isTypingFilter, matchedStandard]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  const handleSelectCatalog = (item: CatalogExercise) => {
    onChange({
      name: item.name,
      muscleGroup: item.muscleGroup,
      catalogId: item.id,
    });
    setIsTypingFilter(false);
    setOpen(false);
  };

  const trimmed = value.trim();
  const hasExactMatch = Boolean(matchedStandard);

  return (
    <div ref={containerRef} className="picker-wrap">
      <div
        className={`picker-input-row ${matchedStandard ? "picker-input-row--standard" : ""} ${value.length > 0 ? "picker-input-row--clearable" : ""}`.trim()}
      >
        <input
          ref={inputRef}
          type="text"
          value={value}
          onFocus={() => {
            setIsTypingFilter(false);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            const autoMatch = findCatalogExercise(nextVal);
            onChange({
              name: nextVal,
              catalogId: autoMatch?.id,
              muscleGroup: autoMatch?.muscleGroup,
            });
            setIsTypingFilter(true);
            setOpen(true);
          }}
          placeholder={placeholder}
          className="input-control"
          autoComplete="off"
        />
        {(matchedStandard || value.length > 0) && (
          <div className="picker-input-actions">
            {matchedStandard && (
              <span className="picker-standard-tag mono">Padrão</span>
            )}
            {value.length > 0 && (
              <button
                type="button"
                className="picker-clear-btn"
                aria-label="Limpar exercício"
                tabIndex={-1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange({
                    name: "",
                    catalogId: undefined,
                    muscleGroup: undefined,
                  });
                  setIsTypingFilter(false);
                  setOpen(true);
                  inputRef.current?.focus();
                }}
              >
                <X size={14} strokeWidth={2} />
              </button>
            )}
          </div>
        )}
      </div>

      {open && (
        <div
          className="picker-dropdown"
          role="listbox"
          aria-label="Catálogo de exercícios"
        >
          <div className="picker-muscle-chips">
            {FILTER_GROUPS.map((group) => (
              <button
                key={group}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setMuscleFilter(group)}
                className={`picker-chip ${muscleFilter === group ? "active" : ""}`}
              >
                {group}
              </button>
            ))}
          </div>

          <div className="picker-list">
            {suggestions.map((item) => {
              const selected = matchedStandard?.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleSelectCatalog(item)}
                  className="picker-option"
                >
                  <div>
                    <strong>{item.name}</strong>
                    <span className="mono">{item.muscleGroup}</span>
                  </div>
                  {selected && <Check size={14} strokeWidth={2.25} />}
                </button>
              );
            })}

            {trimmed.length >= 2 && !hasExactMatch && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange({ name: trimmed, catalogId: undefined });
                  setOpen(false);
                }}
                className="picker-option picker-option--custom"
              >
                <div>
                  <strong>Usar &ldquo;{trimmed}&rdquo;</strong>
                  <span>Exercício personalizado (rastreia por nome)</span>
                </div>
                <Plus size={14} strokeWidth={2} />
              </button>
            )}

            {suggestions.length === 0 && trimmed.length < 2 && (
              <div className="picker-option">
                <span className="muted-text">
                  Nenhum exercício encontrado neste filtro.
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
