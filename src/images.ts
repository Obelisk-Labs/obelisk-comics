export const byPageName = new Intl.Collator('ru', { numeric: true, sensitivity: 'base' }).compare

export const imageExtension = /\.(?:apng|avif|bmp|gif|heic|heif|ico|jfif|jpe?g|png|svg|tiff?|webp)$/i

export function imageType(bytes: Uint8Array) {
  const startsWith = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte)
  const ascii = (start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length))

  if (startsWith(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif'
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image/webp'
  if (ascii(0, 2) === 'BM') return 'image/bmp'
  if (startsWith(0, 0, 1, 0)) return 'image/x-icon'
  if (startsWith(0x49, 0x49, 42, 0) || startsWith(0x4d, 0x4d, 0, 42)) return 'image/tiff'

  if (ascii(4, 4) === 'ftyp') {
    const size = (bytes[0] * 2 ** 24) + (bytes[1] * 2 ** 16) + (bytes[2] * 256) + bytes[3]
    const brands = [ascii(8, 4)]
    for (let offset = 16; offset + 4 <= Math.min(size, bytes.length); offset += 4) {
      brands.push(ascii(offset, 4))
    }
    if (brands.some(brand => ['avif', 'avis'].includes(brand))) return 'image/avif'
    if (brands.some(brand => ['heic', 'heix', 'hevc', 'hevx'].includes(brand))) return 'image/heic'
    if (brands.some(brand => ['mif1', 'msf1'].includes(brand))) return 'image/heif'
  }

  const text = new TextDecoder().decode(bytes.subarray(0, 4096))
  if (/^\s*(?:(?:<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE svg[^>]*>)\s*)*<svg[\s>]/i.test(text)) {
    return 'image/svg+xml'
  }
}
