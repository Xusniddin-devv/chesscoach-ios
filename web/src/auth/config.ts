// Sign in with Google / Apple (an account, so Coach Pro works on every browser and device).
// Each provider shows only when its id is set at build time; with neither, sign-in is off and
// Pro stays with this browser's anonymous id, as before. The worker (worker/session.js) needs
// the same ids as GOOGLE_CLIENT_ID / APPLE_SERVICES_ID, plus the AUTH_SECRET secret.

export const GOOGLE_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID?.trim() ?? ''
export const APPLE_SERVICES_ID: string = import.meta.env.VITE_APPLE_SERVICES_ID?.trim() ?? ''

export const googleEnabled = (): boolean => GOOGLE_CLIENT_ID !== ''
export const appleEnabled = (): boolean => APPLE_SERVICES_ID !== ''
/** Any sign-in at all. */
export const authEnabled = (): boolean => googleEnabled() || appleEnabled()

export type Provider = 'google' | 'apple'

export const PROVIDER_NAMES: Record<Provider, string> = { google: 'Google', apple: 'Apple' }
