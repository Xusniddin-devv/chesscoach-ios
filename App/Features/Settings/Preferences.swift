import Foundation
import ChessCore

/// UserDefaults keys and defaults for the Settings screen. Views read them with
/// `@AppStorage(Pref.sound) var sound = Pref.Default.sound`; services read `Pref.bool(_:)`.
enum Pref {
    static let sound = "pref.sound"
    static let haptics = "pref.haptics"
    static let voice = "pref.voiceMoves"
    static let coordinates = "pref.boardCoordinates"
    static let wording = "pref.moveWording"
    static let defaultMode = "pref.defaultMode"
    /// Set when onboarding finishes (or is skipped); Reset all data clears it.
    static let hasOnboarded = "hasOnboarded"
    /// The player's puzzle rating (Elo from first outcomes).
    static let puzzleRating = "puzzles.elo"
    /// Auto-sync games from the linked chess.com / Lichess account (Pro; on by default).
    static let autoSync = "pref.autoSync"
    /// Board look (`BoardTheme`, `PieceSet`), character pieces, and the holiday decorations.
    static let boardTheme = "pref.boardTheme"
    static let pieceSet = "pref.pieceSet"
    static let characters = "pref.characterPieces"
    static let characterSet = "pref.characterSet"
    static let holiday = "pref.holiday"

    enum Default {
        static let sound = true
        static let haptics = true
        static let voice = true
        static let coordinates = true
        static let wording = Wording.words
        static let defaultMode = PlayMode.training
        static let autoSync = true
        static let characters = true
        static let holiday = true
    }

    /// "Show moves as" (spec: Words below ~1200, the default for beginners).
    enum Wording: String, CaseIterable {
        case words, notation

        var title: String {
            self == .words
                ? String(localized: "Words", comment: "Show moves as: plain words")
                : String(localized: "Notation", comment: "Show moves as: chess notation (Nf3)")
        }
        var moveWording: MoveWording { self == .words ? .words : .notation }
    }

    static var all: [String] {
        [sound, haptics, voice, coordinates, wording, defaultMode, hasOnboarded, "puzzles.rating", puzzleRating, "learn.track",
         autoSync, GameAutoSync.scheduleKey, GameAutoSync.proSeenKey, boardTheme, pieceSet, characters, characterSet, holiday]
    }

    /// A Bool preference with its default when never set.
    static func bool(_ key: String, default value: Bool = true, in defaults: UserDefaults = .standard) -> Bool {
        defaults.object(forKey: key) as? Bool ?? value
    }

    static var wordingValue: Wording {
        UserDefaults.standard.string(forKey: wording).flatMap(Wording.init) ?? Default.wording
    }

    /// The wording the player chose in Settings, nil while they never changed it (then the
    /// level decides: `EngineHub.wording`).
    static var explicitWording: Wording? {
        UserDefaults.standard.string(forKey: wording).flatMap(Wording.init)
    }

    static var defaultModeValue: PlayMode {
        UserDefaults.standard.string(forKey: defaultMode).flatMap(PlayMode.init) ?? Default.defaultMode
    }
}

enum AppInfo {
    /// The app's public GPLv3 source.
    static let sourceURL = URL(string: "https://github.com/Xusniddin-devv/chesscoach-ios")!
    /// Served by GitHub Pages from the repo's gh-pages branch.
    static let termsURL = URL(string: "https://xusniddin-devv.github.io/chesscoach-ios/terms/")!
    static let privacyURL = URL(string: "https://xusniddin-devv.github.io/chesscoach-ios/privacy/")!

    static var version: String {
        let info = Bundle.main.infoDictionary
        let short = info?["CFBundleShortVersionString"] as? String ?? "?"
        let build = info?["CFBundleVersion"] as? String ?? "?"
        return "\(short) (\(build))"
    }
}
