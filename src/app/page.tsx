"use client";

import React, { useEffect, useState } from "react";
import { Flame, Loader2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { AuthScreen } from "@/components/AuthScreen";
import type { SystemCapabilities, UserProfile } from "@/domain/types";
import {
  clearOfflineSession,
  loadOfflineSession,
  saveOfflineSession,
} from "@/services/OfflineStore";

const DEFAULT_CAPABILITIES: SystemCapabilities = {
  storageMode: "local",
  aiMode: "fallback",
  geminiModel: "gemini-2.5-flash",
};

export default function HomePage() {
  const [checking, setChecking] = useState(true);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [capabilities, setCapabilities] =
    useState<SystemCapabilities>(DEFAULT_CAPABILITIES);
  const [bootError, setBootError] = useState<string | null>(null);

  const loadSession = async () => {
    setChecking(true);
    setBootError(null);
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      const nextCaps: SystemCapabilities =
        data.capabilities || DEFAULT_CAPABILITIES;
      if (data.capabilities) setCapabilities(data.capabilities);
      if (data.user) {
        saveOfflineSession(data.user, nextCaps);
        setUser(data.user);
      } else {
        clearOfflineSession();
        setUser(null);
      }
    } catch {
      const cached = loadOfflineSession();
      if (cached) {
        setCapabilities(cached.capabilities);
        setUser(cached.user);
      } else {
        setBootError(
          "Sem conexão com o servidor. Faça login com internet pela primeira vez para ativar o modo offline.",
        );
      }
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    loadSession();
  }, []);

  if (checking) {
    return (
      <div className="auth-page">
        <div className="auth-wrapper" style={{ textAlign: "center" }}>
          <div className="auth-hero">
            <div className="brand-emblem">
              <Flame size={34} className="animate-flame" />
            </div>
            <p style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
              <Loader2 size={16} className="spin" />
              Carregando RepUp...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (bootError) {
    return (
      <div className="auth-page">
        <div className="auth-wrapper stack-md">
          <div className="error-box">{bootError}</div>
          <button
            type="button"
            onClick={loadSession}
            className="btn btn--primary btn--full"
          >
            Tentar novamente
          </button>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        capabilities={capabilities}
        onAuthenticated={(loggedUser, nextCaps) => {
          const resolvedCaps = nextCaps || capabilities;
          if (nextCaps) setCapabilities(nextCaps);
          saveOfflineSession(loggedUser, resolvedCaps);
          setUser(loggedUser);
        }}
      />
    );
  }

  // key={user.id} garante reset limpo de estado ao trocar de perfil
  return (
    <AppShell
      key={user.id}
      user={user}
      capabilities={capabilities}
      onUserChange={(next) => {
        if (next) {
          saveOfflineSession(next, capabilities);
        } else {
          clearOfflineSession();
        }
        setUser(next);
      }}
    />
  );
}
