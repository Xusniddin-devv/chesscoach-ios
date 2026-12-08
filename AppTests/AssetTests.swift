import Testing
import UIKit
import ChessCore
@testable import ChessCoach

/// Piece and bot art must resolve under the namespaced names the app uses.
struct AssetTests {
    static let pieceCodes = ["wk", "wq", "wr", "wb", "wn", "wp", "bk", "bq", "br", "bb", "bn", "bp"]

    @Test(arguments: pieceCodes)
    func pieceImageLoads(code: String) {
        #expect(UIImage(named: "Pieces/\(code)") != nil)
    }

    /// Every set and character style has all twelve pieces, and every textured board its image.
    @Test(arguments: PieceSet.allCases)
    func pieceSetLoads(set: PieceSet) {
        for code in Self.pieceCodes { #expect(UIImage(named: "\(set.folder)/\(code)") != nil, "\(set.folder)/\(code)") }
    }

    @Test(arguments: PieceCharacters.allCases)
    func characterSetLoads(style: PieceCharacters) {
        for code in Self.pieceCodes { #expect(UIImage(named: "\(style.folder)/\(code)") != nil, "\(style.folder)/\(code)") }
    }

    @Test(arguments: BoardTheme.allCases)
    func boardTextureLoads(theme: BoardTheme) {
        if let texture = theme.texture { #expect(UIImage(named: texture) != nil) }
    }

    @Test(arguments: CoachPose.allCases)
    func holidayCoachLoads(pose: CoachPose) {
        #expect(UIImage(named: pose.holidayAsset) != nil)
    }

    @Test func holidaySeason() {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        func date(_ m: Int, _ d: Int) -> Date { calendar.date(from: DateComponents(year: 2026, month: m, day: d, hour: 12))! }
        #expect(Holiday.isSeason(date(12, 1), calendar: calendar))
        #expect(Holiday.isSeason(date(1, 14), calendar: calendar))
        #expect(!Holiday.isSeason(date(1, 15), calendar: calendar))
        #expect(!Holiday.isSeason(date(11, 30), calendar: calendar))
    }

    @Test(arguments: Bot.all)
    func botAvatarLoads(bot: Bot) {
        #expect(UIImage(named: bot.avatarAsset) != nil)
    }
}
