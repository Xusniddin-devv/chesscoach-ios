import Foundation

/// A named sparring partner with a fixed strength.
public struct Bot: Identifiable, Sendable, Hashable {
    public let id: String
    public let name: String
    public let elo: Int
    public let blurb: String

    public var avatarAsset: String { "Bots/\(id)" }

    public init(id: String, name: String, elo: Int, blurb: String) {
        self.id = id
        self.name = name
        self.elo = elo
        self.blurb = blurb
    }

    public static let all: [Bot] = [
        Bot(id: "pip", name: "Pip", elo: 600,
            blurb: String(localized: "Just learning - will hang pieces right alongside you.", bundle: .module, comment: "Bot description")),
        Bot(id: "ron", name: "Rookie Ron", elo: 800,
            blurb: String(localized: "Knows the rules but misses most tactics.", bundle: .module, comment: "Bot description")),
        Bot(id: "cadet", name: "Cadet", elo: 1000,
            blurb: String(localized: "Solid basics. Punishes obvious blunders.", bundle: .module, comment: "Bot description")),
        Bot(id: "blaze", name: "Blaze", elo: 1300,
            blurb: String(localized: "Aggressive attacker - keep your king safe.", bundle: .module, comment: "Bot description")),
        Bot(id: "wall", name: "The Wall", elo: 1600,
            blurb: String(localized: "Patient and defensive. Hard to break down.", bundle: .module, comment: "Bot description")),
        Bot(id: "maestro", name: "Maestro", elo: 1900,
            blurb: String(localized: "Strong positional understanding.", bundle: .module, comment: "Bot description")),
        Bot(id: "vera", name: "Vera", elo: 2100,
            blurb: String(localized: "Sharp, precise, and quick to pounce.", bundle: .module, comment: "Bot description")),
        Bot(id: "apex", name: "Apex", elo: 2300,
            blurb: String(localized: "Full strength. Good luck.", bundle: .module, comment: "Bot description")),
    ]
}
