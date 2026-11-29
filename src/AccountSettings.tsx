import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { useEffect, useRef, useState } from 'react'
import { authErrorMessage } from './lib/supabase'

export function AccountSettings({ auth }: { auth: SupabaseClient['auth'] }) {
  const [session, setSession] = useState<Session | null>()
  const [signingOut, setSigningOut] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const signOutButton = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    const { data } = auth.onAuthStateChange((_event, session) => setSession(session))
    return () => data.subscription.unsubscribe()
  }, [auth])

  async function signOut() {
    if (signingOut) return
    setSigningOut(true)
    setError('')
    try {
      const { error } = await auth.signOut({ scope: 'local' })
      if (error && (await auth.getSession()).data.session) throw error
      dialog.current?.close()
    } catch (error) {
      setError(authErrorMessage(error))
    } finally {
      setSigningOut(false)
    }
  }

  return <section className="settings-card" aria-labelledby="account-heading">
    <h2 id="account-heading" tabIndex={-1} ref={heading}>Аккаунт</h2>
    {session === undefined ? <p className="settings-detail" role="status">Проверяем вход…</p> : session ? <>
      <p className="account-address">{session.user.email}</p>
      <button ref={signOutButton} className="pill" type="button" aria-haspopup="dialog" disabled={signingOut} onClick={() => {
        setError('')
        dialog.current?.showModal()
        cancel.current?.focus()
      }}>Выйти</button>
    </> : <button className="pill" type="button" onClick={() => { window.location.hash = '/account' }}>
      Войти или создать аккаунт
    </button>}
    <dialog ref={dialog} className="comic-menu" aria-labelledby="sign-out-title" aria-describedby="sign-out-detail"
      aria-busy={signingOut} onCancel={event => { if (signingOut) event.preventDefault() }}
      onClose={() => (signOutButton.current ?? heading.current)?.focus()}>
      <h2 id="sign-out-title">Выйти из аккаунта?</h2>
      <p id="sign-out-detail">Комиксы и прогресс останутся на этом устройстве.</p>
      {error && <p role="alert">{error}</p>}
      <div className="menu-actions">
        <button ref={cancel} className="pill" type="button" disabled={signingOut}
          onClick={() => dialog.current?.close()}>Отмена</button>
        <button className="pill" type="button" disabled={signingOut} onClick={() => void signOut()}>
          {signingOut ? 'Выходим…' : 'Выйти'}
        </button>
      </div>
    </dialog>
  </section>
}
