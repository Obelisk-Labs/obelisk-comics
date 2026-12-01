import { createClient, isAuthError, isAuthRetryableFetchError } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

function configureSupabase() {
  if (!url || !key) return null
  try {
    return createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    })
  } catch {
    return null
  }
}

export const supabase = configureSupabase()

export function createCloudClient(getToken: () => string, signal: AbortSignal) {
  if (!url || !key) throw new Error('Облако не настроено.')
  return {
    url,
    client: createClient(url, key, {
      accessToken: async () => getToken(),
      global: { fetch: (input, init) => fetch(input, { ...init, signal }) },
    }),
  }
}

export function authErrorMessage(error: unknown, verifying = false) {
  if (!navigator.onLine || (isAuthRetryableFetchError(error) && !error.status)) {
    return 'Нет связи с сервером. Проверьте подключение к интернету и попробуйте ещё раз.'
  }
  if (isAuthError(error)) {
    if (error.status === 429) return 'Слишком много попыток. Подождите и попробуйте ещё раз.'
    switch (error.code) {
      case 'over_email_send_rate_limit':
      case 'over_request_rate_limit':
        return 'Слишком много попыток. Подождите и попробуйте ещё раз.'
      case 'invalid_credentials':
        return 'Неверный email или пароль.'
      case 'email_exists':
      case 'user_already_exists':
        return 'Этот email уже зарегистрирован. Войдите или восстановите пароль.'
      case 'otp_expired':
        return 'Код истёк или введён неверно. Проверьте код или запросите новый.'
      case 'email_address_invalid':
        return 'Проверьте адрес электронной почты.'
      case 'weak_password':
        return 'Выберите более надёжный пароль. Используйте не менее 8 символов.'
      case 'same_password':
        return 'Новый пароль должен отличаться от прежнего.'
      case 'reauthentication_needed':
      case 'session_expired':
      case 'session_not_found':
        return 'Сессия истекла. Начните восстановление пароля заново.'
    }
    if (verifying && (error.status === 400 || error.status === 403 || error.status === 422)) {
      return 'Неверный код. Проверьте цифры и попробуйте ещё раз.'
    }
  }
  return 'Не удалось выполнить действие. Попробуйте ещё раз.'
}
