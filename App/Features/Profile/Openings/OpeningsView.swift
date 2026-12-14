import SwiftUI
import ChessCore

/// You's openings block: the main insight, the top openings and the first weak line. Free users
/// see their main line and the first opening; the rest stays locked behind Pro.
struct OpeningsOverview: View {
    let data: RepertoireData
    let isPro: Bool
    let onDrill: (WeakSpot) -> Void

    var body: some View {
        let rows = data.topOpenings(3)
        if !isPro {
            VStack(alignment: .leading, spacing: DS.Spacing.sm) {
                TopLine(rep: data.main)
                UpgradeButton(.repertoire) {
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(Array(rows.enumerated()), id: \.offset) { i, row in
                            OpeningRow(line: row, locked: i > 0)
                        }
                        HStack(spacing: 6) {
                            IconImage("lock", size: 14)
                            Text("Your whole repertoire and drills with Pro")
                        }
                        .font(DS.Font.subheadline.weight(.semibold))
                        .foregroundStyle(DS.Color.accent)
                        .padding(.top, DS.Spacing.s)
                    }
                    .contentShape(Rectangle())
                }
                .accessibilityIdentifier("openings.locked")
            }
        } else {
            VStack(alignment: .leading, spacing: DS.Spacing.sm) {
                if let insight = data.insights.first { InsightLine(insight: insight) }
                VStack(spacing: 0) {
                    ForEach(Array(rows.enumerated()), id: \.offset) { _, row in OpeningRow(line: row) }
                }
                if let weak = data.topWeakSpot {
                    WeakLineCard(spot: weak, onDrill: onDrill)
                }
            }
        }
    }
}

/// The Openings page (a Coach Pro page): for White or Black, the insights, the lines to fix
/// (each a drill), the repertoire tree explorer and the openings played. Free users see the
/// overview with the rest locked.
struct OpeningsView: View {
    let data: RepertoireData
    @Environment(Entitlements.self) private var entitlements
    @State private var picked: Piece.Color?
    @State private var path: [String]?
    @State private var drill: DrillRequest?
    @State private var paywall = false

    private var color: Piece.Color {
        picked ?? (data.black.tally.games > data.white.tally.games ? .black : .white)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if data.isEmpty {
                    Text("Play or import a few games and your openings show up here.")
                        .font(DS.Font.subheadline)
                        .foregroundStyle(DS.Color.textSecondary)
                } else if !entitlements.isPro {
                    OpeningsOverview(data: data, isPro: false, onDrill: { _ in paywall = true })
                } else {
                    proBody(data.repertoire(color))
                }
            }
            .padding(.horizontal, 20)
            .padding(.bottom, DS.Spacing.xl)
        }
        .scrollIndicators(.hidden)
        .background { ScreenBackground().ignoresSafeArea() }
        .navigationTitle("Your openings")
        .navigationBarTitleDisplayMode(.large)
        .toolbar(.hidden, for: .tabBar)
        .fullScreenCover(item: $drill) { DrillView(request: $0) }
        .paywall(isPresented: $paywall, feature: .repertoire)
    }

    @ViewBuilder
    private func proBody(_ rep: Repertoire) -> some View {
        Picker("Side", selection: Binding { color } set: { picked = $0; path = nil }) {
            Text("White").tag(Piece.Color.white)
            Text("Black").tag(Piece.Color.black)
        }
        .pickerStyle(.segmented)
        .padding(.top, DS.Spacing.s)
        let insights = data.insights.filter { $0.color == rep.color }
        if !insights.isEmpty {
            VStack(alignment: .leading, spacing: DS.Spacing.sm) {
                ForEach(Array(insights.enumerated()), id: \.offset) { i, insight in
                    InsightLine(insight: insight, big: i == 0)
                }
            }
            .padding(.top, DS.Spacing.l)
        }
        let weak = Array(rep.weakSpots.prefix(4))
        if !weak.isEmpty {
            ScreenSectionTitle(String(localized: "Lines to fix"))
                .padding(.top, 30).padding(.bottom, DS.Spacing.sm)
            VStack(spacing: 10) {
                ForEach(weak) { spot in WeakLineCard(spot: spot) { drill = DrillRequest(spot: $0) } }
            }
        }
        ScreenSectionTitle(String(localized: "Your tree"))
            .padding(.top, 30).padding(.bottom, DS.Spacing.sm)
        TreeExplorer(rep: rep, path: path ?? rep.root.firstBranch, onPath: { next in withAnimation(.snappy) { path = next } },
                     onDrill: { drill = DrillRequest(spot: $0) })
        if !rep.openings.isEmpty {
            ScreenSectionTitle(String(localized: "Openings"))
                .padding(.top, 30).padding(.bottom, DS.Spacing.xs)
            VStack(spacing: 0) {
                ForEach(Array(rep.openings.enumerated()), id: \.offset) { _, line in OpeningRow(line: line) }
            }
        }
    }
}

/// The repertoire tree, one position at a time: the board, the line so far, the moves from here.
private struct TreeExplorer: View {
    let rep: Repertoire
    let path: [String]
    let onPath: ([String]) -> Void
    let onDrill: (WeakSpot) -> Void

    var body: some View {
        let node = rep.root.node(at: path) ?? rep.root
        let trail = (0..<node.path.count).compactMap { rep.root.node(at: Array(node.path.prefix($0 + 1))) }
        let ply = node.path.count
        let mover: Piece.Color = ply % 2 == 0 ? .white : .black
        let spot = rep.weakSpots.first { $0.path == node.path }
        VStack(alignment: .leading, spacing: DS.Spacing.sm) {
            MiniBoardView(fen: node.fen, highlight: node.uci.isEmpty ? nil : Square(String(node.uci.dropFirst(2).prefix(2))),
                          badge: nil, orientation: rep.color)
                .frame(maxWidth: 420)
                .frame(maxWidth: .infinity)
            ScrollView(.horizontal) {
                HStack(spacing: 6) {
                    crumb(String(localized: "Start"), on: ply == 0) { onPath([]) }
                    ForEach(Array(trail.enumerated()), id: \.offset) { i, n in
                        crumb(i % 2 == 0 ? "\(i / 2 + 1).\(n.san)" : n.san, on: i == trail.count - 1) { onPath(n.path) }
                    }
                }
            }
            .scrollIndicators(.hidden)
            .defaultScrollAnchor(.trailing)
            VStack(alignment: .leading, spacing: 4) {
                Text(node.opening?.name ?? String(localized: "Start position"))
                    .font(DS.Font.headline)
                    .foregroundStyle(DS.Color.text)
                    .fixedSize(horizontal: false, vertical: true)
                HStack(spacing: DS.Spacing.sm) {
                    Text(OpeningWords.games(node.tally.games))
                    if ply > 0 { ScoreMeter(tally: node.tally) }
                }
                .font(DS.Font.footnote)
                .foregroundStyle(DS.Color.textSecondary)
            }
            if let spot {
                HStack {
                    Text(spot.kind == .mistake
                         ? String(localized: "\(OpeningWords.move(spot.moveNumber, spot.color, spot.played.san)) went wrong here")
                         : String(localized: "\(OpeningWords.move(spot.moveNumber, spot.color, spot.played.san)) left the book here"))
                        .font(DS.Font.subheadline)
                        .foregroundStyle(DS.Color.text)
                    Spacer()
                    Button("Drill it") { onDrill(spot) }
                        .font(DS.Font.subheadline.weight(.semibold))
                        .foregroundStyle(DS.Color.accent)
                }
                .padding(DS.Spacing.sm)
                .background(DS.Color.surface, in: RoundedRectangle(cornerRadius: DS.Radius.medium))
            }
            if node.children.isEmpty {
                Text("No games past this move.")
                    .font(DS.Font.subheadline)
                    .foregroundStyle(DS.Color.textSecondary)
            } else {
                Text(mover == rep.color ? "Your moves" : "Their replies")
                    .font(DS.Font.subheadline.weight(.semibold))
                    .foregroundStyle(DS.Color.textSecondary)
                    .padding(.top, DS.Spacing.xs)
                VStack(spacing: 0) {
                    ForEach(node.children, id: \.uci) { child in
                        Button { onPath(child.path) } label: {
                            HStack(spacing: DS.Spacing.sm) {
                                Text(verbatim: OpeningWords.move(ply / 2 + 1, mover, child.san))
                                    .font(.system(size: 16, weight: .semibold, design: .monospaced))
                                    .foregroundStyle(DS.Color.text)
                                    .frame(minWidth: 72, alignment: .leading)
                                Text(variation(child.opening?.name, parent: node.opening?.name))
                                    .font(DS.Font.footnote)
                                    .foregroundStyle(DS.Color.textSecondary)
                                    .lineLimit(1)
                                Spacer(minLength: DS.Spacing.s)
                                Text(String(child.tally.games))
                                    .font(.system(size: 14, design: .monospaced))
                                    .foregroundStyle(DS.Color.textSecondary)
                                ScoreMeter(tally: child.tally)
                            }
                            .padding(.vertical, 10)
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    private func crumb(_ title: String, on: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(verbatim: title)
                .font(.system(size: 13, weight: on ? .semibold : .regular, design: .monospaced))
                .foregroundStyle(on ? DS.Color.ink : DS.Color.textSecondary)
                .padding(.horizontal, 8)
                .padding(.vertical, 5)
                .background(on ? DS.Color.text : DS.Color.surface2, in: RoundedRectangle(cornerRadius: 8))
        }
        .buttonStyle(.plain)
    }

    /// A child's name beside its move: only the variation when the family is the same.
    private func variation(_ name: String?, parent: String?) -> String {
        guard let name, name != parent else { return "" }
        guard let parent, Repertoire.family(name) == Repertoire.family(parent),
              let colon = name.firstIndex(of: ":") else { return name }
        let rest = name[name.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        return rest.isEmpty ? name : rest
    }
}
