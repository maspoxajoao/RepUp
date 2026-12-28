import {
  assertSameOrigin,
  handleApiException,
  privateJsonResponse,
} from "@/exceptions/apiExceptionHandler";
import { ValidationException } from "@/exceptions/RepUpException";
import {
  MAX_PHOTO_BYTES,
  uploadWorkoutPhoto,
} from "@/infrastructure/storage/PhotoStorage";
import { requireAuthUser } from "@/services/AuthGuard";

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const user = await requireAuthUser();

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      throw new ValidationException("Envie a foto como multipart/form-data.");
    }

    const file = formData.get("file");
    if (!(file instanceof File)) {
      throw new ValidationException("Nenhuma imagem foi enviada.");
    }
    if (file.size === 0 || file.size > MAX_PHOTO_BYTES) {
      throw new ValidationException(
        "A foto deve ter entre 1 byte e 1 MB.",
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const { photoPath } = await uploadWorkoutPhoto(user.id, buffer);
    return privateJsonResponse({ photoPath }, 201);
  } catch (err) {
    return handleApiException(err);
  }
}
