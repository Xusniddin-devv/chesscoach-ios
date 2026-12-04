import Foundation

/// The coach character's mood; the app maps it to a pose image.
public enum CoachMood: String, Sendable, CaseIterable, Codable {
    case neutral, pleased, thinking, concerned
}

/// One thing the coach says. `text` may contain square chips written `[e4]`.
public struct CoachLine: Sendable, Equatable {
    public var mood: CoachMood
    public var text: String

    public init(_ mood: CoachMood, _ text: String) {
        self.mood = mood
        self.text = text
    }
}

/// What the coach says while onboarding reads the user's games. Plain rules, no LLM.
/// Localized: keep `[e4]` square chips as they are.
public enum CoachCommentary {
    public static func fetching(platform: ImportPlatform, count: Int) -> CoachLine {
        CoachLine(.neutral, String(localized: "Pulling your last \(count) games from \(platform.title). I'll read every move.",
                                   bundle: .module, comment: "Args: number of games, platform name (chess.com or Lichess)."))
    }

    public static func analysing(index: Int, total: Int, opponent: String?) -> CoachLine {
        let text = if let opponent {
            String(localized: "Game \(index + 1) of \(total) against \(opponent). Looking…", bundle: .module,
                   comment: "Args: game number, total games, opponent's username.")
        } else {
            String(localized: "Game \(index + 1) of \(total). Looking…", bundle: .module,
                   comment: "Args: game number, total games.")
        }
        return CoachLine(.thinking, text)
    }

    /// The remark after game `index` is analysed: the costliest mistake with its square, or praise.
    public static func afterGame(index: Int, snapshot: GameSnapshot) -> CoachLine {
        let n = index + 1
        let summary = GameSummary(snapshot)
        /// Adds the separate sentence "You won anyway." when the user won.
        func withTail(_ text: String) -> String {
            guard summary.won == true else { return text }
            return text + " " + String(localized: "You won anyway.", bundle: .module,
                                       comment: "Added after a coach remark about a mistake in a game the user won.")
        }
        guard let worst = summary.worst else {
            if let acc = summary.accuracy, acc >= 85 {
                return CoachLine(.pleased, String(localized: "Game \(n): \(Int(acc.rounded())) accuracy, no real mistakes. Sharp.",
                                                  bundle: .module, comment: "Args: game number, accuracy percent (0-100)."))
            }
            return CoachLine(.pleased, String(localized: "Game \(n): no blunders. Nice and tidy.", bundle: .module))
        }
        let move = worst.facts.moveNumber
        let to = String(worst.uci.dropFirst(2).prefix(2))
        let bestTo = String(worst.bestMove.dropFirst(2).prefix(2))
        let piece = pieceKind(at: String(worst.uci.prefix(2)), fen: worst.facts.fenBefore)

        if worst.motifs.contains(.hangingPiece), let piece {
            return CoachLine(.concerned, withTail(leftHanging(piece, game: n, square: to, move: move)))
        }
        if worst.motifs.contains(.allowedFork) {
            return CoachLine(.concerned, withTail(String(
                localized: "Game \(n): move \(move) walked into a fork. We'll fix that one.", bundle: .module,
                comment: "Args: game number, move number.")))
        }
        if worst.motifs.contains(.missedMate), bestTo.count == 2 {
            return CoachLine(.thinking, String(
                localized: "Game \(n): mate was there on move \(move), starting on [\(bestTo)]. You'll see it next time.",
                bundle: .module, comment: "Args: game number, move number, a square."))
        }
        if worst.motifs.contains(.allowedMate) {
            return CoachLine(.concerned, String(localized: "Game \(n): move \(move) let a mate through. Noted.", bundle: .module,
                                                comment: "Args: game number, move number."))
        }
        if worst.motifs.contains(.missedCapture), bestTo.count == 2 {
            return CoachLine(.thinking, withTail(String(
                localized: "Game \(n): free material on [\(bestTo)] at move \(move). Take it next time.", bundle: .module,
                comment: "Args: game number, a square, move number.")))
        }
        if worst.motifs.contains(.openingPrinciple) {
            return CoachLine(.thinking, withTail(String(
                localized: "Game \(n): queen out on move \(move). Develop first, queen later.", bundle: .module,
                comment: "Args: game number, move number.")))
        }
        let text: String = switch worst.classification {
        case .blunder:
            String(localized: "Game \(n): a blunder on move \(move), [\(to)]. Noted.", bundle: .module,
                   comment: "Args: game number, move number, a square.")
        case .mistake:
            String(localized: "Game \(n): a mistake on move \(move), [\(to)]. Noted.", bundle: .module,
                   comment: "Args: game number, move number, a square.")
        case .miss:
            String(localized: "Game \(n): a miss on move \(move), [\(to)]. Noted.", bundle: .module,
                   comment: "Args: game number, move number, a square. 'Miss' = a missed chance (move class).")
        default:
            String(localized: "Game \(n): a \(worst.classification.label.lowercased()) on move \(move), [\(to)]. Noted.",
                   bundle: .module, comment: "Fallback, rarely shown. Args: game number, move class name, move number, a square.")
        }
        return CoachLine(.thinking, withTail(text))
    }

    /// "Game 4: your knight on [g5] was left hanging on move 2. Noted."
    private static func leftHanging(_ kind: Piece.Kind, game n: Int, square: String, move: Int) -> String {
        switch kind {
        case .pawn: String(localized: "Game \(n): your pawn on [\(square)] was left hanging on move \(move). Noted.",
                           bundle: .module, comment: "Args: game number, a square, move number.")
        case .knight: String(localized: "Game \(n): your knight on [\(square)] was left hanging on move \(move). Noted.",
                             bundle: .module, comment: "Args: game number, a square, move number.")
        case .bishop: String(localized: "Game \(n): your bishop on [\(square)] was left hanging on move \(move). Noted.",
                             bundle: .module, comment: "Args: game number, a square, move number.")
        case .rook: String(localized: "Game \(n): your rook on [\(square)] was left hanging on move \(move). Noted.",
                           bundle: .module, comment: "Args: game number, a square, move number.")
        case .queen: String(localized: "Game \(n): your queen on [\(square)] was left hanging on move \(move). Noted.",
                            bundle: .module, comment: "Args: game number, a square, move number.")
        case .king: String(localized: "Game \(n): your king on [\(square)] was left hanging on move \(move). Noted.",
                           bundle: .module, comment: "Args: game number, a square, move number.")
        }
    }

    public static func done(report: WeaknessReport) -> CoachLine {
        let games = report.gamesAnalysed
        guard let top = report.weaknesses.first else {
            return CoachLine(.pleased, String(
                localized: "Done. \(games) games, and nothing keeps repeating. Let's see where you stand.",
                bundle: .module, comment: "Arg: number of games analysed."))
        }
        let times = top.count
        let text = switch top.motif {
        case .hangingPiece:
            String(localized: "Done. One thing keeps coming back: you leave pieces undefended, \(times) times in \(games) games.",
                   bundle: .module, comment: "Args: how many times, number of games.")
        case .allowedFork:
            String(localized: "Done. One thing keeps coming back: you walk into forks, \(times) times in \(games) games.",
                   bundle: .module, comment: "Args: how many times, number of games.")
        case .missedCapture:
            String(localized: "Done. One thing keeps coming back: you miss free material, \(times) times in \(games) games.",
                   bundle: .module, comment: "Args: how many times, number of games.")
        case .allowedMate:
            String(localized: "Done. One thing keeps coming back: you let mates through, \(times) times in \(games) games.",
                   bundle: .module, comment: "Args: how many times, number of games.")
        case .missedMate:
            String(localized: "Done. One thing keeps coming back: you miss checkmates, \(times) times in \(games) games.",
                   bundle: .module, comment: "Args: how many times, number of games.")
        case .openingPrinciple:
            String(localized: "Done. One thing keeps coming back: your queen comes out too early, \(times) times in \(games) games.",
                   bundle: .module, comment: "Args: how many times, number of games.")
        }
        return CoachLine(.thinking, text)
    }

    static func pieceKind(at square: String, fen: String) -> Piece.Kind? {
        guard square.count == 2, let piece = Rules.piece(at: Square(square), fen: fen) else { return nil }
        return piece.kind
    }
}
