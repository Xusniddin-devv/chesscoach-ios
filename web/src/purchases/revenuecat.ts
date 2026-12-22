// The real backend: @revenuecat/purchases-js with the Paddle app. The SDK loads on demand (its
// own chunk, precached by the service worker) so the first screen never waits for it.
import type { CustomerInfo, Package, Purchases } from '@revenuecat/purchases-js'
import { ENTITLEMENT_ID, LEGAL, OFFERING_ID, PACKAGE_ID } from './config'
import { PurchaseFailure, type CustomerFacts, type PurchasesBackend, type StorePrice } from './types'

type SDK = typeof import('@revenuecat/purchases-js')

let sdk: Promise<SDK> | undefined
export function loadSDK(): Promise<SDK> {
  sdk ??= import('@revenuecat/purchases-js')
  return sdk
}

export function factsFrom(info: CustomerInfo): CustomerFacts {
  const ent = info.entitlements.active[ENTITLEMENT_ID]
  if (!ent?.isActive) return { pro: false }
  const gift = ent.store === 'promotional' || ent.expirationDate !== null
  return {
    pro: true,
    membership: {
      kind: gift ? 'gift' : 'lifetime',
      expires: ent.expirationDate?.getTime(),
      since: ent.originalPurchaseDate?.getTime(),
    },
  }
}

export class RevenueCatBackend implements PurchasesBackend {
  private instance?: Purchases
  private pkg?: Package

  private readonly apiKey: string
  private readonly appUserId: string

  constructor(apiKey: string, appUserId: string) {
    this.apiKey = apiKey
    this.appUserId = appUserId
  }

  private async purchases(): Promise<Purchases> {
    if (this.instance) return this.instance
    const { Purchases } = await loadSDK()
    if (!Purchases.isConfigured()) {
      this.instance = Purchases.configure({ apiKey: this.apiKey, appUserId: this.appUserId, flags: { autoCollectUTMAsMetadata: true } })
      return this.instance
    }
    // The SDK keeps one shared instance: a sign-in or sign-out moves it to the new user.
    const shared = Purchases.getSharedInstance()
    if (shared.getAppUserId() !== this.appUserId) await shared.changeUser(this.appUserId)
    this.instance = shared
    return shared
  }

  async customerInfo(): Promise<CustomerFacts> {
    const p = await this.purchases()
    return factsFrom(await p.getCustomerInfo())
  }

  async lifetimePrice(): Promise<StorePrice | undefined> {
    const p = await this.purchases()
    // The web offering is not the project's current one (that is the iOS paywall's).
    const offerings = await p.getOfferings()
    const offering = offerings.all[OFFERING_ID]
    const pkg = offering?.packagesById[PACKAGE_ID] ?? offering?.lifetime ?? undefined
    this.pkg = pkg
    if (!pkg) return undefined
    const price = pkg.product.price
    return { formatted: price.formattedPrice, amountMicros: price.amountMicros, currency: price.currency }
  }

  async purchase(locale: string): Promise<{ facts: CustomerFacts; redeemUrl?: string }> {
    const { ErrorCode, PurchasesError } = await loadSDK()
    const p = await this.purchases()
    if (!this.pkg) await this.lifetimePrice()
    if (!this.pkg) throw new PurchaseFailure('checkout', 'The web_lifetime offering has no $rc_lifetime package.')
    try {
      const result = await p.purchase({
        rcPackage: this.pkg,
        selectedLocale: locale,
        termsAndConditionsUrl: new URL(LEGAL.terms, window.location.origin).href,
      })
      const redeem = result.redemptionInfo
      return { facts: factsFrom(result.customerInfo), redeemUrl: redeem?.redeemUrlRedirect ?? redeem?.redeemUrl ?? undefined }
    } catch (e) {
      if (e instanceof PurchasesError) {
        const detail = `${ErrorCode[e.errorCode] ?? e.errorCode}: ${e.message}${e.underlyingErrorMessage ? ` (${e.underlyingErrorMessage})` : ''}`
        console.warn('[purchases] purchase failed', detail)
        if (e.errorCode === ErrorCode.UserCancelledError) throw new PurchaseFailure('cancelled', detail)
        if (e.errorCode === ErrorCode.NetworkError) throw new PurchaseFailure('network', detail)
        throw new PurchaseFailure('checkout', detail)
      }
      console.warn('[purchases] purchase failed', e)
      throw new PurchaseFailure('checkout', String(e))
    }
  }
}

/** RevenueCat's anonymous id ("$RCAnonymousID:<32 hex>"), from the SDK. */
export async function generateAnonymousId(): Promise<string> {
  const { Purchases } = await loadSDK()
  return Purchases.generateRevenueCatAnonymousAppUserId()
}
