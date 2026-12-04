import SwiftUI
import SwiftData
import OSLog

/// A save of the user's progress that failed: logged, then shown once as a quiet inline
/// notice with Retry (`SaveNotice`). The unsaved changes stay in the context, so Retry
/// saves them again. Never a silent `try?` on progress.
@MainActor
@Observable
final class SaveIssues {
    static let shared = SaveIssues()

    /// What could not be saved ("your puzzle progress"); nil when all is saved.
    private(set) var failed: String?
    @ObservationIgnored private weak var context: ModelContext?

    fileprivate static let log = Logger(subsystem: "uz.xq.chessc", category: "persistence")

    func report(_ what: String, error: any Error, context: ModelContext) {
        Self.log.error("Save failed (\(what, privacy: .public)): \(String(describing: error), privacy: .public)")
        failed = what
        self.context = context
    }

    /// Saves the pending changes again; the notice goes away when that works.
    func retry() {
        guard let context, let what = failed else { failed = nil; return }
        failed = nil
        context.saveReporting(what)
    }

    func dismiss() { failed = nil }

    /// The notice's sentence. `what` is the English label callers pass (also logged), so each
    /// known one gets a whole localizable sentence; add a case here for a new label.
    static func message(for what: String) -> String {
        switch what {
        case "your puzzle progress": String(localized: "Couldn't save your puzzle progress.")
        case "your lesson progress": String(localized: "Couldn't save your lesson progress.")
        case "your streak": String(localized: "Couldn't save your streak.")
        case "your profile": String(localized: "Couldn't save your profile.")
        case "your goal": String(localized: "Couldn't save your goal.")
        case "your plan": String(localized: "Couldn't save your plan.")
        case "your rating": String(localized: "Couldn't save your rating.")
        case "your imported games": String(localized: "Couldn't save your imported games.")
        case "a game's analysis": String(localized: "Couldn't save a game's analysis.")
        case "this game's review": String(localized: "Couldn't save this game's review.")
        case "the analysis board": String(localized: "Couldn't save the analysis board.")
        case "merging synced games": String(localized: "Couldn't save merging synced games.")
        default: String(localized: "Couldn't save your changes.")
        }
    }
}

extension ModelContext {
    /// Saves; a failure is logged and surfaced through `SaveIssues` instead of vanishing.
    @MainActor @discardableResult
    func saveReporting(_ what: String) -> Bool {
        do {
            try save()
            return true
        } catch {
            SaveIssues.shared.report(what, error: error, context: self)
            return false
        }
    }
}

/// The inline notice for a failed save: one line and Retry, over the top of the screen.
struct SaveNotice: View {
    let issues: SaveIssues

    var body: some View {
        if let what = issues.failed {
            HStack(spacing: DS.Spacing.sm) {
                Circle().fill(DS.Color.danger).frame(width: 8, height: 8)
                Text(SaveIssues.message(for: what))
                    .font(DS.Font.subheadline)
                    .foregroundStyle(DS.Color.text)
                    .lineLimit(2)
                Spacer(minLength: DS.Spacing.s)
                Button("Retry") { issues.retry() }
                    .font(DS.Font.subheadline.weight(.semibold))
                    .foregroundStyle(DS.Color.accent)
                Button { issues.dismiss() } label: {
                    Image("Icons/close").renderingMode(.template).resizable().frame(width: 14, height: 14)
                        .frame(width: 30, height: 30).contentShape(Rectangle())
                }
                .foregroundStyle(DS.Color.textSecondary)
                .accessibilityLabel("Dismiss")
            }
            .padding(.horizontal, DS.Spacing.m)
            .padding(.vertical, DS.Spacing.sm)
            .background(DS.Color.surface2, in: RoundedRectangle(cornerRadius: DS.Radius.medium))
            .padding(.horizontal, DS.Spacing.m)
            .transition(.move(edge: .top).combined(with: .opacity))
        }
    }
}
