# CODEMAP — feature → files

Where things live, so a change starts in the right file. Paths are from the repo root.
`App/` is the iOS app (SwiftUI, generated project via `project.yml` + xcodegen); `Packages/ChessCore`
is the pure-Swift chess brain (no UI, no engine binary); `Packages/StockfishKit` wraps the
vendored Stockfish 18 build. Design rules: `docs/design/decisions.md`; grading numbers:
`docs/reference/web-rules.md`; plans/specs: `docs/superpowers/`.

## App shell

| Feature | Files |
|---|---|
| App entry, engine configure, Entitlements injection | `App/ChessCoachApp.swift` |
| SwiftData container (CloudKit-mirrored `cloud.store` when the build syncs, else `local.store`; legacy `default.store` moved once; `-debugEmptyStore`), the one model list | `App/Services/ModelStore.swift` (`ModelStore.models`; `DataReset.models` = same) |
| Failed saves: `ModelContext.saveReporting`, `SaveIssues`, inline `SaveNotice` (Retry) | `App/Persistence/SaveReporting.swift`, overlay in `RootTabView` |
| Privacy manifest (required-reason APIs, no tracking) | `App/PrivacyInfo.xcprivacy`; TestFlight owner checklist `docs/TESTFLIGHT.md` |
| Onboarding gate (local flag or a synced `UserProfile`, never cutting an onboarding in progress: `showsTabs`, `Step.isEngaged`), tabs (Home, Puzzles, Learn, Profile); player rating sync (`ProfileModel.rating`); auto-sync triggers (launch, foreground); sync-duplicate merge on launch / remote change | `App/AppShell/RootTabView.swift` |
| Shared engine access, sessions, review models, player rating + wording | `App/EngineHub.swift` |
| Design tokens (colours, type, spacing, radii) | `App/DesignSystem/Tokens.swift` |
| Buttons, labels, avatar tiles (bots, user tier piece), move badge, pill | `App/DesignSystem/Components/*` |
| Coach character (poses), speech bubble, chip-aware text (`[e4]`, `**bold**`, `CoachText.marked`) | `App/DesignSystem/Components/CoachBubble.swift`, assets `Coach/*` |
| Streak pill, done ring, mini board, chips, flow layout | `App/DesignSystem/Components/TrainingComponents.swift` |
| Icons (Icons8 iOS Filled, potrace SVG templates; brand logos the only exception) | `App/Resources/Assets.xcassets/Icons/`, lock `icons8.json` |
| Saved game record (SwiftData), in-place update (`revision`), decode cache (`GameCache`: snapshot, `finalFen`, `blunderPuzzles`), sync duplicates (`unique` on read; `mergeDuplicates` / `mergeCopies` keep the smallest immutable `rowID` and move the best content onto it; rules `ChessCore/Persistence/GameDedupe.swift`) | `App/Persistence/GameRecord.swift` |
| Puzzle / lesson progress, streak rows, `TrainingStore` | `App/Persistence/TrainingModels.swift` |
| User profile (platform, rating, goal; `platformRating` = an imported player's shown rating), training plan, imported games | `App/Persistence/ProfileModels.swift` (`ProfileStore`) |
| Sounds, haptics (`.gameFeedback`), voice input | `App/Services/Sound.swift`, `Haptics.swift`, `Voice.swift` |
| Pro status (RevenueCat or StoreKit, `status` for the launch gate, plans yearly / monthly / lifetime (`$rc_lifetime`, non-consumable `uz.xq.chessc.pro.lifetime`) with each product's intro-offer trial, `-forcePro YES|NO`, `-demoPlans YES`, `-storeKitOnly YES`) | `App/Services/Purchases.swift` (`Entitlements`) |
| App icon | `App/Resources/Assets.xcassets/AppIcon.appiconset` |

## Board

| Feature | Files |
|---|---|
| Board drawing, pieces, highlights, tints, badges, arrows | `App/Board/BoardView.swift`, `App/Board/ArrowOverlay.swift` |
| Tap / drag move input, promotion | `App/Board/BoardInteraction.swift`, `App/Board/PromotionPicker.swift` |
| Eval bar | `App/Board/EvalBar.swift`, `Packages/ChessCore/Sources/ChessCore/Display/EvalBarLayout.swift` |
| Square geometry, piece identity across moves | `ChessCore/Display/BoardGeometry.swift`, `ChessCore/Display/PieceTracker.swift` |

## Board screens (Play and Review share these)

| Feature | Files |
|---|---|
| Centred stack: strip, bars, board, status line, flat action bar (`GameActionBar`, `GameAction`), bottom card | `App/Features/Shared/GameBoardScaffold.swift` (`BoardStackGeometry`) |
| Move strip (SAN, class glyphs, branch tiles) | `App/Features/Shared/MoveStrip.swift` |
| Player bars (avatar, Elo, captured, lead, accuracy) | `App/Features/Shared/PlayerBar.swift`, `App/Features/Shared/BoardMaterial.swift` |
| Small static board (filmstrip, weakness card) | `App/Features/Shared/MiniBoardView.swift` |

## Home

| Feature | Files |
|---|---|
| Header (streak, rating → goal), coach line from real data, sparring link, Continue strip (analysis board + recent games → Review; freeplay excluded: `recentGames`) | `App/Features/Home/HomeView.swift` (thumbs: `GameThumb` in `ProfileView.swift`) |
| Today's plan as a 3-token path (practice steps, bot as boss), Start, next week; `PlanPath` / `StepToken` shared with onboarding's week | `App/Features/Home/TodayPlanCard.swift`, `ChessCore/Onboarding/TrainingPlan.swift` |
| Background analysis (quick pass, full upgrades, plan rebuild), engine holds (`.holdsEngine()`) | `App/Services/BackgroundAnalysis.swift`, `ChessCore/Analysis/AnalysisQueue.swift`, `StockfishKit/StockfishEngine.swift` (`analyzeInBackground`) |
| Auto-sync of the linked account (Pro): new games since the newest stored, rating refresh, throttle / backoff, pull to refresh (`.autoSyncRefreshable()`), background app refresh (`ChessCoachApp`, `uz.xq.chessc.sync`), unlink | `App/Services/GameAutoSync.swift`; cursor / stop-at-known / `SyncSchedule`: `ChessCore/Import/GameSync.swift`, clients' `games(_:since:limit:isKnown:)` |
| Platform evals / accuracies (chess.com review, Lichess server analysis) | `ChessCore/Import/PlatformEvals.swift`, `GameSnapshot.platformAccuracy` |
| Pro games link (under the sparring link), Guess the GM's move daily card, Live now streamers (hidden when empty) | `App/Features/Pro/ProHomeCards.swift`; routes: `ProRoute` + `.navigationDestination` in `HomeView.swift` |

## Pro games

Data only from the ChessC worker (`https://chessc.kalandarov.uz/api/pro/*`, never Lichess directly). Pro games never enter SwiftData: they live in a file cache (`Application Support/ProCache`), so stats, plan, rating, streak and sync never see them (`GameSnapshot.Source.pro`, `isProGame`).

| Feature | Files |
|---|---|
| Worker client, disk + memory cache, kept / fresh / stale answers, opened games with their analysis | `ChessCore/Pro/ProAPI.swift`; app side (shared API, DEBUG `-proOffline YES`, free daily guess allowance, `ProLoad`): `App/Features/Pro/ProService.swift` |
| Broadcast JSON (top, search, tour, round, streamers, FIDE search) | `ChessCore/Pro/Broadcast.swift` |
| Broadcast PGN → `ProGame` (snapshot + players), ids, round names | `ChessCore/Pro/ProPGN.swift` |
| Head-to-head (preset Gukesh vs Sindarov, shared events, filter, score) | `ChessCore/Pro/HeadToHead.swift`, `App/Features/Pro/HeadToHeadView.swift` (FIDE picker sheet inside) |
| Uzbekistan's players in current rounds | `ChessCore/Pro/UzbekPlayers.swift` |
| Daily guess pick (one game a day from the WCC / Tata Steel tours), free once a day, Coach Pro unlimited | `ChessCore/Pro/DailyGuess.swift`, `ProService.canGuess`, `ReviewView.requestGuess` |
| Pro games screen (WCC scoreboard, On now, Uzbekistan, Recent, Live now) | `App/Features/Pro/ProGamesView.swift` |
| Event view (round chips, boards, 30 s refresh while live) | `App/Features/Pro/ProEventView.swift` |
| Shared parts (rows, scoreboard, photos, offline notice, opener → Review) | `App/Features/Pro/ProParts.swift` |
| Review / Guess of a pro game (players' names and photos, accuracies, analysis saved to the pro cache) | `ReviewModel.init(pro:)`, `ReviewView.init(pro:guessFirst:)`, `EngineHub.makeReview(pro:)`, `GuessModel.pro` |
| DEBUG launch arguments (`-debugPro games|h2h|h2h-custom|event:<tour>[:<round>]`) | `App/Features/Pro/DebugPro.swift` |

## Analysis board (Freeplay) and position editor

| Feature | Files |
|---|---|
| Board screen: both colours, live grades, eval bar, best arrow, Deep (depth 20), take back, autosave (`source: freeplay`) | `App/Features/Freeplay/FreeplayView.swift`, `App/Features/Freeplay/FreeplayModel.swift` |
| Visual position editor (tray, castling, side to move, inline validation) | `App/Features/Freeplay/PositionEditorView.swift` |
| Editor position + FEN, castling availability; legality rules | `ChessCore/Setup/BoardSetup.swift`, `ChessCore/Setup/PositionValidator.swift` |

## Guess the move

| Feature | Files |
|---|---|
| Flow (pick side, guess, reveal, score screen), entry from Review's action bar | `App/Features/Guess/GuessModel.swift`, `App/Features/Guess/GuessView.swift`, `App/Features/Review/ReviewView.swift` |
| Scoring (best 3 / ≤50 cp 2 / ≤150 cp 1) from the saved analysis, engine search when needed | `ChessCore/Analysis/GuessScoring.swift` |

## Play

| Feature | Files |
|---|---|
| Bot picker = sparring ladder (bot, mode, colour); ladder rules (next skips bots `tooEasy` below the rating) | `App/Features/Play/BotPickerView.swift`, `ChessCore/Play/BotLadder.swift` |
| Game screen, flat action bar (incl. hold-to-talk mic cell), saving | `App/Features/Play/PlayView.swift`, `App/Features/Play/PlayModel.swift`, `App/Features/Voice/VoiceMicButton.swift` |
| Voice move parsing (spoken text → UCI) | `ChessCore/Voice/VoiceMove.swift` |
| Game logic: board, grading queue, bot moves, interrupts, take-back | `ChessCore/Play/GameSession.swift` |
| Bots, bot strength (`botStyle`: below 1500 a shallow search the app picks from, `pickHumanlikeMove`; Stockfish `UCI_Elo` above; `BotTuning`), pacing, Training thresholds | `ChessCore/Play/Bots.swift`, `ChessCore/Play/Levels.swift`, `ChessCore/Play/PlayerProfile.swift`; engine side `StockfishKit/StockfishEngine.swift` (`opponentMove`); measurement `StockfishKitTests/BotCalibration.swift` (`BOT_CALIBRATION=1`), `scripts/bot-calibration.py` (web engine, probes) |
| Remote bot tuning (GitHub Pages `config/bots.json`, daily, clamped) | `App/Services/BotTuningSync.swift` |
| Coach card (Training interrupt; coach figure + chip text; explanation Pro-gated) | `App/Features/Play/CoachCard.swift` |
| Game-over result panel (players, accuracy, class chips, key moment), summary analysis, confetti | `App/Features/Play/GameOverSheet.swift`, `PlayModel.swift` (summary), `ConfettiBurst.swift`, `UserAccuracy.swift`, `ChessCore/Analysis/GameSummary.swift` |
| DEBUG autoplay / launch arguments | `App/Features/Play/DebugAutoplay.swift` |

## Review

| Feature | Files |
|---|---|
| Review screen (scaffold, comment card, action bar; free users: classes/comments/Best/branches → paywall) | `App/Features/Review/ReviewView.swift` |
| Analysis run + store, stepping, branches, comments | `App/Features/Review/ReviewModel.swift` |
| Move list sheet (accuracy, class counts, moves) | `App/Features/Review/ReviewMoveList.swift` |
| DEBUG launch arguments (-debugReview …) | `App/Features/Review/DebugReview.swift` |
| "GMs here played …" line at the first big mistake (first 20 moves), masters' moves sheet, a master game opened as a pro game at the position | `App/Features/Review/MastersCard.swift`, `ReviewModel.firstMistake`; explorer through the worker: `ChessCore/Pro/Masters.swift` (`ProAPI.masters(at:)`, `masterGame`) |
| Share the game's accuracy as a card (toolbar, own games) | `ReviewView.swift` toolbar → `App/Features/Share/ShareCard.swift` |
| Bulk analysis of a finished game | `ChessCore/Analysis/GameAnalyzer.swift`, `ChessCore/Analysis/GameAnalysis.swift` |
| Live grading of a branch (ordered, generation-guarded) | `ChessCore/Analysis/LineGrader.swift` |

## Profile

| Feature | Files |
|---|---|
| Profile tab "You" (piece hero + goal line, last-games filmstrip, ribbon, habits, "Fix it", Settings gear) | `App/Features/Profile/ProfileView.swift` |
| Stats from saved games (bots + imports, never freeplay); `rating` = platform rating for imports, else `estimate` | `App/Features/Profile/ProfileModel.swift` |
| "Fix it" puzzles for a habit (own positions first, then bank) | `ChessCore/Puzzles/BlunderPuzzles.swift` (`fixIt`) |
| Rating chart (1M / 3M / All) from daily snapshots (local JSON, not CloudKit) merged with saved games | `App/Features/Profile/RatingChartView.swift`, `ChessCore/Profile/RatingHistory.swift` (`RatingSnapshotStore`) |
| Your openings: overview on You (free: top line + locked rows), Openings page (White/Black, lines to fix, tree explorer), drills (Coach Pro `repertoire`) | `App/Features/Profile/Openings/OpeningsView.swift`, `OpeningsParts.swift` (`RepertoireData`, `DrillView`); `ChessCore/Repertoire/Repertoire.swift` |

## Puzzles

| Feature | Files |
|---|---|
| Puzzles tab (coach + streak hook, daily, own mistakes, rating ruler, theme rows, free allowance) | `App/Features/Puzzles/PuzzlesView.swift` (`RatingRuler`) |
| Solver screen + model (setup move, replies, verdict band naming the missed step's move `PuzzleSolver.expectedSan`, badges, SRS + streak + puzzle rating); unplayable puzzles dropped in `PuzzleSessionSetup.init` | `App/Features/Puzzles/PuzzleSessionView.swift`, `PuzzleSessionModel.swift` |
| Shared training frame (progress segments, coach narration, chunky buttons, verdict band, "Which move?" pills) | `App/Features/Shared/TrainingFrame.swift` |
| Solution explanation (chips), puzzle rating (Elo, first outcomes) | `ChessCore/Puzzles/PuzzleExplainer.swift`, `ChessCore/Puzzles/PuzzleRating.swift` |
| Puzzle format, playability guard (`Puzzle.isServable`), solver rules, bank (6,000 Lichess CC0), daily, own-mistake puzzles | `ChessCore/Puzzles/*`, `Resources/puzzles.json`, `scripts/gen-puzzles.sh` |
| Spaced repetition, day streak | `ChessCore/Training/SRS.swift`, `Streak.swift` |
| Puzzle Rush (3 min, 3 strikes, rising difficulty; free once a day) with result, Challenge a friend link (chessc.uz) | `App/Features/Puzzles/Rush/RushView.swift`, `RushModel.swift`; queue: `ChessCore/Puzzles/PuzzleRush.swift`; DEBUG `-debugPuzzle rush`, `-debugRush …` |
| Share cards (1080×1350 PNG: review accuracy, rush score, challenge) and share wording / links | `App/Features/Share/ShareCard.swift` (`ShareText`, `ShareCardButton`, DEBUG `-debugShareCard YES`) |

## Learn

| Feature | Files |
|---|---|
| Learn tab (winding path: unit banners, lesson tokens, boss bots, popovers; Pro lock after the first lesson) | `App/Features/Learn/LearnView.swift` |
| Lesson player + model (scripted lines, mate patterns, endgames vs engine) | `App/Features/Learn/LessonView.swift`, `LessonModel.swift`, `ChessCore/Lessons/*`, `Resources/lessons.json` |

## Onboarding and import

| Feature | Files |
|---|---|
| Flow (welcome, chat-style account finder, ~10 s import + background, reveal, goal, week as a token path, new player; the paywall last under `HARD_PAYWALL`) | `App/Features/Onboarding/*` (`OnboardingFlow`, `OnboardingModel`, `FindStep`, `ImportStep`, `QuestionStep`, `PlanStep`) |
| chess.com / Lichess clients, PGN → snapshot (`source: chesscom|lichess`) | `ChessCore/Import/*` |
| Onboarding analysis, coach lines, goal model, 7-day plan | `ChessCore/Onboarding/*` |

## Languages

| What | Where |
|---|---|
| App languages: en (source), uz, ru, es, hi. `CFBundleLocalizations` in `App/Info.plist`; iOS per-app language picker opened from Settings › About › Language | `App/Info.plist`, `App/Features/Settings/SettingsView.swift` |
| String Catalogs: app strings, and ChessCore's own (coach sentences, plan, lessons; `String(localized:bundle: .module)`). Lesson text (lessons.json) is looked up by its English text (`LessonLibrary.localized`), keys listed by `scripts/lesson-strings.py` | `App/Resources/Localizable.xcstrings`, `Packages/ChessCore/Sources/ChessCore/Resources/Localizable.xcstrings` |
| Saved training plans rebuild their text in the current language on load | `TrainingPlan.localized()`, `TrainingPlanRecord.plan` (`App/Persistence/ProfileModels.swift`) |
| Rule: never glue sentence pieces; one whole format string per variant (per piece, per period, per result) so word order can change | everywhere |

## Settings, paywall, licenses

| Feature | Files |
|---|---|
| Settings (pushed from Profile's gear): linked account (change, unlink), auto-sync toggle (Pro), play defaults, feedback, Pro, about, re-import (Pro), reset | `App/Features/Settings/SettingsView.swift`, `SettingsRows.swift`, `Preferences.swift` (`Pref`, `AppInfo`) |
| Paywall screen (owner picks 2026-12-04: three plan tiles side by side, coach standing on the selected tile and hopping when it changes, headline + launch discount line, CTA, Restore · Terms · Privacy; `-debugPlan` picks a tile in DEBUG; `PaywallScreen`, `PlanTile`, in-app sheet `PaywallView`, launch gate `PaywallGate`) | `App/Features/Paywall/PaywallView.swift` |
| Lifetime launch price ($6.79 until 2027-02-01, then $29.99; App Store Connect schedule): launch to regular price per currency, discount %, end date | `App/Features/Paywall/LaunchOffer.swift` |
| Hard paywall: `HARD_PAYWALL` build setting (`HardPaywall.isOn`, env `\.hardPaywall`), launch routing (`LaunchRoute`: onboarding / checking / paywall / tabs), the paywall's words from the store's product and intro offer, 25-word budget (`PaywallCopy`), day-before reminder notification (`TrialReminder`) | `App/Features/Paywall/HardPaywall.swift`, routing in `App/AppShell/RootTabView.swift`, onboarding's `.paywall` step in `OnboardingFlow.swift` |
| Free tier under the hard paywall (on since 1.2): users who first downloaded build ≤ 6 keep it (`AppTransaction.originalAppVersion`, local legacy mark, store failure → free; `FreeTier.State` feeds `LaunchRoute`; DEBUG `-grandfathered YES|NO`) | `App/Features/Paywall/FreeTier.swift` |
| Coach Pro page (Settings → Coach Pro when Pro; owner pick 2026-12-06, Duolingo ref): plan card (plan, price, renews / ends / payment problem), Manage subscription for subscriptions only, coach on the lifetime upgrade card, cancel-the-subscription reminder after buying lifetime, Restore · Terms · Privacy; facts from `Entitlements.membership` (`Membership`, words in `MembershipCopy`); DEBUG `-debugOpen pro -debugMembership yearly|monthly|lifetime|gift|yearly-ending|yearly-billing` | `App/Features/Paywall/ProPage.swift`, `App/Features/Paywall/Membership.swift` |
| `ProFeature`, `ProGate`, `UpgradeButton`, puzzle / lesson / habit allowances (`WeaknessAllowance`), the free tier for `HARD_PAYWALL=0` or grandfathered users | `App/Features/Paywall/ProGate.swift` |
| Licenses (GPLv3, Stockfish, chesskit, RevenueCat, Lichess CC0, Icons8) | `App/Features/Licenses/LicensesView.swift`, `App/Resources/Licenses/*.txt` |
| Build config (RevenueCat key from gitignored `Config/Secrets.xcconfig`, `HARD_PAYWALL`), StoreKit test file (yearly 3-day free trial, monthly none; also a test-bundle resource), entitlements | `Config/App.xcconfig`, `Config/ChessCoach.storekit`, `App/ChessCoach.entitlements`, `App/Info.plist` |
| Rating estimate, `playerRating(platform:games:)`, tiers (pieces), milestones, weaknesses, motif wording; goal picker window / clamp in `ChessCore/Onboarding/GoalModel.swift` | `ChessCore/Profile/ProfileStats.swift` |

## Grading and explanations (ChessCore/Analysis)

| Feature | Files |
|---|---|
| Move classes, glyphs | `MoveClass.swift` |
| Classifying a played move (`Verdict`, `MoveFacts`) | `Classifier.swift` |
| Win %, centipawns, mates | `EvalMath.swift` |
| Game accuracy | `Accuracy.swift` |
| Motifs (why a move was bad), material, en prise | `Motifs.swift`, `Material.swift` |
| Explanation text (words / notation) | `Explainer.swift` |
| Opening names (lichess chess-openings, CC0) | `OpeningBook.swift`, `Resources/openings.json`, `Sources/GenOpenings/main.swift`, `scripts/gen-openings.sh` |

## Rules, persistence, engine

| Feature | Files |
|---|---|
| Legal moves, SAN, FEN, game state (via ChessKit) | `ChessCore/Rules/Rules.swift` |
| Saved game format (lenient decoding; `source` freeplay / chesscom / lichess, `isFreeplay`, `isImported`, opponent name / rating) | `ChessCore/Persistence/GameSnapshot.swift` |
| Engine protocol, requests, results | `ChessCore/Engine/EngineTypes.swift` |
| Stockfish process bridge, UCI, cache | `Packages/StockfishKit/Sources/StockfishKit/*`, `Sources/StockfishCore/bridge.cpp` |
| Engine benchmark (DEBUG, Profile tab) | `App/Debug/EngineBenchmarkView.swift` |
| Vendoring / nets | `scripts/vendor-stockfish.sh`, `scripts/fetch-nnue.sh` |

## Tests

| Area | Files |
|---|---|
| ChessCore (Swift Testing, `swift test`) | `Packages/ChessCore/Tests/ChessCoreTests/*` (fake engine: `Support/FakeEngine.swift`; pro games parsing / cache / head-to-head with web fixtures: `ProTests.swift`, `Fixtures/Pro/`) |
| StockfishKit | `Packages/StockfishKit/Tests/StockfishKitTests/*` |
| App (simulator) | `AppTests/*`: Play flow, Review, Profile, Freeplay + Guess (`FreeplayTests.swift`: saving, freeplay exclusion), settings / paywall, hard paywall gate matrix + free tier + paywall words + StoreKitTest plans (`HardPaywallTests.swift`), Coach Pro page facts (`MembershipTests.swift`), training store, onboarding, launch, merge invariants (`MergeIntegrationTests.swift`), decode cache / sync duplicates / store files / privacy manifest (`SyncAndStoreTests.swift`), scaffold geometry, persistence (fake engine: `AppTests/Support/FakeEngine.swift`) |
