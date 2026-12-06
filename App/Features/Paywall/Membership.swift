import Foundation

/// What Coach Pro this Apple Account has: the plan, when it renews or ends. Read from
/// RevenueCat's `pro` entitlement or StoreKit's current entitlements (`Entitlements.membership`).
struct Membership: Equatable, Sendable {
    enum Kind: Equatable, Sendable {
        case monthly, yearly, lifetime
        /// A promotional grant (RevenueCat promo) or a product this build doesn't know.
        case gift

        init(productID: String, promotional: Bool) {
            if promotional { self = .gift; return }
            switch productID {
            case Entitlements.yearlyID: self = .yearly
            case Entitlements.monthlyID: self = .monthly
            case Entitlements.lifetimeID: self = .lifetime
            default: self = .gift
            }
        }

        var period: Entitlements.Plan.Period? {
            switch self {
            case .monthly: .monthly
            case .yearly: .yearly
            case .lifetime: .lifetime
            case .gift: nil
            }
        }
    }

    let kind: Kind
    var expires: Date?
    var willRenew = false
    var billingIssue = false

    var isSubscription: Bool { kind == .monthly || kind == .yearly }
}

/// The Coach Pro page's words for a membership. Prices come from the store's plans.
struct MembershipCopy: Equatable {
    let title: String
    /// "$14.99 a year", "Paid once"; nil when the store's price isn't known.
    let price: String?
    let status: String
    let statusIsWarning: Bool
    /// Apple's subscription sheet: only for a monthly / yearly subscription.
    let showsManage: Bool
    /// The lifetime offer: for a subscription, or a gift that runs out.
    let offersLifetime: Bool

    /// A gift ending later than this has no date worth showing (promo grants run to 2100).
    private static let noRealEnd: TimeInterval = 50 * 365 * 24 * 3600

    init(_ m: Membership, price storePrice: String?, now: Date = .now,
         locale: Locale = .current, timeZone: TimeZone = .current) {
        var style = Date.FormatStyle(date: .abbreviated, time: .omitted, locale: locale, timeZone: timeZone)
        style.calendar = Calendar(identifier: .gregorian)
        let date = m.expires.map { $0.formatted(style) }

        switch m.kind {
        case .monthly:
            title = String(localized: "Coach Pro Monthly")
            price = storePrice.map { String(localized: "\($0) a month", comment: "Price of the current monthly plan") }
        case .yearly:
            title = String(localized: "Coach Pro Yearly")
            price = storePrice.map { String(localized: "\($0) a year", comment: "Price of the current yearly plan") }
        case .lifetime:
            title = String(localized: "Coach Pro Lifetime")
            price = String(localized: "Paid once")
        case .gift:
            title = String(localized: "Coach Pro")
            price = String(localized: "A gift", comment: "Coach Pro granted for free (promotion)")
        }

        let endless = m.expires.map { $0.timeIntervalSince(now) > Self.noRealEnd } ?? true
        switch m.kind {
        case .monthly, .yearly:
            if m.billingIssue {
                status = String(localized: "Payment didn't go through. Update it in Manage subscription.")
                statusIsWarning = true
            } else if let date {
                status = m.willRenew ? String(localized: "Renews \(date)") : String(localized: "Ends \(date)")
                statusIsWarning = false
            } else {
                status = String(localized: "Active", comment: "Subscription status")
                statusIsWarning = false
            }
            showsManage = true
            offersLifetime = true
        case .lifetime:
            status = String(localized: "Yours for good")
            statusIsWarning = false
            showsManage = false
            offersLifetime = false
        case .gift:
            if endless || date == nil {
                status = String(localized: "No end date")
            } else {
                status = String(localized: "Until \(date!)")
            }
            statusIsWarning = false
            showsManage = false
            offersLifetime = !endless
        }
    }

    /// Under Restore. Pro can be active without a purchase on this account to restore (a gift):
    /// say it's active rather than "nothing found".
    static func restoreNote(proAfterRestore: Bool) -> String {
        proAfterRestore
            ? String(localized: "Coach Pro is active on this Apple Account.")
            : String(localized: "No Coach Pro purchase found on this Apple Account.")
    }
}
