import SwiftUI
import ChessCore

// Pieces of Pro games shared by its screens and Home: photos, the Live mark, the quiet
// offline line, a board row (both players, ratings, federations, score), an event row, the
// match scoreboard, and opening a game in Review.

/// Where Pro games' pages go in Home's navigation stack.
enum ProRoute: Hashable {
    case games
    case event(tourId: String, roundId: String?)
    case headToHead(H2HPlayer, H2HPlayer)
}

// MARK: Photos

/// A player's photo (Lichess / FIDE), square with the avatar tiles' corners; the king tile
/// while it loads or when there is none.
struct PlayerPhoto: View {
    let url: URL?
    var size: CGFloat = 32

    var body: some View {
        AsyncImage(url: url, transaction: Transaction(animation: .easeOut(duration: 0.2))) { phase in
            if let image = phase.image {
                image.resizable().aspectRatio(contentMode: .fill)
                    .frame(width: size, height: size)
                    .background(DS.Color.boardDark)
                    .clipShape(RoundedRectangle(cornerRadius: AvatarTile.radius(size)))
            } else {
                AvatarImage(asset: RatingTier.king.avatarAsset, size: size)
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

/// "GM" before a name: small, semibold, accent.
struct ChessTitle: View {
    let title: String?

    var body: some View {
        if let title {
            Text(verbatim: title)
                .font(DS.Font.caption.weight(.bold))
                .foregroundStyle(DS.Color.accent)
        }
    }
}

// MARK: Live and offline

/// A red dot and "Live".
struct LiveMark: View {
    var body: some View {
        HStack(spacing: 4) {
            Circle().fill(DS.Color.danger).frame(width: 7, height: 7)
            Text("Live", comment: "A broadcast or game being played right now")
                .font(DS.Font.caption.weight(.semibold))
                .foregroundStyle(DS.Color.danger)
        }
        .accessibilityElement(children: .combine)
    }
}

/// "Offline · from 14:05" over a kept copy, a retry line when there is nothing to show;
/// nothing while the answer is fresh.
struct ProNotice<T: Sendable>: View {
    let load: ProLoad<T>

    var body: some View {
        if load.failed {
            line(String(localized: "Pro games need a connection."))
        } else if load.stale, !load.loading, let fetched = load.fetched {
            if Date.now.timeIntervalSince(fetched) < 120 {
                // Read just now, but some events didn't answer (the broadcast source was busy).
                line(String(localized: "Some games didn't load."))
            } else {
                line(String(localized: "Offline · from \(fetched.formatted(date: .omitted, time: .shortened))",
                            comment: "Shown over pro games kept on the phone; the time they were loaded"))
            }
        }
    }

    private func line(_ text: String) -> some View {
        HStack(spacing: DS.Spacing.s) {
            Text(text)
                .font(DS.Font.footnote)
                .foregroundStyle(DS.Color.textSecondary)
            Spacer(minLength: 0)
            Button {
                Task { await load.load() }
            } label: {
                Text("Retry")
                    .font(DS.Font.footnote.weight(.semibold))
                    .foregroundStyle(DS.Color.accent)
            }
            .buttonStyle(.plain)
        }
        .padding(.vertical, DS.Spacing.s)
    }
}

// MARK: Boards

/// A player's score in a finished game: "1", "0", "½".
func proScore(_ result: GameResult, _ color: Piece.Color) -> String? {
    switch result {
    case .ongoing: nil
    case .draw: "½"
    case .whiteWins: color == .white ? "1" : "0"
    case .blackWins: color == .black ? "1" : "0"
    }
}

/// One board as a row: White over Black, each with a colour swatch, title, name, rating and
/// federation, and their score on the right (a spinner while it opens). The event line above.
struct ProGameRowView: View {
    let white: ProSide
    let black: ProSide
    let result: GameResult
    let live: Bool
    var meta: String?
    var busy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if live || meta != nil {
                HStack(spacing: DS.Spacing.s) {
                    if live { LiveMark() }
                    if let meta {
                        Text(verbatim: meta)
                            .font(DS.Font.caption)
                            .foregroundStyle(DS.Color.textSecondary)
                            .lineLimit(1)
                    }
                }
            }
            HStack(spacing: DS.Spacing.sm) {
                VStack(alignment: .leading, spacing: 4) {
                    line(white, .white)
                    line(black, .black)
                }
                if busy {
                    ProgressView().controlSize(.small).tint(DS.Color.textSecondary)
                }
            }
        }
        .padding(.vertical, DS.Spacing.sm)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private func line(_ side: ProSide, _ color: Piece.Color) -> some View {
        let score = live ? nil : proScore(result, color)
        return HStack(spacing: 6) {
            RoundedRectangle(cornerRadius: 2)
                .fill(color == .white ? DS.Color.boardLight : DS.Color.ink)
                .overlay(RoundedRectangle(cornerRadius: 2).stroke(DS.Color.surface2, lineWidth: 1))
                .frame(width: 10, height: 10)
            ChessTitle(title: side.title)
            Text(verbatim: side.displayName)
                .font(DS.Font.subheadline.weight(score == "1" ? .semibold : .regular))
                .foregroundStyle(DS.Color.text)
                .lineLimit(1)
            if let rating = side.rating {
                Text(verbatim: "\(rating)")
                    .font(DS.Font.caption.monospacedDigit())
                    .foregroundStyle(DS.Color.textSecondary)
            }
            if let fed = side.fed {
                Text(verbatim: fed)
                    .font(.system(.caption2))
                    .foregroundStyle(DS.Color.textSecondary)
            }
            Spacer(minLength: DS.Spacing.s)
            if let score {
                Text(verbatim: score)
                    .font(DS.Font.subheadline.monospacedDigit().weight(.semibold))
                    .foregroundStyle(score == "1" ? DS.Color.text : DS.Color.textSecondary)
                    .frame(minWidth: 14, alignment: .trailing)
            }
        }
    }
}

/// Rows separated by hairlines, no card around each.
struct ProList<Data: RandomAccessCollection, Row: View>: View where Data.Element: Identifiable {
    let items: Data
    @ViewBuilder let row: (Data.Element) -> Row

    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                if index > 0 { Rectangle().fill(DS.Color.surface2).frame(height: 1) }
                row(item)
            }
        }
    }
}

// MARK: Events

/// One broadcast: its picture, name, the current round, where and when; "Live" while a round
/// is on.
struct ProEventRow: View {
    let entry: BroadcastEntry

    var body: some View {
        HStack(spacing: DS.Spacing.sm) {
            AsyncImage(url: entry.tour.image.flatMap(URL.init(string:))) { phase in
                if let image = phase.image {
                    image.resizable().aspectRatio(contentMode: .fill)
                } else {
                    DS.Color.surface2
                }
            }
            .frame(width: 88, height: 44)
            .clipShape(RoundedRectangle(cornerRadius: DS.Radius.small))
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(verbatim: entry.tour.name)
                    .font(DS.Font.subheadline.weight(.semibold))
                    .foregroundStyle(DS.Color.text)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                HStack(spacing: 6) {
                    if entry.round.ongoing { LiveMark() }
                    Text(verbatim: line)
                        .font(DS.Font.caption)
                        .foregroundStyle(DS.Color.textSecondary)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 0)
            IconImage("forward", size: 12).foregroundStyle(DS.Color.textSecondary)
        }
        .padding(.vertical, DS.Spacing.sm)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private var line: String {
        let when = entry.round.ongoing ? nil
            : (entry.round.finishedAt ?? entry.round.startsAt).map { $0.formatted(.dateTime.day().month(.abbreviated)) }
        return [entry.round.name, entry.tour.location, when].compactMap { $0 }.joined(separator: " · ")
    }
}

// MARK: Match scoreboard

/// Two players side by side, each with photo, name, federation and rating, the big points and
/// wins; draws and games in the middle. The World Championship card and head-to-head use it.
struct MatchScoreboard<Accessory: View>: View {
    let a: ProSide
    let b: ProSide
    let score: H2HScore
    let games: Int
    var searching = false
    @ViewBuilder var accessory: (Bool) -> Accessory

    var body: some View {
        HStack(alignment: .top, spacing: DS.Spacing.s) {
            side(a, points: score.aPoints, other: score.bPoints, wins: score.aWins, isA: true)
            VStack(spacing: 4) {
                if searching && games == 0 {
                    ProgressView().controlSize(.small).tint(DS.Color.textSecondary)
                    Text("Searching broadcasts…")
                        .font(DS.Font.caption)
                        .foregroundStyle(DS.Color.textSecondary)
                        .multilineTextAlignment(.center)
                } else {
                    Text(score.draws == 1 ? String(localized: "1 draw") : String(localized: "\(score.draws) draws"))
                        .font(DS.Font.subheadline.weight(.semibold))
                        .foregroundStyle(DS.Color.text)
                    Text(games == 1 ? String(localized: "1 game", comment: "Games between two players")
                         : String(localized: "\(games) games", comment: "Games between two players"))
                        .font(DS.Font.caption)
                        .foregroundStyle(DS.Color.textSecondary)
                }
            }
            .frame(maxWidth: 96)
            .padding(.top, 86)
            side(b, points: score.bPoints, other: score.aPoints, wins: score.bWins, isA: false)
        }
    }

    private func side(_ p: ProSide, points: Double, other: Double, wins: Int, isA: Bool) -> some View {
        VStack(spacing: 4) {
            PlayerPhoto(url: p.photo.flatMap(URL.init(string:)), size: 64)
                .padding(.bottom, 4)
            // Title on its own line so a long surname keeps the whole width (SE included).
            ChessTitle(title: p.title)
            Text(verbatim: p.shortName)
                .font(DS.Font.subheadline.weight(.semibold))
                .foregroundStyle(DS.Color.text)
                .multilineTextAlignment(.center)
                .lineLimit(2)
                .minimumScaleFactor(0.8)
                .fixedSize(horizontal: false, vertical: true)
            Text(verbatim: [p.fed, p.rating.map(String.init)].compactMap { $0 }.joined(separator: " · "))
                .font(DS.Font.caption.monospacedDigit())
                .foregroundStyle(DS.Color.textSecondary)
            Text(verbatim: searching && games == 0 ? "–" : HeadToHead.points(points))
                .font(.system(size: 44, weight: .heavy, design: .rounded))
                .monospacedDigit()
                .foregroundStyle(points > other ? DS.Color.accent : DS.Color.text)
                .contentTransition(.numericText())
            Text(wins == 1 ? String(localized: "1 win") : String(localized: "\(wins) wins"))
                .font(DS.Font.caption)
                .foregroundStyle(DS.Color.textSecondary)
                .opacity(searching && games == 0 ? 0 : 1)
            accessory(isA)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
    }
}

extension MatchScoreboard where Accessory == EmptyView {
    init(a: ProSide, b: ProSide, score: H2HScore, games: Int, searching: Bool = false) {
        self.init(a: a, b: b, score: score, games: games, searching: searching) { _ in EmptyView() }
    }
}

// MARK: Opening a game

/// A pro game to show in Review; `guessFirst` opens Guess the move once it's analysed.
struct OpenedProGame: Hashable, Identifiable {
    let game: ProGame
    var guessFirst = false
    /// The ply Review opens at (a master game: where the position came up).
    var startPly: Int? = nil
    var id: String { game.id }
}

/// Opens boards in Review: fetches the game's PGN (or the copy kept from before), then pushes.
@MainActor @Observable
final class ProOpener {
    /// The board being fetched.
    private(set) var busy: String?
    /// The board that couldn't be opened (offline, never opened before).
    private(set) var failed: String?
    var opened: OpenedProGame?

    func open(_ row: ProGameRow, side: Piece.Color = .white, tourId: String?, roundName: String?, live: Bool) async {
        guard busy == nil else { return }
        busy = row.id
        failed = nil
        let game = await ProService.shared.api.open(row, side: side, tourId: tourId, roundName: roundName, live: live)
        busy = nil
        if let game { opened = OpenedProGame(game: game) } else { failed = row.id }
    }

    func open(_ pgn: ProPgnGame, side: Piece.Color, tourId: String? = nil, guessFirst: Bool = false) async {
        guard busy == nil else { return }
        busy = pgn.gameId
        failed = nil
        let api = ProService.shared.api
        let photos = await api.photos(tourId: tourId, white: pgn.white, black: pgn.black)
        let game = api.prepare(pgn, side: side, tourId: tourId, roundName: nil, photos: photos)
        busy = nil
        if let game { opened = OpenedProGame(game: game, guessFirst: guessFirst) } else { failed = pgn.gameId }
    }
}

extension View {
    /// Pushes Review for the game `opener` opened.
    func proGameDestination(_ opener: ProOpener) -> some View {
        modifier(ProGameDestination(opener: opener))
    }
}

private struct ProGameDestination: ViewModifier {
    @Bindable var opener: ProOpener

    func body(content: Content) -> some View {
        content.navigationDestination(item: $opener.opened) { opened in
            ReviewView(pro: opened.game, guessFirst: opened.guessFirst)
        }
    }
}

/// "This game can't be opened offline."
struct ProOpenFailed: View {
    var body: some View {
        Text("This game can't be opened offline.")
            .font(DS.Font.footnote)
            .foregroundStyle(DS.Color.textSecondary)
            .padding(.vertical, DS.Spacing.xs)
    }
}
