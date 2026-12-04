# -*- coding: utf-8 -*-
# Проверка боевой страницы 3443 после выкладки: Chrome 9222, кэш ОТКЛЮЧЁН (docs/ДЕПЛОЙ-боевой.md:
# «старый HTML + свежий JS»). Ничего не заказывает и в корзину не кладёт. Пишет только черновик
# конструктора в localStorage этого профиля Chrome (фамилия «Тест», номер 10) — и сам его снимает.
import json, time, urllib.request
import websocket

CDP = 'http://127.0.0.1:9222'
СТРАНИЦА = 'https://jetronsport.ru/onlajn-konstruktor-formy/'

зпр = urllib.request.Request(CDP + '/json/new?about:blank', method='PUT')
вкладка = json.loads(urllib.request.urlopen(зпр, timeout=20).read().decode('utf-8'))
ws = websocket.create_connection(вкладка['webSocketDebuggerUrl'], timeout=180, suppress_origin=True)
n = [0]
ошибки = []


def зов(метод, параметры=None):
    n[0] += 1
    ws.send(json.dumps({'id': n[0], 'method': метод, 'params': параметры or {}}))
    while True:
        о = json.loads(ws.recv())
        if о.get('method') == 'Runtime.exceptionThrown':
            d = о['params']['exceptionDetails']
            ошибки.append((d.get('exception') or {}).get('description', d.get('text', ''))[:200])
        if о.get('id') == n[0]:
            return о.get('result', {})


def js(в):
    r = зов('Runtime.evaluate', {'expression': в, 'returnByValue': True, 'awaitPromise': True})
    if 'exceptionDetails' in r:
        return {'ОШИБКА': json.dumps(r['exceptionDetails'], ensure_ascii=False)[:400]}
    return r.get('result', {}).get('value')


итог = {}
try:
    зов('Runtime.enable')
    зов('Network.enable')
    зов('Network.setCacheDisabled', {'cacheDisabled': True})
    зов('Page.enable')
    зов('Page.navigate', {'url': СТРАНИЦА})
    предел = time.time() + 90
    while time.time() < предел:
        готово = js("""(() => { const f = document.getElementById('jetronConstructor');
          return !!(f && f.contentWindow && f.contentWindow.__jetronApp && f.contentWindow.document.querySelector('.opt-card, .opt')); })()""")
        if готово is True:
            break
        time.sleep(1)
    time.sleep(4)
    итог = js("""(async () => {
      const ждать = (мс) => new Promise(r => setTimeout(r, мс));
      const f = document.getElementById('jetronConstructor');
      const w = f.contentWindow, d = w.document, a = w.__jetronApp;
      const ресурсы = w.performance.getEntriesByType('resource').map(e => e.name);
      const найти = (s) => (ресурсы.find(u => u.includes(s)) || '').replace(/^https:\\/\\/jetronsport\\.ru/, '');
      const о = {
        рамка: f.getAttribute('src').replace('https://jetronsport.ru', ''),
        main: найти('main.browser.js'), app: найти('app.browser.js'), canvas: найти('canvas.browser.js'),
        модуль: найти('FontListNav.js'), css: найти('stand.css'), корзина: найти('cart-editor.js'),
      };
      const opt = a.availableOptions().find(o => o.kind === 'name_number');
      a.openOption(opt.id); await ждать(700);
      for (const [поле, v] of [['name', 'Тест'], ['number', '10']]) {
        const i = d.querySelector('.opt-in[data-field="' + поле + '"]'); i.value = v; i.dispatchEvent(new w.Event('input', { bubbles: true }));
      }
      await ждать(400);
      if (a._палитраОткрыта(opt.id) !== 'font') d.querySelector('.seg-btn[data-fc="font"]').click();
      await ждать(2500);
      const l = d.querySelector('.font-list');
      о.шрифтов = l.querySelectorAll('.font-opt').length;
      о.стрелкиНавешены = typeof l.onkeydown === 'function';
      const act = l.querySelector('.font-opt.active'); act.focus({ preventScroll: true });
      const до = act.dataset.font; const yДо = scrollY;
      l.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      l.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
      await ждать(1200);
      const после = l.querySelector('.font-opt.active').dataset.font;
      const ids = [...l.querySelectorAll('.font-opt')].map(b => b.dataset.font);
      о.стрелки = до + ' → ↓↓ → ' + после + (ids.indexOf(после) === ids.indexOf(до) + 2 ? ' (верно)' : ' (НЕВЕРНО)');
      о.шрифтНомера = a.optCache[opt.id].numberFontId;
      о.страницаНаМесте = scrollY === yДо;
      const b = l.querySelectorAll('.font-opt')[1]; const r = b.getBoundingClientRect(); l.scrollTop = 0;
      const ст = l.scrollTop;
      b.dispatchEvent(new w.PointerEvent('click', { bubbles: true, cancelable: true, detail: 1, pointerType: 'mouse', clientX: r.left + 20, clientY: r.top + 20 }));
      await ждать(500);
      о.сдвигМышью = Math.round(l.scrollTop - ст);
      о.обводкаВыбранного = w.getComputedStyle(l.querySelector('.font-opt.active')).outlineStyle;
      d.querySelector('#order-btn').click(); await ждать(1500);
      о.кнопкаЗаказа = (d.querySelector('#order-confirm') || {}).textContent;
      о.политика = [...d.querySelectorAll('.hint')].some(h => /Политика конфиденциальности/.test(h.textContent));
      d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await ждать(500);
      clearTimeout(a._черновикТаймер); a._черновикТаймер = null;
      w.localStorage.removeItem('jetron:draft:v1');
      о.черновикСнят = !w.localStorage.getItem('jetron:draft:v1');
      return о;
    })()""")
finally:
    try:
        urllib.request.urlopen(CDP + '/json/close/' + вкладка['id'], timeout=10).read()
    except Exception:
        pass
    print(json.dumps({'итог': итог, 'ошибкиJS': ошибки[:10]}, ensure_ascii=False, indent=1))
