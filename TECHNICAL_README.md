# How it works

```text
npm run daily                 src/daily.js
  1. gather                   src/sync_all.js
       podcasts               src/sync_podcasts.js -> tools/sync_podcasts.py
       each YouTube channel   src/sync_channel.js
       Reddit (if enabled)    src/sync_reddit.js
  2. read and write           src/analyze.js
       notes per item         src/analyze_videos.js
       the brief and the PDF  src/analyze_daily.js
```

Every step can also be run on its own, and each one picks up where the last run
stopped.

## Where to change what

| To change | Look in |
| --- | --- |
| The tone and the words | `src/lib/plain_language.js` |
| What the AI notes about each item | the task in `src/analyze_videos.js`, the format in `schemas/video-analysis.schema.json` |
| What the brief contains | the task in `src/analyze_daily.js`, the format in `schemas/daily-brief.schema.json` |
| The order and headings of the page | `src/lib/daily_page.js` |
| How the PDF looks | `src/lib/pdf.js` |
| The markets in the price table | the list at the top of `src/lib/markets.js` |
| The sources | `sources.json` |
| Which model is used | `CLAUDE_MODEL` in `.env`, or `src/lib/claude.js` |
| How old news may be | `MAX_NEWS_AGE` in `src/lib/project.js` |

Broad channels can have `skipTitleKeywords` in `sources.json`, to skip titles that
are clearly not about markets before anything is downloaded.

## Folders

```text
01 raw gathered text/       Transcripts, one file per video or episode
02 daily source bundles/    Only used for Reddit now; older files are kept
03 analysis and evidence/   Notes per item, daily briefs, weekly reviews
04 pdf raports/             The PDFs
05 learning tracker/        Predictions and company notes
.finance-video/state.json   What was downloaded, and what was missed
```

## Rules that keep it reliable

These come from things that really went wrong. Please keep them.

- **What goes into a brief is worked out from `state.json`,** not from what the
  last run did (`itemsForBrief` in `src/lib/project.js`). It is everything from
  that day, plus anything from the three days before that never reached a brief.
- **Save after every item, and swap files in whole** (`writeJson`), so a closed
  lid cannot lose or damage anything.
- **A brief is written again only when it has not seen a useful item.** If the AI
  fails, a good brief stays, and a backup version is replaced by the next run.
- **Use the captions of what was really said.** YouTube also offers machine
  translations under the same language code; their address contains `tlang=`. They
  are often wrong, and downloading them is what caused the "HTTP 429" blocks.
- **Saved paths are relative,** and older full paths are repaired by `localPath`.
- **The AI that reads the news gets no tools.** Transcripts are written by
  strangers, so it can only answer with text (`src/lib/claude.js`).
- **Name the exact model.** A short name such as `opus` means whatever the
  installed Claude program knows, which can be an old one.
- **An expired login looks fine until the first question.** Then Claude answers
  "not logged in". That is not the same as reaching the limit, so say which it is.
- **The daily price list for oil can be empty.** The bot then uses the hourly
  prices and the official last close (`src/lib/markets.js`).
- **Prices come from a program, not from the AI.** The AI may explain the table,
  but numbers for those markets are only taken from it.

## Tests

```bash
npm test
```

This takes a few seconds, needs no internet and uses no AI. `test/pipeline.test.js`
runs the real scripts in a temporary folder with a stand-in for Claude, and
replays the ways the bot lost news in the past.
