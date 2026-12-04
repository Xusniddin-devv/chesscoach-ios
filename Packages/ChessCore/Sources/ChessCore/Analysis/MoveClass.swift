import Foundation

public enum MoveClass: String, Codable, CaseIterable, Sendable {
    case book, brilliant, great, best, excellent, good, forced, inaccuracy, mistake, miss, blunder

    public var label: String {
        switch self {
        case .book: String(localized: "Book", bundle: .module, comment: "Move classification label")
        case .brilliant: String(localized: "Brilliant", bundle: .module, comment: "Move classification label")
        case .great: String(localized: "Great", bundle: .module, comment: "Move classification label")
        case .best: String(localized: "Best", bundle: .module, comment: "Move classification label")
        case .excellent: String(localized: "Excellent", bundle: .module, comment: "Move classification label")
        case .good: String(localized: "Good", bundle: .module, comment: "Move classification label")
        case .forced: String(localized: "Forced", bundle: .module, comment: "Move classification label")
        case .inaccuracy: String(localized: "Inaccuracy", bundle: .module, comment: "Move classification label")
        case .mistake: String(localized: "Mistake", bundle: .module, comment: "Move classification label")
        case .miss: String(localized: "Miss", bundle: .module, comment: "Move classification label")
        case .blunder: String(localized: "Blunder", bundle: .module, comment: "Move classification label")
        }
    }

    public var glyph: String {
        switch self {
        case .book: "B"
        case .brilliant: "!!"
        case .great: "!"
        case .best: "★"
        case .excellent, .good: "✓"
        case .forced: "→"
        case .inaccuracy: "?!"
        case .mistake: "?"
        case .miss: "✗"
        case .blunder: "??"
        }
    }

    public var isNegative: Bool {
        switch self {
        case .inaccuracy, .mistake, .miss, .blunder: true
        default: false
        }
    }
}
