"use client";

import { useEffect, useState } from "react";
import { getLocalDateString } from "@/services/StreakService";

// Bloqueia o scroll do fundo enquanto um modal está aberto no mobile
export function useBodyScrollLock(locked: boolean): void {
  useEffect(() => {
    if (!locked) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [locked]);
}

// Fecha modais ao pressionar Escape
export function useEscapeKey(active: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!active) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [active, onClose]);
}

// Mantém a data local sincronizada na virada da meia-noite e ao voltar para a aba do PWA
export function useLocalToday(onDayRollover?: () => void): string {
  const [todayStr, setTodayStr] = useState<string>(() => getLocalDateString());

  useEffect(() => {
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const syncDate = () => {
      const current = getLocalDateString();
      setTodayStr((prev) => {
        if (prev !== current) {
          onDayRollover?.();
        }
        return current;
      });
    };

    const scheduleMidnightCheck = () => {
      const now = new Date();
      const nextMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        0,
        0,
        2,
      );
      const delay = Math.max(1000, nextMidnight.getTime() - now.getTime());
      timerId = setTimeout(() => {
        syncDate();
        scheduleMidnightCheck();
      }, delay);
    };

    scheduleMidnightCheck();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        syncDate();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", syncDate);

    return () => {
      if (timerId) clearTimeout(timerId);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", syncDate);
    };
  }, [onDayRollover]);

  return todayStr;
}
