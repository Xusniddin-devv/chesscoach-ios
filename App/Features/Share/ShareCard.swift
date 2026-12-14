import SwiftUI
import ChessCore

// The share card: a 1080 × 1350 image in the app's own look, the same as the web's
// (features/share/shareCard.ts): charcoal, the ChessC icon and name, the mode in small type, the
// number in orange mono, one line, a stone board with the position, the coach beside it, and the
// site. Flat fills only. Rendered with ImageRenderer and sent through ShareLink.

/// The words on a share card: a headline number, one line under it and a small label.
struct ShareWords: Equatable {
    /// The big number: "84%", "7/10", "23".
    var headline: String
    /// What it is: "accuracy vs Rookie Ron".
    var line: String
    /// Top right, small: the mode.
    var label: String

    /// The message beside the shared image.
    var message: String { "\(headline) \(line)" }
}

enum ShareText {
    /// The site on the card and in the message.
    static let host = "chessc.uz"
    static let url = URL(string: "https://chessc.uz")!

    /// "84%" · "accuracy vs Rookie Ron".
    static func review(accuracy: Double, opponent: String) -> ShareWords {
        ShareWords(headline: "\(Int(accuracy.rounded()))%",
                   line: String(localized: "accuracy vs \(opponent)", comment: "Share card: under the accuracy, the opponent's name"),
                   label: String(localized: "Game review"))
    }

    /// "23" · "puzzles in 3 minutes".
    static func rush(score: Int) -> ShareWords {
        ShareWords(headline: String(score),
                   line: score == 1 ? String(localized: "puzzle in 3 minutes") : String(localized: "puzzles in 3 minutes"),
                   label: String(localized: "Puzzle Rush"))
    }

    /// A finished challenge: "25–23" · "beat Aziz" / "lost to Aziz" / "tied with Aziz".
    static func challenge(mine: Int, theirs: Int, name: String?, rush: Bool) -> ShareWords {
        let who = name ?? String(localized: "a friend", comment: "Share card: the opponent of a challenge without a name")
        let line = switch Challenge.outcome(mine: mine, theirs: theirs) {
        case .won: String(localized: "beat \(who)", comment: "Share card: a challenge won against a friend's name")
        case .lost: String(localized: "lost to \(who)", comment: "Share card: a challenge lost to a friend's name")
        case .tied: String(localized: "tied with \(who)", comment: "Share card: a challenge tied with a friend's name")
        }
        return ShareWords(headline: "\(mine)–\(theirs)", line: line,
                          label: rush ? String(localized: "Puzzle Rush") : String(localized: "Puzzle challenge"))
    }
}

/// What a card shows: the words and, when there is one, a position.
struct ShareCardSpec: Equatable {
    var words: ShareWords
    var fen: String?
    var orientation: Piece.Color = .white
}

/// The card at its real size (1080 × 1350 points, rendered at scale 1).
struct ShareCardView: View {
    let spec: ShareCardSpec

    static let size = CGSize(width: 1080, height: 1350)
    private let m: CGFloat = 80

    var body: some View {
        ZStack(alignment: .topLeading) {
            DS.Color.background
            VStack(alignment: .leading, spacing: 0) {
                brandRow
                Text(spec.words.headline)
                    .font(.system(size: 236, weight: .bold, design: .monospaced))
                    .foregroundStyle(DS.Color.accent)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    .padding(.leading, -6)
                    .padding(.top, 60)
                Text(spec.words.line)
                    .font(.system(size: 50, weight: .semibold))
                    .foregroundStyle(DS.Color.text)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 4)
                Spacer(minLength: 40)
                boardAndCoach
                Text(ShareText.host)
                    .font(.system(size: 36, weight: .semibold))
                    .foregroundStyle(DS.Color.textSecondary)
                    .padding(.top, 40)
            }
            .padding(m)
        }
        .frame(width: Self.size.width, height: Self.size.height)
        .environment(\.colorScheme, .dark)
    }

    private var brandRow: some View {
        HStack(spacing: 24) {
            Image("BrandIcon")
                .resizable()
                .frame(width: 88, height: 88)
                .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
            Text(verbatim: "ChessC")
                .font(.system(size: 46, weight: .bold))
                .foregroundStyle(DS.Color.text)
            Spacer(minLength: 24)
            Text(spec.words.label)
                .font(.system(size: 34, weight: .semibold))
                .foregroundStyle(DS.Color.textSecondary)
                .lineLimit(1)
        }
    }

    private var boardAndCoach: some View {
        HStack(alignment: .bottom, spacing: 10) {
            if let fen = spec.fen {
                ShareBoard(fen: fen, orientation: spec.orientation)
                    .frame(width: 600, height: 600)
            }
            Spacer(minLength: 0)
            Image(CoachPose.pleased.asset)
                .resizable()
                .aspectRatio(contentMode: .fit)
                .frame(width: 300, height: 300)
        }
    }
}

/// The stone board in classic pieces, whatever look the player picked (the brand board).
private struct ShareBoard: View {
    let fen: String
    let orientation: Piece.Color

    var body: some View {
        GeometryReader { geo in
            let side = min(geo.size.width, geo.size.height)
            let cell = side / 8
            ZStack(alignment: .topLeading) {
                Canvas { context, _ in
                    for rank in 0..<8 {
                        for file in 0..<8 {
                            let light = (rank + file) % 2 == 0
                            let rect = CGRect(x: CGFloat(file) * cell, y: CGFloat(rank) * cell, width: cell + 0.5, height: cell + 0.5)
                            context.fill(Path(rect), with: .color(light ? DS.Color.boardLight : DS.Color.boardDark))
                        }
                    }
                }
                ForEach(Array((Position(fen: fen)?.pieces ?? []).enumerated()), id: \.offset) { _, piece in
                    let rect = BoardGeometry.rect(for: piece.square, orientation: orientation, side: side)
                    Image(PieceImage.assetName(piece))
                        .resizable()
                        .frame(width: cell, height: cell)
                        .position(x: rect.midX, y: rect.midY)
                }
            }
            .frame(width: side, height: side)
            .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
            .frame(maxHeight: .infinity, alignment: .bottom)
        }
        .aspectRatio(1, contentMode: .fit)
    }
}

/// The card as a PNG for the share sheet.
struct ShareCardImage: Transferable {
    let spec: ShareCardSpec

    @MainActor
    static func png(_ spec: ShareCardSpec) -> Data? {
        let renderer = ImageRenderer(content: ShareCardView(spec: spec))
        renderer.scale = 1
        renderer.proposedSize = ProposedViewSize(ShareCardView.size)
        return renderer.uiImage?.pngData()
    }

    static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(exportedContentType: .png) { card in
            guard let data = await png(card.spec) else { throw CocoaError(.fileWriteUnknown) }
            return data
        }
        .suggestedFileName("chessc.png")
    }
}

/// "Share": the card through the system share sheet, with the words and the site as the text.
struct ShareCardButton<Label: View>: View {
    let spec: ShareCardSpec
    @ViewBuilder let label: () -> Label

    var body: some View {
        ShareLink(item: ShareCardImage(spec: spec),
                  message: Text(verbatim: "\(spec.words.message) \(ShareText.url.absoluteString)"),
                  preview: SharePreview(spec.words.message, image: Image("BrandIcon"))) {
            label()
        }
        #if DEBUG
        // `-debugShareCard YES`: writes the card to Documents/share-card.png (screenshots).
        .task(id: spec.words) {
            guard UserDefaults.standard.bool(forKey: "debugShareCard"), let data = ShareCardImage.png(spec) else { return }
            let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            try? data.write(to: dir.appendingPathComponent("share-card.png"))
        }
        #endif
    }
}
