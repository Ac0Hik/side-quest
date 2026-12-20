// Phone photos are several MB; proof only needs to be clear on a screen.
// Shrinking before saving keeps storage and every sync small.

const MAX_SIDE = 1600;
const QUALITY = 0.82;

async function decode(file: Blob): Promise<CanvasImageSource & { width: number; height: number }> {
  // createImageBitmap applies the photo's rotation (EXIF) in current browsers.
  if (typeof createImageBitmap === 'function') return createImageBitmap(file);
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A JPEG no larger than 1600px on its longest side. Throws if the file is not a readable image. */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  const img = await decode(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No canvas');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  if ('close' in img && typeof img.close === 'function') img.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode'))), 'image/jpeg', QUALITY));
}
