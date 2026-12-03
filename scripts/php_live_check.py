# -*- coding: utf-8 -*-
# ТОЛЬКО ЧТЕНИЕ: список mu-plugins и jetron-privacy, cmd=get каждого jetron-*.php, сверка sha256 с git.
import json, os, tempfile, time, hashlib, subprocess, urllib.request
import websocket

CDP = 'http://127.0.0.1:9222'
REPO = r'C:\Projects\jetron-constructor'
OUT = os.path.join(tempfile.gettempdir(), 'jetron-live-php')  # копии боевых mu-плагинов
os.makedirs(OUT, exist_ok=True)

зпр = urllib.request.Request(CDP + '/json/new?about:blank', method='PUT')
вкладка = json.loads(urllib.request.urlopen(зпр, timeout=20).read().decode('utf-8'))
ws = websocket.create_connection(вкладка['webSocketDebuggerUrl'], timeout=180, suppress_origin=True)
n = [0]


def зов(метод, параметры=None):
    n[0] += 1
    ws.send(json.dumps({'id': n[0], 'method': метод, 'params': параметры or {}}))
    while True:
        о = json.loads(ws.recv())
        if о.get('id') == n[0]:
            return о.get('result', {})


def js(в):
    r = зов('Runtime.evaluate', {'expression': в, 'returnByValue': True, 'awaitPromise': True})
    if 'exceptionDetails' in r:
        return {'ОШИБКА': json.dumps(r['exceptionDetails'], ensure_ascii=False)[:400]}
    return r.get('result', {}).get('value')


try:
    зов('Page.enable')
    зов('Page.navigate', {'url': 'https://jetronsport.ru/wp-admin/admin.php?page=wp_file_manager'})
    предел = time.time() + 60
    while time.time() < предел:
        if js("document.readyState") == 'complete' and js("!!(window.jQuery && jQuery('.elfinder').length)"):
            break
        time.sleep(1)
    time.sleep(4)
    print('адрес:', js("location.href"))

    итог = js("""(async()=>{
      const нонс = jQuery('.elfinder').elfinder('instance').options.customData._wpnonce;
      const хеш = п => 'l1_' + btoa(п).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
      const пост = async тело => {
        const ctl = new AbortController(); const t = setTimeout(()=>ctl.abort(), 30000);
        const r = await fetch('/wp-admin/admin-ajax.php?_='+Math.random(), {method:'POST', credentials:'same-origin',
          cache:'no-store', signal: ctl.signal,
          headers:{'Content-Type':'application/x-www-form-urlencoded; charset=UTF-8'}, body: тело});
        clearTimeout(t);
        const x = await r.text();
        try { return JSON.parse(x); } catch(e) { return {НЕJSON:x.slice(0,200), статус:r.status}; }
      };
      const список = async к => {
        const о = await пост('action=mk_file_folder_manager&_wpnonce='+нонс+'&cmd=open&target='+хеш(к)+'&init=0');
        return о.error ? {ошибка:о.error} : (о.files||[]).filter(f=>f.phash===хеш(к.replace(/\\/$/,'')) || true)
          .map(f=>({имя:f.name, тип:f.mime, байт:f.size, изменён:f.ts}));
      };
      const mu = await список('wp-content/mu-plugins/');
      const priv = await список('wp-content/plugins/jetron-privacy/');
      const privAssets = await список('wp-content/plugins/jetron-privacy/assets/');
      const тексты = {};
      for (const f of (Array.isArray(mu)?mu:[])) {
        if (!/^jetron-.*\\.php$/.test(f.имя)) continue;
        const got = await пост('action=mk_file_folder_manager&_wpnonce='+нонс+'&cmd=get&conv=1&target='
          +хеш('wp-content/mu-plugins/'+f.имя));
        тексты[f.имя] = (got && typeof got.content==='string') ? got.content : {ошибка: JSON.stringify(got).slice(0,200)};
      }
      return {нонсЕсть: !!нонс, mu, priv, privAssets, тексты};
    })()""")
finally:
    try:
        urllib.request.urlopen(CDP + '/json/close/' + вкладка['id'], timeout=10).read()
    except Exception:
        pass


def sha(b):
    return hashlib.sha256(b.replace(b'\r', b'')).hexdigest()


def git_head(p):
    r = subprocess.run(['git', 'show', f'HEAD:{p}'], cwd=REPO, capture_output=True)
    return r.stdout if r.returncode == 0 else None


if not isinstance(итог, dict) or 'тексты' not in итог:
    print('СБОЙ:', json.dumps(итог, ensure_ascii=False)[:600])
    raise SystemExit(1)

def дата(ts):
    return time.strftime('%d.%m.%Y %H:%M', time.localtime(ts)) if isinstance(ts, (int, float)) else ts

for ключ in ('mu', 'priv', 'privAssets'):
    print(f'=== {ключ}')
    v = итог[ключ]
    if isinstance(v, dict):
        print('  ', v)
        continue
    for f in sorted(v, key=lambda x: x['имя']):
        print(f"   {f['имя']:<40} {f['байт']:>8} Б  {дата(f['изменён'])}")

print('=== сверка jetron-*.php с git')
for имя, текст in sorted(итог['тексты'].items()):
    if not isinstance(текст, str):
        print(f'   {имя}: НЕ ПРОЧИТАН {текст}')
        continue
    живой = текст.encode('utf-8')
    open(os.path.join(OUT, имя), 'wb').write(живой)
    путь = f'deploy/{имя}'
    head = git_head(путь)
    рабочий = os.path.join(REPO, 'deploy', имя)
    раб = open(рабочий, 'rb').read() if os.path.exists(рабочий) else None
    длина = len(живой.replace(b'\r', b''))
    print(f"   {имя:<28} {длина:>7} Б  "
          f"HEAD:{'—' if head is None else ('совпал' if sha(head) == sha(живой) else 'ИНАЧЕ')}  "
          f"рабочая копия:{'—' if раб is None else ('совпала' if sha(раб) == sha(живой) else 'ИНАЧЕ')}")
