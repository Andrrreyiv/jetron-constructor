# -*- coding: utf-8 -*-
# Приёмка «закреплённого макета» по комментариям клиента 05.12 (docs/voice-client-2026-12-05.txt) на БОЕВОЙ
# странице 3443: Chrome 9222, телефон 375×812, кэш отключён, НАСТОЯЩИЕ касания CDP (тап — dispatchTouchEvent,
# протяжка пальцем — synthesizeScrollGesture). Ничего не заказывает; черновик конструктора в этом профиле
# Chrome снимает за собой. Копию макета сверяет по пикселям с настоящими холстами («изменения сразу видно»).
#   python scripts/sticky_client_check.py
import base64, json, os, time, urllib.request
import websocket

CDP = 'http://127.0.0.1:9222'
OUT = os.environ.get('JETRON_SHOTS', r'C:\tmp\jetron-sticky-shots\klient')
os.makedirs(OUT, exist_ok=True)

зпр = urllib.request.Request(CDP + '/json/new?about:blank', method='PUT')
вкладка = json.loads(urllib.request.urlopen(зпр, timeout=20).read().decode('utf-8'))
ws = websocket.create_connection(вкладка['webSocketDebuggerUrl'], timeout=300, suppress_origin=True)
n = [0]


def зов(метод, п=None):
    n[0] += 1
    ws.send(json.dumps({'id': n[0], 'method': метод, 'params': п or {}}))
    while True:
        о = json.loads(ws.recv())
        if о.get('id') == n[0]:
            if 'error' in о:
                raise RuntimeError(метод + ': ' + json.dumps(о['error'], ensure_ascii=False))
            return о.get('result', {})


def js(в):
    r = зов('Runtime.evaluate', {'expression': в, 'returnByValue': True, 'awaitPromise': True})
    if 'exceptionDetails' in r:
        return {'ОШИБКА': json.dumps(r['exceptionDetails'], ensure_ascii=False)[:600]}
    return r.get('result', {}).get('value')


def снимок(имя):
    r = зов('Page.captureScreenshot', {'format': 'png'})
    p = os.path.join(OUT, f'klient-{имя}.png')
    open(p, 'wb').write(base64.b64decode(r['data']))
    return p


def тап(x, y):
    зов('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    time.sleep(0.06)
    зов('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})


def тянуть(x, y, dy, шагов=12, пауза=0.016):
    # dy > 0 — палец идёт ВНИЗ (страница едет к началу), dy < 0 — палец вверх. Настоящие события касания:
    # synthesizeScrollGesture в окне Chrome 9222 страницу не двигал вовсе (замер 07.12).
    зов('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    for i in range(1, шагов + 1):
        time.sleep(пауза)
        зов('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y + dy * i / шагов}]})
    time.sleep(0.05)
    зов('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})


СЛУЖЕБНОЕ = r"""(() => {
  window.__л = () => { const f = document.getElementById('jetronConstructor'); const w = f.contentWindow, d = w.document, a = w.__jetronApp; return { f, w, d, a, л: a._липкийМакет }; };
  // Копия против настоящих холстов: рисуем холсты так же, как на экране, и считаем расхождение пикселей.
  window.__сверка = () => { const { f, w, d, л } = __л(); const слой = л.слой;
    if (getComputedStyle(слой).display === 'none') return { копия: 'нет' };
    const копия = слой.querySelector('canvas'); const W = копия.width, H = копия.height; const k = devicePixelRatio;
    const холсты = [...d.querySelectorAll('#views canvas.lower-canvas')].filter(c => c.width && c.height);
    const верх = Math.min(...холсты.map(c => c.getBoundingClientRect().top));
    const эт = document.createElement('canvas'); эт.width = W; эт.height = H; const e = эт.getContext('2d');
    for (const c of холсты) { const q = c.getBoundingClientRect(); e.drawImage(c, q.left * k, (q.top - верх) * k, q.width * k, q.height * k); }
    const а = копия.getContext('2d').getImageData(0, 0, W, H).data, б = e.getImageData(0, 0, W, H).data;
    let разница = 0, точек = 0, отпечаток = 0;
    for (let i = 0; i < а.length; i += 4 * 37) { if (б[i + 3] < 200) continue; точек++; разница += Math.abs(а[i] - б[i]) + Math.abs(а[i + 1] - б[i + 1]) + Math.abs(а[i + 2] - б[i + 2]); отпечаток = (отпечаток * 31 + а[i] + 7 * а[i + 1] + 13 * а[i + 2]) % 1000000007; }
    return { копия: 'видна', расхождение: +(разница / Math.max(1, точек) / 3).toFixed(2), отпечаток, точек }; };
  window.__сост = () => { const { f, d, л } = __л(); const h = document.querySelector('.jtn2-header');
    const холст = d.querySelector('#views canvas.lower-canvas').getBoundingClientRect();
    return { y: Math.round(scrollY), верхФутболки: Math.round(f.getBoundingClientRect().top + холст.top),
      шапка: Math.round(h.getBoundingClientRect().top) + (h.classList.contains('is-jtn2-sticky') ? ' закр' : ' поток'),
      копия: getComputedStyle(л.слой).display === 'none' ? 'нет' : л.слой.style.transform }; };
  window.__вОкне = (эл) => { const { f } = __л(); const q = эл.getBoundingClientRect(); const р = f.getBoundingClientRect(); return { x: Math.round(р.left + q.left + q.width / 2), y: Math.round(р.top + q.top + q.height / 2), верх: Math.round(р.top + q.top), низ: Math.round(р.top + q.bottom) }; };
  window.__ошибки = [];
  const ловить = (w) => { w.addEventListener('error', (e) => __ошибки.push(String(e.message || e))); w.addEventListener('unhandledrejection', (e) => __ошибки.push('promise: ' + String(e.reason))); };
  ловить(window); ловить(__л().w);
  const баннер = document.getElementById('jtn-cookie-banner'); if (баннер) баннер.style.display = 'none'; // только в этой вкладке
  return true; })()"""

итог = {}
try:
    зов('Emulation.setDeviceMetricsOverride', {'width': 375, 'height': 812, 'deviceScaleFactor': 2, 'mobile': True})
    зов('Emulation.setTouchEmulationEnabled', {'enabled': True, 'maxTouchPoints': 5})
    зов('Network.enable')
    зов('Network.setCacheDisabled', {'cacheDisabled': True})
    зов('Page.enable')
    зов('Page.bringToFront')
    зов('Page.navigate', {'url': 'https://jetronsport.ru/onlajn-konstruktor-formy/'})
    for _ in range(60):
        if js("(() => { const f = document.getElementById('jetronConstructor'); return !!(f && f.contentWindow && f.contentWindow.__jetronApp && f.contentWindow.__jetronApp._липкийМакет && f.contentWindow.document.getElementById('order-btn')); })()") is True:
            break
        time.sleep(1)
    time.sleep(3)
    итог['служебное'] = js(СЛУЖЕБНОЕ)
    итог['модуль'] = js("(() => { const { f, w } = __л(); return { рамка: f.getAttribute('src').replace(location.origin, ''), загружены: w.performance.getEntriesByType('resource').map(e => e.name).filter(n => /MobileSticky|StickyMath/.test(n)).map(n => n.replace(location.origin, '')) }; })()")

    # ── 1. Видео: «футболка замирает», дальше листаем — контент уходит под неё; изменения сразу видны ──
    js("""(async () => { const { d, a, w } = __л(); const opt = a.availableOptions().find(o => o.kind === 'name_number');
      if (!d.querySelector('.opt-in[data-field="name"]')) a.openOption(opt.id); await new Promise(r => setTimeout(r, 500));
      for (const [п, v] of [['name', 'ИВАНОВ'], ['number', '63']]) { const i = d.querySelector('.opt-in[data-field="' + п + '"]'); i.value = v; i.dispatchEvent(new w.Event('input', { bubbles: true })); }
      await new Promise(r => setTimeout(r, 1200)); return true; })()""")
    макет = js("(() => { const { f, d } = __л(); return Math.round(f.getBoundingClientRect().top + scrollY + d.querySelector('#views canvas.lower-canvas').getBoundingClientRect().top); })()")
    if not isinstance(макет, int):
        raise SystemExit('нет макета: ' + json.dumps(макет, ensure_ascii=False))
    js(f'window.scrollTo(0, {макет + 500})')
    time.sleep(1.0)
    итог['1_закреплён'] = {'сост': js('__сост()'), 'сверка': js('__сверка()')}
    js("""(() => { const { d, w } = __л(); const i = d.querySelector('.opt-in[data-field="name"]'); i.value = 'ПЕТРОВА'; i.dispatchEvent(new w.Event('input', { bubbles: true })); return true; })()""")
    time.sleep(1.0)
    итог['1_фамилияСменилась'] = js('__сверка()')
    итог['снимок_1'] = снимок('1-zakreplen')

    # ── 2. Голосовое 5: шрифты касанием в одно место, макет сверху сразу показывает ──
    итог['2_шрифты'] = None
    js("""(async () => { const { d } = __л(); const поле = d.querySelector('.opt-in[data-field="name"]');
      let карта = поле; while (карта && !карта.querySelector('.opt-fc')) карта = карта.parentElement;
      window.__карта = карта; const кн = карта.querySelector('.seg-btn[data-fc="font"]');
      if (карта.querySelector('.font-list').hidden) кн.click(); await new Promise(r => setTimeout(r, 400)); return true; })()""")
    # Список шрифтов — под копией, на 420 px окна.
    js("(() => { const { f } = __л(); const список = __карта.querySelector('.font-list'); const q = __вОкне(список); window.scrollTo(0, scrollY + q.верх - 420); return true; })()")
    time.sleep(0.8)
    точка = js("""(() => { const список = __карта.querySelector('.font-list'); const кнопки = [...список.querySelectorAll('.font-opt:not(.locked)')];
      const и = кнопки.findIndex(b => b.classList.contains('active')); const цель = кнопки[и + 1] || кнопки[0]; const q = __вОкне(цель);
      return { x: q.x, y: q.y, активный: кнопки[и] && кнопки[и].dataset.font, списокВидим: q.верх > 335 }; })()""")
    шаги = []
    if isinstance(точка, dict) and 'x' in точка:
        for _ in range(3):
            до = js('__сверка().отпечаток')
            тап(точка['x'], точка['y'])
            time.sleep(1.2)
            шаги.append(js("""(() => { const { d, w } = __л(); const список = __карта.querySelector('.font-list'); const акт = список.querySelector('.font-opt.active');
              const с = __сверка(); return { шрифт: акт && акт.dataset.font, прокруткаСписка: Math.round(список.scrollTop), фокусНаКнопке: d.activeElement === акт,
                обводка: акт ? w.getComputedStyle(акт).outlineStyle : '-', копия: с.копия, расхождение: с.расхождение, отпечатокСменился: с.отпечаток !== """ + json.dumps(до) + """ }; })()"""))
    итог['2_шрифты'] = {'точка': точка, 'касания': шаги}
    итог['снимок_2'] = снимок('2-shrifty')

    # ── 3. Голосовое 3: поле логотипа (любое поле с текстом) подтягивается под форму ──
    итог['3_логотип'] = js("""(async () => { const { d, a } = __л(); const opt = a.availableOptions().find(o => o.kind === 'text_or_upload');
      if (!opt) return 'нет опции text_or_upload'; a.openOption(opt.id); await new Promise(r => setTimeout(r, 600));
      const поле = [...d.querySelectorAll('.opt-in[data-field="text"]')].find(i => i.offsetParent && !i.disabled);
      if (!поле) return 'поле текста логотипа не найдено'; window.__логоПоле = поле;
      const q = __вОкне(поле); window.scrollTo(0, scrollY + q.верх - 620); await new Promise(r => setTimeout(r, 700));
      return __вОкне(поле); })()""")
    if isinstance(итог['3_логотип'], dict):
        q = итог['3_логотип']
        тап(q['x'], q['y'])
        time.sleep(1.2)
        итог['3_сразуПослеКасания'] = js('__вОкне(__логоПоле).верх')
        # Первый символ включает опцию: в шапке карточки появляются переключатель и цена, название
        # переносится на 2 строки и поле опускается на 14 px (вёрстка карточки, не модуль; замер 07.12).
        зов('Input.insertText', {'text': 'JETRON'})
        time.sleep(1.2)
        итог['3_послеКасания'] = js("""(() => { const { d, л } = __л(); const q = __вОкне(__логоПоле); const с = __сверка();
          return { верхПоля: q.верх, низКопии: Math.round(parseFloat(л.слой.style.height)), вФокусе: d.activeElement === __логоПоле, текст: __логоПоле.value, копия: с.копия, расхождение: с.расхождение }; })()""")
        итог['снимок_3'] = снимок('3-logo-pole')
        js("(() => { __логоПоле.blur(); return true; })()")

    # ── 4. Голосовое 4: тянуть вниз за НАСТРОЙКИ — сначала едут они, форма наверху; потом и форма ──
    js(f'window.scrollTo(0, {макет + 900})')
    time.sleep(1.0)
    до = js('__сост()')
    тянуть(187, 500, 250)
    time.sleep(0.8)
    после1 = js('__сост()')
    шаги = []
    for _ in range(8):  # тянем дальше, пока настройки не дойдут до начала и не опустится форма
        тянуть(187, 450, 250)
        time.sleep(0.6)
        шаги.append(js('__сост()'))
        if шаги[-1].get('копия') == 'нет':
            break
    итог['4_заНастройки'] = {'до': до, 'палецВниз250': после1, 'дальше': шаги}

    # ── 5. Голосовое 3/4: тянуть вниз за САМУ ФОРМУ — форма опускается на место, появляется шапка ──
    js(f'window.scrollTo(0, {макет + 900})')
    time.sleep(1.0)
    до = js('__сост()')
    тянуть(187, 150, 120)
    time.sleep(1.6)
    итог['5_заФорму'] = {'до': до, 'после': js('__сост()')}
    итог['снимок_5'] = снимок('5-za-formu')

    # ── 6. Палец вверх по форме — обычная прокрутка, форма остаётся наверху ──
    js(f'window.scrollTo(0, {макет + 600})')
    time.sleep(1.0)
    до = js('__сост()')
    тянуть(187, 250, -250)
    time.sleep(0.8)
    итог['6_вверхПоФорме'] = {'до': до, 'после': js('__сост()')}

    # ── 7. Голосовое 3: за «Оформить заказ» форма уходит, шапка возвращается, подвал доступен ──
    js("(() => { const { d } = __л(); const q = __вОкне(d.getElementById('order-btn')); window.scrollTo(0, scrollY + q.низ - 200); return true; })()")
    time.sleep(1.0)
    итог['7_уКнопкиЗаказа'] = js('__сост()')
    js('window.scrollTo(0, document.documentElement.scrollHeight)')
    time.sleep(1.2)
    итог['7_подвал'] = js("""(() => { const s = __сост(); const ф = document.querySelector('footer, .site-footer, .jtn2-footer');
      return Object.assign(s, { подвалВиден: ф ? ф.getBoundingClientRect().top < innerHeight : 'подвал не найден', низСтраницы: Math.round(scrollY + innerHeight) >= document.documentElement.scrollHeight - 2 }); })()""")
    итог['снимок_7'] = снимок('7-podval')

    # ── 8. Компьютер: ничего не меняется ──
    зов('Emulation.setTouchEmulationEnabled', {'enabled': False})
    зов('Emulation.setDeviceMetricsOverride', {'width': 1366, 'height': 800, 'deviceScaleFactor': 1, 'mobile': False})
    time.sleep(1.5)
    js(f'window.scrollTo(0, {макет + 600})')
    time.sleep(1.0)
    итог['8_компьютер'] = js("""(() => { const { л } = __л(); const h = document.querySelector('.jtn2-header');
      return { копия: getComputedStyle(л.слой).display, сдвигШапки: h.style.transform || '—', ширина: innerWidth }; })()""")

    итог['ошибкиJS'] = js('__ошибки')
    # Убираем за собой черновик конструктора в этом профиле Chrome (как verify_live.py).
    итог['черновикСнят'] = js("""(() => { const { w, a } = __л(); clearTimeout(a._черновикТаймер); a._черновикТаймер = null;
      w.localStorage.removeItem('jetron:draft:v1'); return !w.localStorage.getItem('jetron:draft:v1'); })()""")
finally:
    try:
        urllib.request.urlopen(CDP + '/json/close/' + вкладка['id'], timeout=10).read()
    except Exception:
        pass
    print(json.dumps(итог, ensure_ascii=False, indent=1))
