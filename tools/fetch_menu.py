#!/usr/bin/env python3
"""Fetch the W&L dining XML feed and write menu.json next to the app.

The feed has no CORS headers, so a browser on github.io cannot read it directly.
A scheduled GitHub Action runs this instead and commits the result, which the
app then loads from its own origin.

Run by hand any time:  python3 tools/fetch_menu.py
"""
import json, re, sys, urllib.request, datetime
import xml.etree.ElementTree as ET

FEED = 'https://my.wlu.edu/x21625.xml'
OUT  = 'menu.json'
DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']

# Section headings that are just the meal name repeated, not a real station.
NOISE = {'lunch','dinner','breakfast','brunch',''}

def clean(s):
    if not s:
        return ''
    s = re.sub(r'\s+', ' ', s).strip()
    return s

def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'plate-menu-fetch/1.0'})
    with urllib.request.urlopen(req, timeout=45) as r:
        return r.read()

def parse(xml_bytes):
    root = ET.fromstring(xml_bytes)
    built = root.findtext('.//lastBuildDate') or ''
    venues = {}

    for v in root.iter('venue'):
        name = clean(v.findtext('title'))
        if not name:
            continue
        days = {}
        for d in v.findall('day'):
            day = clean(d.get('title'))
            if day not in DAYS:
                continue
            sections = []
            for s in d.iter('section'):
                sec = clean(s.get('name'))
                items = [clean(i.text) for i in s.findall('item')]
                items = [i for i in items if i]
                if not items:
                    continue
                if sec.lower() in NOISE:
                    sec = 'Menu'
                sections.append({'section': sec, 'items': items})
            if sections:
                days[day] = sections
        if days:
            venues[name] = days

    return {
        'updated': datetime.datetime.now(datetime.timezone.utc)
                     .replace(microsecond=0).isoformat(),
        'feed_built': built,
        'source': FEED,
        'venues': venues,
    }

def main():
    try:
        data = parse(fetch(FEED))
    except Exception as e:
        # Never clobber a good menu.json with a failed fetch — the app falling
        # back to last week's menu beats the app showing nothing.
        print(f'fetch/parse failed: {e}', file=sys.stderr)
        return 1

    total = sum(len(s['items']) for v in data['venues'].values()
                for day in v.values() for s in day)
    if total < 20:
        print(f'only {total} items parsed — refusing to overwrite', file=sys.stderr)
        return 1

    with open(OUT, 'w') as f:
        json.dump(data, f, indent=1, sort_keys=False)
        f.write('\n')

    print(f'wrote {OUT}: {len(data["venues"])} venues, {total} items, '
          f'feed built {data["feed_built"]}')
    for name, days in data['venues'].items():
        print(f'  {name:24s} {len(days)} days')
    return 0

if __name__ == '__main__':
    sys.exit(main())
