import SwiftUI
import Observation
import ChessCore

/// Pro games' one data source: the ChessC worker's cached Lichess proxy (`ProAPI`), answers kept
/// on this device for offline. Opened pro games are kept in the same Pro cache, never in the
/// SwiftData store, so they never reach the user's rating, stats, plan, streak or iCloud.
@MainActor
final class ProService {
    static let shared = ProService()

    let api: ProAPI

    init(api: ProAPI? = nil) {
        #if DEBUG
        // `-proOffline YES`: every request fails, kept copies show (screenshots of the offline note).
        if api == nil, UserDefaults.standard.bool(forKey: "proOffline") {
            self.api = ProAPI(http: OfflineHTTP())
            return
        }
        #endif
        self.api = api ?? ProAPI()
    }

    // MARK: Free daily guess

    static let guessDayKey = "pro.guessDay"
    static let guessGameKey = "pro.guessGameId"

    /// A free player may guess one pro game a day (any number of times); Coach Pro any.
    func canGuess(gameId: String, isPro: Bool, now: Date = .now, defaults: UserDefaults = .standard) -> Bool {
        ProGuessAllowance.canGuess(gameId: gameId, isPro: isPro, now: now,
                                   last: (defaults.string(forKey: Self.guessDayKey), defaults.string(forKey: Self.guessGameKey)))
    }

    /// The day's free game, counted when a free player starts guessing it.
    func recordGuess(gameId: String, now: Date = .now, defaults: UserDefaults = .standard) {
        defaults.set(DailyGuessPicker.dayKey(now), forKey: Self.guessDayKey)
        defaults.set(gameId, forKey: Self.guessGameKey)
    }

    /// The game guessed for free today, if any.
    func freeGuessToday(now: Date = .now, defaults: UserDefaults = .standard) -> String? {
        defaults.string(forKey: Self.guessDayKey) == DailyGuessPicker.dayKey(now) ? defaults.string(forKey: Self.guessGameKey) : nil
    }
}

#if DEBUG
private struct OfflineHTTP: HTTPClient {
    func get(_ url: URL, accept: String?) async throws -> (Data, Int) { throw URLError(.notConnectedToInternet) }
}
#endif

/// One Pro answer on screen: the kept copy first (instant, offline), then the network; a
/// refresh every `refresh` seconds while the screen is up. Never throws to the view.
@MainActor @Observable
final class ProLoad<T: Sendable> {
    private(set) var data: T?
    private(set) var fetched: Date?
    private(set) var stale = false
    /// Nothing kept and the network failed.
    private(set) var failed = false
    private(set) var loading = false

    @ObservationIgnored private let kept: @MainActor () -> ProAnswer<T>?
    @ObservationIgnored private let fetch: @MainActor () async throws -> ProAnswer<T>

    init(kept: @escaping @MainActor () -> ProAnswer<T>? = { nil }, fetch: @escaping @MainActor () async throws -> ProAnswer<T>) {
        self.kept = kept
        self.fetch = fetch
    }

    /// Loads now, then every `refresh` seconds until the calling task ends (`.task`).
    func run(refresh: Duration? = nil) async {
        if data == nil, let answer = kept() { apply(answer) }
        await load()
        guard let refresh else { return }
        while !Task.isCancelled {
            try? await Task.sleep(for: refresh)
            if Task.isCancelled { return }
            await load()
        }
    }

    func load() async {
        loading = true
        defer { loading = false }
        do {
            apply(try await fetch())
            failed = false
        } catch is CancellationError {
        } catch {
            if data == nil { failed = true } else { stale = true }
        }
    }

    private func apply(_ answer: ProAnswer<T>) {
        data = answer.data
        fetched = answer.fetched
        stale = answer.stale
    }
}
