# Finance Video

A private news reader for people who do not work in finance. One command gathers
the day's market news from YouTube and podcasts, lets an AI read all of it, and
writes a short brief in plain English, with real prices, as a page and a PDF.

- **Page one takes about a minute:** the bottom line, a price table that says
  whether a move is a lot, and what happened, why it matters and what it means for you.
- **The next pages are for when you want more:** why prices moved, companies,
  what may still matter in a year, robotics and cyber, who wants what, and how
  sure all of this is.

It is for learning only. It never tells you to buy or sell anything. Sample
output is in [`examples/`](examples/).

## Setup

You need [Node.js](https://nodejs.org/) 20.12 or newer and Python 3.12.

macOS or Linux:

```bash
npm install
python3.12 -m venv .venv-transcribe
./.venv-transcribe/bin/python -m pip install faster-whisper defusedxml
```

Windows (PowerShell):

```powershell
npm install
py -3.12 -m venv .venv-transcribe
.\.venv-transcribe\Scripts\python.exe -m pip install faster-whisper defusedxml
```

If `npm install` complains about your Python version, set
`YOUTUBE_DL_SKIP_PYTHON_CHECK=1` first and try again.

Then sign in to the AI once: run `claude` and finish the login (it uses your
Claude subscription, no API key). If you prefer ChatGPT, run `npx codex login`
and choose Codex when the bot asks.

## Every day

```bash
npm run daily
```

This gathers what is new, reads it, and writes the brief. The PDF lands in
`04 pdf raports/daily raports/DATE/`. You can run it as often as you like: it
only downloads and reads what is new, and rewrites the brief when there is
something to add. If a run is cut off, just run it again.

| Command | What it does |
| --- | --- |
| `npm run daily` | Everything: gather, read, write the brief and the PDF |
| `npm run markets` | Only the price table, in a few seconds, without AI |
| `npm run raport` | Write the brief again from what is already gathered |
| `npm run raport -- --date 2026-06-24` | The same for an earlier day |
| `npm run raport -- --force` | Read everything again and write a new brief |
| `npm run raport -- --local` | A rough list from saved notes, without AI |
| `npm run weekly` | Look back at the last seven days |
| `npm run sync` | Only gather, do not read yet |
| `npm run sync:podcasts` | Only the podcasts |
| `npm start -- "YOUTUBE_URL"` | Save the transcript of one video to study yourself |

Prices come from CNBC's public quotes and can be about 15 minutes old.

## When to run it

Late afternoon in Europe is best: Asia is done, Europe is nearly done and the
U.S. has been open for a while. Trading hours in winter, in UTC:

| Exchange | Local hours | UTC |
| --- | --- | --- |
| Tokyo | 09:00-15:30 | 00:00-06:30 |
| Hong Kong | 09:30-16:00 | 01:30-08:00 |
| London | 08:00-16:30 | 08:00-16:30 |
| Frankfurt | 09:00-17:30 | 08:00-16:30 |
| New York | 09:30-16:00 | 14:30-21:00 |

In summer London, Frankfurt and New York are one hour earlier in UTC.

## Weekly review

`npm run weekly` shows what really mattered, what was noise, and which
predictions came true. For a longer period:

```bash
npm run weekly -- --since 2026-06-23 --ending 2026-07-05
```

## Companies you follow

```bash
npm run watchlist -- add "Alphabet" GOOGL
npm run watchlist -- list
npm run watchlist -- remove GOOGL
npm run company -- GOOGL
```

Companies on the list appear in the price table and in the brief when the news
mentions them. `npm run company` makes a PDF with everything collected about one
company. Write your own reasons and risks in `05 learning tracker/company-theses/`;
the bot adds news there but never changes your words.

## Sources

They are listed in `sources.json`: Bloomberg Television, Reuters, Financial
Times, The Economist, The Robot Report and IEEE Spectrum on YouTube, and the
podcasts Brussels Playbook, FT News Briefing, The Intelligence, The President's
Daily Brief, The Vergecast, Risky Business and SANS ISC StormCast.

The bot looks at the 6 newest videos of each channel (`npm run daily -- --limit 12`
for more) and at podcast episodes from today and yesterday. Videos older than
four days are left out, because they are not news.

Reddit is off by default. It needs your own
[approved access](https://support.reddithelp.com/hc/en-us/requests/new?tf_42139884615700=api_request_type_developer_clone&ticket_form_id=14868593862164)
and the `REDDIT_` settings below. Only headlines are read, and they never count
as proof. Switch it with `python3 redditswitch.py enable` or `disable`.

## Settings

None are needed. To change something, copy `.env.example` to `.env` and edit it.
That file stays on your computer.

| Setting | Meaning | Default |
| --- | --- | --- |
| `REPORT_TIME_ZONE` | When a new day starts, such as `Europe/London` | `UTC` |
| `ANALYSIS_ENGINE` | `claude` or `codex` | your first choice |
| `CLAUDE_MODEL` | The exact Claude model | `claude-opus-5-6` |
| `CLAUDE_EFFORT` | How long Claude thinks: `low`, `medium`, `high` | `medium` |
| `YTDLP_COOKIES_FROM_BROWSER` | Sign in to YouTube with this browser's cookies | off |
| `REDDIT_CLIENT_ID` and friends | Your Reddit access | off |

## If something goes wrong

- **A video or podcast is skipped.** Nothing to do. The brief names what it could
  not read, and the next run tries again.
- **Many YouTube videos fail.** Run `npm run update:yt-dlp`; YouTube changes often.
- **"Your AI subscription is at its limit".** Run `npm run daily` again later. What
  was already read is kept.
- **The page says "Backup version".** The AI could not write that day's brief. Run
  the bot again and it is replaced.
- **You want to move the folder.** Go ahead. Saved files are found in the new
  place. Only `.venv-transcribe` must be set up again.

How the code works is described in [TECHNICAL_README.md](TECHNICAL_README.md).

## License

Released under the [MIT License](LICENSE).
