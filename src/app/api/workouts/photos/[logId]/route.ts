import { NextResponse } from "next/server";
import { handleApiException } from "@/exceptions/apiExceptionHandler";
import { NotFoundException } from "@/exceptions/RepUpException";
import { getRepository } from "@/infrastructure/repositories";
import { downloadWorkoutPhoto } from "@/infrastructure/storage/PhotoStorage";
import { requireAuthUser } from "@/services/AuthGuard";

export async function GET(
  _req: Request,
  context: { params: Promise<{ logId: string }> },
) {
  try {
    const user = await requireAuthUser();
    const { logId } = await context.params;

    const repo = getRepository();
    const access = await repo.getWorkoutLogPhotoAccess(user.id, logId);
    if (!access) {
      throw new NotFoundException("Foto não encontrada.");
    }

    const file = await downloadWorkoutPhoto(access.photoPath);
    if (!file) {
      throw new NotFoundException("Foto não encontrada.");
    }

    return new NextResponse(new Uint8Array(file.buffer), {
      status: 200,
      headers: {
        "Content-Type": file.contentType,
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return handleApiException(err);
  }
}
