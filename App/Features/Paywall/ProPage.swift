import SwiftUI
import StoreKit

/// Settings → Coach Pro, for a user who has it: the plan, when it renews or ends, Apple's
/// subscription sheet (subscriptions only), the lifetime offer and Restore.
///
/// Owner's pick 2026-12-06 (direction B of three): Duolingo's subscription page (Mobbin ref
/// "Duolingo Manage Subscription"), a plan card, then the coach on an upgrade card.
struct ProPage: View {

    @Environment(Entitlements.self) private var entitlements
    @State private var showingManage = false
    @State private var busy = false
    @State private var note: String?
    /// After buying lifetime over a subscription: remind them to cancel it.
    @State private var boughtLifetimeOverSubscription = false

    private var membership: Membership? { entitlements.membership }

    private func price(_ period: Entitlements.Plan.Period?) -> Entitlements.Plan? {
        guard let period else { return nil }
        return entitlements.plans.first { $0.period == period }
    }

    private var copy: MembershipCopy? {
        membership.map { MembershipCopy($0, price: price($0.kind.period)?.price) }
    }

    private var lifetime: Entitlements.Plan? {
        guard copy?.offersLifetime == true else { return nil }
        return price(.lifetime)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: DS.Spacing.l) {
                if let copy {
                    content(copy)
                } else {
                    // Pro from an older purchase whose details haven't loaded yet.
                    SettingsGroup { SettingsRow(String(localized: "Coach Pro"), detail: String(localized: "Active", comment: "Subscription status")) { EmptyView() } }
                }
                if boughtLifetimeOverSubscription { cancelReminder }
                footer
            }
            .padding(.horizontal, DS.Spacing.m)
            .padding(.top, DS.Spacing.s)
            .padding(.bottom, DS.Spacing.xl)
        }
        .background(DS.Color.background)
        .navigationTitle("Coach Pro")
        .navigationBarTitleDisplayMode(.inline)
        .manageSubscriptionsSheet(isPresented: $showingManage)
    }

    // MARK: Plan and offer

    private func content(_ c: MembershipCopy) -> some View {
        VStack(alignment: .leading, spacing: DS.Spacing.l) {
            SettingsGroup(String(localized: "Your plan")) {
                HStack(alignment: .top) {
                    facts(c, titleFont: DS.Font.title)
                    Spacer(minLength: 0)
                    // Without the upgrade card the coach stands here (lifetime, gift).
                    if lifetime == nil {
                        CoachAvatar(pose: .pleased, size: 88, grounded: true).accessibilityHidden(true)
                    }
                }
                .padding(DS.Spacing.m)
                if c.showsManage { manageRow }
            }
            if let lifetime {
                VStack(alignment: .leading, spacing: DS.Spacing.s) {
                    SectionLabel(String(localized: "Upgrade")).padding(.leading, DS.Spacing.m)
                    VStack(alignment: .leading, spacing: DS.Spacing.sm) {
                        HStack(alignment: .top) {
                            VStack(alignment: .leading, spacing: DS.Spacing.xs) {
                                Text("Pay once.\nKeep me for good.")
                                    .font(DS.Font.title)
                                    .foregroundStyle(DS.Color.text)
                                    .fixedSize(horizontal: false, vertical: true)
                                launchPrice(lifetime)
                            }
                            Spacer(minLength: 0)
                            CoachAvatar(pose: .pleased, size: 104, grounded: true)
                                .padding(.top, -DS.Spacing.l)
                                .accessibilityHidden(true)
                        }
                        PrimaryButton(title: busy ? String(localized: "One moment…") : String(localized: "Get Lifetime")) { buy(lifetime) }
                            .disabled(busy)
                        Text(lifetimeFooter)
                            .font(DS.Font.caption)
                            .foregroundStyle(DS.Color.textSecondary)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(DS.Spacing.m)
                    .background(DS.Color.surface, in: RoundedRectangle(cornerRadius: DS.Radius.large))
                }
            }
        }
    }

    // MARK: Shared pieces

    private func facts(_ c: MembershipCopy, titleFont: Font) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(c.title).font(titleFont).foregroundStyle(DS.Color.text)
            if let price = c.price {
                Text(price).font(DS.Font.subheadline).foregroundStyle(DS.Color.textSecondary)
            }
            Text(c.status)
                .font(DS.Font.subheadline.weight(c.statusIsWarning ? .semibold : .regular))
                .foregroundStyle(c.statusIsWarning ? DS.Color.danger : DS.Color.textSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var manageRow: some View {
        Button { showingManage = true } label: {
            SettingsLinkLabel(title: String(localized: "Manage subscription"), kind: .external)
        }
        .buttonStyle(.plain)
    }

    private func launchPrice(_ plan: Entitlements.Plan) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: DS.Spacing.s) {
            Text(plan.price).font(.system(.largeTitle, weight: .bold)).foregroundStyle(DS.Color.accent)
            if let was = plan.wasPrice {
                Text(was).strikethrough().font(DS.Font.body).foregroundStyle(DS.Color.textSecondary)
            }
        }
    }

    /// Lifetime doesn't end the subscription by itself: say so before they buy.
    private var lifetimeFooter: String {
        var parts: [String] = []
        if LaunchOffer.isRunning(), lifetime?.wasPrice != nil {
            var launch = String(localized: "Launch price until \(LaunchOffer.endLabel).")
            // Abbreviated months already end in a period in some languages ("1 февр.").
            if launch.hasSuffix("..") { launch.removeLast() }
            parts.append(launch)
        }
        if membership?.isSubscription == true {
            parts.append(String(localized: "Your subscription keeps renewing until you cancel it in Manage subscription."))
        }
        return parts.joined(separator: " ")
    }

    private var cancelReminder: some View {
        VStack(alignment: .leading, spacing: DS.Spacing.sm) {
            HStack(alignment: .top, spacing: DS.Spacing.sm) {
                CoachAvatar(pose: .pleased, size: 56).accessibilityHidden(true)
                Text("Lifetime is yours. Cancel your subscription now so you aren't charged again.")
                    .font(DS.Font.body)
                    .foregroundStyle(DS.Color.text)
                    .fixedSize(horizontal: false, vertical: true)
            }
            PrimaryButton(title: String(localized: "Cancel subscription")) { showingManage = true }
        }
        .padding(DS.Spacing.m)
        .background(DS.Color.surface, in: RoundedRectangle(cornerRadius: DS.Radius.large))
    }

    private var footer: some View {
        VStack(alignment: .leading, spacing: DS.Spacing.s) {
            // One line when it fits; longer languages put Restore on its own line.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: DS.Spacing.l) { restoreButton; legalLinks }
                VStack(alignment: .leading, spacing: 0) {
                    restoreButton.frame(minHeight: 44)
                    HStack(spacing: DS.Spacing.l) { legalLinks }
                }
            }
            .font(DS.Font.footnote.weight(.semibold))
            .foregroundStyle(DS.Color.textSecondary)
            .lineLimit(1)
            .frame(minHeight: 44)
            if let note {
                Text(note).font(DS.Font.footnote).foregroundStyle(DS.Color.textSecondary)
            }
        }
        .padding(.horizontal, DS.Spacing.m)
    }

    private var restoreButton: some View {
        Button(busy ? String(localized: "Restoring…") : String(localized: "Restore purchases")) { restore() }
            .disabled(busy)
    }

    @ViewBuilder private var legalLinks: some View {
        Link("Terms", destination: AppInfo.termsURL)
        Link("Privacy", destination: AppInfo.privacyURL)
    }

    // MARK: Actions

    private func buy(_ plan: Entitlements.Plan) {
        guard !busy else { return }
        let wasSubscribed = membership?.isSubscription == true
        busy = true
        note = nil
        Task {
            let result = await entitlements.purchase(plan)
            busy = false
            switch result {
            case .purchased:
                if plan.period == .lifetime, wasSubscribed { boughtLifetimeOverSubscription = true }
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
                note = MembershipCopy.restoreNote(proAfterRestore: try await entitlements.restore())
            } catch {
                note = String(localized: "Couldn't reach the App Store. Try again in a moment.")
            }
            busy = false
        }
    }
}
