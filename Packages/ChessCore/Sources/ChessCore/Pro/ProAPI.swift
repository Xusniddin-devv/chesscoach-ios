import Foundation

// Pro games data through the ChessC worker's cached Lichess proxy (GET /api/pro/*, web/worker/
// pro.js on the feat/web branch; never Lichess directly). Every good answer is kept on this
// device, so a list seen once still shows offline, marked stale. Nothing here throws past
// `ProError.unavailable` (offline with nothing kept) and `ProError.notFound`.

public struct ProAnswer<T: Sendable>: Sendable {
    public var data: T
    /// When this copy came from the network.
    public var fetched: Date
    /// True when the network failed and this is the last kept copy.
    public var stale: Bool

    public init(data: T, fetched: Date, stale: Bool) {
        self.data = data
        self.fetched = fetched
        self.stale = stale
    }

    public func map<U: Sendable>(_ f: (T) -> U) -> ProAnswer<U> {
        ProAnswer<U>(data: f(data), fetched: fetched, stale: stale)
    }
}

public enum ProError: Error, Equatable, Sendable {
    case unavailable
    case notFound
}

/// Where answers are kept between launches.
public protocol ProCacheStore: Sendable {
    func read(_ key: String) -> (body: Data, fetched: Date)?
    func write(_ key: String, body: Data, fetched: Date)
}

/// One file per answer in `directory`; the file's modification date is when it was fetched.
public struct ProDiskCache: ProCacheStore {
    public let directory: URL

    public init(directory: URL) {
        self.directory = directory
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    /// Application Support/ProCache: kept until the app is removed, not with the user's games.
    public static func standard() -> ProDiskCache {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? FileManager.default.temporaryDirectory
        return ProDiskCache(directory: base.appendingPathComponent("ProCache", isDirectory: true))
    }

    func file(_ key: String) -> URL {
        var a: UInt64 = 0xcbf29ce484222325
        var b: UInt64 = 0x84222325cbf29ce4
        for byte in key.utf8 {
            a = (a ^ UInt64(byte)) &* 0x100000001b3
            b = (b ^ UInt64(byte)) &* 0x100000001b3 &+ 0x9e3779b97f4a7c15
        }
        return directory.appendingPathComponent(String(format: "%016llx%016llx", a, b))
    }

    public func read(_ key: String) -> (body: Data, fetched: Date)? {
        let url = file(key)
        guard let body = try? Data(contentsOf: url),
              let date = (try? FileManager.default.attributesOfItem(atPath: url.path))?[.modificationDate] as? Date
        else { return nil }
        return (body, date)
    }

    public func write(_ key: String, body: Data, fetched: Date) {
        let url = file(key)
        do {
            try body.write(to: url, options: .atomic)
            try FileManager.default.setAttributes([.modificationDate: fetched], ofItemAtPath: url.path)
        } catch {
            // A copy that can't be kept only costs the offline view.
        }
    }
}

/// In memory (tests, previews).
public final class ProMemoryCache: ProCacheStore, @unchecked Sendable {
    private let lock = NSLock()
    private var rows: [String: (Data, Date)] = [:]

    public init() {}

    public func read(_ key: String) -> (body: Data, fetched: Date)? {
        lock.withLock { rows[key] }.map { (body: $0.0, fetched: $0.1) }
    }

    public func write(_ key: String, body: Data, fetched: Date) {
        lock.withLock { rows[key] = (body, fetched) }
    }
}

public struct ProAPI: Sendable {
    public static let base = URL(string: "https://chessc.kalandarov.uz/api/pro/")!

    public let http: any HTTPClient
    public let cache: any ProCacheStore
    public let base: URL
    public let now: @Sendable () -> Date
    /// Waits between retries (tests pass one that returns at once).
    public let sleep: @Sendable (TimeInterval) async -> Void

    public init(http: any HTTPClient = URLSessionHTTPClient(userAgent: "ChessC-iOS/1.4"),
                cache: any ProCacheStore = ProDiskCache.standard(), base: URL = ProAPI.base,
                now: @escaping @Sendable () -> Date = { Date.now },
                sleep: @escaping @Sendable (TimeInterval) async -> Void = { try? await Task.sleep(for: .seconds($0)) }) {
        self.http = http
        self.cache = cache
        self.base = base
        self.now = now
        self.sleep = sleep
    }

    /// The worker answers 503 when Lichess rate-limits it (upstream 429): worth a second try.
    static func isBusy(_ status: Int) -> Bool { status == 503 || status == 429 }

    /// Backoff before retry `attempt` (1-based): 1.5 s, then 4 s.
    static func backoff(_ attempt: Int) -> TimeInterval { attempt <= 1 ? 1.5 : 4 }

    /// `http.get`, given up after `timeout` seconds when there is one.
    private func get(_ url: URL, accept: String, timeout: TimeInterval?) async throws -> (Data, Int) {
        guard let timeout else { return try await http.get(url, accept: accept) }
        let http = self.http
        return try await withThrowingTaskGroup(of: (Data, Int).self) { group in
            group.addTask { try await http.get(url, accept: accept) }
            group.addTask {
                try await Task.sleep(for: .seconds(timeout))
                throw URLError(.timedOut)
            }
            defer { group.cancelAll() }
            return try await group.next()!
        }
    }

    // MARK: Paths and ages

    public enum Path {
        public static let top = "top"
        public static let streamers = "streamers"
        public static func search(_ q: String) -> String { "search?q=\(escape(q))" }
        public static func tour(_ id: String) -> String { "tour/\(id)" }
        public static func tourPgn(_ id: String) -> String { "tour/\(id).pgn" }
        public static func round(_ id: String) -> String { "round/\(id)" }
        public static func roundPgn(_ id: String) -> String { "round/\(id).pgn" }
        public static func fide(_ q: String) -> String { "fide?q=\(escape(q))" }

        static func escape(_ q: String) -> String {
            let trimmed = q.trimmingCharacters(in: .whitespaces)
            var allowed = CharacterSet.alphanumerics
            allowed.insert(charactersIn: "-_.~")
            return trimmed.addingPercentEncoding(withAllowedCharacters: allowed) ?? trimmed
        }
    }

    static let minute: TimeInterval = 60

    // MARK: Text

    /// The answer at `path`: the kept copy while younger than `maxAge`, else the network (tried
    /// again up to `retries` times while the worker says it's busy, given up after `timeout`),
    /// else the kept copy marked stale.
    public func data(_ path: String, maxAge: TimeInterval, timeout: TimeInterval? = nil, retries: Int = 0) async throws -> ProAnswer<Data> {
        let kept = cache.read(path)
        let now = now()
        if let kept, now.timeIntervalSince(kept.fetched) < maxAge {
            return ProAnswer(data: kept.body, fetched: kept.fetched, stale: false)
        }
        if let url = URL(string: path, relativeTo: base) {
            do {
                var attempt = 0
                while true {
                    let (body, status) = try await get(url, accept: path.hasSuffix(".pgn") || path.contains("/pgn/") ? "application/x-chess-pgn" : "application/json",
                                                       timeout: timeout)
                    // An HTML page is the site, not data (a misrouted request).
                    let html = body.prefix(1) == Data("<".utf8)
                    if (200..<300).contains(status), !html {
                        cache.write(path, body: body, fetched: now)
                        return ProAnswer(data: body, fetched: now, stale: false)
                    }
                    if status == 404 { throw ProError.notFound }
                    guard Self.isBusy(status), attempt < retries else { break }
                    attempt += 1
                    await sleep(Self.backoff(attempt))
                    try Task.checkCancellation()
                }
            } catch let error as ProError {
                throw error
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                // Offline: the kept copy below.
            }
        }
        if let kept { return ProAnswer(data: kept.body, fetched: kept.fetched, stale: true) }
        throw ProError.unavailable
    }

    func get<T: Sendable>(_ path: String, maxAge: TimeInterval, _ parse: (Data) -> T?) async throws -> ProAnswer<T> {
        let answer = try await data(path, maxAge: maxAge)
        guard let value = parse(answer.data) else { throw ProError.unavailable }
        return answer.map { _ in value }
    }

    /// The kept copy only (instant first paint), whatever its age; marked stale.
    public func kept<T: Sendable>(_ path: String, _ parse: (Data) -> T?) -> ProAnswer<T>? {
        guard let row = cache.read(path), let value = parse(row.body) else { return nil }
        return ProAnswer(data: value, fetched: row.fetched, stale: true)
    }

    public static func pgn(_ data: Data) -> [ProPgnGame]? {
        String(data: data, encoding: .utf8).map(ProPGN.parse)
    }

    // MARK: Endpoints

    public func top() async throws -> ProAnswer<ProTopLists> { try await get(Path.top, maxAge: Self.minute, BroadcastParser.top) }
    public func keptTop() -> ProAnswer<ProTopLists>? { kept(Path.top, BroadcastParser.top) }

    public func search(_ q: String) async throws -> ProAnswer<[BroadcastEntry]> {
        try await get(Path.search(q), maxAge: 30 * Self.minute, BroadcastParser.search)
    }

    public func tour(_ id: String) async throws -> ProAnswer<ProTourView> { try await get(Path.tour(id), maxAge: Self.minute, BroadcastParser.tour) }
    public func keptTour(_ id: String) -> ProAnswer<ProTourView>? { kept(Path.tour(id), BroadcastParser.tour) }

    public func tourPgn(_ id: String, maxAge: TimeInterval = 10 * 60, retries: Int = 0) async throws -> ProAnswer<[ProPgnGame]> {
        let answer = try await data(Path.tourPgn(id), maxAge: maxAge, retries: retries)
        guard let value = Self.pgn(answer.data) else { throw ProError.unavailable }
        return answer.map { _ in value }
    }
    public func keptTourPgn(_ id: String) -> ProAnswer<[ProPgnGame]>? { kept(Path.tourPgn(id), Self.pgn) }

    public func round(_ id: String, live: Bool = true) async throws -> ProAnswer<ProRoundView> {
        try await get(Path.round(id), maxAge: live ? 30 : 6 * 3600, BroadcastParser.round)
    }
    public func keptRound(_ id: String) -> ProAnswer<ProRoundView>? { kept(Path.round(id), BroadcastParser.round) }

    public func roundPgn(_ id: String, live: Bool = true) async throws -> ProAnswer<[ProPgnGame]> {
        try await get(Path.roundPgn(id), maxAge: live ? 30 : 3600, Self.pgn)
    }

    public func streamers() async throws -> ProAnswer<[LiveStreamer]> { try await get(Path.streamers, maxAge: Self.minute, BroadcastParser.streamers) }

    public func fide(_ q: String) async throws -> ProAnswer<[FidePlayer]> {
        try await get(Path.fide(q), maxAge: 24 * 3600, BroadcastParser.fide)
    }

    // MARK: Results built on device

    public func keptResult<T: Codable & Sendable>(_ key: String, as _: T.Type, maxAge: TimeInterval) -> ProAnswer<T>? {
        guard let row = cache.read(key), let value = try? JSONDecoder().decode(T.self, from: row.body) else { return nil }
        return ProAnswer(data: value, fetched: row.fetched, stale: now().timeIntervalSince(row.fetched) >= maxAge)
    }

    public func keepResult<T: Encodable>(_ key: String, _ value: T) {
        guard let body = try? JSONEncoder().encode(value) else { return }
        cache.write(key, body: body, fetched: now())
    }
}

// MARK: - Head-to-head, Uzbek players, the daily game, opening a game

extension ProAPI {
    private struct KeptH2H: Codable { var pgns: [String] }

    /// The kept head-to-head, if any (instant paint, offline).
    public func keptHeadToHead(_ a: H2HPlayer, _ b: H2HPlayer) -> ProAnswer<[ProPgnGame]>? {
        keptResult(HeadToHead.key(a, b), as: KeptH2H.self, maxAge: HeadToHead.maxAge)
            .map { kept in kept.map { HeadToHead.filter($0.pgns.flatMap(ProPGN.parse), a, b) } }
    }

    /// Searches, reads and filters; keeps the result. Throws `unavailable` when nothing loads.
    public func headToHead(_ a: H2HPlayer, _ b: H2HPlayer) async throws -> ProAnswer<[ProPgnGame]> {
        let kept = keptHeadToHead(a, b)
        if let kept, !kept.stale { return kept }
        do {
            async let sa = search(HeadToHead.searchTerm(a.name))
            async let sb = search(HeadToHead.searchTerm(b.name))
            let (foundA, foundB) = try await (sa, sb)
            let tours = HeadToHead.sharedTours(foundA.data, foundB.data)
            var stale = foundA.stale || foundB.stale
            // At most two events at a time, each tried again while the worker is busy: Lichess
            // rate-limits bursts of PGN exports (the worker turns its 429 into a 503).
            let answers = await Self.limited(tours, width: HeadToHead.concurrentEvents) { id in
                try? await self.tourPgn(id, retries: HeadToHead.retries)
            }
            var missed = 0
            var games: [ProPgnGame] = []
            for answer in answers {
                if let answer {
                    if answer.stale { missed += 1 }
                    games += answer.data
                } else {
                    missed += 1
                }
            }
            let found = HeadToHead.filter(games, a, b)
            // An event that didn't load this time is tried again next visit: only a full read is kept.
            if missed == 0 && !stale { keepResult(HeadToHead.key(a, b), KeptH2H(pgns: found.map(\.pgn))) }
            stale = stale || (!tours.isEmpty && missed == tours.count)
            if stale, let kept, kept.data.count > found.count { return ProAnswer(data: kept.data, fetched: kept.fetched, stale: true) }
            return ProAnswer(data: found, fetched: now(), stale: stale)
        } catch {
            if let kept { return ProAnswer(data: kept.data, fetched: kept.fetched, stale: true) }
            throw error
        }
    }

    /// `work` over `items`, at most `width` at a time; results in the items' order.
    static func limited<T: Sendable, R: Sendable>(_ items: [T], width: Int, _ work: @escaping @Sendable (T) async -> R) async -> [R] {
        await withTaskGroup(of: (Int, R).self) { group in
            var out = [R?](repeating: nil, count: items.count)
            var next = 0
            while next < min(width, items.count) {
                let i = next
                group.addTask { (i, await work(items[i])) }
                next += 1
            }
            for await (i, r) in group {
                out[i] = r
                if next < items.count {
                    let j = next
                    group.addTask { (j, await work(items[j])) }
                    next += 1
                }
            }
            return out.map { $0! }
        }
    }

    public func keptUzbek() -> ProAnswer<[UzbekGame]>? {
        keptResult("uzbek", as: [UzbekGame].self, maxAge: UzbekPlayers.maxAge)
    }

    /// Reads the candidate rounds (edge-cached) and keeps the result for five minutes.
    public func uzbek() async throws -> ProAnswer<[UzbekGame]> {
        let kept = keptUzbek()
        if let kept, !kept.stale { return kept }
        do {
            let topAnswer = try await top()
            var stale = topAnswer.stale
            var stars: [[BroadcastEntry]] = []
            for name in UzbekPlayers.stars {
                if let found = try? await search(name) {
                    stale = stale || found.stale
                    stars.append(found.data)
                } else {
                    stale = true
                }
            }
            let candidates = UzbekPlayers.candidates(top: topAnswer.data, stars: stars)
            let rounds = await withTaskGroup(of: ProAnswer<ProRoundView>?.self) { group in
                for e in candidates {
                    group.addTask { try? await self.round(e.round.id, live: !e.round.finished) }
                }
                var out: [ProAnswer<ProRoundView>?] = []
                for await r in group { out.append(r) }
                return out
            }
            if rounds.contains(where: { $0 == nil || $0!.stale }) { stale = true }
            let games = UzbekPlayers.games(rounds.compactMap { $0?.data })
            keepResult("uzbek", games)
            return ProAnswer(data: games, fetched: now(), stale: stale)
        } catch {
            if let kept { return ProAnswer(data: kept.data, fetched: kept.fetched, stale: true) }
            throw error
        }
    }

    /// Today's game from the events kept on this device (instant, offline).
    public func keptDaily(on date: Date, calendar: Calendar = .current) -> ProAnswer<DailyGuess>? {
        let day = DailyGuessPicker.dayNumber(date, calendar: calendar)
        for tourId in DailyGuessPicker.tourOrder(day: day) {
            if let games = keptTourPgn(tourId), let pick = DailyGuessPicker.pick(games.data, day: day) {
                let guess = DailyGuess(game: pick.game, tourId: tourId, side: pick.side,
                                       fen: ProPGN.fen(after: DailyGuessPicker.cardPlies, pgn: pick.game.pgn))
                return ProAnswer(data: guess, fetched: games.fetched, stale: false)
            }
        }
        return nil
    }

    /// Today's game; tries the next event when one can't be read.
    public func daily(on date: Date, calendar: Calendar = .current) async -> DailyGuess? {
        let day = DailyGuessPicker.dayNumber(date, calendar: calendar)
        for tourId in DailyGuessPicker.tourOrder(day: day) {
            let answer = try? await tourPgn(tourId, maxAge: 24 * 3600)
            if let answer, let pick = DailyGuessPicker.pick(answer.data, day: day) {
                return DailyGuess(game: pick.game, tourId: tourId, side: pick.side,
                                  fen: ProPGN.fen(after: DailyGuessPicker.cardPlies, pgn: pick.game.pgn))
            }
        }
        return nil
    }

    // MARK: Opened games

    private static func gameKey(_ gameId: String) -> String { "game:\(gameId)" }

    /// A pro game opened before (its analysis included), whatever its age.
    public func storedGame(_ gameId: String) -> ProGame? {
        keptResult(Self.gameKey(gameId), as: ProGame.self, maxAge: .infinity)?.data
    }

    /// Keeps an opened pro game (and its analysis) on this device only.
    public func store(_ game: ProGame) { keepResult(Self.gameKey(game.id), game) }

    /// `pgn` as a pro game, the kept copy (and its analysis) when the moves haven't changed.
    public func prepare(_ pgn: ProPgnGame, side: Piece.Color, tourId: String?, roundName: String?,
                        photos: [Piece.Color: String] = [:]) -> ProGame? {
        guard var fresh = ProPGN.game(pgn, side: side, tourId: tourId, roundName: roundName, photos: photos) else {
            return storedGame(pgn.gameId)
        }
        if let kept = storedGame(pgn.gameId), kept.snapshot.moves == fresh.snapshot.moves,
           kept.snapshot.result == fresh.snapshot.result {
            fresh.snapshot.analysis = kept.snapshot.analysis
            fresh.snapshot.openingName = kept.snapshot.openingName
            fresh.info.white.photo = fresh.info.white.photo ?? kept.info.white.photo
            fresh.info.black.photo = fresh.info.black.photo ?? kept.info.black.photo
        }
        store(fresh)
        return fresh
    }

    /// A board from a round list as a pro game: its PGN from the round. Offline, a game opened
    /// before still opens; nil when it can't be read at all.
    public func open(_ row: ProGameRow, side: Piece.Color, tourId: String?, roundName: String?, live: Bool) async -> ProGame? {
        guard let answer = try? await roundPgn(row.roundId, live: live),
              let pgn = answer.data.first(where: { $0.gameId == row.id })
                ?? answer.data.first(where: { $0.white.name == row.white.name && $0.black.name == row.black.name })
        else { return storedGame(row.id) }
        var photos: [Piece.Color: String] = [:]
        photos[.white] = row.white.photo
        photos[.black] = row.black.photo
        return prepare(pgn, side: side, tourId: tourId, roundName: roundName, photos: photos)
    }

    /// Both players' photos from the event's page (by FIDE id); empty when it can't be read.
    public func photos(tourId: String?, white: ProSide, black: ProSide) async -> [Piece.Color: String] {
        guard let tourId, white.fideId != nil || black.fideId != nil,
              let tour = try? await tour(tourId) else { return [:] }
        var out: [Piece.Color: String] = [:]
        out[.white] = white.photo ?? white.fideId.flatMap { tour.data.photos[String($0)] }
        out[.black] = black.photo ?? black.fideId.flatMap { tour.data.photos[String($0)] }
        return out
    }
}
