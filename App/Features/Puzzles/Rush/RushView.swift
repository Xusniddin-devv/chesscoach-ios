import SwiftUI
import ChessCore

/// Puzzle Rush, full screen: the start page with the best score (free players: one run a day),
/// the run on the board (clock, score, strikes, the results so far), then the result with
/// Share and Challenge a friend. The web's RushScreen / RushParts in the app's tokens.
struct RushView: View {
    @Environment(Entitlements.self) private var entitlements
    @Environment(\.dismiss) private var dismiss
    @AppStorage(RushPrefs.best) private var best = 0
    @AppStorage(RushPrefs.freeDay) private var freeDay = ""
    @State private var seed = PuzzleRush.newSeed()
    @State private var model: RushModel?
    @State private var newBest = false

    private var today: String { DailyGuessPicker.dayKey(.now) }
    private var canStart: Bool { PuzzleRush.canStart(isPro: entitlements.isPro, lastFreeDay: freeDay.isEmpty ? nil : freeDay, today: today) }

    var body: some View {
        ZStack {
            ScreenBackground().ignoresSafeArea()
            if let model, model.phase != .over {
                RushRunView(model: model)
                    .transition(.opacity)
            } else if let model {
                RushResultView(model: model, best: best, newBest: newBest, canAgain: canStart,
                               onAgain: again, onClose: { dismiss() })
                    .transition(.opacity)
            } else {
                RushStartView(seed: seed, best: best > 0 ? best : nil, canStart: canStart, isPro: entitlements.isPro,
                              onStart: start, onClose: { dismiss() })
            }
        }
        .animation(.snappy(duration: 0.25), value: model?.phase)
        .onChange(of: model?.phase) { _, phase in
            guard phase == .over, let model else { return }
            let next = PuzzleRush.bestAfter(best > 0 ? best : nil, score: model.score)
            newBest = next.isNew
            if next.isNew { best = next.best }
        }
        #if DEBUG
        .task { await debugRun() }
        #endif
    }

    private func start() {
        guard canStart else { return }
        if !entitlements.isPro { freeDay = today }
        let next = RushModel(seed: seed)
        model = next
        next.start()
    }

    private func again() {
        model = nil
        newBest = false
        seed = PuzzleRush.newSeed()
    }

    #if DEBUG
    /// `-debugRush run|result N`: starts a run (and plays the first N puzzles right, then one
    /// wrong, then ends it for `result`) for screenshots.
    private func debugRun() async {
        guard let mode = UserDefaults.standard.string(forKey: "debugRush"), mode != "start" else { return }
        if let s = UInt32(UserDefaults.standard.string(forKey: "debugRushSeed") ?? "") { seed = s }
        try? await Task.sleep(for: .seconds(0.6))
        start()
        guard let model else { return }
        let solves = UserDefaults.standard.integer(forKey: "debugRushSolve")
        for _ in 0..<solves {
            try? await Task.sleep(for: .seconds(0.7))
            while let move = model.solver.expectedMove, model.phase == .playing, model.flash == nil {
                if model.solver.status == .solving { _ = model.move(move) }
                try? await Task.sleep(for: .seconds(0.4))
            }
            try? await Task.sleep(for: .seconds(0.6))
        }
        if mode == "result" || mode == "miss" {
            try? await Task.sleep(for: .seconds(0.7))
            if let wrong = Rules.legalMoves(fen: model.solver.fen).first(where: { $0 != model.solver.expectedMove }) { _ = model.move(wrong) }
            if mode == "result" {
                try? await Task.sleep(for: .seconds(1.2))
                model.end()
            }
        }
    }
    #endif
}

enum RushPrefs {
    static let best = "rush.best"
    static let freeDay = "rush.freeDay"
    /// The name a challenge carries ("challenge.name"), kept for the next one.
    static let challengeName = "challenge.name"
}

// MARK: Start

private struct RushStartView: View {
    let seed: UInt32
    let best: Int?
    let canStart: Bool
    let isPro: Bool
    let onStart: () -> Void
    let onClose: () -> Void

    var body: some View {
        let preview = PuzzleRush.queue(seed: seed, length: 1).first
        VStack(alignment: .leading, spacing: 0) {
            RushCloseButton(label: String(localized: "Close"), action: onClose)
            ScrollView {
                VStack(alignment: .leading, spacing: DS.Spacing.l) {
                    if let preview {
                        MiniBoard(fen: preview.solvingFen ?? preview.fen, orientation: preview.solverColor)
                            .frame(width: 260, height: 260)
                            .frame(maxWidth: .infinity)
                    }
                    VStack(alignment: .leading, spacing: DS.Spacing.s) {
                        Text("Puzzle Rush")
                            .font(DS.Font.subheadline.weight(.semibold))
                            .foregroundStyle(DS.Color.textSecondary)
                        Text("Three minutes. Three strikes.")
                            .font(.system(size: 30, weight: .bold))
                            .tracking(-0.5)
                            .foregroundStyle(DS.Color.text)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityAddTraits(.isHeader)
                        Text("Each puzzle a little harder.")
                            .font(DS.Font.body)
                            .foregroundStyle(DS.Color.textSecondary)
                    }
                    HStack(spacing: DS.Spacing.l) {
                        RushFact(value: best.map(String.init) ?? "–", label: String(localized: "Your best"))
                        RushFact(value: PuzzleRush.clockText(TimeInterval(PuzzleRush.seconds)), label: String(localized: "On the clock"))
                    }
                    VStack(alignment: .leading, spacing: DS.Spacing.sm) {
                        if canStart {
                            Button("Start", action: onStart)
                                .buttonStyle(ChunkyButtonStyle())
                                .accessibilityIdentifier("rush.start")
                            if !isPro {
                                Text("Free: one run a day")
                                    .font(DS.Font.subheadline)
                                    .foregroundStyle(DS.Color.textSecondary)
                            }
                        } else {
                            Text("Today's free run is done. Another one tomorrow.")
                                .font(DS.Font.subheadline)
                                .foregroundStyle(DS.Color.textSecondary)
                            UpgradeButton(.unlimitedPuzzles, title: String(localized: "Unlimited runs with Pro"))
                        }
                    }
                    .padding(.top, DS.Spacing.s)
                }
                .padding(.horizontal, 20)
                .padding(.top, DS.Spacing.m)
                .padding(.bottom, DS.Spacing.xl)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
    }
}

/// A value in mono over its label ("27" / "Your best").
struct RushFact: View {
    let value: String
    let label: String

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value)
                .font(.system(size: 22, weight: .semibold, design: .monospaced))
                .monospacedDigit()
                .foregroundStyle(DS.Color.text)
            Text(label)
                .font(DS.Font.footnote)
                .foregroundStyle(DS.Color.textSecondary)
        }
        .accessibilityElement(children: .combine)
    }
}

struct RushCloseButton: View {
    let label: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            IconImage("close", size: 18)
                .foregroundStyle(DS.Color.text)
                .frame(width: 44, height: 44)
                .background(DS.Color.surface, in: Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .padding(.horizontal, DS.Spacing.m)
        .padding(.top, DS.Spacing.s)
    }
}

// MARK: Run

private struct RushRunView: View {
    let model: RushModel

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                RushCloseButton(label: String(localized: "End run"), action: model.end)
                    .padding(.horizontal, -DS.Spacing.m)
                Spacer()
                RushClock(remaining: model.remaining)
            }
            .padding(.horizontal, DS.Spacing.m)
            .padding(.top, DS.Spacing.s)
            HStack(alignment: .firstTextBaseline) {
                HStack(alignment: .firstTextBaseline, spacing: DS.Spacing.s) {
                    Text(String(model.score))
                        .font(.system(size: 44, weight: .bold, design: .monospaced))
                        .tracking(-1)
                        .foregroundStyle(DS.Color.text)
                        .contentTransition(.numericText())
                    Text("solved", comment: "Puzzle Rush: under way, after the number of puzzles solved")
                        .font(DS.Font.subheadline)
                        .foregroundStyle(DS.Color.textSecondary)
                }
                .accessibilityElement(children: .combine)
                Spacer()
                RushStrikes(used: model.strikes, max: model.maxStrikes)
            }
            .padding(.horizontal, DS.Spacing.m)
            .padding(.top, DS.Spacing.s)
            .padding(.bottom, DS.Spacing.sm)
            BoardView(
                tracker: model.tracker,
                fen: model.solver.fen,
                orientation: model.orientation,
                interactive: model.interactive,
                lastMove: model.lastMove,
                squareTint: model.squareTint,
                badges: [:],
                arrows: [],
                onMove: model.move)
            .id(model.puzzle.id)
            .aspectRatio(1, contentMode: .fit)
            .overlay {
                if let flash = model.flash {
                    RoundedRectangle(cornerRadius: 4)
                        .strokeBorder(flash == .right ? DS.Color.accent : DS.Color.danger, lineWidth: 4)
                        .allowsHitTesting(false)
                }
            }
            .sensoryFeedback(trigger: model.results.count) { _, _ in
                model.results.last?.solved == true ? .success : .error
            }
            VStack(alignment: .leading, spacing: DS.Spacing.sm) {
                RushTurn(color: model.orientation)
                RushTiles(results: model.results)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(DS.Spacing.m)
            Spacer(minLength: 0)
        }
    }
}

private struct RushClock: View {
    let remaining: TimeInterval

    var body: some View {
        Text(PuzzleRush.clockText(remaining))
            .font(.system(size: 24, weight: .semibold, design: .monospaced))
            .monospacedDigit()
            .foregroundStyle(remaining <= 10 ? DS.Color.danger : DS.Color.text)
            .accessibilityLabel(Text("Time left \(PuzzleRush.clockText(remaining))"))
            .accessibilityAddTraits(.updatesFrequently)
    }
}

private struct RushStrikes: View {
    let used: Int
    let max: Int

    var body: some View {
        HStack(spacing: 6) {
            ForEach(0..<max, id: \.self) { i in
                IconImage("close", size: 12)
                    .foregroundStyle(i < used ? Color.white : DS.Color.textSecondary)
                    .frame(width: 26, height: 26)
                    .background(i < used ? DS.Color.danger : DS.Color.surface2, in: RoundedRectangle(cornerRadius: 8))
            }
        }
        .animation(.snappy, value: used)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("\(used) of \(max) strikes"))
    }
}

private struct RushTurn: View {
    let color: Piece.Color

    var body: some View {
        HStack(spacing: DS.Spacing.s) {
            Circle()
                .fill(color == .white ? DS.Color.boardLight : Color(hex: 0x3A3D40))
                .frame(width: 12, height: 12)
                .overlay(Circle().strokeBorder(DS.Color.surface2, lineWidth: 2).padding(-2))
            Text(color == .white ? "White to move" : "Black to move")
                .font(DS.Font.headline)
                .foregroundStyle(DS.Color.text)
        }
    }
}

/// One small square per puzzle tried: accent solved, red missed.
struct RushTiles: View {
    let results: [PuzzleRush.Result]

    var body: some View {
        FlowTiles(count: results.count) { i in
            RoundedRectangle(cornerRadius: 3)
                .fill(results[i].solved ? DS.Color.accent : DS.Color.danger)
                .frame(width: 14, height: 14)
        }
        .accessibilityHidden(true)
    }
}

/// Fixed-size tiles wrapping onto new lines.
private struct FlowTiles<Tile: View>: View {
    let count: Int
    @ViewBuilder let tile: (Int) -> Tile

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 14, maximum: 14), spacing: 4)], alignment: .leading, spacing: 4) {
            ForEach(0..<count, id: \.self) { tile($0) }
        }
    }
}

// MARK: Result

private struct RushResultView: View {
    let model: RushModel
    let best: Int
    let newBest: Bool
    let canAgain: Bool
    let onAgain: () -> Void
    let onClose: () -> Void
    @State private var challengeOpen = false

    var body: some View {
        let score = model.score
        let last = model.lastPuzzle
        VStack(alignment: .leading, spacing: 0) {
            RushCloseButton(label: String(localized: "Close"), action: onClose)
            ScrollView {
                VStack(alignment: .leading, spacing: DS.Spacing.l) {
                    VStack(alignment: .leading, spacing: DS.Spacing.s) {
                        Text("Puzzle Rush")
                            .font(DS.Font.subheadline.weight(.semibold))
                            .foregroundStyle(DS.Color.textSecondary)
                        HStack(alignment: .lastTextBaseline, spacing: DS.Spacing.m) {
                            Text(String(score))
                                .font(.system(size: 96, weight: .bold, design: .monospaced))
                                .tracking(-3)
                                .foregroundStyle(DS.Color.accent)
                                .accessibilityIdentifier("rush.score")
                            Text(score == 1 ? String(localized: "puzzle solved") : String(localized: "puzzles solved"))
                                .font(DS.Font.body)
                                .foregroundStyle(DS.Color.textSecondary)
                        }
                        .accessibilityElement(children: .combine)
                    }
                    HStack(spacing: DS.Spacing.l) {
                        RushFact(value: String(max(best, score)), label: newBest ? String(localized: "New best") : String(localized: "Your best"))
                        if model.hardest > 0 {
                            RushFact(value: String(model.hardest), label: String(localized: "Hardest solved"))
                        }
                    }
                    RushTiles(results: model.results)
                    VStack(spacing: DS.Spacing.sm) {
                        if canAgain {
                            Button("Play again", action: onAgain)
                                .buttonStyle(ChunkyButtonStyle())
                        } else {
                            UpgradeButton(.unlimitedPuzzles, title: String(localized: "Unlimited runs with Pro"))
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        HStack(spacing: DS.Spacing.sm) {
                            ShareCardButton(spec: ShareCardSpec(words: ShareText.rush(score: score),
                                                                fen: last.solvingFen ?? last.fen, orientation: last.solverColor)) {
                                Text("Share")
                            }
                            .buttonStyle(ChunkyButtonStyle.surface)
                            Button("Challenge") { withAnimation(.snappy) { challengeOpen.toggle() } }
                                .buttonStyle(ChunkyButtonStyle.surface)
                                .accessibilityIdentifier("rush.challenge")
                        }
                        if challengeOpen {
                            ChallengeFriendForm(challenge: .rush(seed: model.seed, score: score))
                                .transition(.opacity.combined(with: .move(edge: .top)))
                        }
                    }
                }
                .padding(.horizontal, 20)
                .padding(.top, DS.Spacing.m)
                .padding(.bottom, DS.Spacing.xl)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
    }
}

extension ChunkyButtonStyle {
    /// The quiet chunky button: surface face, text label.
    static var surface: ChunkyButtonStyle {
        ChunkyButtonStyle(face: DS.Color.surface2, edge: Color(hex: 0x1A1D1F), label: DS.Color.text)
    }
}

// MARK: Challenge a friend

/// "Challenge a friend": an optional name, then the link through the share sheet. The link opens
/// the same run on chessc.uz (the web plays it; this app has no link handling of its own).
struct ChallengeFriendForm: View {
    /// The challenge without a name; the form adds it.
    let challenge: Challenge
    @AppStorage(RushPrefs.challengeName) private var storedName = ""
    @State private var name = ""
    @State private var loaded = false

    private var named: Challenge {
        var c = challenge
        c.name = Challenge.cleanName(name)
        return c
    }

    private var message: String {
        switch challenge.mode {
        case .rush: String(localized: "I solved \(challenge.score) in Puzzle Rush. Beat it:", comment: "Challenge link message; the number of puzzles solved")
        case .set: String(localized: "I solved \(challenge.score) of \(challenge.ids?.count ?? 0). Beat it:", comment: "Challenge link message for a puzzle set")
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: DS.Spacing.sm) {
            Text("Challenge a friend")
                .font(DS.Font.subheadline.weight(.semibold))
                .foregroundStyle(DS.Color.textSecondary)
            TextField("Your name (optional)", text: $name)
                .textContentType(.nickname)
                .autocorrectionDisabled()
                .submitLabel(.done)
                .font(DS.Font.body)
                .foregroundStyle(DS.Color.text)
                .padding(.horizontal, DS.Spacing.sm)
                .frame(height: 48)
                .background(DS.Color.background, in: RoundedRectangle(cornerRadius: DS.Radius.medium))
                .onChange(of: name) { _, value in
                    if value.count > Challenge.maxName { name = String(value.prefix(Challenge.maxName)) }
                    storedName = name.trimmingCharacters(in: .whitespaces)
                }
                .accessibilityIdentifier("challenge.name")
            if let url = named.url() {
                ShareLink(item: url, message: Text(verbatim: message)) {
                    Text("Send the link")
                }
                .buttonStyle(ChunkyButtonStyle())
                .accessibilityIdentifier("challenge.send")
            }
        }
        .padding(DS.Spacing.m)
        .background(DS.Color.surface, in: RoundedRectangle(cornerRadius: DS.Radius.large))
        .onAppear {
            guard !loaded else { return }
            loaded = true
            name = storedName
        }
    }
}
