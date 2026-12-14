import SwiftUI
import ChessCore

/// A saved game on the shared board scaffold: the classified move strip, both players'
/// accuracy in the header, the selected move's class on the board, the eval bar, and the
/// coach's comment on the selected move in a card above the action bar (the full
/// explanation for the user's negative moves). The action bar: move list
/// (back to the game inside a branch) · Guess the move · best move · ‹ › · flip. Moves played on the board
/// try a line (a branch), graded live.
struct ReviewView: View {
    /// A saved game of the user's, or a pro broadcast game (kept in the Pro cache only).
    enum Subject {
        case record(GameRecord)
        case pro(ProGame)
    }

    let subject: Subject
    /// Guess the GM's move: Guess opens as soon as the game is analysed.
    var guessFirst = false

    init(record: GameRecord) {
        subject = .record(record)
    }

    init(pro game: ProGame, guessFirst: Bool = false, startPly: Int? = nil) {
        subject = .pro(game)
        self.guessFirst = guessFirst
        self.startPly = startPly
    }

    /// The ply to select once the game is open (a master game opens where the position came up).
    var startPly: Int?

    @Environment(EngineHub.self) private var hub
    @Environment(Entitlements.self) private var entitlements
    @State private var model: ReviewModel?
    @State private var showingMoves = false
    @State private var guessing = false
    @State private var paywall: ProFeature?
    @State private var guessedFirst = false
    /// The masters' moves at the player's first big mistake (nil: none, offline or slow).
    @State private var masters: MastersPosition?
    @State private var showingMasters = false
    @State private var masterGame: OpenedProGame?

    /// Full review is Pro: the move classes on the board and in the strip, the coach's
    /// comments, the best move and tried lines. The analysis itself always runs and is saved.
    private var full: Bool { entitlements.isPro }

    var body: some View {
        Group {
            if let model { content(model) } else { DS.Color.background }
        }
        .background(DS.Color.background.ignoresSafeArea())
        .navigationTitle(title)
        .navigationSubtitle(subtitle)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.hidden, for: .tabBar)
        .toolbar {
            if let model, model.pro == nil, let mine = model.accuracy(for: model.snapshot.userColor) {
                ToolbarItem(placement: .topBarTrailing) {
                    ShareCardButton(spec: ShareCardSpec(words: ShareText.review(accuracy: mine, opponent: model.botName),
                                                        fen: model.finalFen, orientation: model.snapshot.userColor)) {
                        IconImage("share", size: 20)
                    }
                    .accessibilityLabel(Text("Share"))
                    .accessibilityIdentifier("review.share")
                }
            }
        }
        .tint(DS.Color.text)
        .task {
            if model == nil {
                switch subject {
                case .record(let record): model = hub.makeReview(record: record, wording: hub.wording)
                case .pro(let game): model = hub.makeReview(pro: game, wording: hub.wording)
                }
                // A master game opens where the position came up, while it is analysed.
                if let startPly { model?.select(ply: startPly) }
            }
            await model?.start()
            if guessFirst, !guessedFirst, let model, model.analysis != nil {
                guessedFirst = true
                requestGuess(model)
            }
            #if DEBUG
            if let model { await DebugReview.apply(to: model) }
            if UserDefaults.standard.string(forKey: "debugReviewList") != nil { showingMoves = true }
            if UserDefaults.standard.string(forKey: "debugGuess") != nil, model?.analysis != nil, full { guessing = true }
            #endif
        }
        .task(id: model?.firstMistake?.facts.fenBefore) {
            masters = nil
            guard let fen = model?.firstMistake?.facts.fenBefore else { return }
            masters = await ProService.shared.api.masters(at: fen)
            #if DEBUG
            print("REVIEW masters \(fen): \(masters.map { "\($0.total) games" } ?? "none")")
            #endif
        }
        .holdsEngine()  // the background analysis queue yields while this screen uses the engine
        .onDisappear { model?.cancel() }
    }

    private var title: String {
        guard let model else { return String(localized: "Review", comment: "Screen title: game review") }
        if let pro = model.pro {
            return String(localized: "\(pro.white.shortName) vs \(pro.black.shortName)", comment: "Two players: White's surname vs Black's")
        }
        return String(localized: "vs \(model.botName)", comment: "Review title: the opponent's name")
    }

    /// "You 50.6 · Rookie Ron 91.6" once the game is analysed (accuracy in the header, plain
    /// text); before that the opening's name or the date.
    private var subtitle: String {
        guard let model, model.isReadable else { return "" }
        let user = model.snapshot.userColor
        let format = FloatingPointFormatStyle<Double>.number.precision(.fractionLength(1))
        if let pro = model.pro {
            if let white = model.accuracy(for: .white), let black = model.accuracy(for: .black) {
                return String(localized: "\(pro.white.shortName) \(white.formatted(format)) · \(pro.black.shortName) \(black.formatted(format))",
                              comment: "Accuracy of both players of a pro game")
            }
            return [pro.event, pro.round].compactMap { $0 }.joined(separator: " · ")
        }
        if let mine = model.accuracy(for: user), let theirs = model.accuracy(for: user.opposite) {
            return String(localized: "You \(mine.formatted(format)) · \(model.botName) \(theirs.formatted(format))",
                          comment: "Accuracy of both players")
        }
        return model.openingName ?? model.snapshot.date.formatted(date: .abbreviated, time: .omitted)
    }

    private func content(_ model: ReviewModel) -> some View {
        GameBoardScaffold(
            moves: full ? model.stripItems : model.stripItems.map { MoveStripItem(ply: $0.ply, san: $0.san, moveClass: nil, isBranch: $0.isBranch) },
            startFen: model.snapshot.startFen,
            currentPly: model.selectedPly > 0 ? model.selectedPly : nil,
            onSelectPly: { ply in withAnimation(.snappy) { model.select(ply: ply ?? 0) } },
            top: model.opponentBar,
            bottom: model.userBar,
            status: model.statusText,
            statusAccessory: accessory(model),
            cardPlacement: .aboveBar,
            board: { board(model) },
            actions: { actionBar(model) },
            card: {
                if let verdict = model.selectedVerdict, let text = model.explanation {
                    if full {
                        ExplanationCard(verdict: verdict, text: text) { gmLine(model) }
                            .id(verdict.ply)
                            .transition(.opacity)
                    } else {
                        LockedReviewCard { gmLine(model) }
                    }
                }
            })
        .paywall(isPresented: Binding { paywall != nil } set: { if !$0 { paywall = nil } }, feature: paywall)
        .animation(.snappy(duration: 0.25), value: model.explanation)
        .navigationDestination(isPresented: $guessing) {
            if let analysis = model.analysis {
                GuessView(model: guessModel(model, analysis: analysis)) {
                    guessing = false
                }
            }
        }
        .sheet(isPresented: $showingMasters) {
            if let masters, let mistake = model.firstMistake {
                MastersSheet(position: masters, verdict: mistake, side: model.snapshot.userColor) { ref in
                    guard let game = await ProService.shared.api.masterGame(ref, side: model.snapshot.userColor) else { return false }
                    let at = Masters.plyAfter(startFen: game.snapshot.startFen, moves: game.snapshot.moves, fen: mistake.facts.fenBefore)
                    showingMasters = false
                    masterGame = OpenedProGame(game: game, startPly: at > 0 ? at : nil)
                    return true
                }
            }
        }
        .navigationDestination(item: $masterGame) { opened in
            ReviewView(pro: opened.game, startPly: opened.startPly)
        }
        .sheet(isPresented: $showingMoves) {
            ReviewMoveList(model: model) { ply in
                withAnimation(.snappy) {
                    model.exitBranch()
                    model.select(ply: ply)
                }
                showingMoves = false
            }
        }
    }

    /// "GMs here played …" under the coach's card, at the first big mistake only.
    @ViewBuilder
    private func gmLine(_ model: ReviewModel) -> some View {
        if let masters, let mistake = model.firstMistake, !model.isInBranch, model.selectedPly == mistake.ply {
            MastersLine(position: masters, verdict: mistake) { showingMasters = true }
        }
    }

    private func board(_ model: ReviewModel) -> some View {
        BoardView(
            tracker: model.displayedTracker,
            fen: model.displayedFen,
            orientation: model.orientation,
            interactive: model.interactive,
            lastMove: model.displayedLastMove.map { ($0.from, $0.to) },
            squareTint: full ? model.squareTint : [:],
            badges: full ? model.badges : [:],
            arrows: full ? model.arrows : [],
            onMove: { uci in
                // Trying a line is Pro: the move is not played, the paywall says why.
                guard full else { paywall = .fullReview; return false }
                return model.playBranchMove(uci)
            })
        .overlay(alignment: .leading) {
            if model.analysis != nil {
                EvalBar(whiteCp: model.whiteCp, orientation: model.orientation)
                    .offset(x: -(EvalBar.width + 1))
                    .transition(.opacity)
            }
        }
    }

    private func accessory(_ model: ReviewModel) -> BoardStatusAccessory? {
        if let progress = model.analysisProgress { return .progress(progress) }
        if model.analysisFailed {
            return .action(String(localized: "Retry")) { Task { await model.start() } }
        }
        if model.isInBranch && model.grader.hasError { return .action(String(localized: "Retry"), model.grader.retry) }
        return nil
    }

    // MARK: Guess

    /// Guess the move is Pro; a free player may guess one pro game a day (Guess the GM's move).
    private func requestGuess(_ model: ReviewModel) {
        if full || model.pro.map({ ProService.shared.canGuess(gameId: $0.gameId, isPro: false) }) == true {
            guessing = true
        } else {
            paywall = .guessTheMove
        }
    }

    private func guessModel(_ model: ReviewModel, analysis: GameAnalysis) -> GuessModel {
        let guess = GuessModel(snapshot: model.snapshot, analysis: analysis, opponentName: model.botName,
                               userAvatar: model.userAvatar, opponentAvatar: model.bot?.avatarAsset, engine: hub.engine,
                               pro: model.pro)
        if let pro = model.pro, !full {
            guess.onStart = { ProService.shared.recordGuess(gameId: pro.gameId) }
        }
        return guess
    }

    // MARK: Action bar

    private func actionBar(_ model: ReviewModel) -> some View {
        GameActionBar {
            // Inside a tried line the first action leads back to the game.
            if model.isInBranch {
                GameAction(title: String(localized: "Game", comment: "Back to the game from a tried line"), icon: "return") { withAnimation(.snappy) { model.exitBranch() } }
                    .accessibilityLabel("Back to game")
            } else {
                GameAction(title: String(localized: "Moves", comment: "Open the move list"), icon: "moves") { showingMoves = true }
                    .disabled(model.snapshot.moves.isEmpty)
            }
            // Guessing scores against the saved analysis: there once the game is analysed.
            GameAction(title: String(localized: "Guess", comment: "Guess the move mode"), icon: "guess") { requestGuess(model) }
                .disabled(model.analysis == nil || model.snapshot.moves.isEmpty)
                .accessibilityLabel("Guess the move")
            GameAction(title: String(localized: "Best", comment: "Show the best move"), icon: "hint", isOn: full && model.showsBest && model.canShowBest) {
                guard full else { paywall = .fullReview; return }
                withAnimation(.snappy) { model.showsBest.toggle() }
            }
            .disabled(!model.canShowBest)
            .accessibilityLabel(model.showsBest ? String(localized: "Hide best move") : String(localized: "Show best move"))
            // A hardware keyboard's ← / → step a move (iPad, Mac, simulator). Button shortcuts
            // stay out of text fields and go quiet while a sheet or cover is up.
            GameAction(title: String(localized: "Back", comment: "Step one move back"), icon: "back") { withAnimation(.snappy) { model.step(-1) } }
                .disabled(!model.canStepBack)
                .keyboardShortcut(.leftArrow, modifiers: [])
            GameAction(title: String(localized: "Forward", comment: "Step one move forward"), icon: "forward") { withAnimation(.snappy) { model.step(1) } }
                .disabled(!model.canStepForward)
                .keyboardShortcut(.rightArrow, modifiers: [])
            GameAction(title: String(localized: "Flip", comment: "Flip the board"), icon: "flip") { withAnimation(.snappy) { model.flip() } }
        }
    }
}

/// The selected move's class pill and the coach's comment (the coach figure, chip-aware
/// text: squares as board-coloured chips, the move in bold). Opaque `surface` with a
/// hairline (content, not glass), floating just above the action bar.
private struct ExplanationCard<Footer: View>: View {
    let verdict: Verdict
    let text: String
    @ViewBuilder var footer: () -> Footer

    var body: some View {
        HStack(alignment: .top, spacing: DS.Spacing.sm) {
            CoachAvatar(pose: CoachPose(verdict.classification), size: 44)
                .padding(.top, -4)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: DS.Spacing.s) {
                VStack(alignment: .leading, spacing: DS.Spacing.s) {
                    ClassPill(moveClass: verdict.classification)
                    CoachText(CoachText.marked(text, san: verdict.san))
                        .font(DS.Font.body)
                        .foregroundStyle(DS.Color.text)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)
                // Its own element: the masters line is a button.
                footer()
            }
        }
        .padding(DS.Spacing.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(DS.Color.surface, in: RoundedRectangle(cornerRadius: DS.Radius.large))
        .overlay(RoundedRectangle(cornerRadius: DS.Radius.large).stroke(DS.Color.surface2, lineWidth: 1))
    }
}

/// Free users' card in Review: the moves can be stepped and the accuracy is shown; the
/// grades, comments, best moves and tried lines are Pro.
private struct LockedReviewCard<Footer: View>: View {
    @ViewBuilder var footer: () -> Footer

    var body: some View {
        HStack(alignment: .top, spacing: DS.Spacing.sm) {
            CoachAvatar(pose: .neutral, size: 44)
                .padding(.top, -4)
            VStack(alignment: .leading, spacing: DS.Spacing.xs) {
                Text("I graded every move of this game. Seeing the grades, the better moves and why is part of Pro.")
                    .font(DS.Font.subheadline)
                    .foregroundStyle(DS.Color.textSecondary)
                    .fixedSize(horizontal: false, vertical: true)
                UpgradeButton(.fullReview) {
                    Text("Unlock full review")
                        .font(DS.Font.subheadline.weight(.semibold))
                        .foregroundStyle(DS.Color.accent)
                }
                footer()
            }
        }
        .padding(DS.Spacing.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(DS.Color.surface, in: RoundedRectangle(cornerRadius: DS.Radius.large))
        .overlay(RoundedRectangle(cornerRadius: DS.Radius.large).stroke(DS.Color.surface2, lineWidth: 1))
    }
}
