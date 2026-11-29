import { useEffect, useId, useRef, useState } from 'react'
import { readingDirections, readingFits, readingModes, type ComicReadingSettings, type ReadingSettings } from './readingSettings'

function Segments<T extends string>({ label, options, value, onChange }: {
  label: string
  options: Record<T, string>
  value: T
  onChange: (value: T) => void
}) {
  const name = useId()
  return <fieldset className="reading-segments">
    <legend>{label}</legend>
    <div>{(Object.keys(options) as T[]).map(option => <label key={option}>
      <input type="radio" name={name} checked={value === option} onChange={() => onChange(option)} />
      <span>{options[option]}</span>
    </label>)}</div>
  </fieldset>
}

export function ReadingSettingsSheet({ settings, overrides, wakeStatus, storageError, onChange, onOverride, onClose }: {
  settings: ReadingSettings
  overrides: ComicReadingSettings
  wakeStatus: 'unavailable' | 'failed' | 'ready'
  storageError: boolean
  onChange: (patch: Partial<ReadingSettings>) => void
  onOverride: <K extends keyof ComicReadingSettings>(key: K, value: ComicReadingSettings[K]) => Promise<void>
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)

  useEffect(() => { dialog.current?.showModal() }, [])

  async function update<K extends keyof ComicReadingSettings>(key: K, value: ComicReadingSettings[K]) {
    setSaving(true)
    setError(false)
    try { await onOverride(key, value) } catch { setError(true) } finally { setSaving(false) }
  }

  return <dialog ref={dialog} className="reading-sheet" aria-labelledby="reading-settings-title" onClose={onClose}>
    <header className="reading-sheet-heading">
      <h2 id="reading-settings-title">Настройки чтения</h2>
      <button className="pill" type="button" autoFocus onClick={() => dialog.current?.close()}>Готово</button>
    </header>
    <div className="reading-sheet-body">
      <h3>Общие настройки</h3>
      {storageError && <p role="alert">Не удалось сохранить общие настройки.</p>}
      <Segments label="Режим" options={readingModes} value={settings.mode} onChange={mode => onChange({ mode })} />
      <Segments label="Направление" options={readingDirections} value={settings.direction} onChange={direction => onChange({ direction })} />
      <Segments label="Масштаб" options={readingFits} value={settings.fit} onChange={fit => onChange({ fit })} />
      <label className="reading-switch">Обрезать белые поля
        <input type="checkbox" role="switch" checked={settings.trim} onChange={e => onChange({ trim: e.currentTarget.checked })} />
      </label>
      <label className="reading-switch">Листать тапом по краям
        <input type="checkbox" role="switch" checked={settings.edgeTaps} onChange={e => onChange({ edgeTaps: e.currentTarget.checked })} />
      </label>
      <label className="reading-switch">Не гасить экран
        <input type="checkbox" role="switch" checked={settings.wakeLock} disabled={wakeStatus === 'unavailable'}
          onChange={e => onChange({ wakeLock: e.currentTarget.checked })} />
      </label>
      {wakeStatus !== 'ready' && <p className="reading-sheet-note" role="status">{wakeStatus === 'unavailable'
        ? 'В этом браузере удержание экрана недоступно.' : 'Не удалось удержать экран включённым.'}</p>}
      <label className="reading-brightness">Яркость <span>{settings.brightness}%</span>
        <input type="range" min={0} max={100} value={settings.brightness}
          onChange={e => onChange({ brightness: e.currentTarget.valueAsNumber })} />
      </label>
      <fieldset className="reading-overrides" disabled={saving}>
        <legend>Для этого комикса</legend>
        <Segments label="Режим" options={{ inherit: 'Как в общих', ...readingModes }} value={overrides.mode ?? 'inherit'}
          onChange={mode => void update('mode', mode === 'inherit' ? undefined : mode)} />
        <Segments label="Направление" options={{ inherit: 'Как в общих', ...readingDirections }} value={overrides.direction ?? 'inherit'}
          onChange={direction => void update('direction', direction === 'inherit' ? undefined : direction)} />
      </fieldset>
      {error && <p role="alert">Не удалось сохранить настройки комикса.</p>}
    </div>
  </dialog>
}
