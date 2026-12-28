export interface CompressedPhotoResult {
  file: File;
  blob: Blob;
  previewUrl: string;
  sizeKb: number;
  mimeType: string;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Não foi possível ler a imagem selecionada."));
    img.src = src;
  });
}

// Redimensiona e comprime no cliente (~100–150 KB) para economizar Storage e dados móveis
export async function compressWorkoutPhoto(
  inputFile: File,
  maxDimension = 1080,
): Promise<CompressedPhotoResult> {
  if (!inputFile.type.startsWith("image/")) {
    throw new Error("Selecione um arquivo de imagem válido.");
  }

  const objectUrl = URL.createObjectURL(inputFile);
  try {
    const img = await loadImageElement(objectUrl);
    const ratio = Math.min(
      1,
      maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1),
    );
    const targetW = Math.max(1, Math.round(img.naturalWidth * ratio));
    const targetH = Math.max(1, Math.round(img.naturalHeight * ratio));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Navegador sem suporte a compressão de imagem.");
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Tenta WebP primeiro; se o browser não codificar WebP (iOS antigo), usa JPEG
    let blob = await canvasToBlob(canvas, "image/webp", 0.76);
    let mimeType = "image/webp";
    let ext = "webp";

    if (!blob || blob.type !== "image/webp") {
      blob = await canvasToBlob(canvas, "image/jpeg", 0.78);
      mimeType = "image/jpeg";
      ext = "jpg";
    }

    if (!blob) {
      throw new Error("Não foi possível comprimir a foto.");
    }

    const file = new File([blob], `evolucao-${Date.now()}.${ext}`, {
      type: mimeType,
    });
    const previewUrl = URL.createObjectURL(blob);
    return {
      file,
      blob,
      previewUrl,
      sizeKb: Math.max(1, Math.round(blob.size / 1024)),
      mimeType,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Falha ao converter foto para cache offline."));
    reader.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(",");
  const match = header?.match(/data:(.*?);base64/);
  const mimeType = match?.[1] || "image/webp";
  const binary = atob(base64 || "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}
