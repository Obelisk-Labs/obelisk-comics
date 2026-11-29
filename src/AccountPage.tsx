import { isAuthError, type SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { Icon } from './Icon'
import { authErrorMessage } from './lib/supabase'

type Mode = 'signin' | 'signup' | 'forgot'
type Step = { kind: Mode } | { kind: 'code'; from: Mode; email: string } | { kind: 'new-password' }

const resendDelay = 60_000
const codeLength = 6

function otpType(from: Mode) {
  return from === 'forgot' ? 'recovery' : 'signup'
}

export function AccountPage({ auth }: { auth: SupabaseClient['auth'] }) {
  const [step, setStep] = useState<Step>({ kind: 'signin' })
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [resendAt, setResendAt] = useState(0)
  const [secondsLeft, setSecondsLeft] = useState(0)
  const pending = useRef(false)
  const scrollRegion = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  const { kind } = step
  const choosingMode = kind === 'signin' || kind === 'signup'
  const needsPassword = choosingMode || kind === 'new-password'
  const minPasswordLength = kind === 'signin' ? 1 : 8
  const title = kind === 'code' ? 'Код из письма' : kind === 'new-password' ? 'Новый пароль' :
    kind === 'forgot' ? 'Восстановление пароля' : 'Регистрация / вход'

  useLayoutEffect(() => {
    if (scrollRegion.current) scrollRegion.current.scrollTop = 0
    heading.current?.focus({ preventScroll: true })
  }, [title])

  useEffect(() => {
    if (kind !== 'code' || resendAt <= Date.now()) return
    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000))
      setSecondsLeft(seconds)
      if (seconds === 0) window.clearInterval(timer)
    }, 250)
    return () => window.clearInterval(timer)
  }, [kind, resendAt])

  function changeStep(next: Step) {
    setPassword('')
    setShowPassword(false)
    setCode('')
    setError('')
    setNotice('')
    setStep(next)
  }

  function startResendTimer() {
    setResendAt(Date.now() + resendDelay)
    setSecondsLeft(resendDelay / 1000)
  }

  function goTo(destination: '#/' | '#/settings') {
    if (heading.current && window.location.hash === '#/account') window.location.replace(destination)
  }

  async function run(action: () => Promise<void>, verifying = false) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
    } catch (authError) {
      setError(authErrorMessage(authError, verifying))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  async function leave(destination: '#/' | '#/settings') {
    if (kind === 'new-password') {
      await run(async () => {
        await auth.signOut({ scope: 'local' })
        goTo(destination)
      })
    } else goTo(destination)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current) return
    const address = email.trim()
    const emailField = event.currentTarget.elements.namedItem('email') as HTMLInputElement | null
    if (emailField && (!address || emailField.validity.typeMismatch)) {
      setError('Введите корректный email.')
      emailField.focus()
      return
    }
    if (needsPassword && password.length < minPasswordLength) {
      setError(kind === 'signin' ? 'Введите пароль.' : 'Пароль должен содержать минимум 8 символов.')
      return
    }

    void run(async () => {
      if (kind === 'signin') {
        const { error } = await auth.signInWithPassword({ email: address, password })
        if (!error) { goTo('#/settings'); return }
        if (error.code !== 'email_not_confirmed') throw error
        const result = await auth.resend({ email: address, type: 'signup' })
        changeStep({ kind: 'code', from: kind, email: address })
        startResendTimer()
        if (result.error) throw result.error
      } else if (kind === 'signup') {
        const { data, error } = await auth.signUp({ email: address, password })
        if (error) throw error
        if (data.user?.identities?.length === 0) {
          setError('Этот email уже зарегистрирован. Войдите или восстановите пароль.')
          return
        }
        if (data.session) {
          await auth.signOut({ scope: 'local' })
          setError('Подтверждение email не включено. Проверьте настройки Supabase.')
          return
        }
        changeStep({ kind: 'code', from: kind, email: address })
        startResendTimer()
      } else if (kind === 'forgot') {
        const { error } = await auth.resetPasswordForEmail(address)
        if (error) throw error
        changeStep({ kind: 'code', from: kind, email: address })
        startResendTimer()
      } else if (kind === 'new-password') {
        const { error } = await auth.updateUser({ password })
        if (error) throw error
        goTo('#/settings')
      }
    })
  }

  function verify(token: string) {
    if (step.kind !== 'code' || token.length !== codeLength) return
    void run(async () => {
      const type = otpType(step.from)
      const { data, error } = await auth.verifyOtp({ email: step.email, token, type })
      if (error) throw error
      if (!data.session) throw new Error('Missing auth session')
      if (type === 'recovery') changeStep({ kind: 'new-password' })
      else goTo('#/settings')
    }, true)
  }

  function enterCode(value: string) {
    if (pending.current) return
    const digits = value.replace(/[^0-9]/g, '').slice(0, codeLength)
    setError('')
    setCode(digits)
    verify(digits)
  }

  function resend() {
    if (step.kind !== 'code' || Date.now() < resendAt) return
    void run(async () => {
      const { error } = step.from === 'forgot' ? await auth.resetPasswordForEmail(step.email) :
        await auth.resend({ email: step.email, type: 'signup' })
      if (error) {
        if (isAuthError(error) && (error.status === 429 || error.code === 'over_email_send_rate_limit')) startResendTimer()
        throw error
      }
      setCode('')
      startResendTimer()
      setNotice('Отправили новый код.')
    })
  }

  return <div className="app" ref={scrollRegion}>
    <header className="library-header account-header">
      <button className="icon-button" type="button" aria-label="Назад в настройки" disabled={busy}
        onClick={() => void leave('#/settings')}><Icon name="back" /></button>
      <h1 id="account-title" ref={heading} tabIndex={-1}>{title}</h1>
    </header>
    <main className="library account-content" aria-labelledby="account-title">
      {choosingMode && <img className="account-logo" src={`${import.meta.env.BASE_URL}icons/icon.svg`} width={52} height={52} alt="" />}
      {choosingMode && <div className="account-modes" role="group" aria-label="Действие с аккаунтом">
        <button className="pill" type="button" aria-pressed={kind === 'signin'} disabled={busy}
          onClick={() => { if (kind !== 'signin') changeStep({ kind: 'signin' }) }}>Вход</button>
        <button className="pill" type="button" aria-pressed={kind === 'signup'} disabled={busy}
          onClick={() => { if (kind !== 'signup') changeStep({ kind: 'signup' }) }}>Регистрация</button>
      </div>}
      {step.kind === 'code' ? <form className="account-form" aria-busy={busy}
        onSubmit={event => { event.preventDefault(); verify(code) }}>
        <p id="account-code-hint" className="settings-detail">Введите 6 цифр из письма для <strong>{step.email}</strong>.</p>
        <div className="otp-field">
          {Array.from({ length: codeLength }, (_, index) => <span key={index} aria-hidden="true">{code[index]}</span>)}
          <input name="code" aria-label="Шестизначный код" aria-describedby="account-code-hint"
            type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={codeLength} value={code}
            readOnly={busy} onChange={event => enterCode(event.currentTarget.value)} onPaste={event => {
              event.preventDefault()
              enterCode(event.clipboardData.getData('text'))
            }} />
        </div>
        <button className="pill add-button" type="submit" disabled={busy || code.length !== codeLength}>Подтвердить</button>
        <button className="pill" type="button" disabled={busy || secondsLeft > 0} onClick={resend}>
          {secondsLeft > 0 ? `Отправить ещё раз через ${secondsLeft} с` : 'Отправить ещё раз'}
        </button>
        <button className="account-link" type="button" disabled={busy}
          onClick={() => changeStep({ kind: step.from })}>Изменить email</button>
      </form> : <form className="account-form" noValidate aria-busy={busy} onSubmit={submit}>
        {kind !== 'new-password' && <div className="account-field">
          <label htmlFor="account-email">Email</label>
          <input id="account-email" type="email" name="email" autoComplete="email" autoCapitalize="none"
            spellCheck={false} required value={email} readOnly={busy}
            onChange={event => { setEmail(event.currentTarget.value); setError('') }} />
        </div>}
        {needsPassword && <div className="account-field">
          <label htmlFor="account-password">{kind === 'new-password' ? 'Новый пароль' : 'Пароль'}</label>
          <div className="account-password">
            <input id="account-password" type={showPassword ? 'text' : 'password'} name="password"
              autoComplete={kind === 'signin' ? 'current-password' : 'new-password'} autoCapitalize="none" spellCheck={false}
              aria-describedby={minPasswordLength > 1 ? 'account-password-hint' : undefined}
              minLength={minPasswordLength} required value={password} readOnly={busy}
              onChange={event => { setPassword(event.currentTarget.value); setError('') }} />
            <button className="icon-button" type="button" aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
              disabled={busy} onClick={() => setShowPassword(value => !value)}><Icon name={showPassword ? 'eyeOff' : 'eye'} /></button>
          </div>
          {minPasswordLength > 1 && <p id="account-password-hint" className="settings-detail">Минимум 8 символов</p>}
        </div>}
        <button className="pill add-button" type="submit" disabled={busy}>
          {kind === 'signin' ? 'Войти' : kind === 'signup' ? 'Создать аккаунт' :
            kind === 'forgot' ? 'Отправить код' : 'Сохранить пароль'}
        </button>
        {kind === 'signin' && <button className="account-link" type="button" disabled={busy}
          onClick={() => changeStep({ kind: 'forgot' })}>Забыли пароль?</button>}
        {kind === 'forgot' && <button className="account-link" type="button" disabled={busy}
          onClick={() => changeStep({ kind: 'signin' })}>Вернуться ко входу</button>}
      </form>}
      {error && <p className="account-error" role="alert">{error}</p>}
      <p className="account-status" role="status">{busy ? 'Подождите…' : notice}</p>
      <button className="pill account-skip" type="button" disabled={busy}
        onClick={() => void leave('#/')}>Продолжить без аккаунта</button>
    </main>
  </div>
}
