"use client";

import React, { useImperativeHandle, useRef, useState } from "react";
import { X } from "lucide-react";

export type NumericInputMode = "integer" | "decimal" | "free";

export type ClearOnFocusChangeReason = "focus-clear" | "input" | "blur-restore";

export interface ClearOnFocusChangeMeta {
  reason: ClearOnFocusChangeReason;
  previousValue: string | null;
}

/**
 * Filtra entradas numéricas em tempo real:
 * - "integer": apenas dígitos, removendo zeros à esquerda redundantes ("010" -> "10", "00" -> "0").
 * - "decimal": dígitos + no máximo 1 separador ("," ou "."), removendo zeros à esquerda redundantes.
 */
export function sanitizeNumericInput(
  raw: string,
  mode: "integer" | "decimal",
): string {
  if (!raw) return "";

  if (mode === "integer") {
    const digits = raw.replace(/\D/g, "");
    if (!digits) return "";
    return digits.replace(/^0+(?=\d)/, "");
  }

  // Modo decimal: mantém dígitos e preserva apenas o primeiro separador ("," ou ".")
  let sepSeen = false;
  let cleaned = "";
  for (const ch of raw) {
    if (ch >= "0" && ch <= "9") {
      cleaned += ch;
    } else if ((ch === "," || ch === ".") && !sepSeen) {
      sepSeen = true;
      cleaned += ch;
    }
  }

  if (!cleaned) return "";

  const sepIdx = cleaned.search(/[.,]/);
  if (sepIdx === -1) {
    return cleaned.replace(/^0+(?=\d)/, "");
  }

  const intPart = cleaned.slice(0, sepIdx).replace(/^0+(?=\d)/, "");
  const sep = cleaned[sepIdx];
  const fracPart = cleaned.slice(sepIdx + 1);
  return `${intPart}${sep}${fracPart}`;
}

export interface PropagatableSet {
  weightKg: string;
  completed: boolean;
  manualWeightEdited?: boolean;
}

/**
 * Replica a carga digitada em uma série para as séries seguintes
 * que ainda não foram concluídas nem editadas manualmente.
 */
export function propagateSetWeight<T extends PropagatableSet>(
  sets: T[],
  editedIndex: number,
  nextWeight: string,
  isUserInput: boolean,
): T[] {
  if (editedIndex < 0 || editedIndex >= sets.length) return sets;

  const updated = sets.map((s) => ({ ...s }));
  updated[editedIndex].weightKg = nextWeight;

  if (isUserInput && nextWeight.trim() !== "") {
    updated[editedIndex].manualWeightEdited = true;
    for (let j = editedIndex + 1; j < updated.length; j += 1) {
      if (updated[j].completed || updated[j].manualWeightEdited) {
        break;
      }
      updated[j].weightKg = nextWeight;
    }
  }

  return updated;
}

export interface ClearOnFocusInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "value" | "onChange"
  > {
  value: string;
  onValueChange: (next: string, meta: ClearOnFocusChangeMeta) => void;
  numericMode?: NumericInputMode;
  restoreWhenEmpty?: boolean;
}

/**
 * Limpa o campo ao receber foco, exibe o valor anterior como placeholder
 * e restaura automaticamente no blur caso o usuário saia sem digitar nada.
 */
export const ClearOnFocusInput = React.forwardRef<
  HTMLInputElement,
  ClearOnFocusInputProps
>(function ClearOnFocusInput(
  {
    value,
    onValueChange,
    numericMode = "free",
    restoreWhenEmpty = true,
    placeholder,
    onFocus,
    onBlur,
    ...rest
  },
  ref,
) {
  const previousValueRef = useRef<string | null>(null);
  const [ghostPlaceholder, setGhostPlaceholder] = useState<string | undefined>(
    undefined,
  );

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    if (value.trim() !== "") {
      previousValueRef.current = value;
      setGhostPlaceholder(value);
      onValueChange("", { reason: "focus-clear", previousValue: value });
    } else {
      previousValueRef.current = null;
      setGhostPlaceholder(undefined);
    }
    onFocus?.(e);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    const next =
      numericMode === "integer" || numericMode === "decimal"
        ? sanitizeNumericInput(raw, numericMode)
        : raw;
    onValueChange(next, {
      reason: "input",
      previousValue: previousValueRef.current,
    });
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    const prev = previousValueRef.current;
    previousValueRef.current = null;
    setGhostPlaceholder(undefined);
    if (restoreWhenEmpty && value.trim() === "" && prev !== null) {
      onValueChange(prev, { reason: "blur-restore", previousValue: prev });
    }
    onBlur?.(e);
  };

  return (
    <input
      {...rest}
      ref={ref}
      value={value}
      placeholder={ghostPlaceholder || placeholder}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
    />
  );
});

export interface ClearableTextInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "value" | "onChange"
  > {
  value: string;
  onValueChange: (next: string) => void;
  wrapperClassName?: string;
}

/**
 * Input de texto que preserva o conteúdo ao focar (para edições pontuais)
 * e oferece um botão × discreto para limpar tudo com 1 toque.
 */
export const ClearableTextInput = React.forwardRef<
  HTMLInputElement,
  ClearableTextInputProps
>(function ClearableTextInput(
  { value, onValueChange, wrapperClassName, disabled, ...rest },
  forwardedRef,
) {
  const innerRef = useRef<HTMLInputElement | null>(null);
  useImperativeHandle(forwardedRef, () => innerRef.current as HTMLInputElement);

  const showClear = value.length > 0 && !disabled;

  return (
    <div
      className={`clearable-input-wrap ${wrapperClassName ?? ""}`.trim()}
    >
      <input
        {...rest}
        ref={innerRef}
        disabled={disabled}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
      />
      {showClear && (
        <button
          type="button"
          className="clearable-input-btn"
          aria-label="Limpar campo"
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onValueChange("");
            innerRef.current?.focus();
          }}
        >
          <X size={14} strokeWidth={2} />
        </button>
      )}
    </div>
  );
});
