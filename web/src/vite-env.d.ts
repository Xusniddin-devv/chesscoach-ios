/// <reference types="vite/client" />

// Build-time settings (.env.local or the build's environment). Unset = the feature is off.
interface ImportMetaEnv {
  /** RevenueCat's public Paddle key (`pdl_…`); unset runs the free tier. */
  readonly VITE_RC_WEB_KEY?: string
  /** `0` keeps payments on without the hard paywall. */
  readonly VITE_HARD_PAYWALL?: string
  readonly VITE_SUPPORT_EMAIL?: string
  /** Google OAuth web client id (`….apps.googleusercontent.com`); unset hides Google sign-in. */
  readonly VITE_GOOGLE_CLIENT_ID?: string
  /** Apple Services ID for Sign in with Apple on the web; unset hides Apple sign-in. */
  readonly VITE_APPLE_SERVICES_ID?: string
}
