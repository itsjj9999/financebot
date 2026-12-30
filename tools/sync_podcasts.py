#!/usr/bin/env python
import argparse
import email.utils
import hashlib
import html
import json
import os
import re
import sys
import tempfile
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

try:
    import defusedxml.ElementTree as ET
except ImportError:
    # defusedxml is the recommended parser for untrusted RSS feeds (guards
    # against entity-expansion attacks). Fall back to stdlib if unavailable
    # so setups that haven't installed it yet still work.
    import xml.etree.ElementTree as ET

from faster_whisper import WhisperModel

# Timezone used for report-day boundaries. Configurable via the REPORT_TIME_ZONE
# environment variable (any IANA zone name, e.g. "UTC", "America/New_York").
REPORT_TIME_ZONE = os.environ.get("REPORT_TIME_ZONE", "UTC")

# Podcast audio enclosures are capped so a malicious or misconfigured feed
# cannot exhaust memory/disk by pointing at an oversized file.
MAX_AUDIO_BYTES = 500 * 1024 * 1024


def clean(value):
    if value is None:
        return ""
    return html.unescape(" ".join(str(value).split())).strip()


def slugify(value, fallback="podcast"):
    slug = re.sub(r"[^a-z0-9]+", "-", clean(value).lower()).strip("-")
    return (slug or fallback)[:90]


def timestamp(seconds):
    total = max(0, int(seconds))
    hours = total // 3600
    minutes = (total % 3600) // 60
    secs = total % 60
    if hours:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes}:{secs:02d}"


def require_http_url(url, what="URL"):
    scheme = urllib.parse.urlparse(url).scheme.lower()
    if scheme not in ("http", "https"):
        raise ValueError(f"Refusing to fetch non-http(s) {what}: {url!r}")


def fetch_bytes(url, timeout=120):
    require_http_url(url)
    request = urllib.request.Request(url, headers={"User-Agent": "finance-video-podcast-sync/0.1"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


def fetch_to_file(url, destination, timeout=120, max_bytes=MAX_AUDIO_BYTES):
    require_http_url(url, what="audio URL")
    request = urllib.request.Request(url, headers={"User-Agent": "finance-video-podcast-sync/0.1"})
    total = 0
    with urllib.request.urlopen(request, timeout=timeout) as response, open(destination, "wb") as handle:
        expected = int(response.headers.get("Content-Length") or 0)
        while chunk := response.read(1024 * 1024):
            total += len(chunk)
            if total > max_bytes:
                raise ValueError(f"The audio is larger than {max_bytes} bytes.")
            handle.write(chunk)
    # A dropped connection looks like the normal end of a file, so check the size.
    if total < expected:
        raise ValueError(f"The download stopped early ({total} of {expected} bytes).")


def child_text(node, local_name):
    for child in list(node):
        if child.tag.split("}")[-1] == local_name:
            return clean(child.text)
    return ""


def enclosure_url(node):
    for child in list(node):
        if child.tag.split("}")[-1] == "enclosure":
            return child.attrib.get("url", "")
    return ""


def duration_seconds(value):
    value = clean(value)
    if not value:
        return 0
    if value.isdigit():
        return int(value)
    parts = value.split(":")
    try:
        if len(parts) == 3:
            return int(parts[0]) * 3600 + int(parts[1]) * 60 + int(parts[2])
        if len(parts) == 2:
            return int(parts[0]) * 60 + int(parts[1])
    except ValueError:
        return 0
    return 0


def pub_date_to_date(value):
    try:
        parsed = email.utils.parsedate_to_datetime(value)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(ZoneInfo(REPORT_TIME_ZONE)).date().isoformat()
    except Exception:
        match = re.search(r"\b(\d{4}-\d{2}-\d{2})\b", value or "")
        return match.group(1) if match else ""


def episode_id(source_slug, title, published):
    # Without the audio link: some shows change it when they upload again.
    digest = hashlib.sha1(f"{source_slug}|{title}|{published}".encode("utf-8")).hexdigest()[:16]
    return f"podcast-{digest}"


def parse_feed(source):
    root = ET.fromstring(fetch_bytes(source["url"], timeout=60))
    channel = root.find("channel")
    if channel is None:
        return []
    episodes = []
    for item in channel.findall("item"):
        title = child_text(item, "title")
        published = pub_date_to_date(child_text(item, "pubDate"))
        audio = enclosure_url(item)
        if not title or not published or not audio:
            continue
        episodes.append(
            {
                "id": episode_id(source["slug"], title, published),
                "title": title,
                "publishedDate": published,
                "duration": duration_seconds(child_text(item, "duration")),
                "audio": audio,
                "page": child_text(item, "link") or audio,
            }
        )
    return episodes


def compact_segments(segments):
    chunks = []
    current = None
    for segment in segments:
        line = clean(segment.text)
        if not line:
            continue
        if current is None:
            current = {"start": segment.start, "end": segment.end, "parts": [line]}
            continue
        duration = segment.end - current["start"]
        length = len(" ".join(current["parts"]))
        sentence_end = re.search(r'[.!?]["\']?$', current["parts"][-1])
        if duration >= 35 or length >= 550 or (duration >= 18 and sentence_end):
            chunks.append(current)
            current = {"start": segment.start, "end": segment.end, "parts": [line]}
        else:
            current["parts"].append(line)
            current["end"] = segment.end
    if current:
        chunks.append(current)
    return chunks


def build_markdown(source, episode, chunks, model_name):
    duration = timestamp(episode["duration"]) if episode["duration"] else "unknown"
    transcript = "\n\n".join(
        f"**[{timestamp(chunk['start'])}]({episode['page']})** {' '.join(chunk['parts'])}"
        for chunk in chunks
    )
    return f"""# {episode['title']}

## Video information

- **Channel:** {source['name']}
- **Published:** {episode['publishedDate']}
- **Duration:** {duration}
- **Language:** en
- **Caption source:** local-podcast-transcription ({model_name})
- **Video:** {episode['page']}
- **Video ID:** {episode['id']}

> **Caption warning:** This podcast transcript was generated locally from audio with faster-whisper. Names, numbers, and noisy clips may contain transcription errors.

## Timestamped transcript

{transcript}
"""


def load_json(path, fallback):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else fallback


def update_memory(state_path, source, episodes=None, **about_the_feed):
    """Saves what happened with a feed or an episode. Reads the file again first, and
    swaps the new version in at the end, so a cut-off run cannot damage it."""
    state = load_json(state_path, {"channels": {}})
    channel = state["channels"].setdefault(source["url"], {"processed": {}})
    channel["processed"].update(episodes or {})
    channel.update(about_the_feed)
    temporary = state_path.with_suffix(".podcasts.tmp")
    temporary.write_text(json.dumps(state, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(temporary, state_path)


def transcribe_episode(model, source, episode, raw_root, model_name, force):
    folder = raw_root / source["slug"] / episode["publishedDate"]
    transcript_path = folder / f"{slugify(episode['title'], episode['id'])}-{episode['id']}.md"
    if transcript_path.exists() and not force:
        return transcript_path

    # The audio is only needed for a few minutes, so it is not kept.
    with tempfile.TemporaryDirectory() as temporary:
        audio = Path(temporary) / "episode.mp3"
        fetch_to_file(episode["audio"], audio)
        segments = list(model().transcribe(str(audio), beam_size=1)[0])
    chunks = compact_segments(segments)
    if not chunks:
        raise RuntimeError("No speech was found in the audio.")
    if chunks[-1]["end"] < (episode["duration"] or 0) * 0.8:
        raise RuntimeError(f"Only {timestamp(chunks[-1]['end'])} of {timestamp(episode['duration'])} could be heard.")
    folder.mkdir(parents=True, exist_ok=True)
    transcript_path.write_text(build_markdown(source, episode, chunks, model_name), encoding="utf-8")
    return transcript_path


def main():
    parser = argparse.ArgumentParser(description="Download and write out the podcast episodes of one day.")
    parser.add_argument("--date", required=True)
    parser.add_argument("--root", required=True)
    parser.add_argument("--model", default="base.en")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    root = Path(args.root)
    state_path = root / ".finance-video" / "state.json"
    state_path.parent.mkdir(exist_ok=True)
    # Also look at the day before, in case that run was cut off or was too early.
    day_before = (date.fromisoformat(args.date) - timedelta(days=1)).isoformat()
    loaded = []

    def model():
        if not loaded:
            loaded.append(WhisperModel(args.model, device="cpu", compute_type="int8"))
        return loaded[0]

    for source in load_json(root / "sources.json", []):
        if source.get("type") != "podcast":
            continue
        try:
            episodes = [item for item in parse_feed(source) if item["publishedDate"] in (day_before, args.date)]
        except Exception as error:
            print(f"{source['name']}: could not be checked ({error})", flush=True)
            update_memory(state_path, source, missedAt=datetime.now(timezone.utc).isoformat())
            continue
        update_memory(state_path, source, missedAt=None)
        known = load_json(state_path, {"channels": {}})["channels"][source["url"]]["processed"].values()
        done = {(item.get("title"), item.get("published")) for item in known if not item.get("missedAt")}
        fresh = [item for item in episodes if args.force or (item["title"], item["publishedDate"]) not in done]
        print(f"{source['name']}: {len(fresh)} new episode(s)", flush=True)
        for episode in fresh:
            print(f"  Listening to: {episode['title']}", flush=True)
            try:
                path = transcribe_episode(model, source, episode, root / "01 raw gathered text", args.model, args.force)
                update_memory(state_path, source, {episode["id"]: {
                    "title": episode["title"],
                    "url": episode["page"],
                    "audio": episode["audio"],
                    "transcript": path.relative_to(root).as_posix(),
                    "syncedAt": datetime.now(timezone.utc).isoformat(),
                    "published": episode["publishedDate"],
                    "duration": episode["duration"],
                }})
            except Exception as error:
                print(f"  Skipped for now, will try again next run: {error}", flush=True)
                update_memory(state_path, source, {episode["id"]: {
                    "title": episode["title"],
                    "url": episode["page"],
                    "missedAt": datetime.now(timezone.utc).isoformat(),
                }})


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"\nError: {error}", file=sys.stderr)
        sys.exit(1)
