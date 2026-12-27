import SwiftUI
import StoreKit
import SwiftData
import ChessCore

/// The puzzle solver on the shared `TrainingFrame`: X + one progress segment per puzzle +
/// the puzzle rating in mono; the coach says what to find ("White to move. Find the fork.",
/// square chips); the board edge to edge, centred; the hint and a chunky Continue. The verdict
/// slides up as a full-width band - accent "Solved first try · +8" with the Best / Brilliant
/// badge on the square, or red "Not quite. [Nf5+] was the fork." with Retry / Show solution.
struct PuzzleSessionView: View {
    let setup: PuzzleSessionSetup

    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @Environment(\.requestReview) private var requestReview
    @State private var model: PuzzleSessionModel?

    var body: some View {
        Group {
            if let model { frame(model) } else { DS.Color.background.ignoresSafeArea() }
        }
        .task {
            guard model == nil else { return }
            let next = PuzzleSessionModel(setup: setup)
            next.attach(context)
            model = next
            next.start()
            #if DEBUG
            await Self.debugSolve(next)
            #endif
        }
        .onChange(of: model?.solvedCount ?? 0) { _, solved in
            if solved == ReviewPrompt.puzzleRun { requestReview.ifGoodMoment(.puzzleRun, after: .seconds(2)) }
        }
    }

    private func frame(_ model: PuzzleSessionModel) -> some View {
        TrainingFrame(
            segments: segments(model),
            figure: model.isOwnMistake ? nil : String(model.puzzle.rating),
            figureLabel: String(localized: "Puzzle rating \(model.puzzle.rating)"),
            pose: pose(model),
            lines: lines(model),
            band: band(model),
            onClose: { dismiss() },
            hintEnabled: model.interactive && !model.solver.hintShown,
            onHint: { withAnimation(.snappy) { model.hint() } },
            bottomTitle: model.isOver ? String(localized: "Continue") : String(localized: "Check", comment: "Button: check the move (not the chess check)"),
            bottomEnabled: false,
            onBottom: {},
            board: {
                BoardView(
                    tracker: model.tracker,
                    fen: model.solver.fen,
                    orientation: model.orientation,
                    interactive: model.interactive,
                    lastMove: model.lastMove,
                    squareTint: model.squareTint,
                    badges: model.badges,
                    arrows: model.arrows,
                    onMove: model.move)
                .id(model.puzzle.id)  // a new puzzle is a new board: no pieces sliding across
            },
            answers: { EmptyView() })
        .animation(.snappy(duration: 0.25), value: model.solver.status)
        .onChange(of: model.finished) { _, done in if done { dismiss() } }
    }

    // MARK: State → words

    private func segments(_ model: PuzzleSessionModel) -> [ProgressSegment] {
        model.outcomes.enumerated().map { i, outcome in
            switch outcome {
            case true?: .done
            case false?: .missed
            case nil: i == model.index ? .current : .open
            }
        }
    }

    private func pose(_ model: PuzzleSessionModel) -> CoachPose {
        switch model.solver.status {
        case .solved, .replying: .pleased
        case .failed: model.showingSolution ? .thinking : .concerned
        default: model.solver.hintShown ? .thinking : .neutral
        }
    }

    /// "White to move. Find the fork."
    private func task(_ model: PuzzleSessionModel) -> String {
        let white = model.orientation == .white
        if model.isOwnMistake {
            return white ? String(localized: "White to move. **Find the move you missed** in your game.")
                         : String(localized: "Black to move. **Find the move you missed** in your game.")
        }
        let goal = model.theme.map(Self.goal(forTheme:)) ?? String(localized: "Find the best move.")
        // Two sentences: the side to move, then the goal in bold.
        let side = white ? String(localized: "White to move.") : String(localized: "Black to move.")
        return "\(side) **\(goal)**"
    }

    static func goal(forTheme theme: String) -> String {
        switch theme {
        case "mateIn1": String(localized: "Mate in one.")
        case "mateIn2": String(localized: "Mate in two.")
        case "mateIn3": String(localized: "Mate in three.")
        case "fork": String(localized: "Find the fork.")
        case "pin": String(localized: "Find the pin.")
        case "skewer": String(localized: "Find the skewer.")
        case "hangingPiece": String(localized: "Win the loose piece.")
        case "capturingDefender": String(localized: "Remove the defender.")
        case "discoveredAttack": String(localized: "Find the discovery.")
        case "backRankMate": String(localized: "Mate on the back rank.")
        case "endgame": String(localized: "Find the winning move.")
        default: String(localized: "Find the best move.")
        }
    }

    /// "[Nf5+] was the fork.": a whole sentence per answer the theme names (nil theme: the move).
    static func answerLine(san: String, theme: String?) -> String {
        switch theme {
        case "mateIn1", "mateIn2", "mateIn3", "backRankMate":
            String(localized: "[\(san)] was the mate.", comment: "The move in SAN; keep the brackets (they draw a move chip)")
        case "fork": String(localized: "[\(san)] was the fork.", comment: "The move in SAN; keep the brackets (they draw a move chip)")
        case "pin": String(localized: "[\(san)] was the pin.", comment: "The move in SAN; keep the brackets (they draw a move chip)")
        case "skewer": String(localized: "[\(san)] was the skewer.", comment: "The move in SAN; keep the brackets (they draw a move chip)")
        case "discoveredAttack":
            String(localized: "[\(san)] was the discovery.", comment: "The move in SAN; keep the brackets (they draw a move chip)")
        default: String(localized: "[\(san)] was the move.", comment: "The move in SAN; keep the brackets (they draw a move chip)")
        }
    }

    private func lines(_ model: PuzzleSessionModel) -> [String] {
        let puzzle = model.puzzle
        var lines: [String] = []
        if puzzle.hasSetupMove, let setupMove = puzzle.moves.first,
           let san = Rules.apply(uci: setupMove, to: puzzle.fen)?.san {
            lines.append(model.orientation == .white
                         ? String(localized: "Black played [\(san)].", comment: "The move in SAN; keep the brackets (they draw a move chip)")
                         : String(localized: "White played [\(san)].", comment: "The move in SAN; keep the brackets (they draw a move chip)"))
        }
        lines.append(task(model))
        let solver = model.solver
        switch solver.status {
        case .solving where solver.hintShown:
            if let square = solver.hintSquare {
                lines.append(String(localized: "Start with the piece on [\(square.notation)].", comment: "A square such as e4; keep the brackets"))
            }
        case .replying:
            lines.append(String(localized: "Good. Now finish it."))
        case .solved:
            lines.append(PuzzleExplainer.line(for: puzzle) ?? String(localized: "**That's it.**"))
        case .failed:
            // The explainer is about the key move; a later miss gets the arrow only.
            let explained = solver.failedOnKeyMove ? PuzzleExplainer.line(for: puzzle) : nil
            lines.append(model.showingSolution
                         ? (explained ?? String(localized: "The arrow shows the move."))
                         : String(localized: "That lets the chance go. Look at what the last move left open."))
        default:
            break
        }
        return lines
    }

    // MARK: Band

    private func band(_ model: PuzzleSessionModel) -> TrainingBand? {
        let solver = model.solver
        let next = model.isLast ? String(localized: "Done") : String(localized: "Continue")
        switch solver.status {
        case .solved:
            let title: String
            if solver.solvedClean {
                title = model.ratingDelta.map { String(localized: "Solved first try · \(Self.signed($0))", comment: "The rating change, such as +8") }
                    ?? String(localized: "Solved first try")
            } else {
                title = solver.hintUsed ? String(localized: "Solved with a hint") : String(localized: "Solved on a retry")
            }
            return TrainingBand(id: "solved-\(model.puzzle.id)", kind: .success, title: title,
                                detail: solver.solvedClean ? nil : String(localized: "It comes back for review."),
                                primary: next, onPrimary: { withAnimation(.snappy) { model.next() } })
        case .failed:
            let title = model.ratingDelta.map { String(localized: "Not quite · \(Self.signed($0))", comment: "The rating change, such as −6") }
                ?? String(localized: "Not quite")
            // A miss after the key move names that step's move; the theme names only the key move.
            let answer = solver.expectedSan.map { Self.answerLine(san: $0, theme: solver.failedOnKeyMove ? model.theme : nil) } ?? ""
            return TrainingBand(
                id: "failed-\(model.puzzle.id)-\(model.showingSolution)", kind: .failure, title: title,
                detail: model.showingSolution ? String(localized: "The arrow shows it. Play it on the board.") : answer,
                primary: String(localized: "Retry"), onPrimary: { withAnimation(.snappy) { model.retry() } },
                secondary: model.showingSolution
                    ? (model.isLast ? String(localized: "Done") : String(localized: "Skip"))
                    : String(localized: "Show solution"),
                onSecondary: {
                    withAnimation(.snappy) {
                        if model.showingSolution { model.next() } else { model.showSolution() }
                    }
                })
        default:
            return nil
        }
    }

    /// "+8", "−6" (a real minus sign).
    static func signed(_ n: Int) -> String { n >= 0 ? "+\(n)" : "\u{2212}\(abs(n))" }

    #if DEBUG
    /// `-debugPuzzleSolve solve|fail|late|solution|hint`: plays the first puzzle (screenshots);
    /// `late` finds the key move, then misses the next one.
    private static func debugSolve(_ model: PuzzleSessionModel) async {
        guard let mode = UserDefaults.standard.string(forKey: "debugPuzzleSolve") else { return }
        try? await Task.sleep(for: .seconds(1.5))
        switch mode {
        case "solve":
            while let move = model.solver.expectedMove, model.solver.status == .solving {
                _ = model.move(move)
                try? await Task.sleep(for: .seconds(1))
            }
        case "hint":
            model.hint()
        case "late":
            if let key = model.solver.expectedMove { _ = model.move(key) }
            try? await Task.sleep(for: .seconds(1))
            if model.solver.status == .solving,
               let wrong = Rules.legalMoves(fen: model.solver.fen).first(where: { $0 != model.solver.expectedMove }) {
                _ = model.move(wrong)
            }
        default:
            if let wrong = Rules.legalMoves(fen: model.solver.fen).first(where: { $0 != model.solver.expectedMove }) {
                _ = model.move(wrong)
            }
            if mode == "solution" { try? await Task.sleep(for: .seconds(0.6)); model.showSolution() }
        }
    }
    #endif
}
