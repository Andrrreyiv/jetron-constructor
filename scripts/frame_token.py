# -*- coding: utf-8 -*-
# Токен конструктора в рамке страницы 3443 («Онлайн-конструктор формы»). Без --писать только читает.
# Порядок — docs/ДЕПЛОЙ-боевой.md, «страница-рамка 3443»: REST-нонс, content.raw (context=edit,
# НЕ rendered), старый токен ровно один раз, POST, перечитать и сверить: отличие — только токен.
# Запуск: python scripts/frame_token.py <старый> <новый> [--писать]   (Chrome 9222 с входом Андрея)
import json, os, sys, time, urllib.request
import websocket

CDP = 'http://127.0.0.1:9222'
СТАРЫЙ, НОВЫЙ = sys.argv[1], sys.argv[2]
ПИСАТЬ = '--писать' in sys.argv
БЭКАП = os.path.join('C:/tmp', 'jetron-backup-' + time.strftime('%Y%m%d'))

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
  const нонс = (await (await fetch('/wp-admin/admin-ajax.php?action=rest-nonce&_=' + Math.random(), { credentials: 'same-origin', cache: 'no-store' })).text()).trim();
  const прочитать = async () => {
    const r = await fetch('/wp-json/wp/v2/pages/3443?context=edit&_=' + Math.random(), { credentials: 'same-origin', cache: 'no-store', headers: { 'X-WP-Nonce': нонс } });
    const j = await r.json();
    return { статус: r.status, raw: j && j.content && j.content.raw, код: j && j.code };
  };
"""

итог = {}
try:
    зов('Page.enable')
    зов('Page.navigate', {'url': 'https://jetronsport.ru/wp-admin/'})
    предел = time.time() + 60
    while time.time() < предел and js("document.readyState") != 'complete':
        time.sleep(1)
    time.sleep(2)
    было = js(f"(async () => {{ {ПОМОЩНИКИ} return await прочитать(); }})()")
    if not isinstance(было, dict) or not isinstance(было.get('raw'), str):
        raise SystemExit(f'СТОП: content.raw не прочитан: {json.dumps(было, ensure_ascii=False)[:300]}')
    raw = было['raw']
    вхождений = raw.count(СТАРЫЙ)
    итог.update(байт=len(raw.encode('utf-8')), старыйРаз=вхождений, новыйУжеЕсть=raw.count(НОВЫЙ))
    i = raw.find('constructor/?v=')
    итог['src'] = raw[i - 30:i + 40] if i >= 0 else None
    if вхождений != 1:
        raise SystemExit(f'СТОП: старый токен встречается {вхождений} раз, а нужно ровно 1')
    os.makedirs(БЭКАП, exist_ok=True)
    open(os.path.join(БЭКАП, 'page-3443-content.raw.html'), 'w', encoding='utf-8', newline='').write(raw)
    итог['бэкап'] = os.path.join(БЭКАП, 'page-3443-content.raw.html')
    новое = raw.replace(СТАРЫЙ, НОВЫЙ)
    if not ПИСАТЬ:
        итог['режим'] = 'только чтение'
        raise SystemExit(0)
    записано = js(f"""(async () => {{ {ПОМОЩНИКИ}
      const r = await fetch('/wp-json/wp/v2/pages/3443', {{ method: 'POST', credentials: 'same-origin', cache: 'no-store',
        headers: {{ 'X-WP-Nonce': нонс, 'Content-Type': 'application/json' }}, body: JSON.stringify({{ content: {json.dumps(новое)} }}) }});
      const после = await прочитать();
      return {{ статус: r.status, raw: после.raw }}; }})()""")
    if not isinstance(записано, dict) or записано.get('статус') != 200:
        raise SystemExit(f'СТОП: POST не прошёл: {json.dumps(записано, ensure_ascii=False)[:300]}')
    if записано.get('raw') != новое:
        raise SystemExit('СТОП: перечитанный content.raw не совпал с задуманным — смотреть руками, бэкап есть')
    итог['режим'] = 'ЗАПИСАНО: перечитано, отличается от прежнего только токеном'
finally:
    try:
        urllib.request.urlopen(CDP + '/json/close/' + вкладка['id'], timeout=10).read()
    except Exception:
        pass
    print(json.dumps(итог, ensure_ascii=False))
