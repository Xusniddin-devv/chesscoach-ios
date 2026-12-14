import Testing
import Foundation
import ChessCore
@testable import ChessCoach

/// A line lesson holds the scripted reply after a correct move until Continue (the web's
/// LessonModel.test.ts): the move's note stays readable on the "Correct" band.
@MainActor
struct LessonHoldTests {
    private var lesson: Lesson? {
        // A line whose first user move is answered by a scripted reply.
        LessonLibrary.all.first { lesson in
            guard lesson.goal == .line, let i = lesson.steps.firstIndex(where: { $0.side == .user }) else { return false }
            return i + 1 < lesson.steps.count && lesson.steps[i + 1].side == .auto
        }
    }

    @Test func replyWaitsForResumeThenPlays() async throws {
        let lesson = try #require(lesson)
        let model = LessonModel(lesson: lesson)
        model.start()
        try await waitFor { model.player.status == .userTurn }
        let question = try #require(LessonQuestion.next(for: model.player))
        let done = model.player.played.count
        #expect(model.move(question.correct.uci, hold: true))
        #expect(model.held)
        try await Task.sleep(for: .seconds(1.5))
        #expect(model.player.played.count == done + 1)
        model.resume()
        #expect(!model.held)
        try await waitFor { model.player.played.count > done + 1 }
    }

    @Test func restartClearsTheHold() async throws {
        let lesson = try #require(lesson)
        let model = LessonModel(lesson: lesson)
        model.start()
        try await waitFor { model.player.status == .userTurn }
        let question = try #require(LessonQuestion.next(for: model.player))
        #expect(model.move(question.correct.uci, hold: true))
        #expect(model.held)
        model.restart()
        #expect(!model.held)
    }

    private func waitFor(_ condition: () -> Bool, timeout: Duration = .seconds(5)) async throws {
        let clock = ContinuousClock()
        let end = clock.now + timeout
        while !condition() {
            guard clock.now < end else { Issue.record("timed out"); return }
            try await Task.sleep(for: .milliseconds(50))
        }
    }
}
