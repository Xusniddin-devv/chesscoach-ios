import Testing
import Foundation
@testable import ChessCore

// The masters explorer on saved answers (Fixtures/Masters, the web's src/pro/__fixtures__,
// fetched 2026-12-14), and head-to-head reading events two at a time with retries on the
// worker's 503. No network.

private func mastersFixture(_ name: String, _ dir: String = "Fixtures/Masters") throws -> Data {
    let url = try #require(Bundle.module.url(forResource: name, withExtension: nil, subdirectory: dir))
    return try Data(contentsOf: url)
}

private let italian = Rules.fen(startFen: Rules.startFen, moves: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4"])!

/// Answers by URL; counts requests and the most at once.
private final class ProbeHTTP: HTTPClient, @unchecked Sendable {
    private let lock = NSLock()
    private let answer: @Sendable (URL, Int) async throws -> (Data, Int)
    private var calls: [String: Int] = [:]
    private var inFlight = 0
    private(set) var peak = 0
    var urls: [String] { lock.withLock { Array(calls.keys) } }

    init(_ answer: @escaping @Sendable (URL, Int) async throws -> (Data, Int)) { self.answer = answer }

    func calls(_ suffix: String) -> Int { lock.withLock { calls.filter { $0.key.hasSuffix(suffix) }.values.reduce(0, +) } }

    func get(_ url: URL, accept: String?) async throws -> (Data, Int) {
        let n = lock.withLock { () -> Int in
            inFlight += 1
            peak = max(peak, inFlight)
            calls[url.absoluteString, default: 0] += 1
            return calls[url.absoluteString]!
        }
        defer { lock.withLock { inFlight -= 1 } }
        return try await answer(url, n)
    }
}

@Suite struct MastersParsingTests {
    @Test func movesMostPlayedFirstWithCountsAndTopGames() throws {
        let p = try #require(Masters.parse(mastersFixture("masters-italian.json")))
        #expect(p.total == 15045 + 24281 + 11931)
        #expect(p.moves.prefix(3).map(\.san) == ["Bc5", "Nf6", "Be7"])
        #expect(p.moves[0].uci == "f8c5" && p.moves[0].games == 7272 + 13710 + 5915 && p.moves[0].averageRating == 2417)
        #expect(p.opening == Opening(eco: "C50", name: "Italian Game"))
        let top = try #require(p.topGames.first)
        #expect(top.id == "9fWPVa8k" && top.winner == .black && top.year == 2020 && top.uci == "f8c5")
        #expect(top.black == MasterPlayer(name: "Carlsen, Magnus", rating: 2863))
        #expect(p.share("f8c5") == 52)
        #expect(p.share("h7h5") == 0)
        #expect(p.sampleGame?.title == "Caruana – Carlsen · 2020")
    }

    @Test func aRarePositionsSampleGameSitsOnTheMove() throws {
        let p = try #require(Masters.parse(mastersFixture("masters-rare.json")))
        #expect(p.total == 1)
        #expect(p.moves[0].game?.id == "l2HoHeIT" && p.moves[0].game?.year == 1996)
        #expect(p.moves[0].game?.winner == nil)
        #expect(p.sampleGame?.id == "l2HoHeIT")
        #expect(p.opening == nil)
    }

    @Test func untrustedFieldsAreDroppedNotThrownOn() throws {
        let json: [String: Any] = [
            "white": "x",
            "moves": [
                ["uci": "e2e4", "san": "e4", "white": 3, "draws": 1, "black": 0],
                ["uci": "javascript:", "san": "x", "white": 9],
                ["uci": "d2d4", "san": "d4", "white": 0, "draws": 0, "black": 0],
                ["uci": "g1f3", "san": "Nf3", "white": -5, "draws": 7, "black": 1, "game": ["id": "<script>", "white": [:], "black": [:]]],
            ],
            "topGames": [NSNull(), ["id": "abcdEFGH", "white": ["name": "A"], "black": ["name": ""]]],
            "opening": ["eco": 1],
        ]
        let p = try #require(Masters.parse(JSONSerialization.data(withJSONObject: json)))
        #expect(p.moves.map(\.san) == ["Nf3", "e4"])
        #expect(p.moves[0].game == nil)
        #expect(p.total == 12)
        #expect(p.topGames.isEmpty)
        #expect(Masters.parse(Data("[]".utf8)) == nil)
    }

    @Test func moveNumbersAndThePlyAfterAPosition() throws {
        #expect(Masters.moveNumber(italian) == 3)
        #expect(Masters.moveNumber("bad") == 1)
        let pgn = try #require(ProPGN.parse(String(data: mastersFixture("masters-game.pgn"), encoding: .utf8)!).first)
        let game = try #require(ProPGN.game(pgn, side: .black, tourId: nil, roundName: nil))
        // Italian after 3.Bc4: Black's 3…Bc5 is ply 6.
        #expect(Masters.plyAfter(startFen: game.snapshot.startFen, moves: game.snapshot.moves, fen: italian) == 6)
        #expect(Masters.plyAfter(startFen: Rules.startFen, moves: ["e2e4"], fen: italian) == 0)
    }

    @Test func asksTheWorkerHidesOnFailureAndOpensAMasterGameAsAProGame() async throws {
        let body = try mastersFixture("masters-italian.json")
        let pgn = try mastersFixture("masters-game.pgn")
        let http = ProbeHTTP { url, _ in
            if url.absoluteString.contains("masters/pgn/9fWPVa8k") { return (pgn, 200) }
            if url.absoluteString.contains("masters?fen=") { return (body, 200) }
            return (Data(), 500)
        }
        let api = ProAPI(http: http, cache: ProMemoryCache())
        let p = try #require(await api.masters(at: italian.replacingOccurrences(of: " ", with: "  ")))
        #expect(p.moves.first?.san == "Bc5")
        #expect(http.urls.contains { $0.hasSuffix("masters?fen=r1bqkbnr%2Fpppp1ppp%2F2n5%2F4p3%2F2B1P3%2F5N2%2FPPPP1PPP%2FRNBQK2R%20b%20KQkq%20-%203%203") })
        // Past move 20: never asked.
        #expect(await api.masters(at: "8/8/8/8/8/8/8/K6k w - - 0 21") == nil)
        let sample = try #require(p.sampleGame)
        let game = try #require(await api.masterGame(sample, side: .white))
        #expect(game.snapshot.isProGame && game.snapshot.moves.count > 100 && game.info.black.shortName == "Carlsen")
        #expect(api.storedGame("9fWPVa8k") != nil)

        // Offline, or no master moves: no line.
        let offline = ProAPI(http: ProbeHTTP { _, _ in throw URLError(.notConnectedToInternet) }, cache: ProMemoryCache())
        #expect(await offline.masters(at: italian) == nil)
        let empty = ProAPI(http: ProbeHTTP { _, _ in (Data(#"{"white":0,"draws":0,"black":0,"moves":[]}"#.utf8), 200) }, cache: ProMemoryCache())
        #expect(await empty.masters(at: italian) == nil)
    }

    @Test func aSlowExplorerIsGivenUp() async throws {
        let slow = ProAPI(http: ProbeHTTP { _, _ in
            try await Task.sleep(for: .seconds(120))
            return (Data(), 200)
        }, cache: ProMemoryCache())
        let started = Date()
        await #expect(throws: (any Error).self) { _ = try await slow.data(ProAPI.Path.masters(italian), maxAge: 0, timeout: 0.2) }
        #expect(Date().timeIntervalSince(started) < 60)  // far below the stub's 120 s, even on a loaded machine
    }
}

@Suite struct HeadToHeadFetchTests {
    private let gukesh = HeadToHead.gukesh
    private let sindarov = HeadToHead.sindarov

    /// Both searches find the same `tours` events (copies of the WC search with new ids).
    private func searches(_ tours: [String]) throws -> Data {
        let wc = try JSONSerialization.jsonObject(with: mastersFixture("broadcast-search-sindarov.json", "Fixtures/Pro")) as! [String: Any]
        let first = (wc["currentPageResults"] as! [[String: Any]]).first { ($0["tour"] as! [String: Any])["id"] as! String == "qfkdt8mn" }!
        let rows = tours.map { id -> [String: Any] in
            var row = first
            var tour = row["tour"] as! [String: Any]
            tour["id"] = id
            row["tour"] = tour
            return row
        }
        return try JSONSerialization.data(withJSONObject: ["currentPageResults": rows])
    }

    @Test func atMostTwoEventsAtOnceBusyOnesTriedAgainPartialResultsKept() async throws {
        let tours = ["t0000001", "t0000002", "t0000003", "t0000004", "t0000005"]
        let search = try searches(tours)
        let pgn = try mastersFixture("broadcast-tour-wc.pgn", "Fixtures/Pro")
        let http = ProbeHTTP { url, n in
            let s = url.absoluteString
            if s.contains("search?q=") { return (search, 200) }
            try await Task.sleep(for: .milliseconds(20))
            // t2 is busy once, t4 always: retried twice, then left out.
            if s.hasSuffix("t0000002.pgn"), n == 1 { return (Data(), 503) }
            if s.hasSuffix("t0000004.pgn") { return (Data(), 503) }
            return (pgn, 200)
        }
        let waits = WaitLog()
        let api = ProAPI(http: http, cache: ProMemoryCache(), sleep: { waits.add($0) })
        let answer = try await api.headToHead(gukesh, sindarov)
        #expect(http.peak <= HeadToHead.concurrentEvents + 0)
        #expect(http.calls("t0000002.pgn") == 2)
        #expect(http.calls("t0000004.pgn") == 1 + HeadToHead.retries)
        #expect(waits.all.count == 1 + HeadToHead.retries)
        #expect(waits.all.allSatisfy { $0 >= 1 })
        // Four events read (the same 13 games in each, counted once): the partial result shows, not kept as full.
        #expect(answer.data.count == 13 && !answer.stale)
        #expect(api.keptHeadToHead(gukesh, sindarov) == nil)
    }
}

private final class WaitLog: @unchecked Sendable {
    private let lock = NSLock()
    private var waits: [TimeInterval] = []
    var all: [TimeInterval] { lock.withLock { waits } }
    func add(_ t: TimeInterval) { lock.withLock { waits.append(t) } }
}
