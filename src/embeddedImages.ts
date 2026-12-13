import { t } from './language';
const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
export const imageFileTypes = imageTypes.join(',');

export function imageDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(t("Nie udało się wczytać obrazu.")));
    reader.readAsDataURL(blob);
  });
}

export async function embedImage(file: File, maxBytes = 512 * 1024, sizes = [1600, 1000]) {
  if (file.type && !imageTypes.includes(file.type)) throw new Error(t("Wybierz plik JPG, PNG lub WebP."));
  const image = await createImageBitmap(file).catch(() => { throw new Error(t("Nie udało się otworzyć obrazu.")); });
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error(t("Nie udało się przetworzyć obrazu."));
    for (const longestEdge of sizes) {
      const scale = Math.min(1, longestEdge / Math.max(image.width, image.height));
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', .82));
      if (blob && blob.size <= maxBytes) {
        return await imageDataUrl(blob);
      }
    }
    throw new Error(t("Obraz jest za duży. Wybierz mniejszy plik."));
  } finally {
    image.close();
  }
}

export type ImageItem = { src: string; alt: string | null; caption: string; ratio: number };
