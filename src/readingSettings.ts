export const readingModes = { page: 'Постранично', feed: 'Лента', spread: 'Разворот' } as const
export const readingDirections = { ltr: 'Слева направо', rtl: 'Справа налево' } as const
export const readingFits = { width: 'По ширине', height: 'По высоте', contain: 'Целиком' } as const

export interface ReadingSettings {
  mode: keyof typeof readingModes
  direction: keyof typeof readingDirections
  fit: keyof typeof readingFits
  trim: boolean
  edgeTaps: boolean
  wakeLock: boolean
  brightness: number
}

export type ComicReadingSettings = Partial<Pick<ReadingSettings, 'mode' | 'direction'>>

const defaults: ReadingSettings = {
  mode: 'page', direction: 'ltr', fit: 'contain', trim: false, edgeTaps: true, wakeLock: false, brightness: 100,
}
const key = 'obelisk-reading-settings'

export function readSettings(): ReadingSettings {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}') as Partial<ReadingSettings> | null
    if (!value) return defaults
    return {
      mode: value.mode && Object.hasOwn(readingModes, value.mode) ? value.mode : defaults.mode,
      direction: value.direction && Object.hasOwn(readingDirections, value.direction) ? value.direction : defaults.direction,
      fit: value.fit && Object.hasOwn(readingFits, value.fit) ? value.fit : defaults.fit,
      trim: typeof value.trim === 'boolean' ? value.trim : defaults.trim,
      edgeTaps: typeof value.edgeTaps === 'boolean' ? value.edgeTaps : defaults.edgeTaps,
      wakeLock: typeof value.wakeLock === 'boolean' ? value.wakeLock : defaults.wakeLock,
      brightness: typeof value.brightness === 'number' && Number.isFinite(value.brightness)
        ? Math.max(0, Math.min(100, value.brightness)) : defaults.brightness,
    }
  } catch {
    return defaults
  }
}

export function storeSettings(settings: ReadingSettings) {
  localStorage.setItem(key, JSON.stringify(settings))
}
