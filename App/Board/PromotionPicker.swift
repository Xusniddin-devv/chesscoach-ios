import SwiftUI
import ChessCore

/// Sheet content for choosing a promotion piece. Shows the four pieces of the mover's
/// colour on a strip of board squares; there is no default choice (never auto-queen).
/// Presented as a system sheet, which is Liquid Glass on iOS 26.
struct PromotionPicker: View {
    let color: Piece.Color
    let onPick: (Piece.Kind) -> Void

    static let kinds: [Piece.Kind] = [.queen, .rook, .bishop, .knight]
    static let tile: CGFloat = 72
    /// Sheet height that fits the label and the strip.
    static let sheetHeight: CGFloat = 176

    var body: some View {
        VStack(alignment: .leading, spacing: DS.Spacing.sm) {
            Text("PROMOTE TO")
                .font(DS.Font.label)
                .tracking(DS.Font.labelTracking)
                .foregroundStyle(DS.Color.textSecondary)
            HStack(spacing: 0) {
                ForEach(Array(Self.kinds.enumerated()), id: \.element) { index, kind in
                    Button { onPick(kind) } label: {
                        PieceImage(piece: Piece(kind, color: color, square: .a1))
                            .padding(DS.Spacing.xs)
                            .frame(width: Self.tile, height: Self.tile)
                            .background(index.isMultiple(of: 2) ? BoardTheme.current.light : BoardTheme.current.dark)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Self.name(kind))
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: DS.Radius.small))
        }
        .padding(DS.Spacing.m)
        .frame(maxWidth: .infinity)
    }

    static func name(_ kind: Piece.Kind) -> String {
        switch kind {
        case .queen: String(localized: "Queen", comment: "Chess piece")
        case .rook: String(localized: "Rook", comment: "Chess piece")
        case .bishop: String(localized: "Bishop", comment: "Chess piece")
        case .knight: String(localized: "Knight", comment: "Chess piece")
        case .king: String(localized: "King", comment: "Chess piece")
        case .pawn: String(localized: "Pawn", comment: "Chess piece")
        }
    }

    /// "White queen": the colour and the piece as one phrase (not glued from two words, so
    /// each language can inflect and order them). Used by VoiceOver labels.
    static func name(_ kind: Piece.Kind, color: Piece.Color) -> String {
        switch (color, kind) {
        case (.white, .king): String(localized: "White king")
        case (.white, .queen): String(localized: "White queen")
        case (.white, .rook): String(localized: "White rook")
        case (.white, .bishop): String(localized: "White bishop")
        case (.white, .knight): String(localized: "White knight")
        case (.white, .pawn): String(localized: "White pawn")
        case (.black, .king): String(localized: "Black king")
        case (.black, .queen): String(localized: "Black queen")
        case (.black, .rook): String(localized: "Black rook")
        case (.black, .bishop): String(localized: "Black bishop")
        case (.black, .knight): String(localized: "Black knight")
        case (.black, .pawn): String(localized: "Black pawn")
        }
    }

    /// UCI promotion suffix.
    static func suffix(_ kind: Piece.Kind) -> String {
        switch kind {
        case .queen: "q"
        case .rook: "r"
        case .bishop: "b"
        case .knight: "n"
        case .king, .pawn: ""
        }
    }
}
