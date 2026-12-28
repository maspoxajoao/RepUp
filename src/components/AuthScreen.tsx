"use client";

import React, { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  ClearableTextInput,
  ClearOnFocusInput,
} from "@/components/SmartInputs";
import { GOAL_META } from "@/domain/constants";
import type {
  FitnessGoal,
  SystemCapabilities,
  UserProfile,
} from "@/domain/types";
import { parseBrNumber } from "@/services/ImcService";

interface AuthScreenProps {
  capabilities: SystemCapabilities;
  onAuthenticated: (user: UserProfile, capabilities?: SystemCapabilities) => void;
}

// Perfis de acesso rápido apenas para ambiente local de testes (rótulos neutros na UI)
const LOCAL_QUICK_PROFILES = [
  { label: "Perfil 01", identifier: "joao@repup.app", goalLabel: "Hipertrofia" },
  { label: "Perfil 02", identifier: "ana@repup.app", goalLabel: "Definição" },
  { label: "Perfil 03", identifier: "lucas@repup.app", goalLabel: "Força" },
];

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  google_not_configured:
    "O login com Google não está configurado neste ambiente.",
  google_cancelled: "Login com Google cancelado.",
  google_expired: "Sessão de autenticação expirada. Tente novamente.",
  google_failed: "Não foi possível autenticar com o Google agora.",
};

export const AuthScreen: React.FC<AuthScreenProps> = ({
  capabilities,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Lê erros retornados do callback OAuth do Google e limpa a URL
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get("authError");
    if (code && AUTH_ERROR_MESSAGES[code]) {
      if (code === "google_not_configured") {
        setNotice(AUTH_ERROR_MESSAGES[code]);
      } else {
        setError(AUTH_ERROR_MESSAGES[code]);
      }
      params.delete("authError");
      const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
      window.history.replaceState({}, "", cleanUrl);
    }
  }, []);

  const handleGoogleLogin = () => {
    setError("");
    setNotice("");
    if (capabilities.storageMode !== "supabase") {
      setNotice(AUTH_ERROR_MESSAGES.google_not_configured);
      return;
    }
    setGoogleLoading(true);
    window.location.href = "/api/auth/google";
  };

  // Campos de Login
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");

  // Campos de Cadastro (iniciam vazios, sem defaults hardcoded)
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [weightKg, setWeightKg] = useState("");
  const [goal, setGoal] = useState<FitnessGoal>("hypertrophy");

  const getBrowserTimeZone = (): string => {
    try {
      return (
        Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo"
      );
    } catch {
      return "America/Sao_Paulo";
    }
  };

  const submitLogin = async (idValue: string, passValue: string) => {
    setError("");
    if (idValue.trim().length < 2) {
      setError("Informe seu e-mail ou @usuário para entrar.");
      return;
    }
    if (passValue.length === 0) {
      setError("Informe sua senha.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: idValue.trim(), password: passValue }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.erro || data.error || "Não foi possível realizar o login.");
        return;
      }
      onAuthenticated(data.user, data.capabilities);
    } catch {
      setError("Erro de conexão ao tentar entrar. Tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "login") {
      await submitLogin(identifier, password);
      return;
    }

    // Validação explícita no cadastro
    setError("");
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (displayName.trim().length < 2) {
      setError("Informe um nome com pelo menos 2 letras.");
      return;
    }
    if (!emailRegex.test(email.trim())) {
      setError("Informe um e-mail válido (ex.: nome@dominio.com).");
      return;
    }
    if (regPassword.length < 6) {
      setError("A senha precisa ter pelo menos 6 caracteres.");
      return;
    }

    const parsedHeight = heightCm.trim() ? parseBrNumber(heightCm) : null;
    const parsedWeight = weightKg.trim() ? parseBrNumber(weightKg) : null;
    if (
      parsedHeight !== null &&
      (!Number.isFinite(parsedHeight) || parsedHeight < 100 || parsedHeight > 250)
    ) {
      setError("Informe uma altura entre 100 e 250 cm.");
      return;
    }
    if (
      parsedWeight !== null &&
      (!Number.isFinite(parsedWeight) || parsedWeight < 30 || parsedWeight > 300)
    ) {
      setError("Informe um peso entre 30 e 300 kg.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim(),
          username: username.trim(),
          email: email.trim(),
          password: regPassword,
          heightCm: parsedHeight !== null ? Math.round(parsedHeight) : null,
          weightKg: parsedWeight,
          goal,
          timezone: getBrowserTimeZone(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.erro || data.error || "Não foi possível criar sua conta.");
        return;
      }
      onAuthenticated(data.user, data.capabilities);
    } catch {
      setError("Erro de conexão ao criar conta. Tente novamente.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page safe-pt safe-pb">
      <div className="auth-wrapper">
        <header className="auth-hero">
          <div className="auth-brand-line">
            <span className="auth-brand-square" aria-hidden="true" />
            <h1>RepUp</h1>
          </div>
          <p>Planilhas, cargas e frequência de treino.</p>
        </header>

        <section className="login-card">
          <div className="auth-tabs" role="tablist" aria-label="Modo de acesso">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={mode === "login" ? "active" : ""}
              onClick={() => {
                setMode("login");
                setError("");
              }}
            >
              Entrar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              className={mode === "register" ? "active" : ""}
              onClick={() => {
                setMode("register");
                setError("");
              }}
            >
              Criar conta
            </button>
          </div>

          {error && (
            <div className="error-box auth-feedback" role="alert">
              {error}
            </div>
          )}

          {notice && (
            <div className="notice-box auth-feedback" role="status">
              {notice}
            </div>
          )}

          {/* OAuth2 Google */}
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading || googleLoading}
            className="google-btn"
          >
            {googleLoading ? (
              <Loader2 size={16} className="spin" />
            ) : (
              <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
            )}
            {googleLoading ? "Conectando..." : "Continuar com o Google"}
          </button>

          <div className="auth-divider">
            <span>ou acesse com e-mail</span>
          </div>

          <form onSubmit={handleSubmit} className="stack-md" noValidate>
            {mode === "login" ? (
              <>
                <div className="field-group">
                  <label htmlFor="login-identifier">E-mail ou @usuário</label>
                  <ClearableTextInput
                    id="login-identifier"
                    type="text"
                    required
                    autoCapitalize="none"
                    autoCorrect="off"
                    autoComplete="username"
                    value={identifier}
                    onValueChange={setIdentifier}
                    placeholder="Ex.: nome@dominio.com"
                    className="input-control"
                  />
                </div>
                <div className="field-group">
                  <label htmlFor="login-password">Senha</label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Digite sua senha"
                    className="input-control"
                  />
                </div>
              </>
            ) : (
              <>
                <div className="grid-2">
                  <div className="field-group">
                    <label htmlFor="reg-name">Nome</label>
                    <ClearableTextInput
                      id="reg-name"
                      type="text"
                      required
                      autoComplete="name"
                      value={displayName}
                      onValueChange={setDisplayName}
                      placeholder="Ex.: Nome completo"
                      className="input-control"
                    />
                  </div>
                  <div className="field-group">
                    <label htmlFor="reg-username">@usuário</label>
                    <ClearableTextInput
                      id="reg-username"
                      type="text"
                      required
                      autoCapitalize="none"
                      autoCorrect="off"
                      autoComplete="username"
                      value={username}
                      onValueChange={setUsername}
                      placeholder="Ex.: usuario"
                      className="input-control"
                    />
                  </div>
                </div>

                <div className="field-group">
                  <label htmlFor="reg-email">E-mail</label>
                  <ClearableTextInput
                    id="reg-email"
                    type="email"
                    required
                    autoCapitalize="none"
                    autoComplete="email"
                    value={email}
                    onValueChange={setEmail}
                    placeholder="Ex.: nome@dominio.com"
                    className="input-control"
                  />
                </div>

                <div className="field-group">
                  <label htmlFor="reg-pass">Senha (mín. 6 caracteres)</label>
                  <input
                    id="reg-pass"
                    type="password"
                    required
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Digite sua senha"
                    className="input-control"
                  />
                </div>

                <div className="grid-2">
                  <div className="field-group">
                    <label htmlFor="reg-height">Altura (cm)</label>
                    <ClearOnFocusInput
                      id="reg-height"
                      type="text"
                      inputMode="numeric"
                      numericMode="integer"
                      value={heightCm}
                      onValueChange={(next) => setHeightCm(next)}
                      placeholder="178"
                      className="input-control num"
                    />
                  </div>
                  <div className="field-group">
                    <label htmlFor="reg-weight">Peso (kg)</label>
                    <ClearOnFocusInput
                      id="reg-weight"
                      type="text"
                      inputMode="decimal"
                      numericMode="decimal"
                      value={weightKg}
                      onValueChange={(next) => setWeightKg(next)}
                      placeholder="75"
                      className="input-control num"
                    />
                  </div>
                </div>

                <div className="field-group">
                  <label htmlFor="reg-goal">Objetivo principal</label>
                  <select
                    id="reg-goal"
                    value={goal}
                    onChange={(e) => setGoal(e.target.value as FitnessGoal)}
                    className="input-control"
                  >
                    {(Object.keys(GOAL_META) as FitnessGoal[]).map((g) => (
                      <option key={g} value={g}>
                        {GOAL_META[g].label}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn btn--primary btn--full"
            >
              {loading && <Loader2 size={15} className="spin" />}
              {mode === "login" ? "Entrar" : "Criar conta"}
            </button>
          </form>

          {/* Atalho discreto apenas em ambiente local de desenvolvimento */}
          {capabilities.storageMode === "local" && mode === "login" && (
            <div className="demo-strip">
              <div className="demo-title">Acesso rápido (ambiente local)</div>
              <div className="demo-grid">
                {LOCAL_QUICK_PROFILES.map((acc) => (
                  <button
                    key={acc.identifier}
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setIdentifier(acc.identifier);
                      setPassword("123456");
                      submitLogin(acc.identifier, "123456");
                    }}
                    className="demo-btn"
                  >
                    <strong className="mono">{acc.label}</strong>
                    <span>{acc.goalLabel}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
