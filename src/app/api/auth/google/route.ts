import { NextResponse } from "next/server";
import {
  attachPkceCookie,
  isGoogleOAuthAvailable,
  resolveSafeOrigin,
  startGoogleOAuthFlow,
} from "@/infrastructure/security/GoogleOAuth";

export async function GET(req: Request) {
  const origin = resolveSafeOrigin(req);

  if (!isGoogleOAuthAvailable()) {
    return NextResponse.redirect(`${origin}/?authError=google_not_configured`);
  }

  try {
    const { redirectUrl, pkceEntries } = await startGoogleOAuthFlow(origin);
    const res = NextResponse.redirect(redirectUrl);
    attachPkceCookie(res, pkceEntries);
    return res;
  } catch (err) {
    console.error("[RepUp Google OAuth Start]", err);
    return NextResponse.redirect(`${origin}/?authError=google_failed`);
  }
}
