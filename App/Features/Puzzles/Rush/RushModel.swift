import SwiftUI
import ChessCore

/// One run of Puzzle Rush (three minutes, three strikes): the queue, the solver of the puzzle on
/// the board, and the results. A solve moves on at once; a wrong move stays on the board a
/// moment, counts as a strike and moves on. Nothing here touches the SRS or the puzzle rating:
/// a rush is its own game (the web's RushModel).
@MainActor @Observable
final class RushModel {
    enum Phase { case ready, playing, over }
    enum Flash { case right, wrong }

    let seed: UInt32
    let queue: [Puzzle]
    let timeLimit: TimeInterval
    let maxStrikes: Int

    private(set) var phase = Phase.ready
    private(set) var index = 0
    private(set) var solver: PuzzleSolver
    private(set) var tracker: PieceTracker
    private(set) var results: [PuzzleRush.Result] = []
    /// The last outcome, for the board's flash.
    private(set) var flash: Flash?
    /// Updated by the clock (5 times a second) so the view redraws.
    private(set) var remaining: TimeInterval

    private var endsAt = Date.distantFuture
    private var clock: Task<Void, Never>?
    private var generation = 0

    static let setupDelay = Duration.milliseconds(320)
    static let replyDelay = Duration.milliseconds(260)
    static let nextAfterSolve = Duration.milliseconds(380)
    static let nextAfterMiss = Duration.milliseconds(900)

    init(seed: UInt32, bank: [Puzzle] = PuzzleBank.all, timeLimit: TimeInterval = TimeInterval(PuzzleRush.seconds), maxStrikes: Int = PuzzleRush.strikes) {
        self.seed = seed
        queue = PuzzleRush.queue(seed: seed, bank: bank)
        self.timeLimit = timeLimit
        self.maxStrikes = maxStrikes
        remaining = timeLimit
        let first = queue.first ?? bank[0]
        solver = PuzzleSolver(puzzle: first)
        tracker = PieceTracker(fen: first.fen)
    }

    var puzzle: Puzzle { solver.puzzle }
    var score: Int { PuzzleRush.score(results) }
    var strikes: Int { PuzzleRush.strikes(results) }
    var hardest: Int { PuzzleRush.hardestSolved(results) }
    var orientation: Piece.Color { solver.solverColor }
    var interactive: Bool { phase == .playing && solver.status == .solving && flash == nil }

    var lastMove: (Square, Square)? {
        guard let move = solver.lastMove else { return nil }
        return (Square(String(move.prefix(2))), Square(String(move.dropFirst(2).prefix(2))))
    }

    var squareTint: [Square: Color] {
        var tint: [Square: Color] = [:]
        if solver.status == .failed, let wrong = solver.wrongMove { tint[Square(String(wrong.dropFirst(2).prefix(2)))] = DS.Color.danger }
        if solver.status == .solved, let move = solver.lastMove { tint[Square(String(move.dropFirst(2).prefix(2)))] = DS.Color.accent }
        return tint
    }

    /// The puzzle the result card shows: the last one solved, else the last one tried.
    var lastPuzzle: Puzzle {
        let last = results.last(where: \.solved) ?? results.last
        return last.flatMap { r in queue.first { $0.id == r.id } } ?? puzzle
    }

    func start() {
        guard phase == .ready, !queue.isEmpty else { return }
        phase = .playing
        endsAt = Date.now.addingTimeInterval(timeLimit)
        clock = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(200))
                self?.tick()
            }
        }
        load(0)
    }

    /// Ends the run now (the X).
    func end() { finish() }

    func move(_ uci: String) -> Bool {
        guard interactive else { return false }
        let before = solver.fen
        switch solver.submit(uci) {
        case .illegal:
            return false
        case .correct:
            tracker.apply(uci, fenBefore: before)
            later(Self.replyDelay) { model in
                let replyBefore = model.solver.fen
                if let reply = model.solver.playReply() { model.tracker.apply(reply, fenBefore: replyBefore) }
            }
        case .solved:
            tracker.apply(uci, fenBefore: before)
            record(solved: true)
        case .wrong:
            tracker.apply(uci, fenBefore: before)
            record(solved: false)
        }
        return true
    }

    private func record(solved: Bool) {
        results.append(PuzzleRush.Result(id: puzzle.id, rating: puzzle.rating, solved: solved))
        flash = solved ? .right : .wrong
        let over = PuzzleRush.isOver(results: results, queueLength: queue.count, remaining: remainingNow, maxStrikes: maxStrikes)
        later(solved ? Self.nextAfterSolve : Self.nextAfterMiss) { model in
            model.flash = nil
            if over { model.finish() } else { model.load(model.index + 1) }
        }
    }

    private var remainingNow: TimeInterval { max(0, endsAt.timeIntervalSinceNow) }

    private func tick() {
        guard phase == .playing else { return }
        remaining = remainingNow
        if remaining <= 0 { finish() }
    }

    private func finish() {
        guard phase != .over else { return }
        generation += 1
        clock?.cancel()
        clock = nil
        remaining = phase == .ready ? timeLimit : remainingNow
        phase = .over
        flash = nil
    }

    private func load(_ i: Int) {
        guard i < queue.count else { return finish() }
        generation += 1
        index = i
        solver = PuzzleSolver(puzzle: queue[i])
        tracker = PieceTracker(fen: solver.fen)
        guard solver.status == .setup else { return }
        later(Self.setupDelay) { model in
            let before = model.solver.fen
            if let move = model.solver.playSetup() { model.tracker.apply(move, fenBefore: before) }
        }
    }

    /// Runs `work` after `delay` unless the board moved on (a newer puzzle or the end) first.
    private func later(_ delay: Duration, _ work: @escaping @MainActor (RushModel) -> Void) {
        let gen = generation
        Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard let self, gen == self.generation, self.phase == .playing else { return }
            work(self)
        }
    }
}
