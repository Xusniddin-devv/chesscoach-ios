import Foundation

// Puzzle Rush: as many puzzles as you can in three minutes, each a little harder than the last;
// a wrong move is a strike and three strikes end the run. The queue comes from a seed over the
// bundled bank, so a friend's challenge link replays exactly the same puzzles, on this app and on
// the web (web/src/core/puzzles/PuzzleRush.ts on feat/web: the same generator, bank and order).

public enum PuzzleRush {
    public static let seconds = 180
    public static let strikes = 3
    /// More puzzles than anyone solves in three minutes.
    public static let length = 80
    /// Rush puzzles are short: the setup move and at most two moves to find.
    public static let maxMoves = 4

    /// The rating the `index`-th puzzle (0-based) is drawn around: 500, then 40 points a puzzle, up to 2300.
    public static func target(_ index: Int) -> Int { min(500 + 40 * max(0, index), 2300) }

    /// A fresh seed (1 … 2³² − 1).
    public static func newSeed() -> UInt32 { UInt32.random(in: 1...UInt32.max) }

    /// The run's puzzles for `seed`: puzzle i is drawn near `target(i)` (±60, widening when the
    /// bank has nothing left there), short and playable, never twice. `bank` sorted by rating, then id.
    public static func queue(seed: UInt32, bank: [Puzzle] = PuzzleBank.all, length: Int = length) -> [Puzzle] {
        var random = SeededRandom(seed: seed)
        let pool = bank.filter { $0.moves.count <= maxMoves && $0.hasSetupMove }
        var used = Set<String>()
        var out: [Puzzle] = []
        var i = 0
        while i < length && used.count < pool.count {
            let target = target(i)
            var picked: Puzzle?
            var spread = 60
            while picked == nil && spread <= 2400 {
                var band = pool.filter { !used.contains($0.id) && abs($0.rating - target) <= spread }
                while !band.isEmpty && picked == nil {
                    let at = Int((random.next() * Double(band.count)).rounded(.down))
                    let candidate = band.remove(at: at)
                    used.insert(candidate.id)
                    if candidate.isServable { picked = candidate }
                }
                spread *= 2
            }
            guard let picked else { break }
            out.append(picked)
            i += 1
        }
        return out
    }

    /// One puzzle's outcome in a run.
    public struct Result: Equatable, Sendable, Hashable {
        public var id: String
        public var rating: Int
        public var solved: Bool

        public init(id: String, rating: Int, solved: Bool) {
            self.id = id
            self.rating = rating
            self.solved = solved
        }
    }

    public static func score(_ results: [Result]) -> Int { results.filter(\.solved).count }
    public static func strikes(_ results: [Result]) -> Int { results.filter { !$0.solved }.count }

    /// The run ends on the clock, on the last strike, or when the queue runs out.
    public static func isOver(results: [Result], queueLength: Int, remaining: TimeInterval? = nil, maxStrikes: Int? = nil) -> Bool {
        if let remaining, remaining <= 0 { return true }
        if let maxStrikes, strikes(results) >= maxStrikes { return true }
        return results.count >= queueLength
    }

    /// "2:41" (rounds up, so the clock shows 0:00 only at the end).
    public static func clockText(_ seconds: TimeInterval) -> String {
        let total = max(0, Int(seconds.rounded(.up)))
        return "\(total / 60):\(String(format: "%02d", total % 60))"
    }

    /// Free players get one run a day; Coach Pro any number.
    public static func canStart(isPro: Bool, lastFreeDay: String?, today: String) -> Bool {
        isPro || lastFreeDay != today
    }

    /// The best score after `score`; `isNew` when it beat the old one.
    public static func bestAfter(_ best: Int?, score: Int) -> (best: Int, isNew: Bool) {
        guard let best, score <= best else { return (max(score, best ?? 0), score > 0) }
        return (best, false)
    }

    /// The hardest puzzle solved in a run (0: none).
    public static func hardestSolved(_ results: [Result]) -> Int {
        results.filter(\.solved).map(\.rating).max() ?? 0
    }
}

/// mulberry32, as the web's `seededRandom`: the same seed gives the same numbers everywhere.
public struct SeededRandom: Sendable {
    private var a: UInt32

    public init(seed: UInt32) { a = seed }

    /// The next number in 0 ..< 1.
    public mutating func next() -> Double {
        a = a &+ 0x6D2B_79F5
        var t = a
        t = (t ^ (t >> 15)) &* (t | 1)
        t ^= t &+ ((t ^ (t >> 7)) &* (t | 61))
        return Double(t ^ (t >> 14)) / 4_294_967_296
    }
}

// MARK: - Challenge a friend

/// "Challenge a friend" without a server: the challenge travels in the link's hash as base64url
/// JSON (`/challenge#…`, the web's `Challenge.ts`): the mode, the Rush seed or the set's puzzle
/// ids, the challenger's score and an optional name. Nothing is signed, so a link is untrusted
/// input: size-capped, every field checked, the name cleaned and short, anything off is no challenge.
public struct Challenge: Equatable, Sendable, Hashable {
    public enum Mode: String, Sendable { case rush, set }

    public var mode: Mode
    /// Rush: the seed of the run's queue.
    public var seed: UInt32?
    /// Set: the bundled puzzles, in order.
    public var ids: [String]?
    /// The challenger's display name (cleaned).
    public var name: String?
    public var score: Int

    public static func rush(seed: UInt32, score: Int, name: String? = nil) -> Challenge {
        Challenge(mode: .rush, seed: seed, ids: nil, name: name, score: score)
    }

    public static func set(ids: [String], score: Int, name: String? = nil) -> Challenge {
        Challenge(mode: .set, seed: nil, ids: ids, name: name, score: score)
    }

    public static let maxHash = 1200
    public static let maxName = 20
    public static let maxIds = 20
    public static let maxRushScore = 300

    /// The share host: the web serves `/challenge` there.
    public static let origin = "https://chessc.uz"

    /// The link to send: `/challenge#<payload>` on `origin`.
    public func url(origin: String = Challenge.origin) -> URL? {
        var base = origin
        while base.hasSuffix("/") { base.removeLast() }
        return URL(string: "\(base)/challenge#\(encoded)")
    }

    /// The payload, key for key as the web writes it (`{"v":1,"m":…,"sc":…,"s"|"ids":…,"n":…}`).
    public var encoded: String {
        var json = "{\"v\":1,\"m\":\"\(mode.rawValue)\",\"sc\":\(score)"
        switch mode {
        case .rush: json += ",\"s\":\(seed ?? 0)"
        case .set: json += ",\"ids\":[" + (ids ?? []).map { "\"\(Self.jsonEscape($0))\"" }.joined(separator: ",") + "]"
        }
        if let name = Self.cleanName(name) { json += ",\"n\":\"\(Self.jsonEscape(name))\"" }
        json += "}"
        return Data(json.utf8).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    /// The challenge in a link (or its hash, with or without `#`); nil when it isn't one.
    public init?(link: String) {
        let hash = link.firstIndex(of: "#").map { String(link[link.index(after: $0)...]) } ?? link
        guard let decoded = Self.decode(hash) else { return nil }
        self = decoded
    }

    init(mode: Mode, seed: UInt32?, ids: [String]?, name: String?, score: Int) {
        self.mode = mode
        self.seed = seed
        self.ids = ids
        self.name = name
        self.score = score
    }

    static func decode(_ raw: String) -> Challenge? {
        guard !raw.isEmpty, raw.utf16.count <= maxHash,
              raw.unicodeScalars.allSatisfy({ ("A"..."Z").contains($0) || ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "-" || $0 == "_" })
        else { return nil }
        var b64 = raw.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        b64 += String(repeating: "=", count: (4 - b64.count % 4) % 4)
        guard let data = Data(base64Encoded: b64), let text = String(data: data, encoding: .utf8),
              let object = try? JSONSerialization.jsonObject(with: Data(text.utf8), options: [.fragmentsAllowed]),
              let r = object as? [String: Any], int(r["v"], 1...1) != nil
        else { return nil }
        let name = (r["n"] as? String).flatMap(cleanName)
        switch r["m"] as? String {
        case "rush":
            guard let seed = int(r["s"], 1...4_294_967_295), let score = int(r["sc"], 0...maxRushScore) else { return nil }
            return .rush(seed: UInt32(seed), score: score, name: name)
        case "set":
            guard let raw = r["ids"] as? [Any], (1...maxIds).contains(raw.count) else { return nil }
            let ids = raw.compactMap { $0 as? String }
            guard ids.count == raw.count, ids.allSatisfy(isPuzzleId), Set(ids).count == ids.count,
                  let score = int(r["sc"], 0...ids.count) else { return nil }
            return .set(ids: ids, score: score, name: name)
        default:
            return nil
        }
    }

    /// A JSON number that is a whole number in `range` (never a bool or a string).
    private static func int(_ value: Any?, _ range: ClosedRange<Int>) -> Int? {
        guard let n = value as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }
        let d = n.doubleValue
        guard d.isFinite, d == d.rounded(), d >= Double(range.lowerBound), d <= Double(range.upperBound) else { return nil }
        return Int(d)
    }

    private static func isPuzzleId(_ id: String) -> Bool {
        id.unicodeScalars.count == 5 && id.unicodeScalars.allSatisfy { $0.isASCII && CharacterSet.alphanumerics.contains($0) }
    }

    /// The name a challenger typed, safe to show: no control or markup characters, spaces
    /// collapsed, 20 characters (code points) at most.
    public static func cleanName(_ raw: String?) -> String? {
        guard let raw else { return nil }
        let removed: (Unicode.Scalar) -> Bool = { s in
            let v = s.value
            return v <= 0x1F || (0x7F...0x9F).contains(v) || (0x200B...0x200F).contains(v) || (0x2028...0x202E).contains(v)
                || (0x2066...0x2069).contains(v) || v == 0xFEFF || "<>*[]\\`{}".unicodeScalars.contains(s)
        }
        var scalars = collapse(Array(raw.precomposedStringWithCanonicalMapping.unicodeScalars)).filter { !removed($0) }
        scalars = trim(collapse(scalars))
        scalars = trim(Array(scalars.prefix(maxName)))
        guard !scalars.isEmpty else { return nil }
        var out = ""
        out.unicodeScalars.append(contentsOf: scalars)
        return out
    }

    /// JavaScript's `\s`.
    private static func isSpace(_ s: Unicode.Scalar) -> Bool {
        switch s.value {
        case 0x09...0x0D, 0x20, 0xA0, 0x1680, 0x2000...0x200A, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF: true
        default: false
        }
    }

    private static func collapse(_ scalars: [Unicode.Scalar]) -> [Unicode.Scalar] {
        var out: [Unicode.Scalar] = []
        for s in scalars {
            if isSpace(s) {
                if out.last != " " || out.isEmpty { out.append(" ") }
            } else {
                out.append(s)
            }
        }
        return out
    }

    private static func trim(_ scalars: [Unicode.Scalar]) -> [Unicode.Scalar] {
        var slice = scalars[...]
        while let f = slice.first, isSpace(f) { slice.removeFirst() }
        while let l = slice.last, isSpace(l) { slice.removeLast() }
        return Array(slice)
    }

    /// `JSON.stringify`'s escaping for a string's contents.
    private static func jsonEscape(_ s: String) -> String {
        var out = ""
        for scalar in s.unicodeScalars {
            switch scalar {
            case "\"": out += "\\\""
            case "\\": out += "\\\\"
            case "\u{08}": out += "\\b"
            case "\u{0C}": out += "\\f"
            case "\n": out += "\\n"
            case "\r": out += "\\r"
            case "\t": out += "\\t"
            default:
                if scalar.value < 0x20 { out += String(format: "\\u%04x", scalar.value) } else { out.unicodeScalars.append(scalar) }
            }
        }
        return out
    }

    public enum Outcome: Sendable { case won, lost, tied }

    /// Who won, from the player's side.
    public static func outcome(mine: Int, theirs: Int) -> Outcome {
        mine > theirs ? .won : mine < theirs ? .lost : .tied
    }

    /// The challenge's puzzles; nil when an id isn't in this build's bank or a puzzle can't be played.
    public func queue(bank: [Puzzle] = PuzzleBank.all, lookup: (String) -> Puzzle? = PuzzleBank.puzzle(id:)) -> [Puzzle]? {
        switch mode {
        case .rush:
            return seed.map { PuzzleRush.queue(seed: $0, bank: bank) }
        case .set:
            let puzzles = (ids ?? []).compactMap(lookup)
            guard puzzles.count == ids?.count, puzzles.allSatisfy(\.isServable) else { return nil }
            return puzzles
        }
    }
}
