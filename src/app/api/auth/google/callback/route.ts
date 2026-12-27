import { NextResponse } from "next/server";
import { getRepository } from "@/infrastructure/repositories";
import {
  clearPkceCookie,
  exchangeGoogleOAuthCode,
  isGoogleOAuthAvailable,
  resolveSafeOrigin,
} from "@/infrastructure/security/GoogleOAuth";
import { attachSessionCookie } from "@/infrastructure/security/SessionManager";

export async function GET(req: Request) {
  const origin = resolveSafeOrigin(req);
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const oauthError = searchParams.get("error");

  const failRedirect = (reason: string) => {
    const res = NextResponse.redirect(`${origin}/?authError=${reason}`);
    clearPkceCookie(res);
    return res;
  };

  if (!isGoogleOAuthAvailable()) {
    return failRedirect("google_not_configured");
  }
  if (oauthError) {
    return failRedirect("google_cancelled");
  }
  if (!code) {
    return failRedirect("google_failed");
  }

  try {
    const googleUser = await exchangeGoogleOAuthCode(code);
    const repo = getRepository();
    const profile = await repo.findOrCreateOAuthProfile({
      id: googleUser.id,
      email: googleUser.email,
      displayName: googleUser.displayName,
    });

    const res = NextResponse.redirect(`${origin}/`);
    clearPkceCookie(res);
    attachSessionCookie(res, profile.id);
    return res;
  } catch (err) {
    console.error("[RepUp Google OAuth Callback]", err);
    const reason =
      err instanceof Error &&
      (err.message === "PKCE_MISSING" || err.message === "PKCE_INVALID")
        ? "google_expired"
        : "google_failed";
    return failRedirect(reason);
  }
}
