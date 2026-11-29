const sampleSize = 256

async function trim(source: CanvasImageSource, width: number, height: number, blob: Blob) {
  if (!width || !height) return blob
  const canvas = document.createElement('canvas')
  const reduction = Math.min(1, sampleSize / Math.max(width, height))
  const w = canvas.width = Math.max(1, Math.round(width * reduction))
  const h = canvas.height = Math.max(1, Math.round(height * reduction))
  const context = canvas.getContext('2d')
  if (!context) return blob
  context.drawImage(source, 0, 0, w, h)
  const pixels = context.getImageData(0, 0, w, h).data
  let left = w
  let right = -1
  let top = h
  let bottom = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      if (pixels[i + 3] <= 16 || Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) >= 248) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  if (right < left || bottom < top) return blob
  const x = Math.floor(Math.max(0, left - 1) * width / w)
  const y = Math.floor(Math.max(0, top - 1) * height / h)
  const croppedWidth = Math.ceil(Math.min(w, right + 2) * width / w) - x
  const croppedHeight = Math.ceil(Math.min(h, bottom + 2) * height / h) - y
  if (croppedWidth === width && croppedHeight === height) return blob

  // Keep the cropped canvas within mobile Safari's size limits.
  const scale = Math.min(1, 8192 / Math.max(croppedWidth, croppedHeight), Math.sqrt(12_000_000 / (croppedWidth * croppedHeight)))
  canvas.width = Math.max(1, Math.floor(croppedWidth * scale))
  canvas.height = Math.max(1, Math.floor(croppedHeight * scale))
  context.drawImage(source, x, y, croppedWidth, croppedHeight, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>(resolve => canvas.toBlob(result => resolve(result ?? blob), blob.type === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.95))
}

export async function trimPage(blob: Blob): Promise<Blob> {
  try {
    const bitmap = typeof createImageBitmap === 'function' ? await createImageBitmap(blob).catch(() => null) : null
    if (bitmap) {
      try { return await trim(bitmap, bitmap.width, bitmap.height, blob) } finally { bitmap.close() }
    }
    const url = URL.createObjectURL(blob)
    try {
      const image = new Image()
      image.src = url
      await image.decode()
      return await trim(image, image.naturalWidth, image.naturalHeight, blob)
    } finally {
      URL.revokeObjectURL(url)
    }
  } catch {
    return blob
  }
}
