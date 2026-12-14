import SwiftUI
import Charts
import ChessCore

/// The rating over time on You: one accent line, the current rating and the change in the range
/// above it, 1M / 3M / All. Dragging shows the day's rating on a rule. Under two points: one
/// line saying when it appears (the web's RatingChart).
struct RatingChartView: View {
    let points: [RatingPoint]
    @State private var range = RatingRange.quarter
    @State private var selected: Date?

    private static let height: CGFloat = 156

    var body: some View {
        if points.count < 2 {
            Text("Your rating line starts after two days of games.")
                .font(DS.Font.subheadline)
                .foregroundStyle(DS.Color.textSecondary)
                .accessibilityIdentifier("rating.empty")
        } else {
            chart
        }
    }

    private var shown: [RatingPoint] { RatingHistory.points(points, in: range) }

    private func nearest(_ date: Date?, in shown: [RatingPoint]) -> RatingPoint? {
        guard let date else { return nil }
        return shown.min { abs($0.date.timeIntervalSince(date)) < abs($1.date.timeIntervalSince(date)) }
    }

    private var chart: some View {
        let shown = shown
        let last = shown.last ?? points[points.count - 1]
        let first = shown.first ?? last
        let active = nearest(selected, in: shown)
        let ticks = RatingHistory.yTicks(min: shown.map(\.rating).min() ?? last.rating, max: shown.map(\.rating).max() ?? last.rating)
        let change = last.rating - first.rating
        return VStack(alignment: .leading, spacing: DS.Spacing.s) {
            HStack(alignment: .firstTextBaseline, spacing: DS.Spacing.s) {
                Text(String((active ?? last).rating))
                    .font(.system(size: 28, weight: .semibold, design: .monospaced))
                    .tracking(-0.5)
                    .foregroundStyle(DS.Color.text)
                    .contentTransition(.numericText())
                Group {
                    if let active {
                        Text(active.date.formatted(.dateTime.day().month(.abbreviated)))
                    } else if change != 0 {
                        Text(verbatim: change > 0 ? "+\(change)" : "−\(abs(change))")
                            .foregroundStyle(change > 0 ? DS.Color.accent : DS.Color.textSecondary)
                    }
                }
                .font(.system(.subheadline, design: .monospaced, weight: .semibold))
                .foregroundStyle(DS.Color.textSecondary)
                Spacer(minLength: DS.Spacing.s)
                Picker("Range", selection: $range) {
                    Text("1M", comment: "Chart range: one month").tag(RatingRange.month)
                    Text("3M", comment: "Chart range: three months").tag(RatingRange.quarter)
                    Text("All", comment: "Chart range: all time").tag(RatingRange.all)
                }
                .pickerStyle(.segmented)
                .frame(width: 156)
                .onChange(of: range) { selected = nil }
            }
            Chart {
                ForEach(shown) { point in
                    LineMark(x: .value("Day", point.date), y: .value("Rating", point.rating))
                        .foregroundStyle(DS.Color.accent)
                        .lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                        .interpolationMethod(.linear)
                }
                if let active {
                    RuleMark(x: .value("Day", active.date))
                        .foregroundStyle(DS.Color.textSecondary)
                        .lineStyle(StrokeStyle(lineWidth: 1))
                }
                let dot = active ?? last
                PointMark(x: .value("Day", dot.date), y: .value("Rating", dot.rating))
                    .foregroundStyle(DS.Color.accent)
                    .symbolSize(64)
            }
            .chartYScale(domain: (ticks.first ?? 0)...(ticks.last ?? 1))
            .chartYAxis {
                AxisMarks(position: .trailing, values: ticks) { value in
                    AxisGridLine(stroke: StrokeStyle(lineWidth: 1)).foregroundStyle(DS.Color.surface2)
                    AxisValueLabel {
                        if let v = value.as(Int.self) {
                            Text(verbatim: String(v)).font(.system(size: 11, design: .monospaced)).foregroundStyle(DS.Color.textSecondary)
                        }
                    }
                }
            }
            .chartXAxis {
                AxisMarks(values: [first.date, last.date]) { value in
                    AxisValueLabel(anchor: value.index == 0 ? .topLeading : .topTrailing) {
                        if let d = value.as(Date.self) {
                            Text(d.formatted(.dateTime.day().month(.abbreviated)))
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(DS.Color.textSecondary)
                        }
                    }
                }
            }
            .chartXSelection(value: $selected)
            .frame(height: Self.height)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Rating from \(first.rating) to \(last.rating)"))
            .accessibilityIdentifier("rating.chart")
        }
        .animation(.snappy(duration: 0.25), value: range)
    }
}

/// The points the chart draws: today's rating stored once a day, over the days the saved games
/// rebuild (the web's loadProfileData).
enum ProfileRatingHistory {
    static func points(model: ProfileModel, platformRating: Int?, store: RatingSnapshotStore = .standard) -> [RatingPoint] {
        if let rating = model.rating { store.record(rating) }
        let games = model.games.compactMap { game -> HistoryGame? in
            guard let outcome = game.outcome else { return nil }
            let rated = RatedGame(botElo: game.bot?.elo ?? game.snapshot.opponentRating ?? PlayerProfile.defaultRating,
                                  outcome: outcome, accuracy: game.accuracy)
            return HistoryGame(date: game.snapshot.date,
                               platformRating: game.snapshot.isImported ? game.snapshot.playerRatingUsed : nil,
                               rated: rated)
        }
        let derived = RatingHistory.points(from: games, platform: platformRating != nil)
        return RatingHistory.merge(derived, stored: store.load())
    }
}
