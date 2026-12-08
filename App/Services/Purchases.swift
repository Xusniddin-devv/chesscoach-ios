import Foundation
import Observation
import OSLog
import StoreKit
import RevenueCat
#if CLOUDKIT_SYNC
import CloudKit
#endif

/// Who has Coach Pro, the plans (yearly, monthly, lifetime) and buying / restoring them.
///
/// Two back ends behind one API:
/// - **RevenueCat** when the build setting `REVENUECAT_API_KEY` (→ Info.plist `RevenueCatAPIKey`)
///   is set: offerings' annual / monthly / lifetime packages, entitlement `pro`.
/// - **StoreKit 2 only** when it is empty: the product ids below, Pro = an active
///   transaction for any of them. The scheme's `Config/ChessCoach.storekit` serves them in the
///   Simulator, so the paywall works with no RevenueCat project.
///
/// Gating principle (spec): analysis is always computed and stored; only the UI checks
/// `isPro`. Use `ProGate` / `UpgradeButton` (App/Features/Paywall/ProGate.swift) in views.
/// Under `HARD_PAYWALL` the launch gate reads `status` (App/Features/Paywall/HardPaywall.swift).
@MainActor @Observable
final class Entitlements {
    nonisolated static let entitlementID = "pro"
    nonisolated static let yearlyID = "uz.xq.chessc.pro.yearly"
    nonisolated static let monthlyID = "uz.xq.chessc.pro.monthly"
    /// One-time purchase (non-consumable), Pro forever. RevenueCat package `$rc_lifetime`.
    nonisolated static let lifetimeID = "uz.xq.chessc.pro.lifetime"
    nonisolated static let productIDs = [yearlyID, monthlyID, lifetimeID]

    private(set) var isPro = false
    /// The active plan and its renewal, for the Coach Pro page; nil without Pro.
    private(set) var membership: Membership?
    private(set) var plans: [Plan] = []
    private(set) var loadingPlans = false
    private(set) var plansFailed = false
    /// True once the first status check has answered (cached or fresh), so a launch gate
    /// never flashes the paywall at a subscriber whose status hasn't loaded yet.
    private(set) var resolved = false
    /// False when this iPhone can't buy (Screen Time / parental controls).
    private(set) var canMakePayments = true

    enum Backend: Equatable { case revenueCat, storeKit }
    let backend: Backend

    nonisolated private static let log = Logger(subsystem: "uz.xq.chessc", category: "purchases")
    @ObservationIgnored private var packages: [String: Package] = [:]
    @ObservationIgnored private var updates: Task<Void, Never>?
    @ObservationIgnored private var started = false
    /// DEBUG: `-forcePro YES|NO` launch argument pins `isPro` (screenshots, UI tests).
    @ObservationIgnored private let forced: Bool?

    /// - Parameter forcedPro: pins `isPro` (tests); DEBUG builds also read `-forcePro YES|NO`.
    init(apiKey: String? = Bundle.main.object(forInfoDictionaryKey: "RevenueCatAPIKey") as? String,
         forcedPro: Bool? = nil) {
        let key = (apiKey ?? "").trimmingCharacters(in: .whitespaces)
        // Only a public Apple SDK key ("appl_…") configures RevenueCat. Empty, an unexpanded
        // "$(REVENUECAT_API_KEY)", a placeholder or a secret key all mean StoreKit 2 only, so an
        // archive without Config/Secrets.xcconfig still sells through StoreKit.
        // DEBUG builds also accept a RevenueCat Test Store key ("test_…"): purchases work in the
        // Simulator without App Store Connect. Release never configures with a test key.
        #if DEBUG
        // `-storeKitOnly YES`: skip RevenueCat (screenshots with `-demoPlans` show the real prices).
        let usable = (key.hasPrefix("appl_") || key.hasPrefix("test_")) && !UserDefaults.standard.bool(forKey: "storeKitOnly")
        #else
        let usable = key.hasPrefix("appl_")
        #endif
        if !usable {
            backend = .storeKit
        } else {
            backend = .revenueCat
            Purchases.logLevel = .warn
            // The iCloud user from the last launch (`identifyWithICloud`), so Pro is right from
            // the first frame; nil (first launch, no iCloud) starts an anonymous user.
            Purchases.configure(withAPIKey: key, appUserID: UserDefaults.standard.string(forKey: Self.iCloudUserKey))
        }
        #if DEBUG
        // Launch arguments arrive as strings ("YES"): `bool(forKey:)` reads them, `as? Bool` doesn't.
        forced = forcedPro ?? (UserDefaults.standard.object(forKey: "forcePro") == nil ? nil : UserDefaults.standard.bool(forKey: "forcePro"))
        #else
        forced = forcedPro
        #endif
        if let forced {
            isPro = forced
            resolved = true
        }
        #if DEBUG
        // `-debugMembership yearly|monthly|lifetime|gift|yearly-ending|yearly-billing`: the
        // Coach Pro page's states in screenshots (implies Pro).
        if let debug = UserDefaults.standard.string(forKey: "debugMembership") {
            membership = Self.debugMembership(debug)
            if membership != nil { isPro = true; resolved = true }
        }
        #endif
    }

    #if DEBUG
    private static func debugMembership(_ name: String) -> Membership? {
        let inAYear = Calendar.current.date(byAdding: .year, value: 1, to: .now)
        let inAMonth = Calendar.current.date(byAdding: .month, value: 1, to: .now)
        return switch name {
        case "yearly": Membership(kind: .yearly, expires: inAYear, willRenew: true)
        case "yearly-ending": Membership(kind: .yearly, expires: inAYear, willRenew: false)
        case "yearly-billing": Membership(kind: .yearly, expires: inAYear, willRenew: true, billingIssue: true)
        case "monthly": Membership(kind: .monthly, expires: inAMonth, willRenew: true)
        case "lifetime": Membership(kind: .lifetime)
        case "gift": Membership(kind: .gift, expires: Date(timeIntervalSince1970: 4_102_444_800))
        default: nil
        }
    }
    #endif

    /// Call once at launch: current status, plans, and a listener for renewals / refunds.
    func start() async {
        guard !started else { return }
        started = true
        canMakePayments = AppStore.canMakePayments
        switch backend {
        case .revenueCat:
            updates = Task { [weak self] in
                for await info in Purchases.shared.customerInfoStream {
                    self?.apply(info)
                }
            }
            // Cached when offline; a failure still resolves (the gate offers Restore and Retry).
            if let info = try? await Purchases.shared.customerInfo() { apply(info) }
        case .storeKit:
            updates = Task { [weak self] in
                for await update in Transaction.updates {
                    if case .verified(let transaction) = update { await transaction.finish() }
                    await self?.refreshStoreKit()
                }
            }
            await refreshStoreKit()
        }
        resolved = true
        await loadPlans()
        await identifyWithICloud()
    }

    // MARK: iCloud user

    /// UserDefaults: the RevenueCat user id taken from iCloud, used to configure the next launch.
    nonisolated static let iCloudUserKey = "purchases.iCloudUserID"

    /// Makes RevenueCat's user the iCloud account's user, so Pro (bought, gifted by hand or
    /// redeemed from the web) follows the Apple ID to a reinstall or another iPhone, with no
    /// login. CloudKit's user record id is stable per Apple ID for this app's container and
    /// says nothing about the person. Without iCloud the anonymous user stays.
    ///
    /// RevenueCat moves what the anonymous user had (purchases, promotional grants) to the
    /// iCloud user the first time it's seen; a second iPhone on the same Apple ID logs into
    /// the same user. Signing out of iCloud keeps the last user (`logOut` would drop Pro).
    private func identifyWithICloud() async {
        #if CLOUDKIT_SYNC
        guard backend == .revenueCat, let id = await Self.iCloudUserID() else { return }
        guard Purchases.shared.appUserID != id else {
            UserDefaults.standard.set(id, forKey: Self.iCloudUserKey)
            return
        }
        do {
            let (info, _) = try await Purchases.shared.logIn(id)
            UserDefaults.standard.set(id, forKey: Self.iCloudUserKey)
            apply(info)
        } catch {
            Self.log.error("RevenueCat logIn with the iCloud user failed: \(error.localizedDescription, privacy: .public)")
        }
        #endif
    }

    #if CLOUDKIT_SYNC
    /// "icloud_" + the iCloud user record name, or nil without a usable iCloud account.
    nonisolated private static func iCloudUserID() async -> String? {
        #if DEBUG
        // `-debugICloudUser <name>`: stands in for an iCloud account (the Simulator usually has none).
        if let name = UserDefaults.standard.string(forKey: "debugICloudUser") { return "icloud_" + name }
        #endif
        let container = CKContainer(identifier: ModelStore.containerID)
        do {
            guard try await container.accountStatus() == .available else { return nil }
            let record = try await container.userRecordID()
            return "icloud_" + record.recordName
        } catch {
            log.info("No iCloud user for purchases: \(error.localizedDescription, privacy: .public)")
            return nil
        }
    }
    #endif

    /// Status for the launch gate: unknown until the first check answers.
    var status: EntitlementStatus {
        if isPro { return .pro }
        return resolved ? .free : .unknown
    }

    // MARK: Plans

    struct Plan: Identifiable, Equatable {
        enum Period { case yearly, monthly, lifetime }
        let id: String
        let period: Period
        /// "$29.99"
        let price: String
        /// "$2.50" for yearly; nil for monthly and lifetime.
        let perMonth: String?
        /// "7 days" when a free trial applies to this user.
        let freeTrial: String?
        /// The trial's length in days (3), when `freeTrial` is set.
        var trialDays: Int?
        /// Zero in the product's currency ("$0.00"), for "Try for $0.00".
        var free: String?
        /// Lifetime at its launch price: the regular price, crossed out ("$29.99"). `LaunchOffer`.
        var wasPrice: String?
        /// Lifetime at its launch price: whole percent off the regular price (77).
        var percentOff: Int?
    }

    func loadPlans() async {
        loadingPlans = true
        plansFailed = false
        defer { loadingPlans = false }
        do {
            switch backend {
            case .revenueCat:
                let offering = try await Purchases.shared.offerings().current
                var found: [Plan] = []
                packages = [:]
                for (package, period) in [(offering?.annual, Plan.Period.yearly), (offering?.monthly, .monthly),
                                           (offering?.lifetime, .lifetime)] {
                    guard let package else { continue }
                    packages[package.storeProduct.productIdentifier] = package
                    if let sk2 = package.storeProduct.sk2Product {
                        found.append(await Self.plan(from: sk2, period: period))
                    } else {
                        found.append(await Self.plan(from: package.storeProduct, period: period))
                    }
                }
                plans = found
            case .storeKit:
                let products = try await Product.products(for: Self.productIDs)
                var found: [Plan] = []
                for product in products {
                    let period: Plan.Period = switch product.id {
                    case Self.yearlyID: .yearly
                    case Self.lifetimeID: .lifetime
                    default: .monthly
                    }
                    found.append(await Self.plan(from: product, period: period))
                }
                plans = found.sorted { Self.order($0.period) < Self.order($1.period) }
            }
            #if DEBUG
            // `-demoPlans YES`: StoreKit's local config only serves runs started from Xcode;
            // screenshots launched with simctl get these instead.
            if plans.isEmpty, UserDefaults.standard.bool(forKey: "demoPlans") {
                plans = [Plan(id: Self.yearlyID, period: .yearly, price: "$14.99", perMonth: "$1.25", freeTrial: nil),
                         Plan(id: Self.monthlyID, period: .monthly, price: "$2.99", perMonth: nil, freeTrial: nil),
                         LaunchOffer.isRunning()
                            ? Plan(id: Self.lifetimeID, period: .lifetime, price: "$6.79", perMonth: nil, freeTrial: nil,
                                   wasPrice: "$29.99", percentOff: 77)
                            : Plan(id: Self.lifetimeID, period: .lifetime, price: "$29.99", perMonth: nil, freeTrial: nil)]
            }
            #endif
            plansFailed = plans.isEmpty
        } catch {
            Self.log.error("Loading plans failed: \(error.localizedDescription, privacy: .public)")
            plansFailed = true
        }
    }

    /// Yearly, monthly, lifetime: the order plans are listed in.
    private static func order(_ period: Plan.Period) -> Int {
        switch period {
        case .yearly: 0
        case .monthly: 1
        case .lifetime: 2
        }
    }

    private static func plan(from product: Product, period: Plan.Period) async -> Plan {
        var trial: String?
        var trialDays: Int?
        if let offer = product.subscription?.introductoryOffer, offer.paymentMode == .freeTrial,
           await product.subscription?.isEligibleForIntroOffer == true {
            trial = describe(offer.period)
            trialDays = days(offer.period)
        }
        let perMonth = period == .yearly
            ? (product.price / 12).formatted(product.priceFormatStyle)
            : nil
        var plan = Plan(id: product.id, period: period, price: product.displayPrice, perMonth: perMonth, freeTrial: trial,
                        trialDays: trialDays, free: Decimal(0).formatted(product.priceFormatStyle))
        if period == .lifetime,
           let regular = LaunchOffer.regularLifetime(price: product.price, currencyCode: product.priceFormatStyle.currencyCode) {
            plan.wasPrice = regular.formatted(product.priceFormatStyle)
            plan.percentOff = LaunchOffer.percentOff(price: product.price, regular: regular)
        }
        #if DEBUG
        // `-launchOfferOver YES`: lifetime at its regular price, as from 2027 (store screenshots).
        if period == .lifetime, !LaunchOffer.isRunning(),
           let regular = LaunchOffer.regularLifetime(price: product.price, currencyCode: product.priceFormatStyle.currencyCode,
                                                     now: .distantPast, ignoringOverride: true) {
            plan = Plan(id: plan.id, period: .lifetime, price: regular.formatted(product.priceFormatStyle), perMonth: nil, freeTrial: nil)
        }
        #endif
        return plan
    }

    /// RevenueCat's StoreProduct when no StoreKit 2 product is behind it: its
    /// `introductoryDiscount`, if this customer is still eligible for it.
    private static func plan(from product: StoreProduct, period: Plan.Period) async -> Plan {
        var trial: String?
        var trialDays: Int?
        if let intro = product.introductoryDiscount, intro.paymentMode == .freeTrial {
            let eligibility = await Purchases.shared.checkTrialOrIntroDiscountEligibility(product: product)
            if eligibility == .eligible {
                let days = days(value: intro.subscriptionPeriod.value, unit: intro.subscriptionPeriod.unit)
                trialDays = days
                trial = "\(days) day\(days == 1 ? "" : "s")"
            }
        }
        var plan = Plan(id: product.productIdentifier, period: period, price: product.localizedPriceString,
                        perMonth: period == .yearly ? product.localizedPricePerMonth : nil,
                        freeTrial: trial, trialDays: trialDays, free: product.priceFormatter?.string(from: 0))
        if period == .lifetime,
           let regular = LaunchOffer.regularLifetime(price: product.price, currencyCode: product.currencyCode) {
            plan.wasPrice = product.priceFormatter?.string(from: regular as NSDecimalNumber)
            plan.percentOff = LaunchOffer.percentOff(price: product.price, regular: regular)
        }
        return plan
    }

    private static func days(value: Int, unit: RevenueCat.SubscriptionPeriod.Unit) -> Int {
        switch unit {
        case .day: value
        case .week: value * 7
        case .month: value * 30
        case .year: value * 365
        @unknown default: value
        }
    }

    /// Whole days in a trial period (a month counts 30, a year 365).
    static func days(_ period: Product.SubscriptionPeriod) -> Int {
        switch period.unit {
        case .day: period.value
        case .week: period.value * 7
        case .month: period.value * 30
        case .year: period.value * 365
        @unknown default: period.value
        }
    }

    /// "7 days", "1 month".
    private static func describe(_ period: Product.SubscriptionPeriod) -> String {
        let (n, unit): (Int, String) = switch period.unit {
        case .day: (period.value, "day")
        case .week: (period.value * 7, "day")
        case .month: (period.value, "month")
        case .year: (period.value, "year")
        @unknown default: (period.value, "day")
        }
        return "\(n) \(unit)\(n == 1 ? "" : "s")"
    }

    // MARK: Buying

    enum PurchaseResult { case purchased, cancelled, pending, failed(String) }

    func purchase(_ plan: Plan) async -> PurchaseResult {
        do {
            switch backend {
            case .revenueCat:
                guard let package = packages[plan.id] else { return .failed(String(localized: "This plan isn't available right now.")) }
                let result = try await Purchases.shared.purchase(package: package)
                if result.userCancelled { return .cancelled }
                apply(result.customerInfo)
                return isPro ? .purchased : .pending
            case .storeKit:
                guard let product = try await Product.products(for: [plan.id]).first else {
                    return .failed(String(localized: "This plan isn't available right now."))
                }
                switch try await product.purchase() {
                case .success(let verification):
                    guard case .verified(let transaction) = verification else {
                        return .failed(String(localized: "The App Store couldn't verify this purchase."))
                    }
                    await transaction.finish()
                    await refreshStoreKit()
                    return .purchased
                case .userCancelled: return .cancelled
                case .pending: return .pending
                @unknown default: return .cancelled
                }
            }
        } catch {
            Self.log.error("Purchase failed: \(error.localizedDescription, privacy: .public)")
            return .failed(error.localizedDescription)
        }
    }

    /// Restore purchases. Returns whether Pro is active afterwards; throws on a store error.
    @discardableResult
    func restore() async throws -> Bool {
        switch backend {
        case .revenueCat:
            apply(try await Purchases.shared.restorePurchases())
        case .storeKit:
            try await AppStore.sync()
            await refreshStoreKit()
        }
        return isPro
    }

    // MARK: Web purchases

    /// What became of a Redemption Link the app was opened with; the app shows it in an alert.
    enum Redemption: Equatable {
        case unlocked
        /// Not a link RevenueCat knows (mistyped or from another app).
        case invalid
        /// Already redeemed on another install (another iPhone or a reinstall).
        case otherUser
        /// Links last an hour; RevenueCat has emailed a fresh one to this (obfuscated) address.
        case expired(email: String)
        case failed(String)
    }

    /// The last redemption's outcome until the alert is dismissed (`dismissRedemption`).
    private(set) var redemption: Redemption?
    private(set) var redeeming = false

    /// Opens a RevenueCat Redemption Link
    /// (`<WEB_REDEMPTION_SCHEME>://redeem_web_purchase?redemption_token=…`) from a purchase on
    /// the web (Paddle checkout on pay.rev.cat): the purchase moves to this install's anonymous
    /// RevenueCat user and `pro` turns on. Returns false when the URL isn't such a link.
    @discardableResult
    func handle(_ url: URL) -> Bool {
        guard backend == .revenueCat, url.asWebPurchaseRedemption != nil else { return false }
        redeeming = true
        Task {
            let result = await Self.redeem(url)
            redeeming = false
            if let result { redemption = outcome(of: result) }
        }
        return true
    }

    /// Off the main actor: `WebPurchaseRedemption` isn't Sendable, so it's made where it's used.
    nonisolated private static func redeem(_ url: URL) async -> WebPurchaseRedemptionResult? {
        guard let link = url.asWebPurchaseRedemption else { return nil }
        return await Purchases.shared.redeemWebPurchase(link)
    }

    func dismissRedemption() { redemption = nil }

    private func outcome(of result: WebPurchaseRedemptionResult) -> Redemption {
        switch result {
        case .success(let info):
            apply(info)
            return isPro ? .unlocked : .failed(String(localized: "The purchase was found, but Coach Pro isn't on it. Write to us and we'll sort it out."))
        case .error(let error):
            Self.log.error("Web redemption failed: \(error.localizedDescription, privacy: .public)")
            return .failed(error.localizedDescription)
        case .invalidToken: return .invalid
        case .purchaseBelongsToOtherUser: return .otherUser
        case .expired(let email): return .expired(email: email)
        }
    }

    /// This install's RevenueCat user id, shown as "Support ID" in Settings so a player who
    /// can't pay in their App Store can send it, and Pro can be granted to it by hand.
    /// Nil when purchases go through StoreKit alone.
    var supportID: String? {
        backend == .revenueCat ? Purchases.shared.appUserID : nil
    }

    // MARK: Status

    private func apply(_ info: CustomerInfo) {
        guard forced == nil, !debugPinned else { return }
        let pro = info.entitlements[Self.entitlementID]
        isPro = pro?.isActive == true
        if let pro, pro.isActive {
            membership = Membership(kind: .init(productID: pro.productIdentifier, promotional: pro.store == .promotional),
                                    expires: pro.expirationDate, willRenew: pro.willRenew,
                                    billingIssue: pro.billingIssueDetectedAt != nil)
        } else {
            membership = nil
        }
        resolved = true
    }

    /// DEBUG `-debugMembership` pins the page's state; the store mustn't overwrite it.
    private var debugPinned: Bool {
        #if DEBUG
        UserDefaults.standard.string(forKey: "debugMembership") != nil && membership != nil
        #else
        false
        #endif
    }

    private func refreshStoreKit() async {
        guard forced == nil, !debugPinned else { return }
        var found: Membership?
        for await entitlement in Transaction.currentEntitlements {
            guard case .verified(let t) = entitlement, Self.productIDs.contains(t.productID),
                  t.revocationDate == nil else { continue }
            let kind = Membership.Kind(productID: t.productID, promotional: false)
            // Lifetime wins over a subscription bought before it.
            if kind == .lifetime { found = Membership(kind: .lifetime); break }
            var renews = false
            var billingIssue = false
            if let status = await t.subscriptionStatus {
                if case .verified(let renewal) = status.renewalInfo { renews = renewal.willAutoRenew }
                billingIssue = status.state == .inBillingRetryPeriod || status.state == .inGracePeriod
            }
            found = Membership(kind: kind, expires: t.expirationDate, willRenew: renews, billingIssue: billingIssue)
        }
        membership = found
        isPro = found != nil
    }
}

/// Pro status as the launch gate sees it.
enum EntitlementStatus: Equatable, Sendable { case unknown, pro, free }
