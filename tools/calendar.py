"""Turns Google Calendar event lists (JSON from the Calendar API / connector) into data/calendar.json.

Usage: python3 tools/calendar.py export1.json [export2.json ...]
Keeps only what the members' calendar shows: day, times, title and place. No descriptions,
creators or attendees.
"""
import json
import re
import sys
from datetime import datetime, date, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

NY = ZoneInfo("America/New_York")
PLACES = {"addition": "The Addition", "mathey college, princeton, nj, usa": "Mathey College"}
PRIVATE = re.compile(r"room\s*#", re.I)  # dorm rooms stay off the public site


def clean(s):
    return re.sub(r"\s+", " ", (s or "")).strip()


def place(s):
    s = clean(s)
    return PLACES.get(s.lower(), s)


def main(paths):
    seen, out = set(), []
    for p in paths:
        for e in json.load(open(p))["events"]:
            if e.get("status") == "cancelled" or e["id"] in seen:
                continue
            seen.add(e["id"])
            s, en = e["start"], e["end"]
            row = {"t": clean(e.get("summary")) or "Club event"}
            if "date" in s:  # all-day: Google's end date is exclusive
                row["d"] = s["date"]
                last = (date.fromisoformat(en["date"]) - timedelta(days=1)).isoformat()
                if last > s["date"]:
                    row["to"] = last
            else:
                a = datetime.fromisoformat(s["dateTime"]).astimezone(NY)
                b = datetime.fromisoformat(en["dateTime"]).astimezone(NY)
                row["d"], row["s"], row["e"] = a.date().isoformat(), a.strftime("%H:%M"), b.strftime("%H:%M")
            if e.get("location") and not PRIVATE.search(e["location"]):
                row["p"] = place(e["location"])
            out.append(row)
    out.sort(key=lambda r: (r["d"], r.get("s", "")))
    dest = Path(__file__).resolve().parent.parent / "data" / "calendar.json"
    dest.write_text(json.dumps({"updated": datetime.now(NY).strftime("%Y-%m-%d"), "events": out}, ensure_ascii=False, separators=(",", ":")) + "\n")
    print(f"{len(out)} events, {out[0]['d']} to {out[-1]['d']} -> {dest}")


if __name__ == "__main__":
    main(sys.argv[1:])
