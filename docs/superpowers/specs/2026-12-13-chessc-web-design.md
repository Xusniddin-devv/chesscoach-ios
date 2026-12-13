# ChessC for web and Android (PWA) — design

2026-12-13. Owner request: "people around me are asking for ChessC on web or Android, so it would sell more". Owner picked **A: an installable web app (PWA), no Play Store listing**, theme from the current iOS app, "dive in, finish with the final product".

## Intent

Same product as the iPhone app (`App/`, `Packages/ChessCore`), in a browser: phone browsers (Android first — "Add to Home screen" installs it like an app) and desktop. Sells ChessC Pro through Paddle via RevenueCat (already set up for web, see memory / `docs/`).

## Goals

- Same look as iOS: "Charcoal & Signal Orange" (`App/DesignSystem/Tokens.swift`, `docs/design/decisions.md`), same art (pieces, boards, coach, bots, characters, Icons8 iOS Filled icons) exported from `App/Resources/Assets.xcassets`.
- Same chess brain: port `Packages/ChessCore` to TypeScript with the same numbers (`docs/reference/web-rules.md` is the source of truth for grading thresholds). Port the ChessCore unit tests that matter (classifier, accuracy, puzzles, SRS, streak, bots ladder, PGN import).
- Stockfish 18 in the browser (WASM, lite NNUE, single-threaded: measured in July as the best trade-off for a browser; avoids COOP/COEP headers which would break the Paddle checkout iframe). Runs in a Web Worker.
- Features (iOS parity minus the items in Non-goals): onboarding (account finder for chess.com / Lichess, import, reveal, goal, week plan, paywall last), Home (today's plan path, streak, continue strip), Play vs the bot ladder (Training mode with coach interrupts, take-back, hint; Silent mode), Game over sheet, Review (classes, badges, accuracy, comments, best arrow, branches, move list), Guess the move, Freeplay analysis board + position editor, Puzzles (daily, own mistakes, themes, SRS, puzzle rating, streak), Learn (lessons.json path + lesson player), Profile (stats, habits, "Fix it"), Settings (linked account, re-import, play defaults, board look, piece set, sound, reset, about, licenses, language), Paywall + Coach Pro page.
- Installable PWA: manifest, icons from the iOS app icon, offline app shell (engine + data cached), works at 360 px wide phones up to desktop.
- Languages: en, uz, ru, es, hi — strings looked up by their English text in the iOS String Catalogs (`App/Resources/Localizable.xcstrings`, ChessCore's catalog), converted to JSON at build time. Use the exact iOS English source strings where the UI is the same so translations carry over.

## Non-goals (v1)

- Play Store listing / Google Play Billing (owner chose A).
- Sync with the iPhone app or between browsers (no accounts). Data lives in IndexedDB on the device.
- Voice moves, background auto-sync of the linked account, remote bot tuning, holiday decorations, multiplayer, LLM coach.

## Anti-goals

- Anything that looks like generic AI web UI: gradients, glassmorphism cards, emoji, purple, icon-per-row lists, all-caps tracked labels, "hero" marketing sections inside the app. Copy the iOS screens (`docs/design/screens/*.png`, `docs/store/screenshots`) instead of inventing.
- CSS-drawn pieces or boards. Use the exported art.
- Green boards (chess.com look).

## Layout

- Phone (< 900 px): the iOS layout — bottom tab bar (Home, Puzzles, Learn, You), board screens full width.
- Desktop (≥ 900 px): left rail with the same four tabs; board screens two columns (board left, sized to the viewport height; panel right with strip, coach card, action bar). Content columns max ~720 px for list screens.
- Fonts: system stack (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`), numbers in `ui-monospace, "SF Mono", "Roboto Mono", monospace`.

## Payments

- `@revenuecat/purchases-js`, Paddle billing app `appac54c07f96` "ChessCoach (Paddle)" in RC project projf2e82603; entitlement `pro`; offering `web_lifetime` (`$rc_lifetime`, $6.79 launch price until 2027-02-01, then $29.99). Public key from env `VITE_RC_WEB_KEY`.
- Anonymous user: `Purchases.generateRevenueCatAnonymousAppUserId()` stored in localStorage. Settings › About shows the Support ID (copy). After purchase, `redemptionInfo` → "Also unlock on iPhone" button (the iOS app handles the `rc-ac54c07f96` redemption scheme).
- Paywall mirrors iOS (`App/Features/Paywall/PaywallView.swift`) but with the one web plan (Lifetime). Hard paywall at the end of onboarding like iOS when `VITE_RC_WEB_KEY` is set; without a key the app runs the iOS free tier (`ProGate.swift` allowances).
- Paddle must approve the web app's domain before checkout works (owner action).

## Stack (builder's calls, recorded)

`web/` folder in this repo (GPLv3 like the rest — Stockfish is GPL, so the source must stay public). Vite + React + TypeScript (strict), react-router, Dexie (IndexedDB), chess.js for rules/SAN/FEN/PGN, `stockfish` npm package (Stockfish 18 lite single-threaded WASM), vite-plugin-pwa, vitest. CSS modules + CSS variables from the tokens; no CSS framework. Deploy: Cloudflare Pages project `chessc` (`wrangler pages deploy web/dist`).

## Structure

```
web/
  src/core/        ChessCore port (pure TS, no DOM) + tests
  src/engine/      Stockfish worker + Engine interface (mirrors ChessCore/Engine/EngineTypes.swift)
  src/data/        Dexie DB, stores (games, puzzle progress, streak, profile, plan, prefs)
  src/ui/          design system: tokens.css, Button, Card, CoachBubble, Board, MoveBadge, PlayerBar, MoveStrip, TabBar/Rail...
  src/features/    home, play, review, guess, freeplay, puzzles, learn, profile, onboarding, settings, paywall
  src/i18n/        t() + generated string tables
  public/assets/   exported art (pieces/<set>/, boards/, coach/, bots/, characters/, icons/*.svg)
  scripts/         export-assets, gen-strings
```
