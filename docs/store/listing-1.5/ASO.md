# ASO for 1.5 (researched 2026-12-28)

Paste-ready fields are in `store-<locale>.json`, next to this file. Every field is inside Apple's limits (name 30, subtitle 30, keywords 100, promotional text 170).

## Where ChessC stands (US store, 2026-12-28)

- Live: 1.4, released 2026-12-03. **0 ratings** in the US.
- The app never asks for a rating: there is no `requestReview` anywhere in the code.
- Rank in the iTunes search API, which is close to App Store search but not identical:

| Search | ChessC | Who's on top |
|---|---|---|
| chess coach | #111 | Mangus: Chess Coach (0 ratings), Dr. Wolf, Chessable, Magnus Trainer |
| chessc (its own name) | #10 | Lichess, Chess Online +, Chess Universe |
| chess analysis / analyzer | not in top 180 | Chess Analysis + Roq (129), Stockfish Chess Analysis (90), Chesslume (9) |
| chess game review / review | not in top 170 | Chessigma (209), Gambit - Chess Analysis (6), Chess It Up (3) |
| chess ai, chess bot, stockfish, chess trainer, learn chess | not in top 170 | — |

The long-tail terms are weak: the leaders for "chess coach", "chess game review" and "chess analysis" have 0 to 210 ratings. They can be won with the right words and a few dozen ratings.

## What people type (App Store autocomplete, US)

- "chess co" suggests **chess coach** first, ahead of chess.com.
- Strong generic suggestions: chess offline, chess puzzles, chess analyzer, chess analysis, chess ai, chess bot, chess engine, chess game review, chess review, chess trainer, chess training, chess tactics, chess openings, chess lessons, learn chess, chess for beginners, chess elo, stockfish chess analysis, ai chess coach.
- Ad-free demand: "chess without ads", "chess ad free", "chess free no ads". The "Chess without ads" app has 39k ratings. ChessC has no ads, so the promotional text leads with that.
- Russia: шахматы с тренером, шахматы обучение, шахматы для начинающих, шахматы с компьютером, шахматы с ботом, шахматы с ии, шахматы с нуля, шахматы без интернета, шахматные задачи.
- Mexico: aprender ajedrez, ajedrez sin internet, ajedrez para principiantes, problemas de ajedrez, ajedrez sin publicidad, "ajedrez: análisis stockfish".

## The new fields, and why

**en-US**
- Name: `ChessC: Chess Coach & Analysis`. "Chess coach" and "chess analysis" are top searches with weak leaders. The name is the field Apple weighs most, and the old name left 10 characters unused.
- Subtitle: `AI Game Review, Puzzles & Bots`. The old subtitle ("Learn from your own games") had no searchable words. The new one adds game review, puzzles, AI and bots, and Apple combines words across fields, so it also matches "ai chess coach", "chess ai", "chess game review", "chess puzzles" and "chess bots".
- Keywords: `stockfish,offline,trainer,tactics,openings,analyzer,lessons,learn,beginner,elo,engine,tutor,blunder`. None repeats a word from the name or subtitle.
- Promotional text leads with "No ads" and the lifetime launch price. **Change it after Feb 1**, when the launch price ends.

**About "AI".** The engine is Stockfish 18, which evaluates positions with a neural network (NNUE), so "AI game review" and "AI bots" are accurate. The coach's explanations are rules, not a language model (`CoachCommentary.swift`), so the metadata never claims an AI that writes explanations.

**"free" is left out on purpose.** New installs end onboarding on a hard paywall (`FreeTier.swift`). People searching "free chess" would hit it, uninstall and rate low. The free trial is real, but say "free trial", never "free".

**Competitor names stay out of keywords.** The description and promotional text name chess.com and Lichess as import sources, which is a factual integration and passed review. Putting them in the keyword field breaks guideline 2.3.7.

## Languages the US store also reads

According to ASO vendors' tests (AppTweak, AppFollow), the US store indexes English (US) plus Spanish (Mexico), Russian, Chinese (Simplified and Traditional), Arabic, French, Portuguese (Brazil), Vietnamese and Korean. Keywords are not combined across languages.

- **Russian** is already live, so its keywords also count in the US.
- **Spanish:** check in App Store Connect which Spanish the listing is. If it is Spain, add **Spanish (Mexico)** (`store-es-MX.json`). That covers Mexico and Latin America, and the US store reads it too. Its keyword field carries a few leftover English words for the US.
- **Optional:** `store-fr-FR-optional.json` and `store-pt-BR-optional.json` are **English** text for French and Portuguese (Brazil) listings. They add about 320 characters of new US keywords. French and Brazilian users already see the English listing today, so nothing changes for them. Skip this if you would rather translate those listings properly later.

## Ranking and download levers beyond the text

1. **Ask for ratings (biggest lever).** Call `requestReview` after a good moment: a win against a bot, a finished daily plan or a puzzle streak. Only ask Coach Pro and grandfathered users, never right after the paywall. Apple caps the prompt at 3 times a year per user. Ship it in 1.5 with the new metadata.
2. **Screenshots:** the first three show in search results. Put the search words in the headlines and move them forward:
   1. "Your own chess coach": reviews the games you play
   2. "Game review: every move graded"
   3. "Your blunders become puzzles"
   4. "A coach that explains every mistake"
   5. "AI bots rated 600 to 2300"
   6. "A plan for each day"
   7. "See what costs you points"
   8. "Pay once, keep it forever"

   Apple is reported to read screenshot captions for search since 2025. Don't write chess.com or Lichess on screenshots; say "your online games".
3. **In-app events** show in search and on the product page. One needs a real time-limited thing in the app, for example a New Year puzzle challenge.
4. **Apple Search Ads** on "chess coach", "chess game review" and "chess analysis" would speed up the first downloads and ratings. It is paid: owner's call.

## Steps in App Store Connect

- **Today, no review needed:** paste the promotional text for en-US, Russian, Spanish and Hindi.
- **With the 1.5 version:**
  1. Paste the name, subtitle and keywords for each language.
  2. Add Spanish (Mexico) if it is missing.
  3. Add the optional French and Portuguese (Brazil) listings if you want them.
  4. Upload new screenshots.
  5. Submit.
- **About two weeks after release:** run the rank checks again, and swap out keywords that still don't rank.
