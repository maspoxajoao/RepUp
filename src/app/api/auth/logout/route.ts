import {
  assertSameOrigin,
  handleApiException,
  privateJsonResponse,
} from "@/exceptions/apiExceptionHandler";
import { clearSessionCookie } from "@/infrastructure/security/SessionManager";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const res = privateJsonResponse({ ok: true });
    clearSessionCookie(res);
    return res;
  } catch (err) {
    return handleApiException(err);
  }
}
