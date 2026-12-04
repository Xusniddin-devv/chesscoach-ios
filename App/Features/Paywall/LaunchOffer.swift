import Foundation

/// The lifetime launch price (owner, 2026-12-04): $6.79 until 2027, then $29.99.
///
/// App Store Connect holds the real schedule (Coach Pro Lifetime, IAP 6839646352: USA $6.79
/// ending 2027-02-01, then $29.99; other storefronts equalized from USA). StoreKit only reports
/// today's price, so the paywall's crossed-out regular price comes from this table: Apple's
/// equalized launch price and regular price per currency, read from App Store Connect on
/// 2026-12-04. A price that isn't in the table (schedule changed, new storefront, 2027) shows
/// no crossed-out price and no deadline, so a stale table never shows a wrong discount.
enum LaunchOffer {
    /// 2027-02-01 00:00 in California (08:00 UTC), the latest the App Store's price change lands.
    static let ends = Date(timeIntervalSince1970: 1_801_468_800)

    /// Currency code: (launch price, regular price). Two or three pairs where storefronts that
    /// share a currency sit at different equalized prices (USD, EUR).
    private static let table: [String: [(launch: String, regular: String)]] = [
        "AED": [("24.99", "119.99")],
        "AUD": [("9.99", "49.99")],
        "BRL": [("39.9", "199.9")],
        "CAD": [("9.99", "39.99")],
        "CHF": [("6", "25")],
        "CLP": [("7990", "34990")],
        "CNY": [("48", "198")],
        "COP": [("24900", "99900")],
        "CZK": [("199", "799")],
        "DKK": [("59", "249")],
        "EGP": [("399.99", "1999.99")],
        "EUR": [("5.99", "29.99"), ("7.99", "34.99")],
        "GBP": [("6.99", "29.99")],
        "HKD": [("58", "228")],
        "HUF": [("2990", "12990")],
        "IDR": [("129000", "599000")],
        "ILS": [("19.9", "99.9")],
        "INR": [("699", "2999")],
        "JPY": [("1100", "5000")],
        "KRW": [("11000", "49000")],
        "KZT": [("3990", "17990")],
        "MXN": [("149", "599")],
        "MYR": [("29.9", "129.9")],
        "NGN": [("9900", "49900")],
        "NOK": [("89", "399")],
        "NZD": [("11.99", "49.99")],
        "PEN": [("29.9", "129.9")],
        "PHP": [("399", "1990")],
        "PKR": [("1900", "7900")],
        "PLN": [("29.99", "129.99")],
        "QAR": [("24.99", "99.99")],
        "RON": [("39.99", "149.99")],
        "RUB": [("599", "2490")],
        "SAR": [("29.99", "129.99")],
        "SEK": [("89", "399")],
        "SGD": [("9.98", "39.98")],
        "THB": [("249", "999")],
        "TRY": [("399.99", "1999.99")],
        "TWD": [("220", "990")],
        "TZS": [("19900", "89900")],
        "USD": [("6.79", "29.99"), ("6.99", "29.99"), ("7.99", "34.99")],
        "VND": [("199000", "999000")],
        "ZAR": [("129.99", "599.99")],
    ]

    private static let posix = Locale(identifier: "en_US_POSIX")

    /// Whether the launch price still runs. DEBUG: `-launchOfferOver YES` shows the regular
    /// prices (store screenshots that must stay true after the launch).
    static func isRunning(now: Date = .now) -> Bool {
        #if DEBUG
        if UserDefaults.standard.bool(forKey: "launchOfferOver") { return false }
        #endif
        return now < ends
    }

    /// The regular lifetime price while `price` is the launch price, else nil.
    static func regularLifetime(price: Decimal, currencyCode: String?, now: Date = .now,
                                ignoringOverride: Bool = false) -> Decimal? {
        guard ignoringOverride ? now < ends : isRunning(now: now), let currencyCode, let pairs = table[currencyCode.uppercased()],
              let pair = pairs.first(where: { Decimal(string: $0.launch, locale: posix) == price })
        else { return nil }
        return Decimal(string: pair.regular, locale: posix)
    }

    /// Whole percent saved, rounded down (6.79 of 29.99: 77).
    static func percentOff(price: Decimal, regular: Decimal) -> Int? {
        guard regular > 0, price > 0, price < regular else { return nil }
        let saved = NSDecimalNumber(decimal: (regular - price) / regular * 100).doubleValue
        return Int(saved.rounded(.down))
    }

    /// "Jan 1" in the reader's language: the day the launch price ends.
    static var endLabel: String {
        var style = Date.FormatStyle.dateTime.month(.abbreviated).day()
        style.timeZone = TimeZone(identifier: "America/Los_Angeles") ?? .gmt
        return ends.formatted(style)
    }
}
