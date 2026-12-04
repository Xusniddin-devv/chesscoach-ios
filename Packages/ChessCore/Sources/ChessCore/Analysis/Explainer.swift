import Foundation

public enum MoveWording: Sendable { case words, notation }

/// "the knight on e5" as the object of a verb ("takes …", "hits …"). `square` is a square name
/// ("e5") or a coach chip ("[e5]"). One string per piece so translations can inflect the noun.
func objectPhrase(_ kind: Piece.Kind, on square: String) -> String {
    switch kind {
    case .pawn: String(localized: "the pawn on \(square)", bundle: .module,
                       comment: "Object of 'takes'/'hits' (accusative). Argument: a square like e5 or [e5].")
    case .knight: String(localized: "the knight on \(square)", bundle: .module,
                         comment: "Object of 'takes'/'hits' (accusative). Argument: a square like e5 or [e5].")
    case .bishop: String(localized: "the bishop on \(square)", bundle: .module,
                         comment: "Object of 'takes'/'hits' (accusative). Argument: a square like e5 or [e5].")
    case .rook: String(localized: "the rook on \(square)", bundle: .module,
                       comment: "Object of 'takes'/'hits' (accusative). Argument: a square like e5 or [e5].")
    case .queen: String(localized: "the queen on \(square)", bundle: .module,
                        comment: "Object of 'takes'/'hits' (accusative). Argument: a square like e5 or [e5].")
    case .king: String(localized: "the king on \(square)", bundle: .module,
                       comment: "Object of 'takes'/'hits' (accusative). Argument: a square like e5 or [e5].")
    }
}

private func motifText(_ m: Motif) -> String {
    switch m {
    case .hangingPiece: String(localized: "your piece can simply be captured there", bundle: .module,
                               comment: "Reason clause after 'Ng5 is a blunder: '.")
    case .missedMate: String(localized: "you had a forced checkmate available", bundle: .module,
                             comment: "Reason clause after 'Ng5 is a blunder: '.")
    case .allowedMate: String(localized: "this allows a forced checkmate against you", bundle: .module,
                              comment: "Reason clause after 'Ng5 is a blunder: '.")
    case .allowedFork: String(localized: "this lets the opponent fork two of your pieces", bundle: .module,
                              comment: "Reason clause after 'Ng5 is a blunder: '.")
    case .missedCapture: String(localized: "you missed a capture that wins material", bundle: .module,
                                comment: "Reason clause after 'Ng5 is a blunder: '.")
    case .openingPrinciple: String(localized: "this breaks an opening principle (develop minor pieces before the queen)",
                                   bundle: .module, comment: "Reason clause after 'Ng5 is a blunder: '.")
    }
}

/// The better move in words: "your knight moves from g1 to f3", "your pawn on e4 takes the pawn on d5".
private func describe(uci: String, fen: String) -> String {
    guard let (from, to) = uciSquares(uci), let mover = Rules.piece(at: from, fen: fen) else { return uci }
    let f = from.notation, t = to.notation
    if let target = Rules.piece(at: to, fen: fen) {
        let victim = objectPhrase(target.kind, on: t)
        switch mover.kind {
        case .pawn: return String(localized: "your pawn on \(f) takes \(victim)", bundle: .module,
                                  comment: "Describes a capture. Args: from-square, then 'the knight on d5'.")
        case .knight: return String(localized: "your knight on \(f) takes \(victim)", bundle: .module,
                                    comment: "Describes a capture. Args: from-square, then 'the knight on d5'.")
        case .bishop: return String(localized: "your bishop on \(f) takes \(victim)", bundle: .module,
                                    comment: "Describes a capture. Args: from-square, then 'the knight on d5'.")
        case .rook: return String(localized: "your rook on \(f) takes \(victim)", bundle: .module,
                                  comment: "Describes a capture. Args: from-square, then 'the knight on d5'.")
        case .queen: return String(localized: "your queen on \(f) takes \(victim)", bundle: .module,
                                   comment: "Describes a capture. Args: from-square, then 'the knight on d5'.")
        case .king: return String(localized: "your king on \(f) takes \(victim)", bundle: .module,
                                  comment: "Describes a capture. Args: from-square, then 'the knight on d5'.")
        }
    }
    switch mover.kind {
    case .pawn: return String(localized: "your pawn moves from \(f) to \(t)", bundle: .module)
    case .knight: return String(localized: "your knight moves from \(f) to \(t)", bundle: .module)
    case .bishop: return String(localized: "your bishop moves from \(f) to \(t)", bundle: .module)
    case .rook: return String(localized: "your rook moves from \(f) to \(t)", bundle: .module)
    case .queen: return String(localized: "your queen moves from \(f) to \(t)", bundle: .module)
    case .king: return String(localized: "your king moves from \(f) to \(t)", bundle: .module)
    }
}

/// One-decimal, "." separated, locale independent (JS `toFixed(1)` for typical values).
private func pawns(_ cpLoss: Int) -> String {
    let tenths = Int((Double(cpLoss) / 10).rounded(.toNearestOrAwayFromZero))
    return "\(tenths / 10).\(abs(tenths % 10))"
}

/// "Ng5 is a blunder: <why>. Better was <better>." One sentence per class so translations can
/// inflect the class name.
private func verdictSentence(_ cls: MoveClass, san: String, why: String, better: String) -> String {
    switch cls {
    case .book: String(localized: "\(san) is a book: \(why). Better was \(better).", bundle: .module,
                       comment: "Args: the move (SAN), a reason clause, the better move.")
    case .brilliant: String(localized: "\(san) is a brilliant: \(why). Better was \(better).", bundle: .module,
                            comment: "Args: the move (SAN), a reason clause, the better move.")
    case .great: String(localized: "\(san) is a great: \(why). Better was \(better).", bundle: .module,
                        comment: "Args: the move (SAN), a reason clause, the better move.")
    case .best: String(localized: "\(san) is a best: \(why). Better was \(better).", bundle: .module,
                       comment: "Args: the move (SAN), a reason clause, the better move.")
    case .excellent: String(localized: "\(san) is a excellent: \(why). Better was \(better).", bundle: .module,
                            comment: "Args: the move (SAN), a reason clause, the better move.")
    case .good: String(localized: "\(san) is a good: \(why). Better was \(better).", bundle: .module,
                       comment: "Args: the move (SAN), a reason clause, the better move.")
    case .forced: String(localized: "\(san) is a forced: \(why). Better was \(better).", bundle: .module,
                         comment: "Args: the move (SAN), a reason clause, the better move.")
    case .inaccuracy: String(localized: "\(san) is a inaccuracy: \(why). Better was \(better).", bundle: .module,
                             comment: "Args: the move (SAN), a reason clause, the better move.")
    case .mistake: String(localized: "\(san) is a mistake: \(why). Better was \(better).", bundle: .module,
                          comment: "Args: the move (SAN), a reason clause, the better move.")
    case .miss: String(localized: "\(san) is a miss: \(why). Better was \(better).", bundle: .module,
                       comment: "Args: the move (SAN), a reason clause, the better move.")
    case .blunder: String(localized: "\(san) is a blunder: \(why). Better was \(better).", bundle: .module,
                          comment: "Args: the move (SAN), a reason clause, the better move.")
    }
}

public func explain(_ v: Verdict, wording: MoveWording) -> String {
    let words = wording == .words
    let bestUci = v.facts.bestUci
    let bestSan = Rules.apply(uci: bestUci, to: v.facts.fenBefore)?.san ?? bestUci
    let p = pawns(v.cpLoss)
    let why = v.motifs.first.map(motifText)
        ?? (words
            ? String(localized: "it gives up about \(p) pawns of advantage (chess engines measure positions in pawn-units: +1.0 means being one pawn ahead)",
                     bundle: .module, comment: "Reason clause; the argument is a decimal number of pawns, e.g. 1.3.")
            : String(localized: "it gives up about \(p) pawns of advantage", bundle: .module,
                     comment: "Reason clause; the argument is a decimal number of pawns, e.g. 1.3."))
    let better = words
        ? String(localized: "\(bestSan) - \(describe(uci: bestUci, fen: v.facts.fenBefore))", bundle: .module,
                 comment: "The better move in SAN, then that move described in words.")
        : bestSan
    return verdictSentence(v.classification, san: v.san, why: why, better: better)
}
