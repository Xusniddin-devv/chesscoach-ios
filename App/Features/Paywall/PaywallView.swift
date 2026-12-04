import SwiftUI

/// The in-app paywall sheet (a Pro feature, Settings → Get Coach Pro): the same paywall
/// with a close button.
struct PaywallView: View {
    let feature: ProFeature?

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        PaywallScreen(moment: .feature, onClose: { dismiss() }, onUnlocked: { dismiss() })
            .presentationBackground(DS.Color.background)
    }
}

/// The launch gate under `HARD_PAYWALL`: an onboarded user without the `pro` entitlement
/// (expired, refunded, a reinstall that never subscribed) sees the same paywall, no close.
/// Pro arriving (purchase, restore, renewal) swaps it for the tabs (RootTabView's route).
struct PaywallGate: View {
    var body: some View {
        PaywallScreen(moment: .returning, onClose: nil, onUnlocked: {})
    }
}

/// One paywall for onboarding's last step, the launch gate and the in-app sheet.
/// Owner's picks (2026-12-04, Mobbin): The Outsiders' three plan tiles side by side, and
/// BitePal's mascot sitting on the offer card. Every plan is on screen; the coach sits on the
/// selected tile and hops to the one you tap; Apple's sheet opens only from the button.
/// Lifetime at its launch price (`LaunchOffer`) is the middle tile, selected first, its regular
/// price crossed out. At most 25 words besides Restore · Terms · Privacy. No close button
/// unless `onClose` is set.
struct PaywallScreen: View {
    let moment: PaywallCopy.Moment
    /// Shows a close button (the in-app sheet). Nil = blocking (onboarding, launch gate).
    var onClose: (() -> Void)?
    /// After a purchase or restore that unlocked Pro (once).
    let onUnlocked: () -> Void

    @Environment(Entitlements.self) private var entitlements
    @Environment(\.dynamicTypeSize) private var typeSize
    @Namespace private var coachSpace
    @State private var selectedID: String?
    @State private var busy = false
    @State private var note: String?
    @State private var unlocked = false
    @State private var appeared = false

    /// The plan the screen leads with: lifetime while it has its launch price, else yearly.
    private var featured: Entitlements.Plan? {
        entitlements.plans.first { $0.period == .lifetime && $0.wasPrice != nil }
            ?? entitlements.plans.first { $0.period == .yearly }
            ?? entitlements.plans.first
    }

    private var selected: Entitlements.Plan? {
        entitlements.plans.first { $0.id == selectedID } ?? featured
    }

    /// Tiles left to right: monthly first, the featured plan in the middle, the rest after.
    private var tiles: [Entitlements.Plan] {
        guard let featured else { return [] }
        let rest = entitlements.plans.filter { $0.id != featured.id }
            .sorted { ($0.period == .monthly ? 0 : 1) < ($1.period == .monthly ? 0 : 1) }
        guard let first = rest.first else { return [featured] }
        return [first, featured] + rest.dropFirst()
    }

    private enum Phase { case pro, loading, failed, cantPay, plan(Entitlements.Plan) }

    private var state: Phase {
        if entitlements.isPro { return .pro }
        if let selected { return entitlements.canMakePayments ? .plan(selected) : .cantPay }
        if entitlements.plansFailed && !entitlements.loadingPlans { return .failed }
        return .loading
    }

    private var copy: PaywallCopy? {
        guard case .plan(let plan) = state else { return nil }
        return PaywallCopy(moment: moment, plan: plan)
    }

    /// "Lifetime 77% off." while the launch price runs (the tile says until when).
    private var offerLine: String? {
        guard !entitlements.isPro, let percent = entitlements.plans.first(where: { $0.period == .lifetime })?.percentOff
        else { return nil }
        return String(localized: "Lifetime \(percent)% off.", comment: "Paywall headline, second line: the lifetime launch discount")
    }

    private var stacked: Bool { typeSize.isAccessibilitySize }
    private var coachSize: CGFloat { stacked ? 72 : 150 }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                if let onClose {
                    BarButton(systemImage: "xmark", label: String(localized: "Close"), action: onClose)
                }
                Spacer()
            }
            .frame(height: 44)
            .padding(.horizontal, DS.Spacing.s)

            // Fills the screen; scrolls only when it can't fit (accessibility text sizes).
            GeometryReader { viewport in
                ScrollView {
                    VStack(spacing: 0) {
                        Spacer(minLength: DS.Spacing.m)
                        headline
                            .padding(.horizontal, DS.Spacing.l)
                        Spacer(minLength: DS.Spacing.l)
                        content
                            .padding(.horizontal, DS.Spacing.m)
                    }
                    .frame(maxWidth: .infinity, minHeight: viewport.size.height)
                }
                .scrollBounceBehavior(.basedOnSize)
            }

            actions
                .padding(.horizontal, DS.Spacing.m)
                .padding(.top, DS.Spacing.sm)
        }
        .background(DS.Color.background.ignoresSafeArea())
        .preferredColorScheme(.dark)
        .interactiveDismissDisabled(onClose == nil)
        .task {
            if entitlements.plans.isEmpty && !entitlements.loadingPlans { await entitlements.loadPlans() }
            #if DEBUG
            // `-debugPlan yearly|monthly|lifetime`: screenshots of each selection.
            if let wanted = UserDefaults.standard.string(forKey: "debugPlan") {
                while entitlements.plans.isEmpty { try? await Task.sleep(for: .milliseconds(100)) }
                selectedID = entitlements.plans.first { "\($0.period)" == wanted }?.id
            }
            #endif
        }
        .onAppear {
            withAnimation(.spring(duration: 0.7, bounce: 0.3).delay(0.1)) { appeared = true }
        }
        .onChange(of: entitlements.isPro) { _, pro in
            if pro { unlock() }
        }
    }

    private var headline: some View {
        VStack(spacing: 2) {
            Text(entitlements.isPro ? String(localized: "You have Coach Pro.") : PaywallCopy.headline(moment))
                .foregroundStyle(DS.Color.text)
            if let offerLine {
                Text(offerLine)
                    .foregroundStyle(DS.Color.accent)
            }
        }
        .font(.system(.largeTitle, weight: .bold))
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    /// The tiles with the coach on the selected one, or a status line while there are none.
    @ViewBuilder
    private var content: some View {
        switch state {
        case .pro:
            VStack(spacing: DS.Spacing.m) {
                CoachAvatar(pose: .pleased, size: 160, grounded: true)
                Text("Everything is unlocked.")
                    .font(DS.Font.body)
                    .foregroundStyle(DS.Color.textSecondary)
            }
        case .loading:
            statusLine(Text("Loading prices…"))
        case .failed:
            statusLine(HStack(spacing: DS.Spacing.s) {
                Text("Couldn't load prices.")
                Button("Try again") { Task { await entitlements.loadPlans() } }
                    .font(DS.Font.body.weight(.semibold))
                    .foregroundStyle(DS.Color.accent)
            })
        case .cantPay:
            statusLine(Text("Purchases are turned off on this iPhone."))
        case .plan:
            VStack(spacing: DS.Spacing.sm) {
                planPicker
                Text(note ?? detail)
                    .font(DS.Font.footnote)
                    .foregroundStyle(DS.Color.textSecondary)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(minHeight: 36, alignment: .top)
                    .contentTransition(.opacity)
                    .animation(.snappy(duration: 0.2), value: selected?.id)
            }
        }
    }

    private func statusLine(_ view: some View) -> some View {
        VStack(spacing: DS.Spacing.l) {
            CoachAvatar(pose: .thinking, size: 120, grounded: true)
            view
                .font(DS.Font.body)
                .foregroundStyle(DS.Color.textSecondary)
                .multilineTextAlignment(.center)
        }
    }

    /// Under the tiles: what the selected plan bills ("Billed yearly. Cancel anytime."). The
    /// lifetime tile already says "once", so it needs no line.
    private var detail: String {
        guard let copy, let plan = selected, plan.period != .lifetime else { return " " }
        return copy.detail.replacingOccurrences(of: "\n", with: " ")
    }

    private var planPicker: some View {
        let layout = stacked ? AnyLayout(VStackLayout(spacing: DS.Spacing.s)) : AnyLayout(HStackLayout(alignment: .bottom, spacing: DS.Spacing.s))
        return layout {
            ForEach(tiles) { plan in
                PlanTile(plan: plan, selected: plan.id == selected?.id, stacked: stacked) {
                    withAnimation(.spring(duration: 0.45, bounce: 0.35)) { selectedID = plan.id }
                }
                .overlay(alignment: stacked ? .trailing : .top) {
                    if plan.id == selected?.id { coach }
                }
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .padding(.top, stacked ? 0 : coachSize * 0.72)
        .sensoryFeedback(.selection, trigger: selectedID)
    }

    /// The coach standing on the selected tile's top edge; moves when the selection does.
    private var coach: some View {
        CoachAvatar(pose: .pleased, size: coachSize, grounded: true)
            .matchedGeometryEffect(id: "coach", in: coachSpace)
            .offset(y: stacked ? 0 : -coachSize * 0.86)
            .opacity(appeared ? 1 : 0)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }

    private var actions: some View {
        VStack(spacing: DS.Spacing.xs) {
            switch state {
            case .pro:
                PrimaryButton(title: String(localized: "Done")) { if let onClose { onClose() } else { unlock() } }
            case .plan(let plan):
                PrimaryButton(title: busy ? String(localized: "One moment…") : (copy?.cta ?? String(localized: "Continue"))) { buy(plan) }
                    .disabled(busy)
            case .loading, .failed, .cantPay:
                PrimaryButton(title: String(localized: "Continue")) {}
                    .disabled(true)
                    .opacity(0.4)
            }

            HStack(spacing: DS.Spacing.l) {
                if !entitlements.isPro {
                    Button("Restore") { restore() }.disabled(busy)
                }
                Link("Terms", destination: AppInfo.termsURL)
                Link("Privacy", destination: AppInfo.privacyURL)
            }
            .font(DS.Font.footnote.weight(.semibold))
            .foregroundStyle(DS.Color.textSecondary)
            .frame(minHeight: 36)
            if let note, !isPlan {
                Text(note)
                    .font(DS.Font.footnote)
                    .foregroundStyle(DS.Color.textSecondary)
                    .multilineTextAlignment(.center)
            }
        }
    }

    private var isPlan: Bool {
        if case .plan = state { return true }
        return false
    }

    // MARK: Actions

    private func unlock() {
        guard !unlocked else { return }
        unlocked = true
        onUnlocked()
    }

    private func buy(_ plan: Entitlements.Plan) {
        guard !busy else { return }
        busy = true
        note = nil
        Task {
            let result = await entitlements.purchase(plan)
            busy = false
            switch result {
            case .purchased:
                if plan.trialDays != nil { Task { await TrialReminder.schedule(plan: plan) } }
                unlock()
            case .cancelled: break
            case .pending: note = String(localized: "Waiting for approval. Pro unlocks once it's approved.")
            case .failed(let message): note = message
            }
        }
    }

    private func restore() {
        busy = true
        note = nil
        Task {
            do {
                if try await entitlements.restore() { unlock() } else { note = String(localized: "No Coach Pro purchase on this Apple Account.") }
            } catch {
                note = String(localized: "Couldn't reach the App Store. Try again in a moment.")
            }
            busy = false
        }
    }
}

/// One plan: its name, the price large, what the price buys ("a month", "once"). Selected:
/// accent outline on a warm tint; the others flat on `surface`, no outline.
private struct PlanTile: View {
    let plan: Entitlements.Plan
    let selected: Bool
    let stacked: Bool
    let action: () -> Void

    private var name: String {
        switch plan.period {
        case .monthly: String(localized: "Monthly", comment: "Paywall plan tile")
        case .yearly: String(localized: "Yearly", comment: "Paywall plan tile")
        case .lifetime: String(localized: "Lifetime", comment: "Paywall plan tile")
        }
    }

    private var unit: String {
        if let days = plan.trialDays, days > 0, plan.freeTrial != nil {
            return String(localized: "\(days) days free", comment: "Paywall plan tile, under the price: the free trial; plural variants by day count")
        }
        return switch plan.period {
        case .monthly: String(localized: "/month", comment: "Paywall plan tile, under the price: per month")
        case .yearly: String(localized: "/year", comment: "Paywall plan tile, under the price: per year")
        case .lifetime: String(localized: "once", comment: "Paywall plan tile, under the price: one payment")
        }
    }

    var body: some View {
        Button(action: action) {
            Group {
                if stacked {
                    HStack(alignment: .firstTextBaseline) {
                        VStack(alignment: .leading, spacing: 0) {
                            Text(name).font(DS.Font.headline)
                            if plan.wasPrice != nil { deadline }
                        }
                        Spacer(minLength: DS.Spacing.s)
                        VStack(alignment: .trailing, spacing: 0) {
                            priceStack
                        }
                    }
                    .padding(.trailing, 64)
                } else {
                    VStack(alignment: .leading, spacing: DS.Spacing.xs) {
                        Text(name)
                            .font(DS.Font.subheadline.weight(.semibold))
                            .foregroundStyle(selected ? DS.Color.text : DS.Color.textSecondary)
                        if plan.wasPrice != nil {
                            deadline
                        }
                        Spacer(minLength: DS.Spacing.s)
                        priceStack
                    }
                    .frame(maxWidth: .infinity, minHeight: plan.wasPrice == nil ? 104 : 124, alignment: .leading)
                }
            }
            .padding(DS.Spacing.sm)
            .background(
                RoundedRectangle(cornerRadius: DS.Radius.large, style: .continuous)
                    .fill(selected ? DS.Color.surface2 : DS.Color.surface)
            )
            .overlay(
                RoundedRectangle(cornerRadius: DS.Radius.large, style: .continuous)
                    .strokeBorder(DS.Color.accent, lineWidth: selected ? 2 : 0)
            )
            .contentShape(RoundedRectangle(cornerRadius: DS.Radius.large, style: .continuous))
        }
        .buttonStyle(.plain)
        .foregroundStyle(DS.Color.text)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: [name, plan.price, unit].joined(separator: ", ")))
        .accessibilityValue(plan.wasPrice.map { String(localized: "Was \($0)", comment: "VoiceOver, paywall tile: the regular price before the launch discount") } ?? "")
        .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
    }

    /// "until 1 Jan": when the launch price ends.
    private var deadline: some View {
        Text(String(localized: "until \(LaunchOffer.endLabel)", comment: "Paywall lifetime tile: the day the launch price ends (\"Jan 1\")"))
            .font(DS.Font.footnote.weight(.semibold))
            .foregroundStyle(DS.Color.accent)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
    }

    @ViewBuilder
    private var priceStack: some View {
        if let was = plan.wasPrice {
            Text(was)
                .font(DS.Font.footnote)
                .strikethrough()
                .foregroundStyle(DS.Color.textSecondary)
        }
        Text(plan.price)
            .font(.system(.title2, weight: .bold))
            .foregroundStyle(selected ? DS.Color.accent : DS.Color.text)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
        Text(unit)
            .font(DS.Font.footnote)
            .foregroundStyle(DS.Color.textSecondary)
            .lineLimit(1)
            .minimumScaleFactor(0.8)
    }
}
