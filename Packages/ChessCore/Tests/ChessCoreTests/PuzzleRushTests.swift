import Testing
import Foundation
@testable import ChessCore

// Puzzle Rush and challenge links against Fixtures/Rush/web-challenge.json, written by the web
// code itself (feat/web: PuzzleRush.ts seededRandom / rushQueue, Challenge.ts challengeUrl), so a
// link made on one side opens the same puzzles on the other.

private struct WebFixture: Decodable {
    let random42: [Double]
    let queue123456: [String]
    let queue987654321: [String]
    let rushLink: String
    let setLink: String
    let anonLink: String
    let rushHash: String
}

private func web() throws -> WebFixture {
    let url = try #require(Bundle.module.url(forResource: "web-challenge", withExtension: "json", subdirectory: "Fixtures/Rush"))
    return try JSONDecoder().decode(WebFixture.self, from: Data(contentsOf: url))
}

private func r(_ solved: Bool, _ i: Int = 0) -> PuzzleRush.Result { .init(id: "p\(i)", rating: 600, solved: solved) }

@Suite struct PuzzleRushTests {
    @Test func targetClimbsFortyAPuzzleAndStopsAt2300() {
        #expect(PuzzleRush.target(0) == 500)
        #expect(PuzzleRush.target(10) == 900)
        #expect(PuzzleRush.target(25) == 1500)
        #expect(PuzzleRush.target(200) == 2300)
    }

    @Test func seededRandomMatchesTheWeb() throws {
        var random = SeededRandom(seed: 42)
        let xs = (0..<6).map { _ in random.next() }
        #expect(xs == (try web().random42))
    }

    @Test func queueMatchesTheWebForTheSameSeed() throws {
        let fixture = try web()
        #expect(PuzzleRush.queue(seed: 123_456).map(\.id) == fixture.queue123456)
        #expect(PuzzleRush.queue(seed: 987_654_321).map(\.id) == fixture.queue987654321)
    }

    @Test func queueIsShortUniqueAndGetsHarder() {
        let q = PuzzleRush.queue(seed: 123_456)
        #expect(q.count == PuzzleRush.length)
        #expect(Set(q.map(\.id)).count == q.count)
        #expect(q.allSatisfy { $0.moves.count <= PuzzleRush.maxMoves })
        func avg(_ r: Range<Int>) -> Double { Double(q[r].map(\.rating).reduce(0, +)) / Double(r.count) }
        #expect(avg(0..<10) < avg(10..<20))
        #expect(avg(10..<20) < avg(30..<40))
        for (i, p) in q.prefix(30).enumerated() { #expect(abs(p.rating - PuzzleRush.target(i)) <= 120) }
    }

    @Test func scoreCountsSolvesStrikesCountMisses() {
        let results = [r(true), r(false, 1), r(true, 2), r(true, 3)]
        #expect(PuzzleRush.score(results) == 3)
        #expect(PuzzleRush.strikes(results) == 1)
        #expect(PuzzleRush.hardestSolved(results) == 600)
        #expect(PuzzleRush.hardestSolved([r(false)]) == 0)
    }

    @Test func runEndsOnTheClockTheThirdStrikeOrAnEmptyQueue() {
        let two = [r(false), r(false, 1), r(true, 2)]
        #expect(!PuzzleRush.isOver(results: two, queueLength: 80, remaining: 5, maxStrikes: 3))
        #expect(PuzzleRush.isOver(results: two + [r(false, 3)], queueLength: 80, remaining: 5, maxStrikes: 3))
        #expect(PuzzleRush.isOver(results: two, queueLength: 80, remaining: 0, maxStrikes: 3))
        #expect(PuzzleRush.isOver(results: two, queueLength: 3))
        // A puzzle set has no clock and no strike limit.
        #expect(!PuzzleRush.isOver(results: [r(false), r(false, 1), r(false, 2)], queueLength: 10))
    }

    @Test func clockRoundsUp() {
        #expect(PuzzleRush.clockText(180) == "3:00")
        #expect(PuzzleRush.clockText(161.2) == "2:42")
        #expect(PuzzleRush.clockText(0.4) == "0:01")
        #expect(PuzzleRush.clockText(-0.005) == "0:00")
    }

    @Test func freePlayersGetOneRunADay() {
        #expect(PuzzleRush.canStart(isPro: false, lastFreeDay: nil, today: "2026-12-14"))
        #expect(PuzzleRush.canStart(isPro: false, lastFreeDay: "2026-12-13", today: "2026-12-14"))
        #expect(!PuzzleRush.canStart(isPro: false, lastFreeDay: "2026-12-14", today: "2026-12-14"))
        #expect(PuzzleRush.canStart(isPro: true, lastFreeDay: "2026-12-14", today: "2026-12-14"))
    }

    @Test func bestScore() {
        #expect(PuzzleRush.bestAfter(nil, score: 12) == (12, true))
        #expect(PuzzleRush.bestAfter(nil, score: 0) == (0, false))
        #expect(PuzzleRush.bestAfter(15, score: 12) == (15, false))
        #expect(PuzzleRush.bestAfter(15, score: 16) == (16, true))
    }
}

@Suite struct ChallengeLinkTests {
    @Test func encodesExactlyAsTheWeb() throws {
        let fixture = try web()
        #expect(Challenge.rush(seed: 987_654_321, score: 23, name: "Aziz").url()?.absoluteString == fixture.rushLink)
        #expect(Challenge.set(ids: ["02u0t", "06yGB", "0S92h"], score: 2, name: "Oʻtkir Ёлка").url()?.absoluteString == fixture.setLink)
        #expect(Challenge.rush(seed: 4_294_967_295, score: 0).url(origin: "https://chessc.uz/")?.absoluteString == fixture.anonLink)
        #expect(Challenge.rush(seed: 7, score: 3, name: "<script>alert(1)</script>" + String(repeating: "y", count: 40)).encoded == fixture.rushHash)
    }

    @Test func decodesTheWebsLinks() throws {
        let fixture = try web()
        #expect(Challenge(link: fixture.rushLink) == .rush(seed: 987_654_321, score: 23, name: "Aziz"))
        #expect(Challenge(link: fixture.setLink) == .set(ids: ["02u0t", "06yGB", "0S92h"], score: 2, name: "Oʻtkir Ёлка"))
        #expect(Challenge(link: fixture.anonLink) == .rush(seed: 4_294_967_295, score: 0))
        #expect(Challenge(link: "#" + fixture.rushHash)?.name == "scriptalert(1)/scrip")
    }

    @Test func roundTrips() {
        for c in [Challenge.rush(seed: 1, score: 300, name: "  Ana  "), .set(ids: ["02u0t"], score: 1), .rush(seed: 99, score: 0, name: "😀")] {
            var expected = c
            expected.name = Challenge.cleanName(c.name)
            #expect(Challenge(link: c.encoded) == expected)
        }
    }

    @Test func aLinkReplaysTheSamePuzzles() throws {
        let c = try #require(Challenge(link: try web().rushLink))
        #expect(c.queue()?.map(\.id) == (try web().queue987654321))
        let set = try #require(Challenge(link: try web().setLink))
        let ids = PuzzleBank.all.prefix(3).map(\.id)
        #expect(Challenge.set(ids: ids, score: 1).queue()?.map(\.id) == ids)
        // An id this build doesn't have: no challenge.
        #expect(set.queue(lookup: { _ in nil }) == nil)
    }

    private func raw(_ object: Any) -> String {
        let data = try! JSONSerialization.data(withJSONObject: object, options: [.fragmentsAllowed])
        return data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    @Test func rejectsMalformedPayloads() {
        #expect(Challenge(link: "") == nil)
        #expect(Challenge(link: "#") == nil)
        #expect(Challenge(link: "#not base64!") == nil)
        #expect(Challenge(link: "#" + raw("just a string")) == nil)
        #expect(Challenge(link: "#" + raw([1, 2])) == nil)
        #expect(Challenge(link: "#" + raw(["v": 2, "m": "rush", "s": 5, "sc": 1])) == nil)
        #expect(Challenge(link: "#" + raw(["v": 1, "m": "blitz", "s": 5, "sc": 1])) == nil)
        #expect(Challenge(link: "#" + raw(["v": 1, "m": "rush", "s": 0, "sc": 1])) == nil)
        #expect(Challenge(link: "#" + raw(["v": 1, "m": "rush", "s": 1.5, "sc": 1])) == nil)
        #expect(Challenge(link: "#" + raw(["v": 1, "m": "rush", "s": 5, "sc": -1])) == nil)
        #expect(Challenge(link: "#" + raw(["v": 1, "m": "rush", "s": 5, "sc": 9999])) == nil)
        #expect(Challenge(link: "#" + raw(["v": 1, "m": "rush", "s": "5", "sc": 1])) == nil)
        #expect(Challenge(link: "#" + raw(["v": 1, "m": "rush", "s": true, "sc": 1])) == nil)
        #expect(Challenge(link: "#" + raw(["v": 1, "m": "set", "ids": [String](), "sc": 0])) == nil)
        #expect(Challenge(link: "#" + raw(["v": 1, "m": "set", "ids": ["02u0t", "02u0t"], "sc": 0])) == nil)
        #expect(Challenge(link: "#" + raw(["v": 1, "m": "set", "ids": ["../x"], "sc": 0])) == nil)
        #expect(Challenge(link: "#" + raw(["v": 1, "m": "set", "ids": ["02u0t"], "sc": 2])) == nil)
        let many = (0...Challenge.maxIds).map { "a" + String(format: "%04d", $0) }
        #expect(Challenge(link: "#" + raw(["v": 1, "m": "set", "ids": many, "sc": 0])) == nil)
        #expect(Challenge(link: "#" + String(repeating: "A", count: Challenge.maxHash + 1)) == nil)
        // Bytes that aren't UTF-8.
        let bad = Data([0xFF, 0xFE, 0x7B]).base64EncodedString().replacingOccurrences(of: "=", with: "")
        #expect(Challenge(link: "#" + bad) == nil)
    }

    @Test func namesAreCleanedAndCapped() {
        #expect(Challenge.cleanName("  <img src=x onerror=alert(1)>  ") == "img src=x onerror=al")
        #expect(Challenge.cleanName("**bold** [e4]") == "bold e4")
        #expect(Challenge.cleanName("a\u{0}b\u{202E}c\nd") == "abc d")
        #expect(Challenge.cleanName(String(repeating: "x", count: 50))?.count == Challenge.maxName)
        #expect(Challenge.cleanName(String(repeating: "😀", count: 30)) == String(repeating: "😀", count: 20))
        #expect(Challenge.cleanName("   ") == nil)
        // A name that cleans to nothing is dropped, the challenge stays.
        #expect(Challenge(link: "#" + raw(["v": 1, "m": "rush", "s": 7, "sc": 3, "n": "<>"])) == .rush(seed: 7, score: 3))
    }

    @Test func outcome() {
        #expect(Challenge.outcome(mine: 5, theirs: 3) == .won)
        #expect(Challenge.outcome(mine: 3, theirs: 5) == .lost)
        #expect(Challenge.outcome(mine: 4, theirs: 4) == .tied)
    }
}
