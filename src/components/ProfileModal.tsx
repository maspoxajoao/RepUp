"use client";

import React, { useState } from "react";
import { Check, LogOut, Save, Shield, X } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import {
  ClearableTextInput,
  ClearOnFocusInput,
} from "@/components/SmartInputs";
import { GOAL_META, ROLE_META } from "@/domain/constants";
import type {
  FitnessGoal,
  FriendSummary,
  SystemCapabilities,
  UserProfile,
  UserRole,
} from "@/domain/types";
import { useBodyScrollLock, useEscapeKey } from "@/hooks/useMobileUx";
import { calculateImc, parseBrNumber } from "@/services/ImcService";

interface ProfileModalProps {
  user: UserProfile;
  friends: FriendSummary[];
  capabilities: SystemCapabilities;
  onClose: () => void;
  onUpdated: (user: UserProfile) => Promise<void> | void;
  onRolesUpdated?: () => Promise<void> | void;
  onLogout: () => Promise<void> | void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  user,
  friends,
  onClose,
  onUpdated,
  onRolesUpdated,
  onLogout,
}) => {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [heightCm, setHeightCm] = useState(
    user.heightCm ? String(user.heightCm) : "",
  );
  const [weightKg, setWeightKg] = useState(
    user.weightKg ? String(user.weightKg) : "",
  );
  const [goal, setGoal] = useState<FitnessGoal>(user.goal);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);
  const [error, setError] = useState("");

  // Gestão de papéis de acesso (exclusivo ADMIN)
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);
  const [roleError, setRoleError] = useState("");
  const [roleSavedMsg, setRoleSavedMsg] = useState("");

  const handleRoleChange = async (targetUserId: string, nextRole: UserRole) => {
    setRoleError("");
    setRoleSavedMsg("");
    setUpdatingRoleId(targetUserId);
    try {
      const res = await fetch(`/api/admin/users/${targetUserId}/role`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRoleError(
          data.erro || data.error || "Não foi possível alterar o papel.",
        );
        return;
      }
      if (targetUserId === user.id && data.user) {
        await onUpdated(data.user);
      } else {
        await onRolesUpdated?.();
      }
      setRoleSavedMsg("Papel atualizado.");
      setTimeout(() => setRoleSavedMsg(""), 2000);
    } catch {
      setRoleError("Erro de conexão ao atualizar papel.");
    } finally {
      setUpdatingRoleId(null);
    }
  };

  useBodyScrollLock(true);
  useEscapeKey(true, onClose);

  const imcInfo = calculateImc(
    parseBrNumber(heightCm),
    parseBrNumber(weightKg),
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (displayName.trim().length < 2) {
      setError("Informe um nome com pelo menos 2 letras.");
      return;
    }

    const parsedH = heightCm.trim() ? parseBrNumber(heightCm) : null;
    const parsedW = weightKg.trim() ? parseBrNumber(weightKg) : null;
    if (
      parsedH !== null &&
      (!Number.isFinite(parsedH) || parsedH < 100 || parsedH > 250)
    ) {
      setError("Altura deve ficar entre 100 e 250 cm.");
      return;
    }
    if (
      parsedW !== null &&
      (!Number.isFinite(parsedW) || parsedW < 30 || parsedW > 300)
    ) {
      setError("Peso deve ficar entre 30 e 300 kg.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim(),
          heightCm: parsedH !== null ? Math.round(parsedH) : null,
          weightKg: parsedW,
          goal,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.erro || data.error || "Não foi possível salvar o perfil.");
        return;
      }
      if (data.user) {
        await onUpdated(data.user);
        setSavedMsg(true);
        setTimeout(() => setSavedMsg(false), 1800);
      }
    } catch {
      setError("Erro de conexão ao salvar perfil.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Perfil"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-sheet stack-md">
        <div className="row-between">
          <div className="profile-modal-identity">
            <Avatar
              name={user.displayName}
              color={user.avatarColor}
              size="md"
              ring
            />
            <div className="profile-modal-meta">
              <div className="row-wrap profile-name-row">
                <h2>{user.displayName}</h2>
                <span
                  className={`badge role-badge-inline mono ${
                    user.role === "ADMIN"
                      ? "badge--flame"
                      : user.role === "PERSONAL"
                        ? "badge--emerald"
                        : "badge--muted"
                  }`}
                >
                  {ROLE_META[user.role].shortLabel}
                </span>
              </div>
              <p className="muted-text mono">
                @{user.username} · {user.email}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="icon-btn icon-btn--compact"
            aria-label="Fechar"
          >
            <X size={16} strokeWidth={1.75} />
          </button>
        </div>

        {error && (
          <div className="error-box" role="alert">
            {error}
          </div>
        )}

        <form onSubmit={handleSave} className="stack-md">
          <div className="field-group">
            <label htmlFor="profile-name">Nome exibido</label>
            <ClearableTextInput
              id="profile-name"
              type="text"
              required
              value={displayName}
              onValueChange={setDisplayName}
              placeholder="Ex.: Nome completo"
              className="input-control"
            />
          </div>

          <div className="grid-2">
            <div className="field-group">
              <label htmlFor="profile-height">Altura (cm)</label>
              <ClearOnFocusInput
                id="profile-height"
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
              <label htmlFor="profile-weight">Peso (kg)</label>
              <ClearOnFocusInput
                id="profile-weight"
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

          {imcInfo.bmi > 0 && (
            <div className="inner-card row-between">
              <span className="section-kicker">IMC (OMS)</span>
              <span className="profile-imc-value">
                <strong className="num">{imcInfo.formatted}</strong>
                <span className="muted-text">· {imcInfo.category}</span>
              </span>
            </div>
          )}

          <div className="field-group">
            <label htmlFor="profile-goal">Objetivo principal</label>
            <select
              id="profile-goal"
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

          <button
            type="submit"
            disabled={saving}
            className="btn btn--primary btn--full"
          >
            {savedMsg ? (
              <Check size={15} strokeWidth={2.25} />
            ) : (
              <Save size={15} strokeWidth={1.75} />
            )}
            {savedMsg
              ? "Alterações salvas"
              : saving
                ? "Salvando..."
                : "Salvar alterações"}
          </button>
        </form>

        {user.role === "ADMIN" && friends.length > 0 && (
          <>
            <div className="modal-divider" />

            <section className="stack-sm">
              <div className="row-between">
                <span className="section-kicker">
                  <Shield size={13} strokeWidth={1.75} />
                  Papéis de acesso
                </span>
                <span className="muted-text mono">
                  {String(friends.length).padStart(2, "0")} perfis
                </span>
              </div>

              {roleError && (
                <div className="error-box" role="alert">
                  {roleError}
                </div>
              )}

              {roleSavedMsg && (
                <div className="success-box" role="status">
                  <span className="inline-icon-text">
                    <Check size={14} strokeWidth={2.25} />
                    {roleSavedMsg}
                  </span>
                </div>
              )}

              <div className="tabular-list">
                {friends.map((member) => (
                  <div key={member.id} className="tabular-row">
                    <div className="group-row-left">
                      <Avatar
                        name={member.displayName}
                        color={member.avatarColor}
                        size="xs"
                      />
                      <div className="tabular-row-main">
                        <strong className="tabular-row-title">
                          {member.displayName}
                          {member.id === user.id ? " (Você)" : ""}
                        </strong>
                        <span className="muted-text mono tabular-row-sub">
                          @{member.username}
                        </span>
                      </div>
                    </div>

                    <select
                      aria-label={`Papel de ${member.displayName}`}
                      value={member.role}
                      disabled={updatingRoleId === member.id}
                      onChange={(e) =>
                        handleRoleChange(member.id, e.target.value as UserRole)
                      }
                      className="input-control role-select mono"
                    >
                      <option value="ADMIN">{ROLE_META.ADMIN.shortLabel}</option>
                      <option value="PERSONAL">
                        {ROLE_META.PERSONAL.shortLabel}
                      </option>
                      <option value="MEMBER">
                        {ROLE_META.MEMBER.shortLabel}
                      </option>
                    </select>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}

        <div className="modal-divider" />

        <div className="profile-modal-footer">
          {user.timezone && (
            <div className="row-between muted-text">
              <span>Fuso de contagem diária</span>
              <span className="mono">{user.timezone}</span>
            </div>
          )}

          <button
            type="button"
            onClick={onLogout}
            className="btn btn--danger-ghost btn--full"
          >
            <LogOut size={15} strokeWidth={1.75} />
            Sair da conta
          </button>
        </div>
      </div>
    </div>
  );
};
