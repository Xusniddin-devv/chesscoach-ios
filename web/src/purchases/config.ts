// Web purchases (spec → Payments): RevenueCat's Paddle app `appac54c07f96` in project
// projf2e82603, the `pro` entitlement, offering `web_lifetime` with its `$rc_lifetime` package.
// The key is RevenueCat's public client key (`pdl_…`); without one the app runs the free tier.

export const RC_WEB_KEY: string = (import.meta.env.VITE_RC_WEB_KEY as string | undefined)?.trim() ?? ''
export const OFFERING_ID = 'web_lifetime'
export const PACKAGE_ID = '$rc_lifetime'
export const ENTITLEMENT_ID = 'pro'

/** Whether web purchases can run at all (a key is set). */
export const paymentsConfigured = (): boolean => RC_WEB_KEY !== ''
/**
 * iOS `HARD_PAYWALL`: onboarding ends on a blocking paywall and an onboarded launch without Pro
 * shows it. `VITE_HARD_PAYWALL=0` keeps payments on but runs the free tier with upsells (use it
 * while the store can't sell yet, e.g. before Paddle approves the domain).
 */
export const hardPaywallEnabled = (): boolean => import.meta.env.VITE_HARD_PAYWALL !== '0'

/** The iOS app (App Store id 6838742515), the place for iPhone owners. */
export const APP_STORE_URL = 'https://apps.apple.com/app/id6838742515'
export const SOURCE_URL = 'https://github.com/Xusniddin-devv/chesscoach-ios'
export const ISSUES_URL = `${SOURCE_URL}/issues`

/** Support's address; unset keeps the iOS app's contact (GitHub issues). */
export const SUPPORT_EMAIL: string = (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined)?.trim() ?? ''

/** The static legal pages (web/public/<name>/index.html), served as files, not by the router. */
export const LEGAL = {
  pricing: '/pricing/',
  terms: '/terms/',
  privacy: '/privacy/',
  refunds: '/refunds/',
} as const
