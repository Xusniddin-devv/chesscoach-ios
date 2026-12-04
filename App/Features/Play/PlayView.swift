import SwiftUI
import SwiftData
import OSLog
import ChessCore

/// Full-screen game against a bot on the shared board scaffold: move strip, opponent bar,
/// board with eval bar (Training), user bar and a status line, centred between the top and
/// the flat action bar (resign · hint · back · forward · flip). A Training interrupt slides the coach
/// card up in place of the action bar. ‹ › and the strip show earlier positions read-only.
struct PlayView: View {
    /// Where the player goes from the result panel (Home routes it after the cover closes).
    enum Exit: Equatable {
        case home
        case review(UUID)
        case newBot
    }

    let setup: PlaySetup
    var onExit: (Exit) -> Void = { _ in }

    @Environment(EngineHub.self) private var hub
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @State private var model: PlayModel?
    @State private var confirmingResign = false
    @State private var showingResult = false
    @State private var saveFailed = false
    @State private var openingReview = false
    // Hold-to-talk voice moves
    @State private var voice = VoiceInput()
    @AppStorage(Pref.voice) private var voiceEnabled = Pref.Default.voice

    private static let log = Logger(subsystem: Bundle.main.bundleIdentifier ?? "uz.xq.chessc", category: "persistence")

    var body: some View {
        Group {
            if let model { content(model) } else { DS.Color.background }
        }
        .background(DS.Color.background.ignoresSafeArea())
        .tint(DS.Color.text)  // bar glyphs stay neutral; the accent is for the one primary action
        .task { if model == nil { begin() } }
        .onAppear { hub.isGameLive = true }
        .onDisappear { hub.isGameLive = false }
        .holdsEngine()  // no background analysis while a game is live
    }

    private func begin() {
        let next = PlayModel(setup: setup, hub: hub)
        model = next
        next.start()
        #if DEBUG
        DebugAutoplay.attachIfRequested(to: next, onFinished: done)
        #endif
    }

    // MARK: Layout

    private func content(_ model: PlayModel) -> some View {
        let session = model.session
        let shown = model.displayedPly
        return GameBoardScaffold(
            moves: model.stripItems,
            startFen: session.startFen,
            currentPly: shown > 0 ? shown : nil,
            onSelectPly: { ply in withAnimation(.snappy) { model.select(ply: ply) } },
            top: model.opponentBar,
            bottom: model.userBar,
            status: status(model),
            statusAccessory: statusAccessory(model),
            board: { board(model) },
            actions: { actionBar(model) },
            card: {
                if let verdict = model.interruption {
                    CoachCard(
                        verdict: verdict,
                        wording: hub.wording,
                        onTakeBack: session.takeBack,
                        onShowBest: session.showBest,
                        onContinue: session.continueAfterInterrupt)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                }
            })
        .animation(.snappy(duration: 0.25), value: model.interruption)
        .gameFeedback(sans: session.sans, interrupted: model.interruption != nil, outcome: feedbackOutcome(model))
        .onChange(of: model.interruption) { _, verdict in
            if verdict != nil { model.returnToLive() }  // the coach talks about the live position
        }
        .onChange(of: model.isOver) { _, over in
            guard over else { return }
            model.returnToLive()
            Task {
                try? await Task.sleep(for: .milliseconds(600))  // let the last move land first
                showingResult = true
            }
        }
        .sheet(isPresented: $showingResult) {
            GameOverSheet(model: model, tier: hub.playerTier, wording: hub.wording, saveFailed: saveFailed,
                          isOpeningReview: openingReview, onReview: openReview, onRematch: playAgain,
                          onNewBot: newBot, onClose: done, onCloseWithoutSaving: closeWithoutSaving)
                .interactiveDismissDisabled()
                .task {
                    await model.analyzeFinishedGame(engine: hub.engine)
                    #if DEBUG
                    if model.summaryAnalysis != nil { print("AUTOPLAY summary") }
                    #endif
                }
        }
        .confirmationDialog("Resign this game?", isPresented: $confirmingResign, titleVisibility: .visible) {
            Button("Resign", role: .destructive) { session.resign() }
        }
    }

    private func board(_ model: PlayModel) -> some View {
        BoardView(
            tracker: model.displayedTracker,
            fen: model.displayedFen,
            orientation: model.orientation,
            interactive: model.interactive,
            lastMove: model.displayedLastMove.map { ($0.from, $0.to) },
            squareTint: model.squareTint,
            badges: model.badges,
            arrows: model.arrows,
            onMove: model.move)
        .overlay(alignment: .leading) {
            if model.session.mode == .training {  // Silent means no coaching during play
                // In the margin just left of the board, whatever the board's size.
                EvalBar(whiteCp: model.whiteCp, orientation: model.orientation)
                    .offset(x: -(EvalBar.width + 1))
            }
        }
    }

    private func status(_ model: PlayModel) -> String? {
        if let line = voiceStatus { return line }
        if model.session.hasEngineError && !model.isOver { return String(localized: "The engine stopped.") }
        return model.statusText
    }

    private func statusAccessory(_ model: PlayModel) -> BoardStatusAccessory? {
        if model.viewedPly != nil { return .backToLive(hasNewMoves: model.hasNewMovesWhileViewing) }
        if model.session.hasEngineError && !model.isOver { return .action(String(localized: "Retry"), model.session.retry) }
        return nil
    }

    // MARK: Action bar

    private func actionBar(_ model: PlayModel) -> some View {
        GameActionBar {
            if model.hasUserMoves && !model.isOver {
                GameAction(title: String(localized: "Resign"), icon: "resign") { confirmingResign = true }
            } else {
                GameAction(title: String(localized: "Close"), icon: "close") { leave(model) }
            }
            if model.session.mode == .training {
                GameAction(title: String(localized: "Hint"), icon: "hint") { Task { await model.hint() } }
                    .disabled(!model.interactive || model.isHinting)
            }
            if voiceEnabled {
                VoiceMicButton(voice: voice) { text in playSpoken(text, model) }
                    .disabled(!model.interactive)
            }
            GameAction(title: String(localized: "Back", comment: "Step one move back"), icon: "back") { withAnimation(.snappy) { model.step(-1) } }
                .disabled(!model.canStepBack)
            GameAction(title: String(localized: "Forward", comment: "Step one move forward"), icon: "forward") { withAnimation(.snappy) { model.step(1) } }
                .disabled(!model.canStepForward)
            GameAction(title: String(localized: "Flip", comment: "Flip the board"), icon: "flip") { withAnimation(.snappy) { model.flip() } }
        }
    }

    // MARK: Voice and feedback

    /// While the mic is held: what has been heard; after a miss: why.
    private var voiceStatus: String? {
        switch voice.phase {
        case .listening, .finishing:
            return voice.transcript.isEmpty
                ? String(localized: "Listening…")
                : String(localized: "“\(voice.transcript)”", comment: "What the mic heard, in quotes")
        case .idle: return voice.message
        }
    }

    private func playSpoken(_ text: String, _ model: PlayModel) {
        guard model.interactive, let uci = VoiceMove.parse(text, fen: model.session.fen) else {
            voice.didNotUnderstand(text)
            return
        }
        withAnimation(.snappy(duration: 0.22)) { _ = model.move(uci) }
    }

    private func feedbackOutcome(_ model: PlayModel) -> GameFeedback.Outcome? {
        switch model.outcome {
        case .won: .won
        case .lost: .lost
        case .draw: .draw
        case nil: nil
        }
    }

    // MARK: Leaving

    private func leave(_ model: PlayModel) {
        if model.isOver { done() } else { dismiss() }
    }

    /// Saves the finished game, then moves on. The save waits for the last grades; if it
    /// fails, the sheet stays with an inline error and the next Done / Play again retries.
    private func saveThen(_ next: @escaping () -> Void) {
        guard let model else { return }
        Task {
            do {
                try await model.save(in: context)
                saveFailed = false
                next()
            } catch {
                Self.log.error("Saving the game failed: \(error.localizedDescription, privacy: .public)")
                saveFailed = true
            }
        }
    }

    private func done() {
        model?.cancelSummaryAnalysis()
        saveThen {
            showingResult = false
            dismiss()
        }
    }

    private func playAgain() {
        model?.cancelSummaryAnalysis()
        saveThen {
            showingResult = false
            openingReview = false
            begin()
        }
    }

    private func newBot() {
        model?.cancelSummaryAnalysis()
        saveThen {
            showingResult = false
            onExit(.newBot)
            dismiss()
        }
    }

    /// Review needs the analysis the panel is running, so it waits for it (the button shows
    /// the progress), then saves the game with it and opens Review.
    private func openReview() {
        guard let model else { return }
        openingReview = true
        Task {
            await model.waitForSummary()
            saveThen {
                showingResult = false
                if let id = model.savedGameID { onExit(.review(id)) }
                dismiss()
            }
            openingReview = false
        }
    }

    private func closeWithoutSaving() {
        showingResult = false
        dismiss()
    }
}

/// An inline failure with one action (engine retry, close without saving); no alerts.
struct InlineErrorRow: View {
    let message: String
    let actionTitle: String
    let action: () -> Void

    var body: some View {
        HStack {
            Text(message)
                .font(DS.Font.subheadline)
                .foregroundStyle(DS.Color.text)
            Spacer()
            Button(actionTitle, action: action)
                .font(DS.Font.headline)
                .foregroundStyle(DS.Color.accent)
        }
        .padding(.horizontal, DS.Spacing.m)
        .padding(.vertical, DS.Spacing.sm)
        .background(DS.Color.surface, in: RoundedRectangle(cornerRadius: DS.Radius.large))
    }
}
