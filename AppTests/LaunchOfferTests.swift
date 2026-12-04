import Testing
import Foundation
@testable import ChessCoach

/// The lifetime launch price: the crossed-out regular price and the discount appear only for
/// Apple's real launch prices, and never after the launch ends.
struct LaunchOfferTests {
    private let before = Date(timeIntervalSince1970: 1_796_342_400) // 2026-12-04
    private let after = Date(timeIntervalSince1970: 1_801_468_800 + 60) // 2027-02-01 08:01 UTC

    @Test func usdLaunchPriceShowsRegular() {
        #expect(LaunchOffer.regularLifetime(price: Decimal(string: "6.79")!, currencyCode: "USD", now: before) == Decimal(string: "29.99"))
        #expect(LaunchOffer.percentOff(price: Decimal(string: "6.79")!, regular: Decimal(string: "29.99")!) == 77)
    }

    /// Storefronts sharing a currency at different equalized prices (USD 7.99 → 34.99).
    @Test func sharedCurrencyPairs() {
        #expect(LaunchOffer.regularLifetime(price: Decimal(string: "7.99")!, currencyCode: "usd", now: before) == Decimal(string: "34.99"))
        #expect(LaunchOffer.regularLifetime(price: Decimal(string: "7.99")!, currencyCode: "EUR", now: before) == Decimal(string: "34.99"))
        #expect(LaunchOffer.regularLifetime(price: 11000, currencyCode: "KRW", now: before) == 49000)
        #expect(LaunchOffer.regularLifetime(price: 1100, currencyCode: "JPY", now: before) == 5000)
    }

    /// The regular price itself, an unknown price or currency, or 2027: no discount shown.
    @Test func noDiscountOutsideTheLaunch() {
        #expect(LaunchOffer.regularLifetime(price: Decimal(string: "29.99")!, currencyCode: "USD", now: before) == nil)
        #expect(LaunchOffer.regularLifetime(price: Decimal(string: "6.79")!, currencyCode: "XYZ", now: before) == nil)
        #expect(LaunchOffer.regularLifetime(price: Decimal(string: "6.79")!, currencyCode: nil, now: before) == nil)
        #expect(LaunchOffer.regularLifetime(price: Decimal(string: "6.79")!, currencyCode: "USD", now: after) == nil)
        #expect(LaunchOffer.percentOff(price: 30, regular: 30) == nil)
    }
}
