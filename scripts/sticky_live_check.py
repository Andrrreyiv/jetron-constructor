# -*- coding: utf-8 -*-
# Проверка закреплённого макета на НАСТОЯЩЕЙ странице 3443 без выкладки: в своей вкладке Chrome 9222
# (мобильная эмуляция) наш локальный MobileSticky.js + StickyMath.js подгружаются в рамку через Blob.
# На сервере ничего не меняется. Снимки экрана — в C:/tmp/jetron-sticky-shots/live-sticky-*.png.
# Запуск: Chrome с --remote-debugging-port=9222 (см. docs/ДЕПЛОЙ-боевой.md), затем
#   python scripts/sticky_live_check.py            — до выкладки: наш локальный модуль через Blob
#   python scripts/sticky_live_check.py --боевой   — после выкладки: модуль с сервера, кэш отключён
# Верх макета меряется по холсту (canvas.lower-canvas), как в модуле, а не по #views с рядом кнопок.
import base64, json, os, sys, time, urllib.request
import websocket

БОЕВОЙ = '--боевой' in sys.argv
CDP = 'http://127.0.0.1:9222'
REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get('JETRON_SHOTS', r'C:\tmp\jetron-sticky-shots')
os.makedirs(OUT, exist_ok=True)
math_src = open(os.path.join(REPO, 'src', 'js', 'core', 'StickyMath.js'), encoding='utf-8').read()
sticky_src = open(os.path.join(REPO, 'src', 'js', 'ui', 'MobileSticky.js'), encoding='utf-8').read()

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
        return {'ОШИБКА': json.dumps(r['exceptionDetails'], ensure_ascii=False)[:600]}
    return r.get('result', {}).get('value')


def снимок(имя):
    r = зов('Page.captureScreenshot', {'format': 'png'})
    p = os.path.join(OUT, f'live-sticky-{имя}.png')
    open(p, 'wb').write(base64.b64decode(r['data']))
    return p


итог = {}
try:
    зов('Emulation.setDeviceMetricsOverride', {'width': 375, 'height': 812, 'deviceScaleFactor': 2, 'mobile': True})
    зов('Emulation.setTouchEmulationEnabled', {'enabled': True, 'maxTouchPoints': 5})
    зов('Page.enable')
    зов('Page.bringToFront')
    if БОЕВОЙ:  # после выкладки: кэш отключён («старый HTML + свежий JS», docs/ДЕПЛОЙ-боевой.md)
        зов('Network.enable')
        зов('Network.setCacheDisabled', {'cacheDisabled': True})
    зов('Page.navigate', {'url': 'https://jetronsport.ru/onlajn-konstruktor-formy/'})
    for _ in range(60):
        if js("(() => { const f = document.getElementById('jetronConstructor'); return !!(f && f.contentWindow && f.contentWindow.__jetronApp && f.contentWindow.document.getElementById('order-btn')); })()") is True:
            break
        time.sleep(1)
    time.sleep(3)
    if БОЕВОЙ:
        # Модуль, который загрузила сама страница с сервера: ничего не подставляем.
        итог['подключение'] = js("""(() => { const f = document.getElementById('jetronConstructor'); const w = f.contentWindow; const a = w.__jetronApp;
          window.__h0 = document.querySelector('.jtn2-header');
          const м = w.performance.getEntriesByType('resource').map(e => e.name).filter(n => /MobileSticky|StickyMath/.test(n)).map(n => n.replace(location.origin, ''));
          return { рамка: f.getAttribute('src').replace(location.origin, ''), модульВключён: !!a._липкийМакет, загружены: м }; })()""")
    else:
        # Подгружаем наш модуль в рамку (её realm), импорт StickyMath переписываем на Blob.
        итог['подключение'] = js(f"""(async () => {{
      const f = document.getElementById('jetronConstructor'); const w = f.contentWindow;
      const blob = (код) => w.URL.createObjectURL(new w.Blob([код], {{ type: 'text/javascript' }}));
      const math = blob({json.dumps(math_src)});
      const sticky = blob({json.dumps(sticky_src)}.replace(/from '\\.\\.\\/core\\/StickyMath\\.js\\?v=[\\w-]+'/, "from '" + math + "'"));
      const мод = await w.eval('import(' + JSON.stringify(sticky) + ')');
      const a = w.__jetronApp;
      if (a._липкийМакет) a._липкийМакет.снять();
      a._липкийМакет = мод.включитьЛипкийМакет(a, w); window.__h0 = document.querySelector('.jtn2-header');
      return !!a._липкийМакет;
    }})()""")
    # Фамилия и номер, чтобы было видно на макете.
    js("""(async () => { const w = document.getElementById('jetronConstructor').contentWindow, d = w.document, a = w.__jetronApp;
      const opt = a.availableOptions().find(o => o.kind === 'name_number'); if (!d.querySelector('.opt-in[data-field="name"]')) a.openOption(opt.id);
      await new Promise(r => setTimeout(r, 500));
      for (const [п, v] of [['name', 'ИВАНОВ'], ['number', '63']]) { const i = d.querySelector('.opt-in[data-field="' + п + '"]'); i.value = v; i.dispatchEvent(new w.Event('input', { bubbles: true })); }
      await new Promise(r => setTimeout(r, 1200)); return true; })()""")
    СОСТ = """(() => { const f = document.getElementById('jetronConstructor'); const w = f.contentWindow, d = w.document, л = w.__jetronApp._липкийМакет;
      const h = document.querySelector('.jtn2-header'); const v = d.querySelector('#views canvas.lower-canvas').getBoundingClientRect();
      const слой = л.слой; const копия = слой.querySelector('canvas');
      let тёмных = 0; if (getComputedStyle(слой).display !== 'none') { const x = копия.getContext('2d').getImageData(0, 0, копия.width, копия.height).data; for (let i = 0; i < x.length; i += 4 * 61) if (x[i + 3] > 200 && x[i] < 90 && x[i + 1] < 90 && x[i + 2] < 90) тёмных++; }
      return { y: Math.round(scrollY), верхМакета: Math.round(f.getBoundingClientRect().top + v.top),
        шапка: (h.classList.contains('is-jtn2-sticky') ? 'закреплена' : 'в потоке') + ' top=' + Math.round(h.getBoundingClientRect().top) + ' h=' + Math.round(h.getBoundingClientRect().height) + ' вычислено=' + getComputedStyle(h).transform,
        копия: getComputedStyle(слой).display === 'none' ? 'нет' : ('видна ' + слой.style.transform + ' тёмных=' + тёмных), админБар: !!document.getElementById('wpadminbar'), активный: (d.activeElement && (d.activeElement.dataset.field || d.activeElement.id || d.activeElement.tagName)) + (d.hasFocus() ? ' фокус' : '') }; })()"""

    def на(имя, y, ждать=0.9):
        js(f'window.scrollTo(0, {y})')
        time.sleep(ждать)
        итог[имя] = js(СОСТ)

    макет = js("(() => { const f = document.getElementById('jetronConstructor'); const v = f.contentWindow.document.querySelector('#views canvas.lower-canvas').getBoundingClientRect(); return Math.round(f.getBoundingClientRect().top + scrollY + v.top); })()")
    заказ = js("(() => { const f = document.getElementById('jetronConstructor'); const b = f.contentWindow.document.getElementById('order-btn').getBoundingClientRect(); return Math.round(f.getBoundingClientRect().top + scrollY + b.bottom); })()")
    итог['макетНаСтранице'], итог['заказНаСтранице'] = макет, заказ
    if not isinstance(макет, int) or not isinstance(заказ, int):
        raise SystemExit('замер макета или кнопки заказа не удался: ' + json.dumps(итог, ensure_ascii=False))
    на('верх', 0); итог['снимок_верх'] = снимок('1-verh')
    на('уШапки', макет - 30); итог['снимок_уШапки'] = снимок('2-u-shapki')
    итог['уШапки_разбор'] = js("""(() => { const f = document.getElementById('jetronConstructor'); const л = f.contentWindow.__jetronApp._липкийМакет; const h = document.querySelector('.jtn2-header');
      const до = h.style.transform || '—'; л.обновить(); return { тотЖеЭлемент: h === window.__h0, шапок: document.querySelectorAll('.jtn2-header').length, inlineДо: до, inlineПосле: h.style.transform || '—', вычислено: getComputedStyle(h).transform }; })()""")
    на('закреплён', макет + 400); итог['снимок_закреплён'] = снимок('3-zakreplen')
    на('уходит', заказ - 200); итог['снимок_уходит'] = снимок('4-uhodit')
    на('пройден', заказ + 80)
    на('наверхРезко', 0, 1.2)
    # Фокус в поле: синтетический focusin (окно Chrome может быть без системного фокуса) + браузерное центрирование.
    итог['фокус'] = js("""(async () => { const f = document.getElementById('jetronConstructor'); const w = f.contentWindow, d = w.document, л = w.__jetronApp._липкийМакет;
      const поле = d.querySelector('.opt-in[data-field="name"]'); window.scrollTo(0, 0); await new Promise(r => setTimeout(r, 600));
      поле.dispatchEvent(new w.FocusEvent('focusin', { bubbles: true }));
      const центр = scrollY + (f.getBoundingClientRect().top + поле.getBoundingClientRect().top) - 406; window.scrollTo(0, центр);
      await new Promise(r => setTimeout(r, 900));
      return { поле: Math.round(f.getBoundingClientRect().top + поле.getBoundingClientRect().top), ждали: Math.round(parseFloat(л.слой.style.height) + 8) }; })()""")
    итог['снимок_фокус'] = снимок('5-fokus')
    # Свайп вниз по закреплённой копии: форма на своё место под шапкой, шапка видна.
    на('передСвайпом', макет + 700)
    итог['свайп'] = js("""(async () => { const f = document.getElementById('jetronConstructor'); const w = f.contentWindow, d = w.document, л = w.__jetronApp._липкийМакет;
      const слой = л.слой; const r = слой.getBoundingClientRect();
      const точка = (y) => new Touch({ identifier: 1, target: слой, clientX: r.left + 100, clientY: y });
      const отправить = (тип, y) => { const e = new TouchEvent(тип, { bubbles: true, cancelable: true, touches: тип === 'touchend' ? [] : [точка(y)], changedTouches: [точка(y)] }); слой.dispatchEvent(e); return e.defaultPrevented; };
      отправить('touchstart', 150); const отменён = отправить('touchmove', 185); отправить('touchend', 185);
      await new Promise(r2 => setTimeout(r2, 1500));
      const h = document.querySelector('.jtn2-header'); const холст = d.querySelector('#views canvas.lower-canvas').getBoundingClientRect();
      return { отменён, y: Math.round(scrollY), верхФутболки: Math.round(f.getBoundingClientRect().top + холст.top), шапка: 'top=' + Math.round(h.getBoundingClientRect().top) + ' h=' + Math.round(h.getBoundingClientRect().height),
        копия: getComputedStyle(слой).display !== 'none' }; })()""")
    итог['снимок_свайп'] = снимок('6-svaip')
    # Окно заказа при закреплённом макете: копии нет, шапка на месте; закрыли — снова закреплён.
    на('передЗаказом', макет + 700)
    итог['окноЗаказа'] = js("""(async () => { const f = document.getElementById('jetronConstructor'); const w = f.contentWindow, d = w.document, л = w.__jetronApp._липкийМакет;
      const h = document.querySelector('.jtn2-header'); const ждать = (мс) => new Promise(r => setTimeout(r, мс));
      const доОкна = Math.round(h.getBoundingClientRect().top);
      d.getElementById('order-btn').click(); await ждать(1200);
      const заголовок = d.querySelector('.order-overlay .order-card');
      const верхОкна = заголовок ? Math.round(f.getBoundingClientRect().top + заголовок.getBoundingClientRect().top) : null;
      const сОкном = { окно: !!d.querySelector('.order-overlay'), копия: getComputedStyle(л.слой).display !== 'none', шапкаДоОкна: доОкна, шапкаTop: Math.round(h.getBoundingClientRect().top), верхОкна };
      const крестик = d.querySelector('.order-overlay .order-close'); if (крестик) крестик.click(); await ждать(900);
      return { сОкном, послеЗакрытия: { окно: !!d.querySelector('.order-overlay'), копия: getComputedStyle(л.слой).display !== 'none', шапкаTop: Math.round(h.getBoundingClientRect().top) } }; })()""")
    итог['снимок_окно'] = None
    # Телефон боком: макет выше 60 % экрана — не закрепляем, шапку не трогаем.
    на('передПоворотом', макет + 700)
    зов('Emulation.setDeviceMetricsOverride', {'width': 812, 'height': 375, 'deviceScaleFactor': 2, 'mobile': True, 'screenOrientation': {'type': 'landscapePrimary', 'angle': 90}})
    time.sleep(1.5)
    js('window.scrollTo(0, scrollY + 50)')
    time.sleep(1.0)
    итог['альбом'] = js(СОСТ)
    итог['снимок_альбом'] = снимок('7-albom')
    зов('Emulation.setDeviceMetricsOverride', {'width': 375, 'height': 812, 'deviceScaleFactor': 2, 'mobile': True})
    time.sleep(1.5)
    на('сноваПортрет', макет + 700, 1.2)
    итог['снятие'] = js("""(() => { const w = document.getElementById('jetronConstructor').contentWindow; const л = w.__jetronApp._липкийМакет; л.снять();
      const h = document.querySelector('.jtn2-header'); return { слойВСтранице: document.body.contains(л.слой), шапкаTr: h.style.transform || '—' }; })()""")
finally:
    try:
        urllib.request.urlopen(CDP + '/json/close/' + вкладка['id'], timeout=10).read()
    except Exception:
        pass
    print(json.dumps(итог, ensure_ascii=False, indent=1))
