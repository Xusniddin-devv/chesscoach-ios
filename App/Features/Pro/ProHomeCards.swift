import SwiftUI
import ChessCore

/// Home's door to Pro games: one row like the sparring ladder's, naming the match of the moment.
struct ProGamesLink: View {
    var body: some View {
        NavigationLink(value: ProRoute.games) {
            HStack(spacing: DS.Spacing.s) {
                Image(RatingTier.king.avatarAsset)
                    .resizable()
                    .interpolation(.high)
                    .aspectRatio(contentMode: .fit)
                    .padding(3)
                    .frame(width: 28, height: 28)
                    .background(DS.Color.boardDark, in: RoundedRectangle(cornerRadius: 7))
                Text("Pro games · \(HeadToHead.gukesh.shortName) vs \(HeadToHead.sindarov.shortName)",
                     comment: "Home link to Pro games, naming the World Championship match")
                    .font(DS.Font.subheadline.weight(.semibold))
                    .foregroundStyle(DS.Color.text)
                    .lineLimit(1)
                Spacer()
                IconImage("forward", size: 13).foregroundStyle(DS.Color.textSecondary)
            }
            .padding(.vertical, DS.Spacing.sm)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

// MARK: Guess the GM's move

/// Today's GM game to guess: the position after move 15, "Find Sindarov's move", the event; one
/// pro game a day free, any with Coach Pro. Hidden until the day's game has been read once.
struct DailyGmCard: View {
    @Environment(Entitlements.self) private var entitlements
    @State private var daily: ProLoad<DailyGuess>
    @State private var opener = ProOpener()
    @State private var paywall = false
    /// Re-read after a guess so the allowance line is current.
    @State private var freeToday: String?

    init() {
        _daily = State(initialValue: ProLoad(kept: { ProService.shared.api.keptDaily(on: .now) }, fetch: {
            guard let daily = await ProService.shared.api.daily(on: .now) else { throw ProError.unavailable }
            return ProAnswer(data: daily, fetched: .now, stale: false)
        }))
        _freeToday = State(initialValue: ProService.shared.freeGuessToday())
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Always on screen, so the load task runs while there is nothing to show yet.
            Color.clear.frame(height: 0)
            if let daily = daily.data { card(daily) }
        }
        .task(id: DailyGuessPicker.dayKey(.now)) { await daily.run() }
        .proGameDestination(opener)
        .paywall(isPresented: $paywall, feature: .guessTheMove)
        .onChange(of: opener.opened) { _, _ in freeToday = ProService.shared.freeGuessToday() }
    }

    private func card(_ daily: DailyGuess) -> some View {
        let gm = daily.player
        let id = daily.game.gameId
        let isPro = entitlements.isPro
        let doneToday = freeToday == id
        let locked = !isPro && freeToday != nil && !doneToday
        let title = String(localized: "Find \(gm.shortName)'s move", comment: "Guess the GM's move: the player to guess")
        let event = [daily.game.event, daily.game.roundName].compactMap { $0 }.joined(separator: ", ")
        return VStack(alignment: .leading, spacing: DS.Spacing.sm) {
            ScreenSectionTitle(String(localized: "Guess the GM's move"))
            HStack(alignment: .top, spacing: DS.Spacing.m) {
                Button { start(daily, locked: locked) } label: {
                    MiniBoardView(fen: daily.fen, orientation: daily.side)
                        .frame(width: 136, height: 136)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(title)
                VStack(alignment: .leading, spacing: DS.Spacing.xs) {
                    HStack(spacing: DS.Spacing.s) {
                        PlayerPhoto(url: gm.photo.flatMap(URL.init(string:)), size: 28)
                        Text(verbatim: title)
                            .font(DS.Font.headline)
                            .foregroundStyle(DS.Color.text)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Text(verbatim: "\(daily.game.white.shortName) – \(daily.game.black.shortName) · \(event)")
                        .font(DS.Font.caption)
                        .foregroundStyle(DS.Color.textSecondary)
                        .lineLimit(2)
                    if !isPro {
                        Text(doneToday ? String(localized: "Your free game today")
                             : locked ? String(localized: "Free game used today") : String(localized: "Free once a day"))
                            .font(DS.Font.caption.weight(.semibold))
                            .foregroundStyle(DS.Color.accent)
                    }
                    Spacer(minLength: DS.Spacing.xs)
                    Button { start(daily, locked: locked) } label: {
                        HStack(spacing: 6) {
                            if opener.busy == id { ProgressView().controlSize(.small).tint(DS.Color.onAccent) }
                            if locked { IconImage("lock", size: 13) }
                            Text(doneToday ? String(localized: "Play again") : String(localized: "Guess", comment: "Start guessing the GM's moves"))
                                .font(DS.Font.subheadline.weight(.semibold))
                        }
                        .foregroundStyle(DS.Color.onAccent)
                        .padding(.horizontal, DS.Spacing.m)
                        .frame(height: 36)
                        .background(DS.Color.accent, in: Capsule())
                    }
                    .buttonStyle(.plain)
                    .disabled(opener.busy != nil)
                }
                .frame(maxWidth: .infinity, minHeight: 136, alignment: .topLeading)
            }
            if opener.failed != nil { ProOpenFailed() }
        }
        .padding(.top, 26)
    }

    private func start(_ daily: DailyGuess, locked: Bool) {
        if locked { paywall = true; return }
        Task { await opener.open(daily.game, side: daily.side, tourId: daily.tourId, guessFirst: true) }
    }
}

// MARK: Live now

/// "Live now": Lichess streamers on Twitch / YouTube, opening in their app or Safari. Titled
/// players first. Nothing when nobody streams or the list is an old offline copy.
struct LiveNowSection: View {
    var limit = 3
    var topPadding: CGFloat = 0
    @State private var load: ProLoad<[LiveStreamer]>

    init(limit: Int = 3, topPadding: CGFloat = 0) {
        self.limit = limit
        self.topPadding = topPadding
        _load = State(initialValue: ProLoad(fetch: { try await ProService.shared.api.streamers() }))
    }
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Always on screen, so the load task runs while there is nothing to show yet.
            Color.clear.frame(height: 0)
            let list = (load.data ?? []).enumerated()
                .sorted { ($0.element.title != nil ? 0 : 1, $0.offset) < ($1.element.title != nil ? 0 : 1, $1.offset) }
                .map(\.element)
            if !list.isEmpty, !load.stale {
                VStack(alignment: .leading, spacing: DS.Spacing.xs) {
                    ScreenSectionTitle(String(localized: "Live now", comment: "Section: chess streamers live now"))
                    ProList(items: Array(list.prefix(limit))) { streamer in
                        Button { openURL(streamer.url) } label: { StreamerRow(streamer: streamer) }
                            .buttonStyle(.plain)
                    }
                }
                .padding(.top, topPadding)
            }
        }
        .task { await load.run(refresh: .seconds(120)) }
    }
}

private struct StreamerRow: View {
    let streamer: LiveStreamer

    var body: some View {
        HStack(spacing: DS.Spacing.sm) {
            AsyncImage(url: streamer.image.flatMap(URL.init(string:))) { phase in
                if let image = phase.image { image.resizable().aspectRatio(contentMode: .fill) } else { DS.Color.surface2 }
            }
            .frame(width: 40, height: 40)
            .clipShape(RoundedRectangle(cornerRadius: AvatarTile.radius(40)))
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 4) {
                    ChessTitle(title: streamer.title)
                    Text(verbatim: streamer.name)
                        .font(DS.Font.subheadline.weight(.semibold))
                        .foregroundStyle(DS.Color.text)
                        .lineLimit(1)
                    Text(verbatim: "· \(streamer.service.name)")
                        .font(DS.Font.caption)
                        .foregroundStyle(DS.Color.textSecondary)
                }
                Text(verbatim: streamer.status)
                    .font(DS.Font.caption)
                    .foregroundStyle(DS.Color.textSecondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 0)
            IconImage("forward", size: 12).foregroundStyle(DS.Color.textSecondary)
        }
        .padding(.vertical, DS.Spacing.s)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityHint(Text("Opens \(streamer.service.name)", comment: "Accessibility hint: opens Twitch or YouTube"))
    }
}
