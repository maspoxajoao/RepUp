import crypto from "crypto";
import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import { ValidationException } from "@/exceptions/RepUpException";

export const WORKOUT_PHOTOS_BUCKET = "workout-photos";
export const MAX_PHOTO_BYTES = 1024 * 1024; // 1 MB

const LOCAL_PHOTOS_ROOT = path.resolve(process.cwd(), ".data", "photos");
const PHOTO_PATH_RE = /^[a-zA-Z0-9_-]{2,80}\/[0-9a-f-]{36}\.(webp|jpg|png)$/;

function getSupabaseAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Valida assinatura real (magic bytes) para impedir upload de SVG, HTML ou scripts disfarçados
export function validateImageSignature(
  buffer: Buffer,
): { mimeType: "image/webp" | "image/jpeg" | "image/png"; ext: "webp" | "jpg" | "png" } | null {
  if (!buffer || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: "jpg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: "image/png", ext: "png" };
  }

  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return { mimeType: "image/webp", ext: "webp" };
  }

  return null;
}

export function isValidOwnedPhotoPath(userId: string, photoPath: string): boolean {
  if (!userId || !photoPath || photoPath.includes("..")) return false;
  if (!PHOTO_PATH_RE.test(photoPath)) return false;
  return photoPath.startsWith(`${userId}/`);
}

function getContentTypeFromPath(photoPath: string): string {
  if (photoPath.endsWith(".png")) return "image/png";
  if (photoPath.endsWith(".jpg")) return "image/jpeg";
  return "image/webp";
}

function resolveLocalPhotoPath(photoPath: string): string | null {
  if (!photoPath || photoPath.includes("..") || !PHOTO_PATH_RE.test(photoPath)) {
    return null;
  }
  const resolved = path.resolve(LOCAL_PHOTOS_ROOT, photoPath);
  if (!resolved.startsWith(`${LOCAL_PHOTOS_ROOT}${path.sep}`)) {
    return null;
  }
  return resolved;
}

export async function uploadWorkoutPhoto(
  userId: string,
  buffer: Buffer,
): Promise<{ photoPath: string }> {
  if (!buffer || buffer.length === 0) {
    throw new ValidationException("Selecione uma imagem válida.");
  }
  if (buffer.length > MAX_PHOTO_BYTES) {
    throw new ValidationException(
      "A foto excede o limite de 1 MB após compressão.",
    );
  }
  const detected = validateImageSignature(buffer);
  if (!detected) {
    throw new ValidationException(
      "Formato inválido. Envie uma imagem WebP, JPEG ou PNG.",
    );
  }

  const photoPath = `${userId}/${crypto.randomUUID()}.${detected.ext}`;
  const admin = getSupabaseAdminClient();

  if (admin) {
    const { error } = await admin.storage
      .from(WORKOUT_PHOTOS_BUCKET)
      .upload(photoPath, buffer, {
        contentType: detected.mimeType,
        upsert: false,
      });
    if (error) {
      throw new Error(`Erro ao enviar foto: ${error.message}`);
    }
    return { photoPath };
  }

  const dest = resolveLocalPhotoPath(photoPath);
  if (!dest) {
    throw new ValidationException("Caminho de foto inválido.");
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 });
  fs.writeFileSync(dest, buffer, { mode: 0o600 });
  return { photoPath };
}

export async function downloadWorkoutPhoto(
  photoPath: string,
): Promise<{ buffer: Buffer; contentType: string } | null> {
  if (!PHOTO_PATH_RE.test(photoPath) || photoPath.includes("..")) {
    return null;
  }
  const contentType = getContentTypeFromPath(photoPath);
  const admin = getSupabaseAdminClient();

  if (admin) {
    const { data, error } = await admin.storage
      .from(WORKOUT_PHOTOS_BUCKET)
      .download(photoPath);
    if (error || !data) return null;
    const arrayBuffer = await data.arrayBuffer();
    return { buffer: Buffer.from(arrayBuffer), contentType };
  }

  const dest = resolveLocalPhotoPath(photoPath);
  if (!dest || !fs.existsSync(dest)) return null;
  return { buffer: fs.readFileSync(dest), contentType };
}

export async function deleteWorkoutPhoto(photoPath: string): Promise<void> {
  if (!PHOTO_PATH_RE.test(photoPath) || photoPath.includes("..")) {
    return;
  }
  const admin = getSupabaseAdminClient();

  if (admin) {
    await admin.storage
      .from(WORKOUT_PHOTOS_BUCKET)
      .remove([photoPath])
      .catch(() => {});
    return;
  }

  const dest = resolveLocalPhotoPath(photoPath);
  if (dest && fs.existsSync(dest)) {
    fs.unlinkSync(dest);
  }
}
