# Сверка боевого /constructor/ с git: sha256 каждого публичного файла против HEAD,
# при расхождении ищем, какой коммит истории совпадает с боевым.
import hashlib, subprocess, sys, tempfile, time, urllib.parse, urllib.request, json, os

REPO = r'C:\Projects\jetron-constructor'
BASE = 'https://jetronsport.ru/constructor/'
# С чем сверять: по умолчанию HEAD; перед выкладкой — снимок боевого (JETRON_REF=origin/snapshot/…).
REF = os.environ.get('JETRON_REF', 'HEAD')
OUT = os.path.join(tempfile.gettempdir(), 'jetron-live_vs_git.jsonl')  # итог по каждому файлу
TEXT = ('.html', '.js', '.css', '.json', '.svg', '.txt')
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

def git(*a, binary=False):
    r = subprocess.run(['git', '-c', 'core.quotepath=off', *a], cwd=REPO, capture_output=True)
    return r.stdout if binary else r.stdout.decode('utf-8')

def norm(path, data):
    return data.replace(b'\r', b'') if path.lower().endswith(TEXT) else data

def sha(b):
    return hashlib.sha256(b).hexdigest()

files = [f for f in git('ls-files', '-z').split('\0') if f and (
    f == 'index.html' or f == 'zones.json' or f.startswith('src/') or f.startswith('assets/'))]
if len(sys.argv) > 1:
    files = [f for f in files if any(s in f for s in sys.argv[1:])]

open(OUT, 'w').close()
ts = int(time.time())
for f in files:
    rec = {'path': f}
    ours = norm(f, git('show', f'{REF}:{f}', binary=True))
    url = BASE + urllib.parse.quote(f) + f'?cb={ts}'
    try:
        req = urllib.request.Request(url, headers={'User-Agent': UA, 'Cache-Control': 'no-cache'})
        with opener.open(req, timeout=40) as r:
            body = r.read()
            rec.update(status=r.status, lm=r.headers.get('Last-Modified'), final=r.geturl() != url)
    except urllib.error.HTTPError as e:
        body = b''
        rec.update(status=e.code)
    except Exception as e:
        body = b''
        rec.update(status='ERR', err=str(e)[:120])
    live = norm(f, body)
    rec.update(bytes_live=len(body), bytes_git=len(ours),
               head=body[:15].decode('latin-1'), match=bool(body) and sha(live) == sha(ours))
    if body and not rec['match']:
        # Какой версии из истории файла равен боевой?
        target = sha(live)
        for h in git('log', '--format=%h %ad', '--date=short', '--', f).splitlines()[:40]:
            c = h.split()[0]
            if sha(norm(f, git('show', f'{c}:{f}', binary=True))) == target:
                rec['live_equals'] = h
                break
    with open(OUT, 'a', encoding='utf-8') as o:
        o.write(json.dumps(rec, ensure_ascii=False) + '\n')
    print(('OK  ' if rec['match'] else 'DIFF') + f" {rec['status']} {f} {rec.get('live_equals','')}", flush=True)
