# -*- coding: utf-8 -*-
# Точечная замена строки в боевом файле (не из нашего репо) через elFinder, Chrome 9222 с входом Андрея.
#   python scripts/replace_live.py <путь от корня сайта> <было> <стало> [--писать]
# Без --писать: читает, бэкапит, проверяет «было» ровно один раз и синтаксис PHP — и ничего не пишет.
# С --писать: put (URLSearchParams), чтение обратно, sha256. Откат — тем же скриптом с бэкапом
# (--вернуть <файл бэкапа>).
import hashlib, json, os, subprocess, sys, tempfile, time, urllib.request
import websocket

CDP = 'http://127.0.0.1:9222'
PHP = r'C:\tools\php82\php.exe'
БЭКАП = os.path.join('C:/tmp', 'jetron-backup-' + time.strftime('%Y%m%d'))

путь = sys.argv[1]
ПИСАТЬ = '--писать' in sys.argv
ВЕРНУТЬ = sys.argv[sys.argv.index('--вернуть') + 1] if '--вернуть' in sys.argv else None
было, стало = (None, None) if ВЕРНУТЬ else (sys.argv[2], sys.argv[3])


def sha(t):
    return hashlib.sha256(t.replace('\r', '').encode('utf-8')).hexdigest()


def линт(текст):
    if not путь.endswith('.php'):
        return 'не PHP'
    with tempfile.NamedTemporaryFile('wb', suffix='.php', delete=False) as f:
        f.write(текст.encode('utf-8'))
    r = subprocess.run([PHP, '-l', f.name], capture_output=True, text=True)
    os.unlink(f.name)
    return 'ok' if r.returncode == 0 else (r.stdout + r.stderr).strip()[:300]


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


ПОМОЩНИКИ = """
  const нонс = jQuery('.elfinder').elfinder('instance').options.customData._wpnonce;
  const хеш = п => 'l1_' + btoa(unescape(encodeURIComponent(п))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');
  const пост = async (поля) => {
    const тело = new URLSearchParams({ action: 'mk_file_folder_manager', _wpnonce: нонс, ...поля });
    const r = await fetch('/wp-admin/admin-ajax.php?_=' + Math.random(), { method: 'POST', credentials: 'same-origin',
      cache: 'no-store', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body: тело.toString() });
    const x = await r.text();
    try { return JSON.parse(x); } catch (e) { return { НЕJSON: x.slice(0, 200), статус: r.status }; }
  };
  const прочитать = async (п) => { const g = await пост({ cmd: 'get', conv: '1', target: хеш(п) }); return typeof g.content === 'string' ? g.content : null; };
"""

итог = {'файл': путь}
try:
    зов('Page.enable')
    зов('Page.navigate', {'url': 'https://jetronsport.ru/wp-admin/admin.php?page=wp_file_manager'})
    предел = time.time() + 60
    while time.time() < предел:
        if js("document.readyState") == 'complete' and js("!!(window.jQuery && jQuery('.elfinder').length)"):
            break
        time.sleep(1)
    time.sleep(3)
    живой = js(f"(async () => {{ {ПОМОЩНИКИ} return await прочитать({json.dumps(путь)}); }})()")
    if not isinstance(живой, str):
        raise SystemExit(f'СТОП: файл не прочитан: {живой}')
    итог['байт'] = len(живой.encode('utf-8'))
    if ВЕРНУТЬ:
        новое = open(ВЕРНУТЬ, encoding='utf-8', newline='').read()
    else:
        os.makedirs(БЭКАП, exist_ok=True)
        копия = os.path.join(БЭКАП, путь.replace('/', '__'))
        if not os.path.exists(копия):  # бэкап — состояние ДО первой правки за день
            open(копия, 'w', encoding='utf-8', newline='').write(живой)
        итог['бэкап'] = копия
        итог['былоРаз'] = живой.count(было)
        if живой.count(было) != 1:
            raise SystemExit(f'СТОП: «{было}» встречается {живой.count(было)} раз, нужно ровно 1')
        новое = живой.replace(было, стало)
    итог['линтДо'] = линт(живой)
    итог['линтПосле'] = линт(новое)
    if итог['линтПосле'] != 'ok' and итог['линтПосле'] != 'не PHP':
        raise SystemExit(f"СТОП: синтаксис после правки: {итог['линтПосле']}")
    if not ПИСАТЬ and not ВЕРНУТЬ:
        итог['режим'] = 'только проверка'
        raise SystemExit(0)
    put = js(f"(async () => {{ {ПОМОЩНИКИ} return await пост({{ cmd: 'put', target: хеш({json.dumps(путь)}), content: {json.dumps(новое)} }}); }})()")
    if not isinstance(put, dict) or put.get('error') or not put.get('changed'):
        raise SystemExit(f'СТОП: put не прошёл: {json.dumps(put, ensure_ascii=False)[:300]}')
    обратно = js(f"(async () => {{ {ПОМОЩНИКИ} return await прочитать({json.dumps(путь)}); }})()")
    if not isinstance(обратно, str) or sha(обратно) != sha(новое):
        raise SystemExit('СТОП: после записи sha256 не совпал — проверить и при нужде вернуть бэкап')
    итог['режим'] = 'ВОЗВРАЩЁН бэкап' if ВЕРНУТЬ else 'ЗАПИСАНО, sha256 совпал'
finally:
    try:
        urllib.request.urlopen(CDP + '/json/close/' + вкладка['id'], timeout=10).read()
    except Exception:
        pass
    print(json.dumps(итог, ensure_ascii=False))
