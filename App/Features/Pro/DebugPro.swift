#if DEBUG
import SwiftUI
import ChessCore

/// `-debugPro games | h2h | h2h-custom | event:<tourId>[:<roundId>]` opens that Pro page from Home
/// (screenshots). `-proOffline YES` makes every Pro request fail (kept copies show).
enum DebugPro {
    @MainActor static func path(_ value: String) -> NavigationPath {
        var path = NavigationPath()
        let parts = value.split(separator: ":").map(String.init)
        switch parts.first {
        case "games":
            path.append(ProRoute.games)
        case "h2h":
            path.append(ProRoute.games)
            path.append(ProRoute.headToHead(HeadToHead.gukesh, HeadToHead.sindarov))
        case "h2h-custom":
            path.append(ProRoute.headToHead(H2HPlayer(name: "Abdusattorov, Nodirbek", fideId: 14204118, fed: "UZB"), HeadToHead.sindarov))
        case "event":
            path.append(ProRoute.games)
            path.append(ProRoute.event(tourId: parts[safe: 1] ?? ProGamesView.worldChampionship, roundId: parts[safe: 2]))
        default:
            break
        }
        return path
    }
}
#endif
