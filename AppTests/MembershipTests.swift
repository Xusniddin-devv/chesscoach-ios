import Testing
import Foundation
@testable import ChessCoach

/// The Coach Pro page's facts: which plan, when it renews or ends, and what it offers.
struct MembershipTests {
    private static let locale = Locale(identifier: "en_US")
    private static let utc = TimeZone(identifier: "UTC")!
    /// Sun, Dec 6 2026, noon UTC.
    private static let now = Date(timeIntervalSince1970: 1_796_558_400)
    private static let inAYear = Date(timeIntervalSince1970: 1_828_094_400)  // Dec 6 2027

    private func copy(_ m: Membership, price: String? = nil) -> MembershipCopy {
        MembershipCopy(m, price: price, now: Self.now, locale: Self.locale, timeZone: Self.utc)
    }

    @Test func kindFromProduct() {
        #expect(Membership.Kind(productID: Entitlements.yearlyID, promotional: false) == .yearly)
        #expect(Membership.Kind(productID: Entitlements.monthlyID, promotional: false) == .monthly)
        #expect(Membership.Kind(productID: Entitlements.lifetimeID, promotional: false) == .lifetime)
        // RevenueCat promotional grants carry an "rc_promo_…" product id.
        #expect(Membership.Kind(productID: "rc_promo_pro_lifetime", promotional: true) == .gift)
        #expect(Membership.Kind(productID: "something.else", promotional: false) == .gift)
    }

    @Test func yearlyRenews() {
        let c = copy(Membership(kind: .yearly, expires: Self.inAYear, willRenew: true), price: "$14.99")
        #expect(c.title == "Coach Pro Yearly")
        #expect(c.price == "$14.99 a year")
        #expect(c.status == "Renews Dec 6, 2027")
        #expect(c.showsManage)
        #expect(c.offersLifetime)
    }

    @Test func monthlyCancelledEnds() {
        let c = copy(Membership(kind: .monthly, expires: Self.inAYear, willRenew: false), price: "$2.99")
        #expect(c.price == "$2.99 a month")
        #expect(c.status == "Ends Dec 6, 2027")
        #expect(c.showsManage)
        // Lifetime is still the better deal for someone who's leaving.
        #expect(c.offersLifetime)
    }

    @Test func billingProblemSaysSo() {
        let c = copy(Membership(kind: .yearly, expires: Self.inAYear, willRenew: true, billingIssue: true), price: "$14.99")
        #expect(c.status == "Payment didn't go through. Update it in Manage subscription.")
        #expect(c.statusIsWarning)
    }

    @Test func lifetimeHasNothingToManage() {
        let c = copy(Membership(kind: .lifetime), price: "$6.79")
        #expect(c.title == "Coach Pro Lifetime")
        #expect(c.price == "Paid once")
        #expect(c.status == "Yours for good")
        #expect(!c.showsManage)
        #expect(!c.offersLifetime)
    }

    @Test func giftWithoutRealEnd() {
        // The owner's own promo runs to 2100: no date worth showing.
        let c = copy(Membership(kind: .gift, expires: Date(timeIntervalSince1970: 4_102_444_800)))
        #expect(c.title == "Coach Pro")
        #expect(c.price == "A gift")
        #expect(c.status == "No end date")
        #expect(!c.showsManage)
        #expect(!c.offersLifetime)
    }

    @Test func giftWithAnEnd() {
        let c = copy(Membership(kind: .gift, expires: Self.inAYear))
        #expect(c.status == "Until Dec 6, 2027")
        // A gift that runs out: lifetime keeps it.
        #expect(c.offersLifetime)
    }

    @Test func unknownPriceDropsTheLine() {
        let c = copy(Membership(kind: .yearly, expires: Self.inAYear, willRenew: true))
        #expect(c.price == nil)
    }

    @Test func restoreNoteWhileProStaysPositive() {
        // Restore found no purchase, but Pro is active (gift / another device's purchase).
        #expect(MembershipCopy.restoreNote(proAfterRestore: true) == "Coach Pro is active on this Apple Account.")
        #expect(MembershipCopy.restoreNote(proAfterRestore: false) == "No Coach Pro purchase found on this Apple Account.")
    }
}
