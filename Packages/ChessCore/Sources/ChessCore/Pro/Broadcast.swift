import Foundation

// Lichess broadcast, streamer and FIDE answers (through the ChessC worker's cached proxy,
// https://chessc.kalandarov.uz/api/pro/*) → the few fields Pro games shows. Lenient like the
// platform importers: an entry missing what it needs is dropped, never the whole list.

/// One player of a pro game.
public struct ProSide: Codable, Sendable, Hashable {
    public var name: String
    public var title: String?
    public var rating: Int?
    public var fideId: Int?
    /// FIDE federation, e.g. "UZB".
    public var fed: String?
    /// Photo URL (Lichess broadcast photos).
    public var photo: String?

    public init(name: String, title: String? = nil, rating: Int? = nil, fideId: Int? = nil,
                fed: String? = nil, photo: String? = nil) {
        self.name = name
        self.title = title
        self.rating = rating
        self.fideId = fideId
        self.fed = fed
        self.photo = photo
    }

    /// "Sindarov, Javokhir" → "Sindarov"; "Gukesh D" → "Gukesh".
    public var shortName: String { ProNames.short(name) }
    /// "Sindarov, Javokhir" → "Javokhir Sindarov".
    public var displayName: String { ProNames.display(name) }
}

public enum ProNames {
    /// "Sindarov, Javokhir" → "Sindarov"; "Gukesh D" → "Gukesh".
    public static func short(_ name: String) -> String {
        let trimmed = name.trimmingCharacters(in: .whitespaces)
        if trimmed.contains(",") {
            return String(trimmed.split(separator: ",", omittingEmptySubsequences: false)[0]).trimmingCharacters(in: .whitespaces)
        }
        return trimmed.split(whereSeparator: \.isWhitespace).first.map(String.init) ?? trimmed
    }

    /// "Sindarov, Javokhir" → "Javokhir Sindarov"; names without a comma stay.
    public static func display(_ name: String) -> String {
        let parts = name.split(separator: ",", omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespaces) }
        if parts.count == 2, !parts[0].isEmpty, !parts[1].isEmpty { return "\(parts[1]) \(parts[0])" }
        return name.trimmingCharacters(in: .whitespaces)
    }
}

public struct ProTour: Codable, Sendable, Hashable {
    public var id: String
    public var name: String
    /// 5 = elite, 4 = high, 3 = normal.
    public var tier: Int
    /// Start (and end).
    public var dates: [Date]
    public var image: String?
    public var location: String?
    /// Free text, e.g. "Gukesh Dommaraju vs Javokhir Sindarov".
    public var players: String?
    public var timeControl: String?
    public var url: String?

    public init(id: String, name: String, tier: Int = 3, dates: [Date] = [], image: String? = nil,
                location: String? = nil, players: String? = nil, timeControl: String? = nil, url: String? = nil) {
        self.id = id
        self.name = name
        self.tier = tier
        self.dates = dates
        self.image = image
        self.location = location
        self.players = players
        self.timeControl = timeControl
        self.url = url
    }
}

public struct ProRound: Codable, Sendable, Hashable {
    public var id: String
    public var name: String
    public var ongoing: Bool
    public var finished: Bool
    public var startsAt: Date?
    public var finishedAt: Date?

    public init(id: String, name: String, ongoing: Bool = false, finished: Bool = false,
                startsAt: Date? = nil, finishedAt: Date? = nil) {
        self.id = id
        self.name = name
        self.ongoing = ongoing
        self.finished = finished
        self.startsAt = startsAt
        self.finishedAt = finishedAt
    }
}

/// A broadcast with one of its rounds (the current one in lists).
public struct BroadcastEntry: Codable, Sendable, Hashable, Identifiable {
    public var id: String { round.id }
    public var tour: ProTour
    public var round: ProRound
    public var group: String?
}

/// One board of a round.
public struct ProGameRow: Codable, Sendable, Hashable, Identifiable {
    /// Lichess's game id inside the round.
    public var id: String
    public var roundId: String
    public var white: ProSide
    public var black: ProSide
    public var result: GameResult
    public var fen: String?
    public var lastMove: String?

    public init(id: String, roundId: String, white: ProSide, black: ProSide, result: GameResult,
                fen: String? = nil, lastMove: String? = nil) {
        self.id = id
        self.roundId = roundId
        self.white = white
        self.black = black
        self.result = result
        self.fen = fen
        self.lastMove = lastMove
    }
}

public struct ProRoundView: Codable, Sendable, Hashable {
    public var tour: ProTour
    public var round: ProRound
    public var games: [ProGameRow]
}

public struct ProTourView: Codable, Sendable, Hashable {
    public var tour: ProTour
    public var rounds: [ProRound]
    public var defaultRoundId: String?
    /// Player photos by FIDE id.
    public var photos: [String: String]
}

public struct ProTopLists: Codable, Sendable, Hashable {
    public var active: [BroadcastEntry]
    public var upcoming: [BroadcastEntry]
    public var past: [BroadcastEntry]

    public static let empty = ProTopLists(active: [], upcoming: [], past: [])
}

public struct LiveStreamer: Codable, Sendable, Hashable, Identifiable {
    public enum Service: String, Codable, Sendable {
        case twitch, youtube

        public var name: String { self == .twitch ? "Twitch" : "YouTube" }
    }

    public var id: String
    public var name: String
    public var title: String?
    /// What the stream is called right now.
    public var status: String
    public var service: Service
    public var url: URL
    public var image: String?
    public var lang: String?
}

public struct FidePlayer: Codable, Sendable, Hashable, Identifiable {
    public var id: Int
    public var name: String
    public var fed: String?
    public var title: String?
    public var standard: Int?
    public var rapid: Int?
    public var blitz: Int?
    public var year: Int?
    public var photo: String?

    public init(id: Int, name: String, fed: String? = nil, title: String? = nil, standard: Int? = nil,
                rapid: Int? = nil, blitz: Int? = nil, year: Int? = nil, photo: String? = nil) {
        self.id = id
        self.name = name
        self.fed = fed
        self.title = title
        self.standard = standard
        self.rapid = rapid
        self.blitz = blitz
        self.year = year
        self.photo = photo
    }
}

// MARK: Parsing

private typealias Obj = [String: Any]

private func str(_ x: Any?) -> String? {
    guard let s = x as? String, !s.isEmpty else { return nil }
    return s
}

private func int(_ x: Any?) -> Int? {
    guard let n = x as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }
    let d = n.doubleValue
    guard d.isFinite, d == d.rounded() else { return nil }
    return Int(d)
}

private func ms(_ x: Any?) -> Date? {
    guard let n = x as? NSNumber, CFGetTypeID(n) != CFBooleanGetTypeID() else { return nil }
    return Date(timeIntervalSince1970: n.doubleValue / 1000)
}

private func flag(_ x: Any?) -> Bool {
    guard let n = x as? NSNumber, CFGetTypeID(n) == CFBooleanGetTypeID() else { return false }
    return n.boolValue
}

public enum BroadcastParser {
    static func json(_ data: Data) -> Any? {
        try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
    }

    private static func tour(_ x: Any?) -> ProTour? {
        guard let x = x as? Obj, let id = str(x["id"]), let name = str(x["name"]) else { return nil }
        let info = x["info"] as? Obj ?? [:]
        let dates = (x["dates"] as? [Any] ?? []).compactMap(ms)
        return ProTour(id: id, name: name, tier: int(x["tier"]) ?? 3, dates: dates, image: str(x["image"]),
                       location: str(info["location"]), players: str(info["players"]),
                       timeControl: str(info["tc"]), url: str(x["url"]))
    }

    private static func round(_ x: Any?) -> ProRound? {
        guard let x = x as? Obj, let id = str(x["id"]), let name = str(x["name"]) else { return nil }
        return ProRound(id: id, name: name, ongoing: flag(x["ongoing"]), finished: flag(x["finished"]),
                        startsAt: ms(x["startsAt"]), finishedAt: ms(x["finishedAt"]))
    }

    private static func entry(_ x: Any?) -> BroadcastEntry? {
        guard let x = x as? Obj, let t = tour(x["tour"]), let r = round(x["round"]) else { return nil }
        return BroadcastEntry(tour: t, round: r, group: str(x["group"]))
    }

    private static func entries(_ list: Any?) -> [BroadcastEntry] {
        (list as? [Any] ?? []).compactMap(entry)
    }

    private static func pageResults(_ x: Any?) -> Any? {
        (x as? Obj).map { $0["currentPageResults"] } ?? x
    }

    /// /api/pro/top: what's on now, soon, and lately.
    public static func top(_ data: Data) -> ProTopLists? {
        guard let o = json(data) as? Obj else { return nil }
        return ProTopLists(active: entries(o["active"]), upcoming: entries(o["upcoming"]),
                           past: entries(pageResults(o["past"])))
    }

    /// /api/pro/search: newest first.
    public static func search(_ data: Data) -> [BroadcastEntry]? {
        guard let value = json(data) else { return nil }
        return entries(pageResults(value))
    }

    /// /api/pro/tour/{id}.
    public static func tour(_ data: Data) -> ProTourView? {
        guard let o = json(data) as? Obj, let t = tour(o["tour"]) else { return nil }
        let rounds = (o["rounds"] as? [Any] ?? []).compactMap(round)
        return ProTourView(tour: t, rounds: rounds, defaultRoundId: str(o["defaultRoundId"]), photos: photos(o))
    }

    /// A broadcast status ("1-0", "½-½", "*") as a PGN result.
    public static func result(_ status: String?) -> GameResult {
        switch status {
        case "1-0": .whiteWins
        case "0-1": .blackWins
        case "½-½", "1/2-1/2": .draw
        default: .ongoing
        }
    }

    private static func photos(_ o: Obj) -> [String: String] {
        var out: [String: String] = [:]
        for (id, p) in o["photos"] as? Obj ?? [:] {
            if let url = str((p as? Obj)?["small"]) { out[id] = url }
        }
        return out
    }

    private static func side(_ x: Any?, photos: [String: String]) -> ProSide? {
        guard let x = x as? Obj, let name = str(x["name"]) else { return nil }
        let fideId = int(x["fideId"])
        return ProSide(name: name, title: str(x["title"]), rating: int(x["rating"]), fideId: fideId,
                       fed: str(x["fed"]), photo: fideId.flatMap { photos[String($0)] })
    }

    /// /api/pro/round/{id}: the round's boards with players and results.
    public static func round(_ data: Data) -> ProRoundView? {
        guard let o = json(data) as? Obj, let t = tour(o["tour"]), let r = round(o["round"]) else { return nil }
        let pics = photos(o)
        var games: [ProGameRow] = []
        for g in o["games"] as? [Any] ?? [] {
            guard let g = g as? Obj, let id = str(g["id"]) else { continue }
            let players = g["players"] as? [Any] ?? []
            guard players.count >= 2, let white = side(players[0], photos: pics),
                  let black = side(players[1], photos: pics) else { continue }
            games.append(ProGameRow(id: id, roundId: r.id, white: white, black: black, result: result(str(g["status"])),
                                    fen: str(g["fen"]), lastMove: str(g["lastMove"])))
        }
        return ProRoundView(tour: t, round: r, games: games)
    }

    /// /api/pro/streamers: Lichess streamers live on Twitch or YouTube, with a link.
    public static func streamers(_ data: Data) -> [LiveStreamer]? {
        guard let list = json(data) as? [Any] else { return nil }
        return list.compactMap { x -> LiveStreamer? in
            guard let x = x as? Obj, let stream = x["stream"] as? Obj, let id = str(x["id"]),
                  let service = str(stream["service"]).flatMap(LiveStreamer.Service.init(rawValue:)) else { return nil }
            let streamer = x["streamer"] as? Obj ?? [:]
            guard let link = str(streamer[service.rawValue]), link.hasPrefix("https://"), let url = URL(string: link) else { return nil }
            let status = (str(stream["status"]) ?? "").split(whereSeparator: \.isWhitespace).joined(separator: " ")
            return LiveStreamer(id: id, name: str(streamer["name"]) ?? str(x["name"]) ?? id, title: str(x["title"]),
                                status: status, service: service, url: url, image: str(streamer["image"]),
                                lang: str(stream["lang"]))
        }
    }

    /// /api/pro/fide?q=.
    public static func fide(_ data: Data) -> [FidePlayer]? {
        guard let list = json(data) as? [Any] else { return nil }
        return list.compactMap { x -> FidePlayer? in
            guard let x = x as? Obj, let id = int(x["id"]), let name = str(x["name"]) else { return nil }
            return FidePlayer(id: id, name: name, fed: str(x["federation"]), title: str(x["title"]),
                              standard: int(x["standard"]), rapid: int(x["rapid"]), blitz: int(x["blitz"]),
                              year: int(x["year"]), photo: str((x["photo"] as? Obj)?["small"]))
        }
    }

    /// Live first, then the elite tiers, then the newest.
    public static func sorted(_ list: [BroadcastEntry]) -> [BroadcastEntry] {
        list.enumerated().sorted { a, b in
            let (x, y) = (a.element, b.element)
            if x.round.ongoing != y.round.ongoing { return x.round.ongoing }
            if x.tour.tier != y.tour.tier { return x.tour.tier > y.tour.tier }
            let (sx, sy) = (x.round.startsAt ?? .distantPast, y.round.startsAt ?? .distantPast)
            if sx != sy { return sx > sy }
            return a.offset < b.offset
        }.map(\.element)
    }
}
