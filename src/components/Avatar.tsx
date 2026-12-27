"use client";

import React from "react";

interface AvatarProps {
  name: string;
  color: string;
  size?: "xs" | "sm" | "md" | "lg";
  ring?: boolean;
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  color,
  size = "md",
  ring = false,
}) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2
      ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
      : name.trim().slice(0, 2).toUpperCase();

  const accentStyle = {
    "--avatar-accent": color || "#8B949E",
  } as React.CSSProperties;

  return (
    <div
      className={`avatar avatar--${size} ${ring ? "avatar--ring" : ""}`}
      style={accentStyle}
      aria-label={name}
    >
      <span className="avatar-initials">{initials || "--"}</span>
      {ring && <span className="avatar-status" aria-hidden="true" />}
    </div>
  );
};
