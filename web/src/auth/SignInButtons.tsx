// Google's own button (drawn by Google Identity Services) and Apple's black "Sign in with Apple"
// button (Apple's logo and title, per the HIG), each shown only when its id is configured.
// The account store does the rest; a closed popup is not an error. Every sign-in then syncs the
// coach's setup with the account (profileSync): sent up from a browser that has one, brought down
// to one that doesn't.
import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { useLanguage } from '../ui/observable'
import { accounts, useAccount } from './account'
import { profileSync, type AfterSignIn } from './profileSync'
import { appleEnabled, googleEnabled } from './config'
import { prepareApple, renderGoogleButton, signInWithApple } from './providers'
import s from './SignIn.module.css'

export function SignInButtons({ testId, align = 'center', onSignedIn }: { testId?: string; align?: 'center' | 'start'; onSignedIn?: (result: AfterSignIn) => void }) {
  const lang = useLanguage()
  const store = useAccount()
  const googleRef = useRef<HTMLDivElement>(null)
  const signedIn = useRef(onSignedIn)
  useEffect(() => {
    signedIn.current = onSignedIn
  }, [onSignedIn])
  const sync = async (ok: boolean) => {
    if (!ok) return
    const result = await profileSync.afterSignIn()
    signedIn.current?.(result)
  }
  const [googleMissing, setGoogleMissing] = useState(false)

  useEffect(() => {
    const el = googleRef.current
    if (!googleEnabled() || !el) return
    let alive = true
    renderGoogleButton(el, {
      width: el.clientWidth,
      locale: lang,
      onCredential: (idToken) => void accounts.signIn('google', idToken).then(sync),
    }).catch((e: unknown) => {
      console.warn('[auth] Google sign-in unavailable', e)
      if (alive) setGoogleMissing(true)
    })
    return () => {
      alive = false
    }
  }, [lang])

  useEffect(() => {
    if (appleEnabled()) void prepareApple().catch((e: unknown) => console.warn('[auth] Sign in with Apple unavailable', e))
  }, [])

  const apple = async () => {
    try {
      const result = await signInWithApple()
      if (result.kind === 'token') await sync(await accounts.signIn('apple', result.idToken, { name: result.name, email: result.email }))
    } catch (e) {
      console.warn('[auth] Sign in with Apple failed', e)
      accounts.fail()
    }
  }

  return (
    <div className={`${s.buttons} ${align === 'start' ? s.start : ''}`} data-testid={testId ?? 'sign-in'} aria-busy={store.busy || undefined}>
      {googleEnabled() && !googleMissing && <div ref={googleRef} className={s.google} data-testid="sign-in-google" />}
      {appleEnabled() && (
        <button type="button" className={s.apple} onClick={() => void apple()} disabled={store.busy} data-testid="sign-in-apple">
          <svg className={s.appleLogo} viewBox="0 0 17 20" aria-hidden="true">
            <path
              fill="currentColor"
              d="M14.06 10.62c-.02-2.13 1.74-3.16 1.82-3.21-1-1.45-2.54-1.65-3.08-1.67-1.3-.13-2.55.77-3.21.77-.67 0-1.69-.75-2.78-.73-1.42.02-2.74.83-3.48 2.11-1.49 2.58-.38 6.39 1.06 8.48.71 1.02 1.55 2.17 2.65 2.13 1.07-.04 1.47-.69 2.76-.69 1.28 0 1.65.69 2.77.67 1.15-.02 1.87-1.04 2.57-2.07.82-1.19 1.15-2.34 1.17-2.4-.03-.01-2.24-.86-2.25-3.39zM11.95 4.36c.58-.71.98-1.7.87-2.69-.84.03-1.87.56-2.47 1.27-.54.62-1.02 1.63-.89 2.6.94.07 1.9-.48 2.49-1.18z"
            />
          </svg>
          <span>{t('Sign in with Apple')}</span>
        </button>
      )}
      {(store.busy || store.failed) && (
        <p className={`${s.status} ${store.failed && !store.busy ? s.error : ''}`} role="status" data-testid="sign-in-status">
          {store.busy ? t('One moment…') : t("Couldn't sign in. Try again.")}
        </p>
      )}
    </div>
  )
}

/** The paywall's sign-in step: one line, then the buttons. */
export function SignInStep({ align = 'center' }: { align?: 'center' | 'start' }) {
  useLanguage()
  return (
    <div className={s.step} data-testid="paywall-sign-in">
      <p className={`${s.reason} ${align === 'start' ? s.start : ''}`}>{t('Sign in so Pro works on every device.')}</p>
      <SignInButtons align={align} />
    </div>
  )
}
