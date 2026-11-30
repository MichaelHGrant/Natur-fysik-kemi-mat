#!/usr/bin/env python3
"""Byg nyt.json: sider (.html i roden), der er tilføjet inden for de sidste DAGE dage.

Kør efter hver ny side:  python3 tools/build_nyt.py  (og commit nyt.json).
Forsiden (index.html / index-en.html) læser nyt.json og viser boksen »Nyt« / »New«.
"""
import json, re, subprocess, datetime, os, html

DAGE = 14
UDELAD = {'index.html', 'index-en.html', 'kort.html', '404.html'}
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))

since = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=DAGE + 1)).strftime('%Y-%m-%d')
# Ældste commit i en lav (shallow) kopi ser ud, som om den tilføjer alle filer – den springes over.
roots = set(subprocess.run(['git', 'rev-list', '--max-parents=0', 'HEAD'], capture_output=True, text=True).stdout.split())
try:
    shallow = set(open('.git/shallow').read().split())
except OSError:
    shallow = set()
skip = roots | shallow

log = subprocess.run(['git', '-c', 'core.quotepath=off', 'log', f'--since={since}', '--diff-filter=A',
                      '--name-only', '--format=@@%H %cI', '--', '*.html'],
                     capture_output=True, text=True, check=True).stdout
first = {}
sha = date = None
for line in log.splitlines():
    if line.startswith('@@'):
        sha, date = line[2:].split()
        continue
    f = line.strip()
    if not f or sha in skip or '/' in f or f in UDELAD or not os.path.exists(f):
        continue
    first[f] = date  # log er nyeste først, så den sidste værdi er den ældste tilføjelse

items = []
for f, d in first.items():
    src = open(f, encoding='utf-8', errors='replace').read(20000)
    m = re.search(r'<title[^>]*>(.*?)</title>', src, re.S | re.I)
    title = html.unescape(re.sub(r'\s+', ' ', m.group(1)).strip()) if m else f[:-5]
    title = re.sub(r'\s*[·|–-]\s*(Michael H\. Grant|mhgfysik(\.dk)?)\s*$', '', title)
    lm = re.search(r'<html[^>]*\blang="([a-zA-Z-]+)"', src)
    lang = (lm.group(1) if lm else ('en' if f.endswith('-en.html') else 'da'))[:2].lower()
    items.append({'href': f, 'title': title, 'date': d[:10], 'lang': lang})

items.sort(key=lambda x: (x['date'], x['href']), reverse=True)
out = {'dage': DAGE, 'opdateret': datetime.date.today().isoformat(), 'sider': items}
new = json.dumps(out, ensure_ascii=False, indent=1) + '\n'
old = open('nyt.json', encoding='utf-8').read() if os.path.exists('nyt.json') else ''
# Skriv kun, hvis listen af sider har ændret sig (ikke blot datoen for opdateringen).
strip = lambda s: re.sub(r'"opdateret": "[^"]*",?\s*', '', s)
if strip(new) != strip(old):
    open('nyt.json', 'w', encoding='utf-8').write(new)
    print('nyt.json opdateret:', len(items), 'sider')
else:
    print('nyt.json uændret:', len(items), 'sider')
