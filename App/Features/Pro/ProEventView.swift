import SwiftUI
import ChessCore

/// One broadcast: its rounds as chips, and the chosen round's boards as small boards with both
/// players (Black above, White below, as Lichess lays out a round). A live round refreshes every
/// 30 s. Tapping a board opens it in Review.
struct ProEventView: View {
    let tourId: String
    @State private var tour: ProLoad<ProTourView>
    @State private var round: ProLoad<ProRoundView>?
    @State private var roundId: String?
    @State private var showAll = false
    @State private var opener = ProOpener()

    /// Boards shown before "Show all" (team events have hundreds).
    private static let firstBoards = 40

    init(tourId: String, roundId: String?) {
        self.tourId = tourId
        _roundId = State(initialValue: roundId)
        _tour = State(initialValue: ProLoad(kept: { ProService.shared.api.keptTour(tourId) },
                                            fetch: { try await ProService.shared.api.tour(tourId) }))
    }

    private var rounds: [ProRound] { tour.data?.rounds ?? [] }

    /// The round asked for, else the one on now, else the last finished one.
    private var selectedId: String? {
        roundId ?? rounds.first(where: \.ongoing)?.id ?? rounds.last(where: \.finished)?.id ?? tour.data?.defaultRoundId
    }

    private var selected: ProRound? { rounds.first { $0.id == selectedId } ?? round?.data?.round }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: DS.Spacing.sm) {
                if rounds.count > 1 { roundChips }
                if let round, round.data != nil { ProNotice(load: round) } else { ProNotice(load: tour) }
                if opener.failed != nil { ProOpenFailed() }
                boards
            }
            .padding(.horizontal, DS.Spacing.m)
            .padding(.top, DS.Spacing.s)
            .padding(.bottom, DS.Spacing.xl)
        }
        .background(DS.Color.background)
        .navigationTitle(tour.data?.tour.name ?? round?.data?.tour.name ?? "")
        .navigationSubtitle(selected?.name ?? "")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .task { await tour.run() }
        .task(id: selectedId) {
            guard let id = selectedId else { return }
            let live = !(selected?.finished ?? false)
            let load = ProLoad(kept: { ProService.shared.api.keptRound(id) },
                               fetch: { try await ProService.shared.api.round(id, live: live) })
            round = load
            showAll = false
            await load.run(refresh: live ? .seconds(30) : nil)
        }
        .proGameDestination(opener)
    }

    private var roundChips: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal) {
                HStack(spacing: DS.Spacing.s) {
                    ForEach(rounds, id: \.id) { r in
                        Chip(title: r.ongoing ? String(localized: "\(r.name) · Live", comment: "Round chip of a round on now") : r.name,
                             selected: r.id == selectedId) {
                            roundId = r.id
                        }
                        .id(r.id)
                    }
                }
                .padding(.horizontal, DS.Spacing.m)
            }
            .scrollIndicators(.hidden)
            .padding(.horizontal, -DS.Spacing.m)
            .onAppear { if let id = selectedId { proxy.scrollTo(id, anchor: .center) } }
            .onChange(of: rounds.count) { _, _ in if let id = selectedId { proxy.scrollTo(id, anchor: .center) } }
        }
    }

    @ViewBuilder private var boards: some View {
        let games = round?.data?.games ?? []
        let shown = showAll ? games : Array(games.prefix(Self.firstBoards))
        let ongoing = round?.data?.round.ongoing ?? false
        if round?.data != nil && games.isEmpty {
            Text("No boards yet.")
                .font(DS.Font.subheadline)
                .foregroundStyle(DS.Color.textSecondary)
                .padding(.top, DS.Spacing.m)
        }
        LazyVGrid(columns: [GridItem(.flexible(), spacing: DS.Spacing.m), GridItem(.flexible(), spacing: DS.Spacing.m)],
                  spacing: DS.Spacing.l) {
            ForEach(shown) { game in
                let live = game.result == .ongoing && ongoing
                Button {
                    Task {
                        await opener.open(game, tourId: tourId, roundName: selected?.name, live: game.result == .ongoing)
                    }
                } label: {
                    BoardTile(game: game, live: live, busy: opener.busy == game.id)
                }
                .buttonStyle(.plain)
                .disabled(opener.busy != nil)
            }
        }
        if !showAll && games.count > Self.firstBoards {
            Button { showAll = true } label: {
                Text("Show all \(games.count) boards")
                    .font(DS.Font.subheadline.weight(.semibold))
                    .foregroundStyle(DS.Color.accent)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, DS.Spacing.sm)
            }
            .buttonStyle(.plain)
        }
    }
}

/// A small board with Black's player above and White's below, each with their score (or Live).
private struct BoardTile: View {
    let game: ProGameRow
    let live: Bool
    let busy: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            side(game.black, .black)
            MiniBoardView(fen: game.fen ?? Rules.startFen)
                .overlay {
                    if busy {
                        RoundedRectangle(cornerRadius: DS.Radius.small).fill(DS.Color.background.opacity(0.5))
                        ProgressView().tint(DS.Color.text)
                    }
                }
            side(game.white, .white)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private func side(_ p: ProSide, _ color: Piece.Color) -> some View {
        HStack(spacing: 4) {
            ChessTitle(title: p.title)
            Text(verbatim: p.shortName)
                .font(DS.Font.caption.weight(.semibold))
                .foregroundStyle(DS.Color.text)
                .lineLimit(1)
            if let rating = p.rating {
                Text(verbatim: "\(rating)")
                    .font(.system(.caption2).monospacedDigit())
                    .foregroundStyle(DS.Color.textSecondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 2)
            if live && color == .white {
                LiveMark()
            } else if let score = proScore(game.result, color) {
                Text(verbatim: score)
                    .font(DS.Font.caption.monospacedDigit().weight(.bold))
                    .foregroundStyle(score == "1" ? DS.Color.accent : DS.Color.textSecondary)
            }
        }
    }
}
