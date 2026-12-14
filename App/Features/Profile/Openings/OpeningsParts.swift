import SwiftUI
import ChessCore
import StockfishKit

// Your openings (the web's features/repertoire): what the player's own games say about their
// openings, as White and as Black. Parts shared by You (a section) and the Openings page:
// insight lines, an opening row with its score, the main line, and a weak line with its drill.

/// Both colours' repertoires and the insights over them.
struct RepertoireData {
    let white: Repertoire
    let black: Repertoire
    let insights: [Repertoire.Insight]

    init(snapshots: [GameSnapshot]) {
        white = Repertoire.build(snapshots, color: .white)
        black = Repertoire.build(snapshots, color: .black)
        insights = Repertoire.insights([white, black])
    }

    func repertoire(_ color: Piece.Color) -> Repertoire { color == .white ? white : black }
    var isEmpty: Bool { white.tally.games + black.tally.games == 0 }
    /// The colour with more games.
    var main: Repertoire { white.tally.games >= black.tally.games ? white : black }

    /// The most played openings of both colours.
    func topOpenings(_ n: Int) -> [OpeningLine] {
        Array((white.openings + black.openings)
            .sorted { ($0.tally.games, -$0.tally.score) > ($1.tally.games, -$1.tally.score) }
            .prefix(n))
    }

    /// The weak spot seen in most games.
    var topWeakSpot: WeakSpot? {
        (white.weakSpots + black.weakSpots).max { $0.games < $1.games }
    }
}

enum OpeningWords {
    static func side(_ color: Piece.Color) -> String {
        color == .white ? String(localized: "White") : String(localized: "Black")
    }

    /// "6.d4" / "6…Nf6".
    static func move(_ number: Int, _ color: Piece.Color, _ san: String) -> String {
        "\(number)\(color == .white ? "." : "…")\(san)"
    }

    /// "1.e4 e5 2.Nf3 Nc6".
    static func line(_ sans: [String]) -> String {
        sans.enumerated().map { i, san in i % 2 == 0 ? "\(i / 2 + 1).\(san)" : san }.joined(separator: " ")
    }

    static func games(_ n: Int) -> String {
        n == 1 ? String(localized: "1 game") : String(localized: "\(n) games", comment: "Number of games")
    }

    /// One insight as a sentence and a short detail.
    static func insight(_ insight: Repertoire.Insight) -> (text: String, detail: String?) {
        switch insight {
        case .losesMost(let color, let o):
            return (color == .white ? String(localized: "You lose most in the \(o.name) as White")
                                    : String(localized: "You lose most in the \(o.name) as Black"),
                    String(localized: "\(o.tally.losses) of \(o.tally.games) lost"))
        case .bestIn(let color, let o):
            return (color == .white ? String(localized: "Your best: the \(o.name) as White")
                                    : String(localized: "Your best: the \(o.name) as Black"),
                    "\(o.tally.score)%")
        case .costsMost(_, let spot):
            let text = spot.opening.map {
                String(localized: "Move \(spot.moveNumber) of the \(Repertoire.family($0.name)) costs you most")
            } ?? String(localized: "Move \(spot.moveNumber) costs you most")
            return (text, String(localized: "\(move(spot.moveNumber, spot.color, spot.played.san)) in \(spot.games) games",
                                 comment: "A move, then the number of games it was played in"))
        case .leavesBook(let color, let n):
            return (color == .white ? String(localized: "You leave the book at move \(n) as White")
                                    : String(localized: "You leave the book at move \(n) as Black"), nil)
        }
    }
}

/// A square in the side's colour: which side an opening row is about.
struct SideMark: View {
    let color: Piece.Color

    var body: some View {
        RoundedRectangle(cornerRadius: 3)
            .fill(color == .white ? DS.Color.boardLight : DS.Color.ink)
            .overlay {
                if color == .black { RoundedRectangle(cornerRadius: 3).strokeBorder(DS.Color.boardDark, lineWidth: 1.5) }
            }
            .frame(width: 12, height: 12)
            .accessibilityLabel(OpeningWords.side(color))
    }
}

/// Score as a mono percentage beside a thin bar.
struct ScoreMeter: View {
    let tally: ChessCore.Tally

    var body: some View {
        HStack(spacing: 8) {
            Text(verbatim: "\(tally.score)%")
                .font(.system(size: 14, weight: .medium, design: .monospaced))
                .foregroundStyle(DS.Color.text)
                .frame(width: 44, alignment: .trailing)
            Capsule().fill(DS.Color.surface2)
                .frame(width: 56, height: 6)
                .overlay(alignment: .leading) {
                    Capsule().fill(DS.Color.accent).frame(width: 56 * CGFloat(tally.score) / 100, height: 6)
                }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Score \(tally.score)%"))
    }
}

struct OpeningRow: View {
    let line: OpeningLine
    var locked = false

    var body: some View {
        HStack(spacing: DS.Spacing.sm) {
            SideMark(color: line.color)
            Text(line.name)
                .font(DS.Font.body.weight(.medium))
                .foregroundStyle(locked ? .clear : DS.Color.text)
                .lineLimit(1)
                .background(locked ? DS.Color.surface2 : .clear, in: RoundedRectangle(cornerRadius: 4))
                .redacted(reason: locked ? .placeholder : [])
            Spacer(minLength: DS.Spacing.s)
            Text(OpeningWords.games(line.tally.games))
                .font(DS.Font.footnote)
                .foregroundStyle(DS.Color.textSecondary)
                .fixedSize()
            if locked {
                Capsule().fill(DS.Color.surface2).frame(width: 108, height: 6)
            } else {
                ScoreMeter(tally: line.tally)
            }
        }
        .padding(.vertical, 10)
        .accessibilityElement(children: locked ? .ignore : .combine)
    }
}

/// The most played line from the start, its opening, games and score.
struct TopLine: View {
    let rep: Repertoire
    var plies = 6

    var body: some View {
        let line = rep.root.mainLine(plies: plies)
        if let last = line.last {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: DS.Spacing.s) {
                    SideMark(color: rep.color)
                    Text(rep.color == .white ? "Your main line as White" : "Your main line as Black")
                        .font(DS.Font.subheadline.weight(.semibold))
                        .foregroundStyle(DS.Color.textSecondary)
                }
                Text(verbatim: OpeningWords.line(line.map(\.san)))
                    .font(.system(size: 17, weight: .medium, design: .monospaced))
                    .foregroundStyle(DS.Color.text)
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: DS.Spacing.sm) {
                    if let opening = last.opening {
                        Text(opening.name).lineLimit(1)
                    }
                    Spacer(minLength: 0)
                    Text(OpeningWords.games(last.tally.games)).fixedSize()
                    ScoreMeter(tally: last.tally)
                }
                .font(DS.Font.footnote)
                .foregroundStyle(DS.Color.textSecondary)
            }
        }
    }
}

struct InsightLine: View {
    let insight: Repertoire.Insight
    var big = false

    var body: some View {
        let words = OpeningWords.insight(insight)
        VStack(alignment: .leading, spacing: 2) {
            Text(words.text)
                .font(.system(size: big ? 20 : 16, weight: big ? .bold : .semibold))
                .tracking(big ? -0.3 : 0)
                .foregroundStyle(DS.Color.text)
                .fixedSize(horizontal: false, vertical: true)
            if let detail = words.detail {
                Text(detail)
                    .font(.system(size: 14))
                    .foregroundStyle(DS.Color.textSecondary)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

/// A weak line: the position after the player's move, what they played, and the drill.
struct WeakLineCard: View {
    let spot: WeakSpot
    var size: CGFloat = 112
    let onDrill: (WeakSpot) -> Void

    var body: some View {
        let after = Rules.apply(uci: spot.played.uci, to: spot.fen)?.fenAfter ?? spot.fen
        let mistake = spot.kind == .mistake
        let label = OpeningWords.move(spot.moveNumber, spot.color, spot.played.san)
        HStack(alignment: .top, spacing: 14) {
            MiniBoardView(fen: after,
                          highlight: mistake ? Square(String(spot.played.uci.dropFirst(2).prefix(2))) : nil,
                          badge: mistake ? .mistake : nil, orientation: spot.color)
                .frame(width: size, height: size)
            VStack(alignment: .leading, spacing: 4) {
                Text(spot.opening.map { Repertoire.family($0.name) } ?? String(localized: "Your line"))
                    .font(DS.Font.headline)
                    .foregroundStyle(DS.Color.text)
                    .fixedSize(horizontal: false, vertical: true)
                Text(context(label: label, mistake: mistake))
                    .font(DS.Font.subheadline)
                    .foregroundStyle(DS.Color.textSecondary)
                    .fixedSize(horizontal: false, vertical: true)
                // Same small chunky pill as "Fix it" on the habit cards.
                Button { onDrill(spot) } label: {
                    Text("Drill it")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(DS.Color.onAccent)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 9)
                        .background(DS.Color.accent, in: RoundedRectangle(cornerRadius: 11))
                        .background(alignment: .bottom) {
                            RoundedRectangle(cornerRadius: 11).fill(DS.Color.accentPressed).offset(y: 3)
                        }
                }
                .buttonStyle(.plain)
                .padding(.top, 6)
                    .accessibilityIdentifier("openings.drill")
            }
            Spacer(minLength: 0)
        }
        .padding(14)
        .background(DS.Color.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }

    private func context(label: String, mistake: Bool) -> String {
        if mistake {
            return spot.games == 1 ? String(localized: "\(label) went wrong · 1 game")
                                   : String(localized: "\(label) went wrong · \(spot.games) games")
        }
        return spot.losses == 1 ? String(localized: "\(label) left the book · 1 loss")
                                : String(localized: "\(label) left the book · \(spot.losses) losses")
    }
}

// MARK: Drill

/// What a drill needs: the weak spot's line, its fix (the engine finds one when the review
/// didn't keep it) and the move played there.
struct DrillRequest: Identifiable {
    let spot: WeakSpot
    var id: String { spot.id }
}

/// Builds the drill lesson (asking the engine for the fix if needed), then plays it in the
/// lesson player. A line that can't be drilled says so.
struct DrillView: View {
    let request: DrillRequest
    @Environment(\.dismiss) private var dismiss
    @State private var lesson: Lesson?
    @State private var failed = false

    var body: some View {
        Group {
            if let lesson {
                LessonView(lesson: lesson, onNext: nil)
            } else if failed {
                VStack(alignment: .leading, spacing: DS.Spacing.m) {
                    RushCloseButton(label: String(localized: "Close")) { dismiss() }
                        .padding(.horizontal, -DS.Spacing.m)
                    Text("This line can't be drilled. Try another.")
                        .font(DS.Font.body)
                        .foregroundStyle(DS.Color.textSecondary)
                    Spacer()
                }
                .padding(.horizontal, DS.Spacing.m)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(DS.Color.background.ignoresSafeArea())
            } else {
                ProgressView()
                    .tint(DS.Color.textSecondary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(DS.Color.background.ignoresSafeArea())
            }
        }
        .holdsEngine()
        .task {
            guard lesson == nil, !failed else { return }
            let spot = request.spot
            var fix = spot.fix?.line ?? []
            if fix.isEmpty {
                let result = try? await StockfishEngine.shared.analyze(
                    AnalysisRequest(startFen: Rules.startFen, moves: spot.path, depth: 16, multiPV: 1))
                fix = result?.lines.first?.pv ?? result.map { [$0.bestMove] } ?? []
            }
            let title = OpeningBook.deepest(startFen: Rules.startFen, moves: spot.path).map { Repertoire.family($0.name) }
                ?? String(localized: "Your line")
            let summary = spot.color == .white ? String(localized: "Play your White moves. Then fix the spot.")
                                               : String(localized: "Play your Black moves. Then fix the spot.")
            lesson = RepertoireDrill.lesson(color: spot.color, path: spot.path, fix: fix, played: spot.played.uci,
                                            title: title, summary: summary) { played in
                played.map { String(localized: "You played **\($0)** here. Find better.", comment: "A move in SAN") }
                    ?? String(localized: "Here you left the book. Find the best move.")
            }
            failed = lesson == nil
        }
    }
}
