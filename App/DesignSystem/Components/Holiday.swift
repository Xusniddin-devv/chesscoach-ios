import SwiftUI

/// New Year and Christmas: from 1 December to 14 January (Old New Year, kept in Uzbekistan
/// and Russia) the tab screens get falling snow behind their content and the coach wears a
/// Santa hat. Settings has a switch (on by default), shown only in the season.
enum Holiday {
    static func isSeason(_ date: Date = .now, calendar: Calendar = .current) -> Bool {
        let parts = calendar.dateComponents([.month, .day], from: date)
        guard let month = parts.month, let day = parts.day else { return false }
        return month == 12 || (month == 1 && day <= 14)
    }

    /// The decorations are showing: in season and switched on.
    static var isOn: Bool {
        isSeason() && Pref.bool(Pref.holiday, default: Pref.Default.holiday)
    }
}

/// A tab screen's ground: the app background, with snow falling over it in the season.
struct ScreenBackground: View {
    @AppStorage(Pref.holiday) private var holiday = Pref.Default.holiday

    var body: some View {
        DS.Color.background
            .overlay {
                if holiday && Holiday.isSeason() { SnowfallView() }
            }
    }
}

/// Slow, sparse snow drawn in one `Canvas`. Each flake has a fixed lane, size, speed and
/// sway from its index, so the pattern needs no state. Static and lighter with Reduce Motion.
struct SnowfallView: View {
    var count = 46
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: reduceMotion)) { timeline in
            Canvas { context, size in
                let t = reduceMotion ? 0 : timeline.date.timeIntervalSinceReferenceDate
                for i in 0..<count {
                    let flake = Flake(i)
                    let travel = size.height + 20
                    let y = (flake.offset * travel + t * flake.speed).truncatingRemainder(dividingBy: travel) - 10
                    let x = flake.lane * size.width + sin(t * flake.swaySpeed + flake.phase) * flake.sway
                    let rect = CGRect(x: x, y: y, width: flake.size, height: flake.size)
                    context.fill(Path(ellipseIn: rect), with: .color(.white.opacity(flake.opacity)))
                }
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private struct Flake {
        let lane, offset, size, speed, sway, swaySpeed, phase, opacity: Double

        init(_ i: Int) {
            func r(_ salt: Int) -> Double {
                let v = sin(Double(i * 7919 + salt * 104_729)) * 43_758.5453
                return v - v.rounded(.down)
            }
            lane = r(1)
            offset = r(2)
            let depth = r(3)  // far flakes are small, slow and faint
            size = 2 + depth * 3.5
            speed = 14 + depth * 30
            sway = 6 + r(4) * 14
            swaySpeed = 0.3 + r(5) * 0.6
            phase = r(6) * .pi * 2
            opacity = 0.25 + depth * 0.5
        }
    }
}

/// A pine garland hung edge to edge across the top of Home in the season (`Holiday/garland`).
struct HolidayGarland: View {
    @AppStorage(Pref.holiday) private var holiday = Pref.Default.holiday

    var body: some View {
        if holiday && Holiday.isSeason() {
            Image("Holiday/garland")
                .resizable()
                .interpolation(.high)
                .aspectRatio(contentMode: .fit)
                .frame(maxWidth: .infinity)
                .accessibilityHidden(true)
        }
    }
}
