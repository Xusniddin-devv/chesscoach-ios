// The purchase store's view of RevenueCat, so the store can run against a fake in tests.

export interface StorePrice {
  /** "$6.79", formatted by RevenueCat in the product's currency. */
  formatted: string
  amountMicros: number
  /** ISO 4217 code ("USD"). */
  currency: string
}

/** What Coach Pro this browser has (iOS `Membership`, lifetime and gift only on the web). */
export interface Membership {
  /** `lifetime`: the Paddle purchase. `gift`: granted by support (RevenueCat promotional). */
  kind: 'lifetime' | 'gift'
  /** Gift end (ms); undefined = no end. */
  expires?: number
  /** First purchase (ms). */
  since?: number
}

export interface CustomerFacts {
  pro: boolean
  membership?: Membership
}

export type BuyResult =
  | { kind: 'purchased'; redeemUrl?: string }
  | { kind: 'cancelled' }
  /** `checkout`: the store refused to sell (domain not approved, config); `network`: no connection. */
  | { kind: 'failed'; reason: 'checkout' | 'network'; detail: string }

/** Thrown by a backend's purchase: cancelled by the user, or failed with a reason. */
export class PurchaseFailure extends Error {
  readonly reason: 'cancelled' | 'checkout' | 'network'
  readonly detail: string
  constructor(reason: 'cancelled' | 'checkout' | 'network', detail: string) {
    super(detail)
    this.reason = reason
    this.detail = detail
  }
}

export interface PurchasesBackend {
  customerInfo(): Promise<CustomerFacts>
  /** The `web_lifetime` offering's `$rc_lifetime` price; undefined when the offering isn't there. */
  lifetimePrice(): Promise<StorePrice | undefined>
  /** Opens checkout for the lifetime package. Throws `PurchaseFailure`. */
  purchase(locale: string): Promise<{ facts: CustomerFacts; redeemUrl?: string }>
}
