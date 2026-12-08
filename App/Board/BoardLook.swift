import SwiftUI
import ChessCore

/// The board's look, chosen in Settings: square colours (or a texture), the piece set, and
/// whether pieces are drawn as characters. Views read the choice with
/// `@AppStorage(Pref.boardTheme)` etc. so they redraw the moment it changes.
enum BoardTheme: String, CaseIterable, Identifiable {
    /// Neutral stone, the brand board (decisions.md).
    case stone

    var id: String { rawValue }

    var title: String {
        switch self {
        case .stone: String(localized: "Stone", comment: "Board style name")
        }
    }

    var light: Color {
        switch self {
        case .stone: DS.Color.boardLight
        }
    }

    var dark: Color {
        switch self {
        case .stone: DS.Color.boardDark
        }
    }

    /// An image of the whole empty board, drawn edge to edge in place of flat squares
    /// (`Boards/<name>`); nil for a flat board.
    var texture: String? {
        switch self {
        case .stone: nil
        }
    }

    static var current: BoardTheme {
        UserDefaults.standard.string(forKey: Pref.boardTheme).flatMap(BoardTheme.init) ?? .stone
    }
}

/// A piece set: one folder of twelve images (`<folder>/<colour><kind>`).
enum PieceSet: String, CaseIterable, Identifiable {
    /// Soft matte cream and slate, the brand set.
    case classic

    var id: String { rawValue }

    var title: String {
        switch self {
        case .classic: String(localized: "Classic", comment: "Chess piece set name")
        }
    }

    var folder: String {
        switch self {
        case .classic: "Pieces"
        }
    }
}

enum PieceLook {
    /// Character pieces: the coach's family, one character per piece (`Characters/…`).
    static let charactersFolder = "Characters"

    /// "wk", "bp": colour and kind as the asset files name them.
    static func code(_ piece: Piece) -> String {
        "\(piece.color.rawValue)\(piece.kind == .pawn ? "p" : piece.kind.rawValue.lowercased())"
    }

    /// Whether the character art is in this build (the switch falls back to the set if not).
    static let hasCharacters = UIImage(named: "\(charactersFolder)/wk") != nil

    /// The image for `piece` in the player's chosen look.
    static func asset(_ piece: Piece, set: PieceSet, characters: Bool) -> String {
        asset(code: code(piece), set: set, characters: characters)
    }

    static func asset(code: String, set: PieceSet, characters: Bool) -> String {
        "\(characters && hasCharacters ? charactersFolder : set.folder)/\(code)"
    }
}
