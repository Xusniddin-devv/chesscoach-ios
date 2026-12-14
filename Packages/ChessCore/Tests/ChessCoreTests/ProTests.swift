import Testing
import Foundation
@testable import ChessCore

// Pro games on saved Lichess answers (Fixtures/Pro, fetched 2026-12-14 through the worker):
// parsers, broadcast PGN → pro game, head-to-head, Uzbek players, the daily GM guess, and the
// device cache (fresh, stale, offline). No network.

private func pro(_ name: String) throws -> Data {
    let url = try #require(Bundle.module.url(forResource: name, withExtension: nil, subdirectory: "Fixtures/Pro"))
    return try Data(contentsOf: url)
}

private func proText(_ name: String) throws -> String {
    try #require(String(data: pro(name), encoding: .utf8))
}

/// Answers from a closure; counts requests.
private final class StubHTTP: HTTPClient, @unchecked Sendable {
    private let lock = NSLock()
    private var answer: @Sendable (URL) throws -> (Data, Int)
    private var _count = 0
    var count: Int { lock.withLock { _count } }

    init(_ answer: @escaping @Sendable (URL) throws -> (Data, Int)) { self.answer = answer }

    func set(_ answer: @escaping @Sendable (URL) throws -> (Data, Int)) { lock.withLock { self.answer = answer } }

    func get(_ url: URL, accept: String?) async throws -> (Data, Int) {
        let f = lock.withLock { _count += 1; return answer }
        return try f(url)
    }
}

private struct Offline: Error {}

@Suite struct BroadcastParserTests {
    @Test func topLiveThenPast() throws {
        let top = try #require(BroadcastParser.top(pro("broadcast-top.json")))
        #expect(top.active.count == 6)
        #expect(top.active[0].tour.name.contains("U7-U17"))
        #expect(top.active[0].round.id == "fbxRwKGt" && top.active[0].round.name == "Round 8" && top.active[0].round.ongoing)
        #expect(top.past[0].tour.id == "4TpVhDCO" && top.past[0].tour.location == "Nukus, Uzbekistan" && top.past[0].tour.tier == 3)
        #expect(top.past[0].round.finished)
        #expect(BroadcastParser.sorted(top.active)[0].round.ongoing)
    }

    @Test func searchAndTour() throws {
        let found = try #require(BroadcastParser.search(pro("broadcast-search-gukesh.json")))
        #expect(found[0].tour.id == "qfkdt8mn" && found[0].tour.tier == 5)
        #expect(found[0].tour.players == "Gukesh Dommaraju vs Javokhir Sindarov")
        let tour = try #require(BroadcastParser.tour(pro("broadcast-tour-wc.json")))
        #expect(tour.rounds.count == 13)
        #expect(tour.rounds[12].id == "S4C6oJ1k" && tour.rounds[12].name == "Game 13" && tour.rounds[12].finished)
        #expect(tour.photos.keys.sorted() == ["14205483", "46616543"])
        #expect(BroadcastParser.tour(Data("{}".utf8)) == nil)
    }

    @Test func roundPlayersFederationsRatingsPhotos() throws {
        let round = try #require(BroadcastParser.round(pro("broadcast-round-wc13.json")))
        #expect(round.games.count == 1)
        let g = round.games[0]
        #expect(g.white.name == "Sindarov, Javokhir" && g.white.fed == "UZB" && g.white.rating == 2782)
        #expect(g.white.title == "GM" && g.white.fideId == 14205483)
        #expect(g.white.photo?.hasPrefix("https://image.lichess.org/") == true)
        #expect(g.black.fed == "IND")
        #expect(g.result == .draw)
        let live = try #require(BroadcastParser.round(pro("broadcast-round-live.json")))
        #expect(live.games.filter { $0.result == .ongoing }.count == 1)
    }

    @Test func resultsAndNames() {
        #expect(BroadcastParser.result("½-½") == .draw)
        #expect(BroadcastParser.result("*") == .ongoing)
        #expect(BroadcastParser.result(nil) == .ongoing)
        #expect(ProNames.short("Sindarov, Javokhir") == "Sindarov")
        #expect(ProNames.short("Gukesh D") == "Gukesh")
        #expect(ProNames.display("Sindarov, Javokhir") == "Javokhir Sindarov")
        #expect(ProNames.display("Gukesh D") == "Gukesh D")
    }

    @Test func streamersOnlyTwitchAndYouTubeWithALink() throws {
        let live = try #require(BroadcastParser.streamers(pro("streamer-live.json")))
        #expect(live.count == 5)
        #expect(live[0].name == "Arturblunder" && live[0].title == "CM" && live[0].service == .twitch)
        #expect(live[0].url.absoluteString == "https://www.twitch.tv/arturblunder")
        #expect(live[3].service == .youtube)
        let kick = Data(#"[{"id":"x","stream":{"service":"kick"},"streamer":{}}]"#.utf8)
        #expect(BroadcastParser.streamers(kick) == [])
    }

    @Test func fideSearch() throws {
        let players = try #require(BroadcastParser.fide(pro("fide-sindarov.json")))
        #expect(players.count == 7)
        #expect(players[0].id == 14205483 && players[0].name == "Sindarov, Javokhir" && players[0].fed == "UZB")
        #expect(players[0].title == "GM" && players[0].standard == 2782 && players[0].photo != nil)
    }
}

@Suite struct ProPGNTests {
    @Test func splitsATourIntoItsGames() throws {
        let text = try proText("broadcast-tour-wc.pgn")
        #expect(ProPGN.split(text).count == 13)
        let wc = ProPGN.parse(text)
        #expect(wc.count == 13)
        #expect(wc[0].gameId == "j7pdr7s2" && wc[0].roundId == "xLgOJ6cb" && wc[0].result == .draw)
        #expect(wc[0].event == "FIDE World Chess Championship 2026" && wc[0].round == "1" && wc[0].roundName == "Game 1")
        #expect(wc[0].white.name == "Sindarov, Javokhir" && wc[0].white.fideId == 14205483 && wc[0].white.rating == 2782)
        #expect(wc[0].plies == 76)
        let live = ProPGN.parse(try proText("broadcast-round-live.pgn"))
        #expect(live.count == 9)
        #expect(live[0].roundId == "fbxRwKGt")
    }

    @Test func aProGameIsNamedForBothPlayersAndNeverTheUsers() throws {
        let wc = ProPGN.parse(try proText("broadcast-tour-wc.pgn"))
        let game = try #require(ProPGN.game(wc[5], side: .black, tourId: "qfkdt8mn", roundName: "Game 6"))
        #expect(game.snapshot.id == ProPGN.snapshotId(wc[5].gameId))
        #expect(game.snapshot.isProGame && !game.snapshot.isImported && !game.snapshot.isFreeplay)
        #expect(game.snapshot.userColor == .black)
        #expect(game.snapshot.result == .blackWins)
        #expect(game.snapshot.moves.count == wc[5].plies)
        #expect(game.info.event == "FIDE World Chess Championship 2026" && game.info.round == "Game 6")
        #expect(game.info.tourId == "qfkdt8mn" && game.info.roundId == "b0ACq4LF")
        #expect(game.info.black.name == "Sindarov, Javokhir")
        #expect(game.snapshot.opponentName == "Gukesh D")
        #expect(game.snapshot.externalURL?.hasPrefix("https://lichess.org/broadcast/") == true)
        // Kept and read back: players and moves survive.
        let back = try JSONDecoder().decode(ProGame.self, from: JSONEncoder().encode(game))
        #expect(back == game)
    }

    @Test func aCorruptMoveGivesNoGame() throws {
        var bad = ProPGN.parse(try proText("broadcast-tour-wc.pgn"))[0]
        bad.pgn = bad.pgn.replacingOccurrences(of: "1. e4", with: "1. e5")
        #expect(ProPGN.game(bad) == nil)
    }
}

@Suite struct HeadToHeadTests {
    let gukesh = HeadToHead.gukesh
    let sindarov = HeadToHead.sindarov

    @Test func keepsGamesWithBothPlayersNewestFirstOnceEach() throws {
        let wc = ProPGN.parse(try proText("broadcast-tour-wc.pgn"))
        let others = ProPGN.parse(try proText("broadcast-round-live.pgn"))
        let found = HeadToHead.filter(others + wc + wc, gukesh, sindarov)
        #expect(found.count == 13)
        #expect(found.first?.round == "13")
        #expect(found.last?.round == "1")
        #expect(HeadToHead.filter(others, gukesh, sindarov).isEmpty)
    }

    @Test func scoresTheMatch() throws {
        let wc = ProPGN.parse(try proText("broadcast-tour-wc.pgn"))
        let score = HeadToHead.score(HeadToHead.filter(wc, gukesh, sindarov), a: sindarov)
        #expect(score == H2HScore(aWins: 3, bWins: 1, draws: 9, ongoing: 0, aPoints: 7.5, bPoints: 5.5))
        #expect(HeadToHead.points(score.aPoints) == "7½")
        #expect(HeadToHead.points(0.5) == "½")
        #expect(HeadToHead.points(4) == "4")
    }

    @Test func matchesByFideIdElseSurname() {
        #expect(HeadToHead.isPlayer(ProSide(name: "Gukesh D", fideId: 46616543), gukesh))
        #expect(!HeadToHead.isPlayer(ProSide(name: "Gukesh D", fideId: 1), gukesh))
        #expect(HeadToHead.isPlayer(ProSide(name: "Sindarov,Javokhir"), H2HPlayer(name: "Sindarov, J.")))
        #expect(HeadToHead.isPlayer(ProSide(name: "Abdusattorov, Nodirbek"), H2HPlayer(name: "ABDUSATTOROV N")))
        #expect(HeadToHead.searchTerm("Gukesh D") == "Gukesh")
        #expect(HeadToHead.key(gukesh, sindarov) == HeadToHead.key(sindarov, gukesh))
        #expect(HeadToHead.isPreset(gukesh, sindarov))
        #expect(!HeadToHead.isPreset(sindarov, gukesh))
    }

    @Test func readsTheBroadcastsFoundForBoth() throws {
        let a = try #require(BroadcastParser.search(pro("broadcast-search-gukesh.json")))
        let b = try #require(BroadcastParser.search(pro("broadcast-search-sindarov.json")))
        let tours = HeadToHead.sharedTours(a, b)
        #expect(tours.first == "qfkdt8mn")
        #expect(tours.allSatisfy { id in b.contains { $0.tour.id == id } })
        #expect(tours.count <= HeadToHead.maxTours)
    }

    @Test func loadsKeepsAndServesOffline() async throws {
        let wcPgn = try pro("broadcast-tour-wc.pgn")
        let searchG = try pro("broadcast-search-gukesh.json")
        let searchS = try pro("broadcast-search-sindarov.json")
        let http = StubHTTP { url in
            let s = url.absoluteString
            if s.contains("search?q=Gukesh") { return (searchG, 200) }
            if s.contains("search?q=Sindarov") { return (searchS, 200) }
            if s.hasSuffix("tour/qfkdt8mn.pgn") { return (wcPgn, 200) }
            return (Data("".utf8), 200)
        }
        let clock = Clock()
        let api = ProAPI(http: http, cache: ProMemoryCache(), now: { clock.now })
        let first = try await api.headToHead(gukesh, sindarov)
        #expect(first.data.count == 13 && !first.stale)
        // Kept for an hour: no requests.
        let calls = http.count
        let again = try await api.headToHead(sindarov, gukesh)
        #expect(again.data.count == 13 && http.count == calls)
        // Later and offline: the kept games, marked stale.
        clock.now += 2 * 3600
        http.set { _ in throw Offline() }
        let offline = try await api.headToHead(gukesh, sindarov)
        #expect(offline.data.count == 13 && offline.stale)
        // Nothing kept, offline: unavailable.
        await #expect(throws: ProError.unavailable) {
            _ = try await api.headToHead(H2HPlayer(name: "Carlsen, Magnus", fideId: 1503014), sindarov)
        }
    }
}

private final class Clock: @unchecked Sendable {
    private let lock = NSLock()
    private var _now = Date(timeIntervalSince1970: 1_797_000_000)
    var now: Date {
        get { lock.withLock { _now } }
        set { lock.withLock { _now = newValue } }
    }
}

@Suite struct UzbekPlayersTests {
    @Test func candidatesInUzbekistanAndStarsFirstNoRepeats() throws {
        let top = try #require(BroadcastParser.top(pro("broadcast-top.json")))
        let stars = [try #require(BroadcastParser.search(pro("broadcast-search-sindarov.json")))]
        let picked = UzbekPlayers.candidates(top: top, stars: stars)
        #expect(picked[0].tour.id == "qfkdt8mn")
        #expect(picked.contains { $0.tour.location == "Nukus, Uzbekistan" })
        #expect(Set(picked.map(\.round.id)).count == picked.count)
    }

    @Test func keepsBoardsWithAUzbPlayerLiveFirst() throws {
        var live = try #require(BroadcastParser.round(pro("broadcast-round-live.json")))
        live.round.ongoing = true
        let wc = try #require(BroadcastParser.round(pro("broadcast-round-wc13.json")))
        let games = UzbekPlayers.games([wc, live])
        #expect(games.count > 1)
        #expect(games.allSatisfy { UzbekPlayers.hasUzbekPlayer($0.game) })
        #expect(games[0].live)
        let match = try #require(games.first { $0.tour.id == "qfkdt8mn" })
        #expect(match.game.white.name == "Sindarov, Javokhir" && match.side == .white)
    }
}

@Suite struct DailyGuessTests {
    @Test func aDecisiveGameTheWinnerToGuessTheSameAllDay() throws {
        let wc = ProPGN.parse(try proText("broadcast-tour-wc.pgn"))
        let pick = try #require(DailyGuessPicker.pick(wc, day: 20_000))
        #expect(pick.game.result == .whiteWins || pick.game.result == .blackWins)
        #expect(pick.side == (pick.game.result == .whiteWins ? .white : .black))
        #expect(DailyGuessPicker.pick(wc, day: 20_000)?.game.gameId == pick.game.gameId)
        let days = Set((0..<8).compactMap { DailyGuessPicker.pick(wc, day: 20_000 + $0)?.game.gameId })
        #expect(days.count > 1)
        #expect(DailyGuessPicker.pick(wc.filter { $0.result == .draw }, day: 1) == nil)
    }

    @Test func freePlayersOneProGameADayProAny() throws {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try #require(TimeZone(identifier: "Asia/Tashkent"))
        let now = try #require(calendar.date(from: DateComponents(year: 2026, month: 12, day: 14, hour: 10)))
        let tomorrow = try #require(calendar.date(from: DateComponents(year: 2026, month: 12, day: 15, hour: 1)))
        let today = (day: Optional(DailyGuessPicker.dayKey(now, calendar: calendar)), gameId: Optional("a"))
        #expect(today.day == "2026-12-14")
        func can(_ id: String, _ isPro: Bool, _ at: Date, _ last: (day: String?, gameId: String?)) -> Bool {
            ProGuessAllowance.canGuess(gameId: id, isPro: isPro, now: at, last: last, calendar: calendar)
        }
        #expect(can("a", false, now, (nil, nil)))
        #expect(can("a", false, now, today))
        #expect(!can("b", false, now, today))
        #expect(can("b", true, now, today))
        #expect(can("b", false, tomorrow, today))
        #expect(DailyGuessPicker.dayNumber(tomorrow, calendar: calendar) == DailyGuessPicker.dayNumber(now, calendar: calendar) + 1)
    }

    @Test func dailyFallsBackToTheNextEvent() async throws {
        let wcPgn = try pro("broadcast-tour-wc.pgn")
        let http = StubHTTP { url in
            url.absoluteString.hasSuffix("tour/qfkdt8mn.pgn") ? (wcPgn, 200) : (Data(), 502)
        }
        let api = ProAPI(http: http, cache: ProMemoryCache())
        let daily = try #require(await api.daily(on: .now))
        #expect(daily.tourId == "qfkdt8mn")
        #expect(daily.fen != Rules.startFen)
        #expect(daily.player.name == (daily.side == .white ? daily.game.white.name : daily.game.black.name))
    }
}

@Suite struct ProCacheTests {
    @Test func freshCopyThenNetworkThenStaleThenUnavailable() async throws {
        let body = try pro("streamer-live.json")
        let http = StubHTTP { _ in (body, 200) }
        let clock = Clock()
        let api = ProAPI(http: http, cache: ProMemoryCache(), now: { clock.now })
        let first = try await api.streamers()
        #expect(first.data.count == 5 && !first.stale && http.count == 1)
        _ = try await api.streamers()
        #expect(http.count == 1)  // younger than a minute: the kept copy
        clock.now += 120
        http.set { _ in throw Offline() }
        let offline = try await api.streamers()
        #expect(offline.stale && offline.data.count == 5)
        #expect(api.keptTop() == nil)
        await #expect(throws: ProError.unavailable) { _ = try await api.tourPgn("qfkdt8mn") }
    }

    @Test func htmlIsNotDataAnd404IsNotFound() async throws {
        let http = StubHTTP { _ in (Data("<!doctype html>".utf8), 200) }
        let api = ProAPI(http: http, cache: ProMemoryCache())
        await #expect(throws: ProError.unavailable) { _ = try await api.fide("nobody here") }
        http.set { _ in (Data(#"{"error":"not_found"}"#.utf8), 404) }
        await #expect(throws: ProError.notFound) { _ = try await api.tour("zzzzzzzz") }
    }

    @Test func diskCacheKeepsBodyAndFetchDate() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("pro-cache-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: dir) }
        let cache = ProDiskCache(directory: dir)
        let when = Date(timeIntervalSince1970: 1_797_000_000)
        cache.write("search?q=Sindarov", body: Data("abc".utf8), fetched: when)
        let row = try #require(cache.read("search?q=Sindarov"))
        #expect(row.body == Data("abc".utf8))
        #expect(abs(row.fetched.timeIntervalSince(when)) < 1)
        #expect(cache.read("search?q=Gukesh") == nil)
    }

    @Test func openedGamesKeepTheirAnalysisWhileTheMovesAreTheSame() throws {
        let api = ProAPI(http: StubHTTP { _ in throw Offline() }, cache: ProMemoryCache())
        let pgn = ProPGN.parse(try proText("broadcast-tour-wc.pgn"))[2]
        var game = try #require(api.prepare(pgn, side: .white, tourId: "qfkdt8mn", roundName: nil))
        game.snapshot.openingName = "Kept"
        api.store(game)
        let again = try #require(api.prepare(pgn, side: .white, tourId: "qfkdt8mn", roundName: nil))
        #expect(again.snapshot.openingName == "Kept")
        #expect(api.storedGame(pgn.gameId)?.snapshot.id == game.snapshot.id)
    }
}
