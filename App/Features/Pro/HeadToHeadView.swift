import SwiftUI
import ChessCore

/// Head-to-head: two players (FIDE search), the score between them and every game Lichess
/// broadcast, newest first. Opens on Gukesh – Sindarov; the result is kept for offline.
struct HeadToHeadView: View {
    @State private var a: H2HPlayer
    @State private var b: H2HPlayer
    @State private var load: ProLoad<[ProPgnGame]>?
    @State private var infoA: FidePlayer?
    @State private var infoB: FidePlayer?
    @State private var picking: Which?
    @State private var opener = ProOpener()

    enum Which: String, Identifiable {
        case a, b
        var id: String { rawValue }
    }

    init(a: H2HPlayer, b: H2HPlayer) {
        _a = State(initialValue: a)
        _b = State(initialValue: b)
    }

    private var key: String { HeadToHead.key(a, b) + "|\(a.fideId ?? 0)" }

    var body: some View {
        let games = HeadToHead.filter(load?.data ?? [], a, b)
        let score = HeadToHead.score(games, a: a)
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                MatchScoreboard(a: side(a, info: infoA, games: games), b: side(b, info: infoB, games: games),
                                score: score, games: games.count, searching: load?.loading ?? true) { isA in
                    Button { picking = isA ? .a : .b } label: {
                        Text("Change", comment: "Change the player in head-to-head")
                            .font(DS.Font.footnote.weight(.semibold))
                            .foregroundStyle(DS.Color.accent)
                            .padding(.vertical, DS.Spacing.xs)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
                .padding(.top, DS.Spacing.m)
                if !HeadToHead.isPreset(a, b) {
                    Button {
                        (a, b) = (HeadToHead.gukesh, HeadToHead.sindarov)
                    } label: {
                        Text("Gukesh vs Sindarov")
                            .font(DS.Font.subheadline.weight(.semibold))
                            .foregroundStyle(DS.Color.text)
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, DS.Spacing.sm)
                            .background(DS.Color.surface2, in: Capsule())
                    }
                    .buttonStyle(.plain)
                    .padding(.top, DS.Spacing.m)
                }
                if let load { ProNotice(load: load).padding(.top, DS.Spacing.s) }
                if let load, !load.loading, !load.failed, games.isEmpty {
                    Text("No broadcast games between them yet.")
                        .font(DS.Font.subheadline)
                        .foregroundStyle(DS.Color.textSecondary)
                        .padding(.top, DS.Spacing.l)
                }
                if opener.failed != nil { ProOpenFailed() }
                if !games.isEmpty {
                    ScreenSectionTitle(String(localized: "Games", comment: "Section: the games between two players"))
                        .padding(.top, DS.Spacing.l)
                        .padding(.bottom, DS.Spacing.xs)
                    ProList(items: games) { g in
                        Button {
                            Task { await opener.open(g, side: HeadToHead.isPlayer(g.white, a) ? .white : .black) }
                        } label: {
                            ProGameRowView(white: g.white, black: g.black, result: g.result, live: g.result == .ongoing,
                                           meta: meta(g), busy: opener.busy == g.gameId)
                        }
                        .buttonStyle(.plain)
                        .disabled(opener.busy != nil)
                    }
                }
            }
            .padding(.horizontal, 20)
            .padding(.bottom, DS.Spacing.xl)
        }
        .background(DS.Color.background)
        .navigationTitle(String(localized: "\(a.shortName) vs \(b.shortName)", comment: "Two players: White's surname vs Black's"))
        .navigationSubtitle(String(localized: "Head to head"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .task(id: key) {
            let (a, b) = (a, b)
            let next = ProLoad(kept: { ProService.shared.api.keptHeadToHead(a, b) },
                               fetch: { try await ProService.shared.api.headToHead(a, b) })
            load = next
            await next.run()
        }
        .task(id: a) { infoA = await Self.fideInfo(a) }
        .task(id: b) { infoB = await Self.fideInfo(b) }
        .sheet(item: $picking) { which in
            FidePlayerPicker { player in
                if which == .a { a = H2HPlayer(player) } else { b = H2HPlayer(player) }
                picking = nil
            }
        }
        .proGameDestination(opener)
    }

    private func meta(_ g: ProPgnGame) -> String {
        [g.event, g.roundName, g.date?.formatted(date: .abbreviated, time: .omitted)].compactMap { $0 }.joined(separator: " · ")
    }

    /// The player for the scoreboard: FIDE's record (photo, title, rating), else the latest game's.
    private func side(_ p: H2HPlayer, info: FidePlayer?, games: [ProPgnGame]) -> ProSide {
        let inGame = games.lazy.flatMap { [$0.white, $0.black] }.first { HeadToHead.isPlayer($0, p) }
        return ProSide(name: p.name, title: info?.title ?? p.title ?? inGame?.title,
                       rating: info?.standard ?? inGame?.rating, fideId: p.fideId,
                       fed: info?.fed ?? p.fed ?? inGame?.fed, photo: info?.photo)
    }

    /// The FIDE record of a player, found by surname and matched by id.
    static func fideInfo(_ p: H2HPlayer) async -> FidePlayer? {
        guard let found = try? await ProService.shared.api.fide(HeadToHead.searchTerm(p.name)) else { return nil }
        return found.data.first { f in
            p.fideId.map { $0 == f.id } ?? HeadToHead.isPlayer(ProSide(name: f.name), p)
        }
    }
}

/// FIDE search: type a name, pick the player.
private struct FidePlayerPicker: View {
    let onPick: (FidePlayer) -> Void
    @State private var query = ""
    @State private var results: [FidePlayer]?
    @State private var failed = false
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if failed {
                    Text("Pro games need a connection.").foregroundStyle(DS.Color.textSecondary)
                } else if let results, results.isEmpty {
                    Text("No players found.").foregroundStyle(DS.Color.textSecondary)
                } else if results == nil {
                    Text("Type at least three letters of a name.").foregroundStyle(DS.Color.textSecondary)
                }
                ForEach(results ?? []) { player in
                    Button { onPick(player) } label: {
                        HStack(spacing: DS.Spacing.sm) {
                            PlayerPhoto(url: player.photo.flatMap(URL.init(string:)), size: 36)
                            VStack(alignment: .leading, spacing: 2) {
                                HStack(spacing: 4) {
                                    ChessTitle(title: player.title)
                                    Text(verbatim: ProNames.display(player.name))
                                        .font(DS.Font.body)
                                        .foregroundStyle(DS.Color.text)
                                }
                                Text(verbatim: [player.fed, player.standard.map(String.init), player.year.map(String.init)]
                                    .compactMap { $0 }.joined(separator: " · "))
                                    .font(DS.Font.caption.monospacedDigit())
                                    .foregroundStyle(DS.Color.textSecondary)
                            }
                        }
                    }
                    .listRowBackground(DS.Color.surface)
                }
            }
            .scrollContentBackground(.hidden)
            .background(DS.Color.background)
            .navigationTitle("Choose a player")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: Text("Search FIDE players"))
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
            .task(id: query) {
                let q = query.trimmingCharacters(in: .whitespaces)
                guard q.count >= 3 else { results = nil; failed = false; return }
                try? await Task.sleep(for: .milliseconds(300))
                guard !Task.isCancelled else { return }
                do {
                    results = Array(try await ProService.shared.api.fide(q).data.prefix(12))
                    failed = false
                } catch is CancellationError {
                } catch {
                    failed = true
                }
            }
        }
        .tint(DS.Color.accent)
        .presentationDetents([.large])
    }
}
