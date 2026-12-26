/** A picture as this browser reads it, upright, or null when it cannot. Close it when it is done with: it is large. */
export const openPicture = (file: Blob) => createImageBitmap(file, { imageOrientation: "from-image" })
  // Some browsers refuse every picture because they do not know the option. They turn it upright by themselves.
  .catch(() => createImageBitmap(file)).catch(() => null);

/** The whole picture, no larger than this. */
export function drawPicture(picture: ImageBitmap, width: number, height: number) {
  const scale = Math.min(1, width / picture.width, height / picture.height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const context = canvas.getContext("2d")!;
  // JPG knows no transparency and would make it black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export const toJpeg = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
