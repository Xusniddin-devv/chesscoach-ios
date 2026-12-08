import SwiftUI
import ChessCore

/// The board's look, chosen in Settings: square colours (or a texture), the piece set, and
/// whether pieces are drawn as characters. Views read the choice with
/// `@AppStorage(Pref.boardTheme)` etc. so they redraw the moment it changes.
enum BoardTheme: String, CaseIterable, Identifiable {
    /// Neutral stone, the brand board (decisions.md).
    case stone
    /// Maple and walnut inlay.
    case walnut
    /// White Carrara and grey-green marble.
    case marble
    /// Frosty pale and steel-blue ice.
    case ice

    var id: String { rawValue }

    var title: String {
        switch self {
        case .stone: String(localized: "Stone", comment: "Board style name")
        case .walnut: String(localized: "Walnut", comment: "Board style name: wood")
        case .marble: String(localized: "Marble", comment: "Board style name")
        case .ice: String(localized: "Ice", comment: "Board style name")
        }
    }

    /// Flat colours of the squares; for a textured board, their average (coordinate labels and
    /// the promotion picker use them).
    var light: Color {
        switch self {
        case .stone: DS.Color.boardLight
        case .walnut: Color(hex: 0xE3CFAE)
        case .marble: Color(hex: 0xE4E3DF)
        case .ice: Color(hex: 0xD3E2EC)
        }
    }

    var dark: Color {
        switch self {
        case .stone: DS.Color.boardDark
        case .walnut: Color(hex: 0x6E4A33)
        case .marble: Color(hex: 0x6B7570)
        case .ice: Color(hex: 0x4F7393)
        }
    }

    /// An image of the whole empty board, drawn edge to edge in place of flat squares
    /// (`Boards/<name>`); nil for a flat board.
    var texture: String? {
        self == .stone ? nil : "Boards/\(rawValue)"
    }

    static var current: BoardTheme {
        UserDefaults.standard.string(forKey: Pref.boardTheme).flatMap(BoardTheme.init) ?? .stone
    }
}

/// A piece set: one folder of twelve images (`<folder>/<colour><kind>`).
enum PieceSet: String, CaseIterable, Identifiable {
    /// Soft matte cream and slate, the brand set.
    case classic, wood, marble, glass, metal

    var id: String { rawValue }

    var title: String {
        switch self {
        case .classic: String(localized: "Classic", comment: "Chess piece set name")
        case .wood: String(localized: "Wood", comment: "Chess piece set name")
        case .marble: String(localized: "Marble", comment: "Chess piece set name")
        case .glass: String(localized: "Glass", comment: "Chess piece set name")
        case .metal: String(localized: "Brass", comment: "Chess piece set name: brass and pewter")
        }
    }

    var folder: String {
        self == .classic ? "Pieces" : "Pieces/\(rawValue.capitalized)"
    }
}

/// Character pieces: one character per piece in the coach's world.
enum PieceCharacters: String, CaseIterable, Identifiable {
    /// The coach's family: the pieces with dot eyes and small knitted accessories.
    case family
    /// Storybook heroes: a jolly king, a queen with a sceptre, a castle golem, a monk, the
    /// knight in the coach's scarf, a pawn with a shield.
    case heroes

    var id: String { rawValue }

    var title: String {
        switch self {
        case .family: String(localized: "Coach's family", comment: "Character piece style")
        case .heroes: String(localized: "Heroes", comment: "Character piece style")
        }
    }

    var folder: String { "Characters/\(rawValue.capitalized)" }
}

enum PieceLook {
    /// "wk", "bp": colour and kind as the asset files name them.
    static func code(_ piece: Piece) -> String {
        "\(piece.color.rawValue)\(piece.kind == .pawn ? "p" : piece.kind.rawValue.lowercased())"
    }

    /// The image for `piece` in the player's chosen look: the character style while character
    /// pieces are on, else the set.
    static func asset(_ piece: Piece, set: PieceSet, characters: PieceCharacters?) -> String {
        asset(code: code(piece), set: set, characters: characters)
    }

    static func asset(code: String, set: PieceSet, characters: PieceCharacters?) -> String {
        "\(characters?.folder ?? set.folder)/\(code)"
    }
}
