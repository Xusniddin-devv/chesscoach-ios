// Port of App/Features/Paywall/HardPaywall.swift's `LaunchRoute` for the web. The hard paywall is
// on whenever payments are configured (a RevenueCat key): onboarding ends on the paywall and an
// onboarded launch without `pro` shows it before the tabs. The web adds one way out iOS doesn't
// need: when the store can't sell (prices didn't load, checkout refused), the paywall offers the
// free tier for this visit (`freeFallback`), so a broken checkout is never a dead end.

export type ProStatus = 'pro' | 'free' | 'unknown'
export type LaunchRoute = 'onboarding' | 'checking' | 'paywall' | 'tabs'

export function resolveLaunchRoute(p: {
  onboarded: boolean
  configured: boolean
  status: ProStatus
  freeFallback: boolean
}): LaunchRoute {
  if (!p.onboarded) return 'onboarding'
  if (!p.configured || p.freeFallback) return 'tabs'
  switch (p.status) {
    case 'pro':
      return 'tabs'
    case 'unknown':
      return 'checking'
    case 'free':
      return 'paywall'
  }
}

/** Onboarding's last step is the paywall, unless Pro is already on, it's a re-import, or there is nothing to sell. */
export function onboardingEndsOnPaywall(p: { configured: boolean; isPro: boolean; reimport: boolean }): boolean {
  return p.configured && !p.isPro && !p.reimport
}

export type PaywallMoment = 'onboarding' | 'returning' | 'feature'

/**
 * Whether the paywall has an X. The in-app sheet (a Pro feature) always does; onboarding and the
 * launch gate only without the hard paywall (no key). The free-tier link is separate: it shows
 * once the store has failed (`canFallBack`).
 */
export function paywallClosable(moment: PaywallMoment, configured: boolean): boolean {
  return moment === 'feature' || !configured
}

/** The "continue with the free version" link: a blocking paywall whose store can't sell. */
export function canFallBack(p: { moment: PaywallMoment; configured: boolean; storeFailed: boolean }): boolean {
  return !paywallClosable(p.moment, p.configured) && p.storeFailed
}
