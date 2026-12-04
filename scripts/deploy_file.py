# -*- coding: utf-8 -*-
# Выкладка ОДНОГО файла конструктора на боевой через WP File Manager (elFinder) в Chrome 9222
# с входом Андрея. Порядок — docs/ДЕПЛОЙ-боевой.md:
#   1) бэкап боевого (cmd=get) и сверка: боевой обязан совпадать с ОПОРОЙ (снимок боевого) —
#      иначе кто-то выложил своё после снимка, и мы остановимся, ничего не записав;
#   2) новый файл — cmd=mkfile ДО put; тело — URLSearchParams (FormData портит LF → CRLF);
#   3) чтение обратно cmd=get с no-store и уникальным хвостом, sha256 против git.
# Запуск:  python scripts/deploy_file.py <путь в репо> [--новый]
# Окружение: JETRON_BASE_REF — опора (по умолчанию origin/snapshot/boevoy-2026-11-19);
#            выкладывается версия из HEAD.
import hashlib, json, os, subprocess, sys, time, urllib.request
import websocket

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CDP = 'http://127.0.0.1:9222'
ОПОРА = os.environ.get('JETRON_BASE_REF', 'origin/snapshot/boevoy-2026-11-19')
БЭКАП = os.path.join('C:/tmp', 'jetron-backup-' + time.strftime('%Y%m%d'))

путь = sys.argv[1]
новый = '--новый' in sys.argv


def git_blob(ref):
    r = subprocess.run(['git', 'show', f'{ref}:{путь}'], cwd=REPO, capture_output=True)
    return r.stdout if r.returncode == 0 else None


def sha(b):
    return hashlib.sha256(b.replace(b'\r', b'')).hexdigest()


новое = git_blob('HEAD')
assert новое is not None, f'{путь}: нет в HEAD'
опора = git_blob(ОПОРА)
if not новый:
    assert опора is not None, f'{путь}: нет в опоре {ОПОРА} — это новый файл? тогда --новый'

зпр = urllib.request.Request(CDP + '/json/new?about:blank', method='PUT')
вкладка = json.loads(urllib.request.urlopen(зпр, timeout=20).read().decode('utf-8'))
ws = websocket.create_connection(вкладка['webSocketDebuggerUrl'], timeout=300, suppress_origin=True)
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
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 60000);
    const r = await fetch('/wp-admin/admin-ajax.php?_=' + Math.random(), { method: 'POST', credentials: 'same-origin',
      cache: 'no-store', signal: ctl.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body: тело.toString() });
    clearTimeout(t);
    const x = await r.text();
    try { return JSON.parse(x); } catch (e) { return { НЕJSON: x.slice(0, 200), статус: r.status }; }
  };
  const прочитать = async (п) => {
    const g = await пост({ cmd: 'get', conv: '1', target: хеш(п) });
    return typeof g.content === 'string' ? g.content : null;
  };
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
    серв = 'constructor/' + путь

    # 1) бэкап и сверка с опорой
    живой = js(f"""(async () => {{ {ПОМОЩНИКИ} return await прочитать({json.dumps(серв)}); }})()""")
    if isinstance(живой, dict):
        raise SystemExit(f'СТОП: чтение боевого не удалось: {живой}')
    if живой is None:
        if not новый:
            raise SystemExit('СТОП: файла на боевом нет, а он должен быть')
        итог['бэкап'] = 'файла не было'
    else:
        живой_б = живой.encode('utf-8')
        os.makedirs(os.path.dirname(os.path.join(БЭКАП, путь)), exist_ok=True)
        open(os.path.join(БЭКАП, путь), 'wb').write(живой_б)
        итог['бэкап'] = os.path.join(БЭКАП, путь)
        if sha(живой_б) == sha(новое):
            итог['итог'] = 'на боевом уже новая версия — запись не нужна'
            raise SystemExit(0)
        if опора is None or sha(живой_б) != sha(опора):
            raise SystemExit(f'СТОП: боевой {путь} не совпадает с опорой {ОПОРА} — кто-то менял файл после снимка')

    # 2) новый файл — mkfile, затем put
    if живой is None:
        папка, имя = серв.rsplit('/', 1)
        mk = js(f"""(async () => {{ {ПОМОЩНИКИ} return await пост({{ cmd: 'mkfile', target: хеш({json.dumps(папка)}), name: {json.dumps(имя)} }}); }})()""")
        if not isinstance(mk, dict) or mk.get('error') or not mk.get('added'):
            raise SystemExit(f'СТОП: mkfile не прошёл: {json.dumps(mk, ensure_ascii=False)[:300]}')
        итог['mkfile'] = 'создан'
    содержимое = новое.decode('utf-8')
    put = js(f"""(async () => {{ {ПОМОЩНИКИ} return await пост({{ cmd: 'put', target: хеш({json.dumps(серв)}), content: {json.dumps(содержимое)} }}); }})()""")
    if not isinstance(put, dict) or put.get('error') or not put.get('changed'):
        raise SystemExit(f'СТОП: put не прошёл: {json.dumps(put, ensure_ascii=False)[:300]}')

    # 3) чтение обратно и сверка
    обратно = js(f"""(async () => {{ {ПОМОЩНИКИ} return await прочитать({json.dumps(серв)}); }})()""")
    if not isinstance(обратно, str) or sha(обратно.encode('utf-8')) != sha(новое):
        raise SystemExit(f'СТОП: после записи sha256 не совпал (прочитано {len(обратно) if isinstance(обратно, str) else обратно})')
    итог['итог'] = 'ЗАПИСАН, sha256 совпал'
    итог['sha256'] = sha(новое)[:16]
    итог['байт'] = len(новое.replace(b'\r', b''))
finally:
    try:
        urllib.request.urlopen(CDP + '/json/close/' + вкладка['id'], timeout=10).read()
    except Exception:
        pass
    print(json.dumps(итог, ensure_ascii=False))
