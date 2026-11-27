import { getSupabaseClient } from "./client";

const BUCKET_NAME = "routero-fotos";
const MAX_IMAGE_BYTES = 200 * 1024;
const MAX_DIMENSION = 1024;

export async function compressImageFile(file: File): Promise<Blob> {
  if (typeof window === "undefined") return file;
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image"));
      el.src = imgUrl;
    });

    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);

    for (const quality of [0.82, 0.68, 0.52]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/webp", quality)
      );
      if (blob && blob.size <= MAX_IMAGE_BYTES) return blob;
    }

    const fallback = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.6)
    );
    return fallback || file;
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

export async function uploadProductPhoto(
  companyId: string,
  variantId: string,
  file: File
): Promise<string> {
  const sb = getSupabaseClient();
  if (!sb) throw new Error("Supabase is not configured.");
  const compressed = await compressImageFile(file);
  const path = `${companyId}/variants/${variantId}-${Date.now()}.webp`;
  const { error } = await sb.storage.from(BUCKET_NAME).upload(path, compressed, {
    upsert: true,
    contentType: compressed.type || "image/webp",
  });
  if (error) throw error;
  return path;
}

export async function getSignedPhotoUrl(path: string): Promise<string | null> {
  if (!path) return null;
  if (/^(https?:|data:|blob:)/i.test(path)) return path;
  const sb = getSupabaseClient();
  if (!sb) return null;
  const { data, error } = await sb.storage.from(BUCKET_NAME).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}
