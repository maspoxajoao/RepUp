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

// Mantém a tela ligada durante o treino ativo quando o navegador suportar Wake Lock
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof window === "undefined") return;

    type WakeLockLike = { release: () => Promise<void> };
    type NavigatorWithWakeLock = Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<WakeLockLike> };
    };

    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock) return;

    let sentinel: WakeLockLike | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (cancelled || document.visibilityState !== "visible") return;
      try {
        const next = await nav.wakeLock!.request("screen");
        if (cancelled) {
          await next.release().catch(() => {});
          return;
        }
        sentinel = next;
      } catch {
        // Falha silenciosa em navegadores sem suporte ou bateria baixa
      }
    };

    void acquire();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        void acquire();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      if (sentinel) {
        void sentinel.release().catch(() => {});
        sentinel = null;
      }
    };
  }, [active]);
}
