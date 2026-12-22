// The providers' own scripts, loaded on first use: Google Identity Services (its button, in an
// iframe, hands back an ID token) and Sign in with Apple JS (a popup, then an ID token).
import { APPLE_SERVICES_ID, GOOGLE_CLIENT_ID } from './config'

const GSI_SRC = 'https://accounts.google.com/gsi/client'
const APPLE_SRC = 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js'

interface GoogleId {
  initialize(config: { client_id: string; callback: (r: { credential?: string }) => void; auto_select?: boolean; cancel_on_tap_outside?: boolean; context?: string; ux_mode?: 'popup' | 'redirect' }): void
  renderButton(parent: HTMLElement, options: Record<string, unknown>): void
}
interface AppleAuth {
  init(config: { clientId: string; scope: string; redirectURI: string; usePopup: boolean; state?: string }): void
  signIn(): Promise<AppleSignInResponse>
}
interface AppleSignInResponse {
  authorization?: { id_token?: string; code?: string }
  user?: { email?: string; name?: { firstName?: string; lastName?: string } }
}
type Win = typeof globalThis & { google?: { accounts?: { id?: GoogleId } }; AppleID?: { auth?: AppleAuth } }
const win = () => globalThis as Win

const scripts = new Map<string, Promise<void>>()

function loadScript(src: string): Promise<void> {
  let p = scripts.get(src)
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const el = document.createElement('script')
      el.src = src
      el.async = true
      el.onload = () => resolve()
      el.onerror = () => {
        scripts.delete(src)
        el.remove()
        reject(new Error(`couldn't load ${src}`))
      }
      document.head.appendChild(el)
    })
    scripts.set(src, p)
  }
  return p
}

// MARK: Google

let googleReady: Promise<GoogleId> | undefined
let onGoogleCredential: ((idToken: string) => void) | undefined

/** One initialize per page; every rendered button reports to the latest listener. */
function google(): Promise<GoogleId> {
  googleReady ??= loadScript(GSI_SRC)
    .then(() => {
      const id = win().google?.accounts?.id
      if (!id) throw new Error('Google Identity Services missing')
      id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: (r) => r.credential && onGoogleCredential?.(r.credential),
        auto_select: false,
        cancel_on_tap_outside: true,
        context: 'signin',
        ux_mode: 'popup',
      })
      return id
    })
    .catch((e: unknown) => {
      googleReady = undefined
      throw e
    })
  return googleReady
}

/** Draws Google's own button (white "outline" theme: the dark one has no visible edge on our dark cards) into `parent`. */
export async function renderGoogleButton(parent: HTMLElement, opts: { width: number; locale: string; onCredential: (idToken: string) => void }): Promise<void> {
  const id = await google()
  onGoogleCredential = opts.onCredential
  parent.replaceChildren()
  id.renderButton(parent, {
    type: 'standard',
    theme: 'outline',
    size: 'large',
    text: 'signin_with',
    shape: 'pill',
    logo_alignment: 'left',
    width: Math.round(Math.max(200, Math.min(400, opts.width))),
    locale: opts.locale,
  })
}

// MARK: Apple

let appleReady: Promise<AppleAuth> | undefined
let appleAuth: AppleAuth | undefined

/** Loads and initialises Apple JS ahead of the tap, so the popup opens inside the click. */
export function prepareApple(): Promise<AppleAuth> {
  appleReady ??= loadScript(APPLE_SRC)
    .then(() => {
      const auth = win().AppleID?.auth
      if (!auth) throw new Error('Sign in with Apple JS missing')
      auth.init({ clientId: APPLE_SERVICES_ID, scope: 'name email', redirectURI: `${location.origin}/`, usePopup: true })
      appleAuth = auth
      return auth
    })
    .catch((e: unknown) => {
      appleReady = undefined
      throw e
    })
  return appleReady
}

export type AppleResult = { kind: 'token'; idToken: string; name?: string; email?: string } | { kind: 'cancelled' }

/** Apple's popup. Call from the click handler: with Apple JS already loaded, the popup opens synchronously. */
export async function signInWithApple(): Promise<AppleResult> {
  const auth = appleAuth ?? (await prepareApple())
  let res: AppleSignInResponse
  try {
    res = await auth.signIn()
  } catch (e) {
    const code = (e as { error?: string } | null)?.error
    if (code === 'popup_closed_by_user' || code === 'user_cancelled_authorize') return { kind: 'cancelled' }
    throw new Error(`Sign in with Apple: ${code ?? String(e)}`)
  }
  const idToken = res.authorization?.id_token
  if (!idToken) throw new Error('Sign in with Apple: no id_token')
  // Apple sends the name only on the first sign-in, and never inside the token.
  const n = res.user?.name
  const name = [n?.firstName, n?.lastName].filter(Boolean).join(' ') || undefined
  return { kind: 'token', idToken, name, email: res.user?.email }
}
