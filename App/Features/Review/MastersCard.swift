import SwiftUI
import ChessCore

// "Your mistakes vs the GMs" (the web's review/MastersCard): at the player's first big mistake
// of their own game (first 20 moves), one line under the coach's card, "GMs here played Nf3
// (62%) · you played h4", from the masters explorer through the worker. Tap: the masters' moves
// in that position with counts and results, and a master game that opens in Review as a pro game
// (never saved, never in the stats). No data, offline or slow: no line at all.

/// The one line under the coach's card.
struct MastersLine: View {
    let position: MastersPosition
    let verdict: Verdict
    let onOpen: () -> Void

    var body: some View {
        if let top = position.moves.first {
            let share = position.share(top.uci)
            Button(action: onOpen) {
                HStack(spacing: DS.Spacing.s) {
                    IconImage("piece-king", size: 18)
                        .foregroundStyle(DS.Color.textSecondary)
                    Group {
                        if top.uci == verdict.uci {
                            Text("GMs here played **\(top.san)** too (\(share)%)", comment: "A move in SAN, then a percentage")
                        } else {
                            Text("GMs here played **\(top.san)** (\(share)%)", comment: "A move in SAN, then a percentage")
                            + Text(verbatim: " · ")
                            + Text("you played \(verdict.san)", comment: "A move in SAN")
                                .foregroundStyle(DS.Color.textSecondary)
                        }
                    }
                    .font(DS.Font.subheadline)
                    .foregroundStyle(DS.Color.text)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    IconImage("forward", size: 12)
                        .foregroundStyle(DS.Color.textSecondary)
                }
                .padding(.top, DS.Spacing.sm)
                .overlay(alignment: .top) { Rectangle().fill(DS.Color.surface2).frame(height: 1) }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityIdentifier("review.gmLine")
        }
    }
}

/// Every master move in the position, and one master game to open.
struct MastersSheet: View {
    let position: MastersPosition
    let verdict: Verdict
    let side: Piece.Color
    let onOpen: (MasterGameRef) async -> Bool
    @State private var opening: LoadState = .idle

    private enum LoadState { case idle, busy, failed }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: DS.Spacing.sm) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Masters here")
                        .font(.system(size: 22, weight: .bold))
                        .foregroundStyle(DS.Color.text)
                        .accessibilityAddTraits(.isHeader)
                    Text(position.total == 1 ? String(localized: "1 master game")
                                             : String(localized: "\(Self.grouped(position.total)) master games", comment: "A number of games, grouped"))
                        .font(DS.Font.subheadline)
                        .foregroundStyle(DS.Color.textSecondary)
                }
                .padding(.bottom, DS.Spacing.s)
                VStack(spacing: 2) {
                    ForEach(position.moves) { move in row(move) }
                }
                .clipShape(RoundedRectangle(cornerRadius: DS.Radius.medium))
                if !position.moves.contains(where: { $0.uci == verdict.uci }) {
                    Text("No master played \(verdict.san) here.", comment: "A move in SAN")
                        .font(DS.Font.subheadline)
                        .foregroundStyle(DS.Color.textSecondary)
                }
                if let sample = position.sampleGame {
                    Text("A master game")
                        .font(DS.Font.subheadline.weight(.semibold))
                        .foregroundStyle(DS.Color.textSecondary)
                        .padding(.top, DS.Spacing.m)
                    Button {
                        guard opening != .busy else { return }
                        opening = .busy
                        Task { opening = await onOpen(sample) ? .idle : .failed }
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(verbatim: sample.title)
                                    .font(DS.Font.headline)
                                    .foregroundStyle(DS.Color.text)
                                Text(meta(sample))
                                    .font(DS.Font.subheadline)
                                    .foregroundStyle(DS.Color.textSecondary)
                            }
                            Spacer()
                            IconImage("forward", size: 14).foregroundStyle(DS.Color.textSecondary)
                        }
                        .padding(DS.Spacing.m)
                        .background(DS.Color.surface, in: RoundedRectangle(cornerRadius: DS.Radius.medium))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(opening == .busy)
                    .accessibilityIdentifier("masters.game")
                }
            }
            .padding(20)
        }
        .background(DS.Color.background.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private func meta(_ game: MasterGameRef) -> String {
        switch opening {
        case .failed: return String(localized: "This game can't be read.")
        case .busy: return String(localized: "Opening…")
        case .idle:
            switch game.winner {
            case .white?: return String(localized: "White won")
            case .black?: return String(localized: "Black won")
            case nil: return String(localized: "Drawn")
            }
        }
    }

    private func row(_ move: MasterMove) -> some View {
        let mine = move.uci == verdict.uci
        return HStack(spacing: DS.Spacing.sm) {
            Text(verbatim: move.san)
                .font(.system(size: 16, weight: .semibold, design: .monospaced))
                .foregroundStyle(DS.Color.text)
                .frame(width: 64, alignment: .leading)
            Group {
                if mine {
                    Text("you", comment: "Tag on the masters' move the player played").foregroundStyle(DS.Color.accent)
                } else if move.uci == verdict.bestMove {
                    Text("engine", comment: "Tag on the masters' move the engine prefers").foregroundStyle(DS.Color.textSecondary)
                }
            }
            .font(DS.Font.caption.weight(.semibold))
            .frame(width: 48, alignment: .leading)
            ResultBar(white: move.white, draws: move.draws, black: move.black)
            Text(verbatim: Self.grouped(move.games))
                .font(.system(size: 13, design: .monospaced))
                .foregroundStyle(DS.Color.textSecondary)
                .frame(width: 52, alignment: .trailing)
            Text(verbatim: "\(position.share(move.uci))%")
                .font(.system(size: 13, weight: .semibold, design: .monospaced))
                .foregroundStyle(DS.Color.text)
                .frame(width: 40, alignment: .trailing)
        }
        .padding(.horizontal, DS.Spacing.sm)
        .padding(.vertical, 10)
        .background(mine ? DS.Color.surface2 : DS.Color.surface)
    }

    static func grouped(_ n: Int) -> String {
        n >= 10_000 ? n.formatted(.number.notation(.compactName)) : n.formatted(.number)
    }
}

/// White wins, draws, Black wins as one bar (board colours, like an opening explorer).
private struct ResultBar: View {
    let white: Int
    let draws: Int
    let black: Int

    var body: some View {
        let total = CGFloat(max(1, white + draws + black))
        GeometryReader { geo in
            HStack(spacing: 0) {
                DS.Color.boardLight.frame(width: geo.size.width * CGFloat(white) / total)
                DS.Color.boardDark.frame(width: geo.size.width * CGFloat(draws) / total)
                DS.Color.ink.frame(width: geo.size.width * CGFloat(black) / total)
            }
        }
        .frame(height: 8)
        .background(DS.Color.surface2)
        .clipShape(Capsule())
        .accessibilityLabel(Text("White \(white) · draws \(draws) · Black \(black)"))
    }
}
