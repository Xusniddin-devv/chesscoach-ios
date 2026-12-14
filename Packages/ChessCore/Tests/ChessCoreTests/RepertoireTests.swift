import Testing
import Foundation
@testable import ChessCore

// The repertoire from fixture games (both colours, reviewed and not, plus games that must be left
// out), its insights, and a weak spot played through as a drill. Same games and expectations as
// the web's core/repertoire/Repertoire.test.ts.

private struct Mistake {
    var ply: Int
    var cls: MoveClass
    var best: String
    var pv: [String] = []
    var drop: Double = 0
}

private func verdict(_ ply: Int, _ uci: String, _ san: String, _ fenBefore: String, _ cls: MoveClass,
                     best: String = "", pv: [String] = [], drop: Double = 0) -> Verdict {
    let mover: Piece.Color = ply % 2 == 1 ? .white : .black
    let bestSan = best.isEmpty ? san : (Rules.apply(uci: best, to: fenBefore)?.san ?? best)
    let facts = MoveFacts(fenBefore: fenBefore, fenAfter: "", playedUci: uci, playedSan: san, bestUci: best, bestPv: pv,
                          bestReplyUci: "", cpLoss: 0, evalAfterWhiteCp: 0, mateForMoverBefore: nil,
                          mateAgainstMoverAfter: nil, moveNumber: (ply + 1) / 2, mover: mover)
    return Verdict(ply: ply, san: san, uci: uci, mover: mover, classification: cls, cpLoss: 0, winDrop: drop,
                   evalWhiteCp: 0, mateBefore: nil, mateAfter: nil, bestMove: best.isEmpty ? uci : best,
                   bestSan: bestSan, bestLineSan: [], motifs: [], facts: facts)
}

/// A game from SAN; `review` adds a full analysis (every move good, except the mistakes).
private func game(_ id: Int, _ color: Piece.Color, _ sans: String, _ result: GameResult,
                  review: [Mistake]? = nil, source: String? = nil) -> GameSnapshot {
    var fen = Rules.startFen
    var moves: [String] = []
    var out: [String] = []
    var verdicts: [Verdict] = []
    for (i, san) in sans.split(separator: " ").map(String.init).enumerated() {
        let uci = Rules.uci(san: san, fen: fen)!
        let applied = Rules.apply(uci: uci, to: fen)!
        let m = review?.first { $0.ply == i + 1 }
        verdicts.append(verdict(i + 1, uci, applied.san, fen, m?.cls ?? .good, best: m?.best ?? "", pv: m?.pv ?? [], drop: m?.drop ?? 0))
        moves.append(uci)
        out.append(applied.san)
        fen = applied.fenAfter
    }
    var s = GameSnapshot(id: UUID(uuidString: String(format: "00000000-0000-0000-0000-%012d", id))!,
                         date: Date(timeIntervalSince1970: 1_796_000_000 + Double(id) * 86_400), botId: "ron",
                         userColor: color, mode: .training, startFen: Rules.startFen, moves: moves, sans: out,
                         result: result, verdicts: [], analysisVersion: 1, playerRatingUsed: 1200, source: source)
    if review != nil {
        s.analysis = GameAnalysis(depth: 14, verdicts: verdicts, whiteWin: Array(repeating: 50, count: verdicts.count + 1),
                                  accuracyWhite: 80, accuracyBlack: 80)
    }
    return s
}

private let fried = "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 d4 exd4"
// White: 6.d4 is the spot; the review says 6.Nxf7 (Fried Liver) is the fix, the engine line follows.
private let fix = Mistake(ply: 11, cls: .mistake, best: "g5f7", pv: ["g5f7", "e8f7", "d1f3", "f7e6"], drop: 14)

private let games: [GameSnapshot] = {
    var blunder = fix
    blunder.drop = 22
    blunder.cls = .blunder
    return [
        game(1, .white, "\(fried) O-O Be7", .blackWins, review: [fix]),
        game(2, .white, "\(fried) Bxd5 Qxd5", .blackWins, review: [blunder]),
        game(3, .white, "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6", .whiteWins, review: []),
        game(4, .white, "d4 d5 c4 e6 Nc3 Nf6", .draw),
        game(5, .white, "e4 c5 h3 Nc6 Nf3 e5", .blackWins),
        game(6, .white, "e4 c5 h3 d6 Nf3 Nf6", .blackWins),
        game(7, .black, "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6", .blackWins),
        game(8, .black, "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7", .whiteWins, review: [Mistake(ply: 10, cls: .inaccuracy, best: "a7a6", drop: 6)]),
        game(9, .black, "d4 Nf6 c4 e6 Nc3 Bb4", .whiteWins),
        // Never part of the repertoire: the analysis board, a pro game, an unfinished game.
        game(10, .white, "e4 e5 Nf3 Nc6", .whiteWins, source: GameSnapshot.Source.freeplay),
        game(11, .black, "e4 e5 Nf3 Nc6", .blackWins, source: GameSnapshot.Source.pro),
        game(12, .white, "e4 e5 Nf3 Nc6", .ongoing),
    ]
}()

@Suite struct RepertoireTreeTests {
    @Test func whiteGamesAndScoreByMoveMostPlayedFirst() throws {
        let r = Repertoire.build(games, color: .white)
        #expect(r.tally == Tally(games: 6, wins: 1, draws: 1, losses: 4))
        #expect(r.root.children.map { "\($0.san) \($0.tally.games)" } == ["e4 5", "d4 1"])
        let e4 = r.root.children[0]
        #expect(e4.children.map(\.san) == ["e5", "c5"])
        #expect(e4.tally.score == 20)
        let bc4 = try #require(r.root.node(at: ["e2e4", "e7e5", "g1f3", "b8c6", "f1c4"]))
        #expect(bc4.tally.games == 3)
        #expect(bc4.opening?.name == "Italian Game")
        #expect(bc4.children.map(\.san) == ["Nf6", "Bc5"])
        #expect(r.root.node(at: ["a2a3"]) == nil)
        #expect(r.root.mainLine(plies: 4).map(\.san) == ["e4", "e5", "Nf3", "Nc6"])
    }

    @Test func openingsByFamilyProBoardAndUnfinishedLeftOut() {
        let w = Repertoire.build(games, color: .white)
        #expect(w.openings.map { "\($0.name) \($0.tally.games) \($0.tally.score)" }
                == ["Italian Game 3 33", "Sicilian Defense 2 0", "Queen's Gambit Declined 1 50"])
        let b = Repertoire.build(games, color: .black)
        #expect(b.tally.games == 3)
        #expect(b.openings.map(\.name) == ["Sicilian Defense", "Nimzo-Indian Defense"])
        #expect(b.openings[0].tally == Tally(games: 2, wins: 1, draws: 0, losses: 1))
        #expect(Repertoire.family("Sicilian Defense: Najdorf Variation, English Attack") == "Sicilian Defense")
    }

    @Test func weakSpotsReviewedMistakesThenBookExitsInLostGames() throws {
        let r = Repertoire.build(games, color: .white)
        #expect(r.weakSpots.count == 2)
        let first = r.weakSpots[0], second = r.weakSpots[1]
        #expect(first.kind == .mistake && first.games == 2 && first.losses == 2 && first.moveNumber == 6 && first.drop == 18)
        #expect(first.played.uci == "d2d4" && first.played.san == "d4")
        #expect(first.fix?.uci == "g5f7" && first.fix?.san == "Nxf7" && first.fix?.line == ["g5f7", "e8f7", "d1f3", "f7e6"])
        #expect(first.sans.joined(separator: " ") == "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5")
        #expect(first.opening?.name.contains("Two Knights") == true)
        // 2.h3 left the book in both lost Sicilians: one spot, no stored fix (the engine finds it).
        #expect(second.kind == .book && second.games == 2 && second.losses == 2 && second.moveNumber == 2 && second.played.uci == "h2h3")
        #expect(second.fix == nil)
        // One such loss alone is no pattern.
        #expect(Repertoire.build([games[4]], color: .white).weakSpots.isEmpty)
        // Black: only an inaccuracy (not big) in a reviewed game, and unreviewed losses never left the book first.
        #expect(Repertoire.build(games, color: .black).weakSpots.isEmpty)
    }

    @Test func aBigMistakeAfterMove12IsNoLineToFix() {
        let long = "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O a4 a6 Re1 Ba7 h3 h6 Nbd2 Re8 Nf1 Be6 Bxe6 Rxe6 Ng3 d5"
        let g = game(20, .white, long, .blackWins, review: [Mistake(ply: 25, cls: .blunder, best: "d1b3")])
        #expect(Repertoire.firstBigMistake(g)?.ply == 25)
        #expect(Repertoire.build([g], color: .white).weakSpots.isEmpty)
    }

    @Test func firstBigMistakeIgnoresTheOpponentAndSmallMistakes() {
        #expect(Repertoire.firstBigMistake(games[0])?.ply == 11)
        #expect(Repertoire.firstBigMistake(games[7]) == nil)
        let late = game(21, .white, fried, .blackWins, review: [Mistake(ply: 12, cls: .blunder, best: "d8d4")])
        #expect(Repertoire.firstBigMistake(late) == nil)
    }

    @Test func bookExitIsTheMedianMove() throws {
        let exit = try #require(Repertoire.build(games, color: .white).bookExit)
        #expect((2...6).contains(exit))
    }
}

@Suite struct RepertoireInsightTests {
    @Test func losesMostCostsMostBookExitAtMostThree() {
        let reps = [Repertoire.build(games, color: .white), Repertoire.build(games, color: .black)]
        let ins = Repertoire.insights(reps)
        #expect(ins.count == 3)
        guard case .losesMost(.white, let opening) = ins[0] else { Issue.record("first: \(ins[0])"); return }
        #expect(opening.name == "Sicilian Defense")
        guard case .costsMost(.white, _) = ins[1] else { Issue.record("second: \(ins[1])"); return }
        guard case .leavesBook = ins[2] else { Issue.record("third: \(ins[2])"); return }
        #expect(!Repertoire.insights(reps, limit: 10).contains { if case .bestIn = $0 { true } else { false } })
    }

    @Test func nothingToSayFromNoGames() {
        #expect(Repertoire.insights([Repertoire.build([], color: .white)]).isEmpty)
    }
}

@Suite struct RepertoireDrillTests {
    private func spot() -> WeakSpot { Repertoire.build(games, color: .white).weakSpots[0] }

    private func lesson(_ color: Piece.Color, _ path: [String], _ fix: [String], played: String? = nil) -> Lesson? {
        RepertoireDrill.lesson(color: color, path: path, fix: fix, played: played, title: "Italian Game", summary: "") { san in
            san.map { "You played \($0) here. Find better." } ?? "Find the best move."
        }
    }

    @Test func yourMovesTheFixThenTheEngineLineEndingOnYourMove() throws {
        let w = spot()
        let l = try #require(lesson(.white, w.path, w.fix!.line, played: w.played.uci))
        #expect(l.goal == .line)
        #expect(l.steps.map(\.san).joined(separator: " ") == "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+")
        #expect(l.steps.filter { $0.side == .user }.count == 7)
        #expect(l.steps[10].explanation == "You played d4 here. Find better.")
        #expect(l.steps.last?.side == .user)
    }

    @Test func progressionWrongMovesAreRefusedWithAHint() throws {
        let w = spot()
        var p = LessonPlayer(lesson: try #require(lesson(.white, w.path, w.fix!.line, played: w.played.uci)))
        var done = 0
        while p.status != .completed {
            if p.status == .autoTurn { _ = p.playAuto(); continue }
            #expect(p.status == .userTurn)
            let expected = try #require(p.expectedMove)
            if expected == "g5f7" {
                #expect(p.submit("d2d4") == .wrong)
                #expect(p.hintLevel == 1)
                #expect(p.submit("e1e5") == .illegal)
            }
            #expect(p.submit(expected) == .accepted)
            done += 1
        }
        #expect(done == 7)
        #expect(p.played.count == 13)
    }

    @Test func blackDrillAndRefusedFixes() throws {
        let l = try #require(lesson(.black, ["e2e4", "c7c5", "g1f3"], ["d7d6", "d2d4"]))
        #expect(l.steps.map(\.side) == [.auto, .user, .auto, .user])
        #expect(lesson(.white, ["e2e4", "c7c5", "g1f3"], ["d7d6"]) == nil)
        #expect(lesson(.black, ["e2e4", "c7c5", "g1f3"], []) == nil)
        #expect(lesson(.black, ["e2e5"], ["d7d6"]) == nil)
    }
}
