import SwiftUI
import ChessCore

/// Settings' board look: a row of board styles and a row of piece sets, each tile drawn with
/// the real art, then the character switch (it stands in for the piece set while on).
struct BoardLookPicker: View {
    @AppStorage(Pref.boardTheme) private var theme = BoardTheme.stone
    @AppStorage(Pref.pieceSet) private var set = PieceSet.classic
    @AppStorage(Pref.characters) private var characterSwitch = Pref.Default.characters
    @AppStorage(Pref.characterSet) private var characterStyle = PieceCharacters.family

    private static let tile: CGFloat = 72

    private var characters: PieceCharacters? { characterSwitch ? characterStyle : nil }

    var body: some View {
        VStack(alignment: .leading, spacing: DS.Spacing.m) {
            row(String(localized: "Board", comment: "Settings: board style row")) {
                ForEach(BoardTheme.allCases) { option in
                    choice(option.title, selected: option == theme) {
                        BoardSwatch(theme: option, set: set, characters: characters)
                    } action: { theme = option }
                }
            }
            row(String(localized: "Characters", comment: "Settings: character pieces row")) {
                ForEach(PieceCharacters.allCases) { option in
                    choice(option.title, selected: characters == option) {
                        BoardSwatch(theme: theme, set: set, characters: option)
                    } action: {
                        characterStyle = option
                        characterSwitch = true
                    }
                }
            }
            row(String(localized: "Pieces", comment: "Settings: piece set row")) {
                ForEach(PieceSet.allCases) { option in
                    choice(option.title, selected: characters == nil && option == set) {
                        BoardSwatch(theme: theme, set: option, characters: nil)
                    } action: {
                        set = option
                        characterSwitch = false
                    }
                }
            }
        }
        .padding(.horizontal, DS.Spacing.m)
        .padding(.vertical, DS.Spacing.sm)
    }

    private func row(_ title: String, @ViewBuilder content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: DS.Spacing.s) {
            Text(title).font(DS.Font.body).foregroundStyle(DS.Color.text)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: DS.Spacing.sm) { content() }
            }
        }
    }

    private func choice(_ title: String, selected: Bool, @ViewBuilder preview: () -> some View,
                        action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: DS.Spacing.xs) {
                preview()
                    .frame(width: Self.tile, height: Self.tile)
                    .clipShape(RoundedRectangle(cornerRadius: DS.Radius.small))
                    .overlay {
                        RoundedRectangle(cornerRadius: DS.Radius.small + 3)
                            .strokeBorder(selected ? DS.Color.accent : .clear, lineWidth: 2)
                            .padding(-4)
                    }
                    .padding(4)
                Text(title)
                    .font(DS.Font.caption)
                    .foregroundStyle(selected ? DS.Color.text : DS.Color.textSecondary)
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// A 2 × 2 corner of a board in `theme` with a knight and a pawn of each colour.
private struct BoardSwatch: View {
    let theme: BoardTheme
    let set: PieceSet
    let characters: PieceCharacters?

    private static let pieces: [(Piece.Kind, Piece.Color)] = [(.knight, .black), (.pawn, .black), (.pawn, .white), (.knight, .white)]

    var body: some View {
        GeometryReader { geo in
            let cell = geo.size.width / 2
            ZStack(alignment: .topLeading) {
                Canvas { context, size in
                    // The top-left 2 × 2 of the board image (a8 b8 / a7 b7), at 4× so it fills.
                    if let texture = theme.texture {
                        context.draw(Image(texture).resizable(), in: CGRect(x: 0, y: 0, width: size.width * 4, height: size.height * 4))
                    } else {
                        for index in 0..<4 {
                            let rect = CGRect(x: CGFloat(index % 2) * cell, y: CGFloat(index / 2) * cell, width: cell, height: cell)
                            let light = (index % 2 + index / 2).isMultiple(of: 2)
                            context.fill(Path(rect), with: .color(light ? theme.light : theme.dark))
                        }
                    }
                }
                ForEach(0..<4, id: \.self) { index in
                    let (kind, color) = Self.pieces[index]
                    Image(PieceLook.asset(Piece(kind, color: color, square: .a1), set: set, characters: characters))
                        .resizable()
                        .interpolation(.high)
                        .aspectRatio(contentMode: .fit)
                        .frame(width: cell, height: cell)
                        .offset(x: CGFloat(index % 2) * cell, y: CGFloat(index / 2) * cell)
                }
            }
        }
        .accessibilityHidden(true)
    }
}
