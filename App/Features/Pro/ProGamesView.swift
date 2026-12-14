import SwiftUI
import ChessCore

/// Pro games: top-level chess from Lichess broadcasts, turned into training. The 2026 World
/// Championship match up top (its score, both players, the way into head-to-head), then the
/// events on now, Uzbekistan's players in them, the events just played, and who's streaming.
/// Pushed from Home; every board opens in Review as a pro game.
struct ProGamesView: View {
    /// The 2026 World Championship broadcast (Gukesh – Sindarov, Geneva).
    static let worldChampionship = "qfkdt8mn"

    @State private var top: ProLoad<ProTopLists>
    @State private var uzbek: ProLoad<[UzbekGame]>
    @State private var opener = ProOpener()

    init() {
        _top = State(initialValue: ProLoad(kept: { ProService.shared.api.keptTop() }, fetch: { try await ProService.shared.api.top() }))
        _uzbek = State(initialValue: ProLoad(kept: { ProService.shared.api.keptUzbek() }, fetch: { try await ProService.shared.api.uzbek() }))
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                WorldChampionshipCard()
                    .padding(.top, DS.Spacing.s)
                ProNotice(load: top)
                    .padding(.top, DS.Spacing.s)
                let now = Array(BroadcastParser.sorted(top.data?.active ?? []).prefix(6))
                if !now.isEmpty {
                    section(String(localized: "On now", comment: "Section: broadcasts being played now"))
                    ProList(items: now) { entry in
                        NavigationLink(value: ProRoute.event(tourId: entry.tour.id, roundId: entry.round.id)) { ProEventRow(entry: entry) }
                            .buttonStyle(.plain)
                    }
                }
                if let games = uzbek.data, !games.isEmpty {
                    section(String(localized: "Uzbekistan", comment: "Section: games of players from Uzbekistan"))
                    ProList(items: Array(games.prefix(8))) { u in
                        Button {
                            Task { await opener.open(u.game, side: u.side, tourId: u.tour.id, roundName: u.roundName, live: u.live) }
                        } label: {
                            ProGameRowView(white: u.game.white, black: u.game.black, result: u.game.result, live: u.live,
                                           meta: "\(u.tour.name) · \(u.roundName)", busy: opener.busy == u.game.id)
                        }
                        .buttonStyle(.plain)
                        .disabled(opener.busy != nil)
                    }
                }
                if opener.failed != nil { ProOpenFailed() }
                let recent = Array(BroadcastParser.sorted((top.data?.past ?? []).filter(\.round.finished)).prefix(6))
                if !recent.isEmpty {
                    section(String(localized: "Recent", comment: "Section: broadcasts that just ended"))
                    ProList(items: recent) { entry in
                        NavigationLink(value: ProRoute.event(tourId: entry.tour.id, roundId: entry.round.id)) { ProEventRow(entry: entry) }
                            .buttonStyle(.plain)
                    }
                }
                LiveNowSection(limit: 4, topPadding: DS.Spacing.l)
            }
            .padding(.horizontal, 20)
            .padding(.bottom, DS.Spacing.xl)
        }
        .background(DS.Color.background)
        .navigationTitle("Pro games")
        .navigationBarTitleDisplayMode(.large)
        .toolbar(.hidden, for: .tabBar)
        .refreshable {
            async let a: Void = top.load()
            async let b: Void = uzbek.load()
            _ = await (a, b)
        }
        .task { await top.run(refresh: .seconds(60)) }
        .task { await uzbek.run(refresh: .seconds(120)) }
        .proGameDestination(opener)
    }

    private func section(_ title: String) -> some View {
        ScreenSectionTitle(title)
            .padding(.top, DS.Spacing.l)
            .padding(.bottom, DS.Spacing.xs)
    }
}

/// The World Championship match: both players' photos, the score between them, the event, and
/// the way into their head-to-head. Hidden until the broadcast has been read once.
private struct WorldChampionshipCard: View {
    private static let tourId = ProGamesView.worldChampionship
    @State private var tour: ProLoad<ProTourView>
    @State private var games: ProLoad<[ProPgnGame]>

    init() {
        let id = Self.tourId
        _tour = State(initialValue: ProLoad(kept: { ProService.shared.api.keptTour(id) }, fetch: { try await ProService.shared.api.tour(id) }))
        _games = State(initialValue: ProLoad(kept: { ProService.shared.api.keptTourPgn(id) }, fetch: { try await ProService.shared.api.tourPgn(id) }))
    }

    var body: some View {
        let (a, b) = (HeadToHead.gukesh, HeadToHead.sindarov)
        let played = HeadToHead.filter(games.data ?? [], a, b)
        VStack(alignment: .leading, spacing: 0) {
            // Always on screen, so the load task runs while there is nothing to show yet.
            Color.clear.frame(height: 0)
            if let latest = played.first {
                let score = HeadToHead.score(played, a: a)
                NavigationLink(value: ProRoute.headToHead(a, b)) {
                    VStack(alignment: .leading, spacing: DS.Spacing.m) {
                        HStack(alignment: .top) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(verbatim: tour.data?.tour.name ?? latest.event)
                                    .font(DS.Font.subheadline.weight(.semibold))
                                    .foregroundStyle(DS.Color.text)
                                    .lineLimit(2)
                                    .fixedSize(horizontal: false, vertical: true)
                                if let location = tour.data?.tour.location {
                                    Text(verbatim: location)
                                        .font(DS.Font.caption)
                                        .foregroundStyle(DS.Color.textSecondary)
                                        .lineLimit(1)
                                }
                            }
                            Spacer(minLength: DS.Spacing.s)
                            if score.ongoing > 0 { LiveMark() }
                        }
                        MatchScoreboard(a: side(a, in: latest), b: side(b, in: latest), score: score, games: played.count)
                        Rectangle().fill(DS.Color.surface2).frame(height: 1)
                        HStack {
                            Text("\(a.shortName) vs \(b.shortName): every game", comment: "Link to the head-to-head of two players")
                                .font(DS.Font.subheadline.weight(.semibold))
                                .foregroundStyle(DS.Color.accent)
                            Spacer()
                            IconImage("forward", size: 12).foregroundStyle(DS.Color.accent)
                        }
                    }
                    .padding(DS.Spacing.m)
                    .background(DS.Color.surface, in: RoundedRectangle(cornerRadius: DS.Radius.large))
                }
                .buttonStyle(.plain)
            }
        }
        .task { await tour.run() }
        .task { await games.run() }
    }

    /// The player as the latest game names them, with the event's photo.
    private func side(_ who: H2HPlayer, in game: ProPgnGame) -> ProSide {
        var side = HeadToHead.isPlayer(game.white, who) ? game.white : game.black
        // The preset's name ("Sindarov, Javokhir") gives the short surname the card has room for.
        side.name = who.name
        side.fed = side.fed ?? who.fed
        side.title = side.title ?? who.title
        side.photo = who.fideId.flatMap { tour.data?.photos[String($0)] }
        return side
    }
}
