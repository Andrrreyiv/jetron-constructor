# Мутационная проверка тестов закреплённого макета после правок по ревью (05.12): каждая поломка
# должна уронить хоть один тест. Файл восстанавливается после каждого прогона (try/finally).
# ⚠️ Пока идёт прогон, исходники временно испорчены: не запускать тесты, браузер и правки параллельно.
# Итог 05.12: 47 из 48 поймано; выжила проверка пальцев в touchstart (дубль touchmove) — убрана,
# мутация «щипок» теперь бьёт по проверке в touchmove.
import os, re, subprocess

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join('src', 'js', 'ui', 'app.browser.js')
NAV = os.path.join('src', 'js', 'core', 'FontListNav.js')
ST = os.path.join('src', 'js', 'core', 'StickyMath.js')
MS = os.path.join('src', 'js', 'ui', 'MobileSticky.js')

МУТАЦИИ = [
    # StickyMath
    ('копия не уходит в конце конструктора', ST, 'const верх = Math.min(0, низКонструктора - высотаМакета);', 'const верх = 0;'),
    ('шапку не подталкивает', ST, 'сдвигШапки: верхМакета < шапка ? шапка - верхМакета : 0', 'сдвигШапки: 0'),
    ('шапка не возвращается при уходе копии', ST, 'сдвигШапки: Math.max(0, шапка + верх)', 'сдвигШапки: шапка'),
    ('поле без высоты макета', ST, 'прокрутка + верхПоля - (высотаМакета + зазор)', 'прокрутка + верхПоля - зазор'),
    ('возврат формы без учёта шапки', ST, 'прокрутка + верхМакета - шапка - (число(зазор) ? зазор : 0)', 'прокрутка + верхМакета'),
    ('место для макета без поля', ST, 'Math.round(видимаяВысота - высотаПоля - 2 * зазор)', 'Math.round(видимаяВысота - 2 * зазор)'),
    ('место для макета больше макета', ST, 'Math.max(0, Math.min(высотаМакета, Math.round(', 'Math.max(0, (Math.round('),
    # MobileSticky: прежние
    ('модуль и вне рамки', MS, 'if (!родитель || родитель === окно) return null;', 'if (!родитель) return null;'),
    ('шапку трогаем при открытом меню', MS, 'if (!ш || пд.body.classList.contains(МЕНЮ_ОТКРЫТО)) px = 0;', 'if (!ш) px = 0;'),
    ('сдвиг шапки без !important', MS, "      ш.style.setProperty('transform', `translateY(${-px}px)`, 'important');",
     '      ш.style.transform = `translateY(${-px}px)`;'),
    ('открепление не снимает сдвиг', MS, "if (сдвинутая && сдвинутая !== ш) { сдвинутая.style.removeProperty('transform'); сдвинутая = null; }",
     'if (сдвинутая && сдвинутая !== ш) { сдвинутая = null; }'),
    ('копия не на всю ширину рамки', MS, 'левый: р.left, ширина: р.width,', 'левый: 0, ширина: 100,'),
    ('нет защиты от холста нулевого размера', MS, '      if (!холст.width || !холст.height) continue; // drawImage бросает на холсте нулевого размера\n', ''),
    ('bfcache снимает всё', MS, 'if (!e.persisted) снять();', 'снять();'),
    ('весь #views вместо холстов', MS, '    const в = областьМакета();\n    if (!в) return null;', "    const в = д.getElementById('views').getBoundingClientRect();\n    if (!в) return null;"),
    ('слушатель прокрутки не пассивный', MS, "родитель.addEventListener('scroll', наПрокрутку, { passive: true });", "родитель.addEventListener('scroll', наПрокрутку);"),
    ('снять() не убирает слой', MS, '    слой.remove();\n  }', '  }'),
    ('окна не отслеживаются', MS, 'окна.observe(д.body, { childList: true });', ''),
    # MobileSticky: правки по ревью
    ('копия поверх окна заказа', MS, '    if (д.querySelector(ОКНО)) { шапкаСдвиг(сдвигСейчас); спрятать(); return; }\n', ''),
    ('окно заказа возвращает шапку', MS, 'шапкаСдвиг(сдвигСейчас); спрятать();', 'шапкаСдвиг(0); спрятать();'),
    ('альбом закрепляется', MS, 'const закреплять = (г) => узкий.matches && г.высотаМакета <= экран() * ДОЛЯ_ЭКРАНА;', 'const закреплять = (г) => узкий.matches;'),
    ('высота экрана без запоминания', MS, 'высотаЭкрана = Math.max(высотаЭкрана, родитель.innerHeight || 0);', 'высотаЭкрана = родитель.innerHeight || 0;'),
    ('поворот не сбрасывает высоту', MS, 'if (родитель.innerWidth !== ширинаЭкрана) { ширинаЭкрана = родитель.innerWidth; высотаЭкрана = 0; }',
     'if (ширинаЭкрана === null) ширинаЭкрана = родитель.innerWidth;'),
    ('новый холст не помечен', MS, '        подписаны.add(холст);\n        грязно = true;', '        подписаны.add(холст);'),
    ('перерисовка не по размеру', MS, 'if (!видна || грязно || копия.width !== w || копия.height !== h) перерисовать(г);', 'if (!видна || грязно) перерисовать(г);'),
    ('клавиатура не ужимает копию', MS, 'return м >= г.высотаМакета * МЕЛКО ? м : 0;', 'return г.высотаМакета;'),
    ('мелкую копию показываем', MS, 'return м >= г.высотаМакета * МЕЛКО ? м : 0;', 'return м;'),
    ('подведение без ужатой высоты', MS, '    const высота = высотаКопии(г, поле);', '    const высота = г.высотаМакета;'),
    ('iPhone: сдвиг видимой области не учтён', MS, 'transform: `translateY(${с.верх + г.сверху}px)`', 'transform: `translateY(${с.верх}px)`'),
    ('нет слушателя scroll видимой области', MS, "    вв.addEventListener('scroll', наПрокрутку, { passive: true }); // iPhone: сдвиг при клавиатуре\n", ''),
    ('нет подведения после клавиатуры', MS, 'if (фокус && Date.now() - когдаФокус < КЛАВИАТУРА_МС) { const поле = фокус; setTimeout(() => подвести(поле), 120); }', ''),
    ('подведение после клавиатуры всегда', MS, 'if (фокус && Date.now() - когдаФокус < КЛАВИАТУРА_МС)', 'if (фокус)'),
    ('свайп: захват только после 8 px', MS, '      if (!dy) return;', '      if (dy <= СВАЙП) return;'),
    ('свайп вверх захватывается', MS, 'if (dy < 0 || !e.cancelable) { y0 = null; return; }', 'if (!e.cancelable) { y0 = null; return; }'),
    ('щипок считается свайпом', MS, '    if (e.touches.length !== 1) { y0 = null; return; } // щипок — жест браузера\n', ''),
    ('возврат формы на каждом движении', MS, 'if (вернули || dy <= СВАЙП) return;', 'if (dy <= СВАЙП) return;'),
    ('без «уменьшить движение»', MS, "behavior: плавно ? 'smooth' : 'auto'", "behavior: 'smooth'"),
    ('нет touchcancel', MS, "  слой.addEventListener('touchcancel', отпустили, { passive: true });\n", ''),
    ('обновить() после снятия', MS, '    кадр = 0;\n    if (снято) return;\n', '    кадр = 0;\n'),
    ('кнопка заказа скрыта — конец по нулю', MS, 'const низ = кнопка && кнопка.height ? кнопка.bottom', 'const низ = кнопка ? кнопка.bottom'),
    ('bfcache: кадр не перезапускается', MS, "окно.addEventListener('pageshow', (e) => { if (e.persisted) { кадр = 0; запланировать(); } });", ''),
    ('нет ResizeObserver', MS, '  if (размеры) размеры.observe(д.body);\n', ''),
    ('количество не подводится', MS, "const ПОЛЕ = 'input.opt-in[type=\"text\"], #opt-qty';", "const ПОЛЕ = 'input.opt-in[type=\"text\"]';"),
    ('сдвиг шапки по запомненному', MS,
     "if (ст.getPropertyValue('transform') !== `translateY(${-px}px)` || ст.getPropertyPriority('transform') !== 'important') {",
     'if (сдвинутая !== ш) {'),
    ('снять() не снимает слушатели видимой области', MS,
     "    if (вв) { вв.removeEventListener('resize', наВидимуюОбласть); вв.removeEventListener('scroll', наПрокрутку); }\n", ''),
    # прочее
    ('сдвиг списка снова только от мыши', NAV, 'return !!e && e.detail > 0;', "return !!e && e.detail > 0 && e.pointerType === 'mouse';"),
    ('фокус кнопке и от пальца', APP,
     "if (отМыши(e, matchMedia('(hover: hover) and (pointer: fine)').matches)) b.focus({ preventScroll: true });",
     'b.focus({ preventScroll: true });'),
    ('модуль не включён в конструкторе', APP, 'this._липкийМакет = включитьЛипкийМакет(this);', 'this._липкийМакет = null;'),
]


def прогон():
    r = subprocess.run(['node', '--test', '--test-reporter=spec'], cwd=REPO, capture_output=True, text=True, encoding='utf-8', errors='replace')
    m = re.search(r'^ℹ fail (\d+)', r.stdout, re.M)
    return int(m.group(1)) if m else -1


выжили = []
for имя, путь, было, стало in МУТАЦИИ:
    p = os.path.join(REPO, путь)
    исходник = open(p, 'rb').read()
    текст = исходник.decode('utf-8')
    nl = '\r\n' if '\r\n' in текст else '\n'
    было_, стало_ = было.replace('\n', nl), стало.replace('\n', nl)
    if текст.count(было_) != 1:
        print(f'⚠ {имя}: образец найден {текст.count(было_)} раз — мутация не применена', flush=True)
        выжили.append(имя + ' (не применена)')
        continue
    try:
        open(p, 'wb').write(текст.replace(было_, стало_).encode('utf-8'))
        упало = прогон()
    finally:
        open(p, 'wb').write(исходник)
    if упало <= 0:
        выжили.append(имя)
    print(f"{'✔ поймана' if упало > 0 else '✖ ВЫЖИЛА'}  ({упало} тестов)  {имя}", flush=True)
print('ИТОГ: мутаций', len(МУТАЦИИ), 'выжило/не применено', len(выжили), выжили, flush=True)
print('контроль после восстановления, упавших:', прогон(), flush=True)
