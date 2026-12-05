// Склейка закреплённого макета на телефоне (ТЗ 05.12, docs/ТЗ-мобильная-форма-2026-12-05.md).
// Расчёты — в core/StickyMath.js (свои тесты); здесь — когда модуль вообще включается и как он
// обращается с чужой страницей (тема сайта, её меню и шапка), чтобы не навредить.
//
// ⚠️ Часть проверок читает ИСХОДНИК: jsdom в проекте нет. Поведение глазами — в браузере.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { включитьЛипкийМакет } from '../src/js/ui/MobileSticky.js';

const код = readFileSync(new URL('../src/js/ui/MobileSticky.js', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const app = readFileSync(new URL('../src/js/ui/app.browser.js', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');

// ── когда включается ──────────────────────────────────────────────────────────────────

test('конструктор открыт сам по себе (не в рамке) — модуль ничего не делает', () => {
  // Документ и даже frameElement есть — останавливать должна именно проверка «родитель — это я».
  let поставлено = 0;
  const пд = { body: { append() { поставлено++; } }, createElement() { поставлено++; return { style: {}, dataset: {}, setAttribute() {}, append() {} }; } };
  const окно = { document: пд, frameElement: {} }; окно.parent = окно;
  assert.equal(включитьЛипкийМакет({ views: new Map() }, окно), null);
  assert.equal(поставлено, 0, 'на страницу ничего не ставим');
});

test('рамка на чужом домене — доступ к родителю бросает, модуль молча выходит', () => {
  const окно = { frameElement: {} };
  Object.defineProperty(окно, 'parent', { get() { return { get document() { throw new Error('SecurityError'); } }; } });
  assert.equal(включитьЛипкийМакет({ views: new Map() }, окно), null);
});

test('нет рамки-элемента (frameElement) — выходим, ничего на страницу не ставим', () => {
  let поставлено = 0;
  const пд = { body: { append() { поставлено++; } }, createElement() { return { style: {}, dataset: {}, setAttribute() {}, append() {} }; } };
  const окно = { parent: { document: пд }, frameElement: null };
  assert.equal(включитьЛипкийМакет({ views: new Map() }, окно), null);
  assert.equal(поставлено, 0);
});

// ── как обращается с чужой страницей ──────────────────────────────────────────────────

test('расчёты берёт из StickyMath, своей копии формул нет', () => {
  assert.match(код, /import \{ липкийМакет, прокруткаКПолю, вернутьФорму, местоДляМакета \} from '\.\.\/core\/StickyMath\.js\?v=[\w-]+';/);
  for (const ф of ['липкийМакет(', 'прокруткаКПолю(', 'вернутьФорму(', 'местоДляМакета(']) assert.ok(код.includes(ф), ф);
});

test('работает только в узкой раскладке «макет над панелью»', () => {
  assert.match(код, /matchMedia\(УЗКИЙ\)/);
  assert.match(код, /const УЗКИЙ = '\(max-width: 900px\)';/);
});

test('прокрутку страницы слушает пассивно — не тормозит её на телефоне', () => {
  for (const событие of ['scroll', 'resize']) {
    assert.match(код, new RegExp(`родитель\\.addEventListener\\('${событие}', [^,]+, \\{ passive: true \\}\\)`), событие);
  }
  assert.match(код, /visualViewport/);
  // Отменять жест нужно только у свайпа вниз по копии — там и только там passive: false.
  assert.equal((код.match(/passive: false/g) || []).length, 1);
  assert.match(код, /addEventListener\('touchmove', [\s\S]*?\{ passive: false \}\)/);
});

// Замер живой 3443 05.12 (настоящий Chrome, 375×812): закреплена САМА шапка
// `.jtn2-header.is-jtn2-sticky` (position: fixed, высота 54, z-index 1), а контейнер темы
// `.jtn2-sticky-portal` — relative, нулевой высоты, внизу страницы. Сдвинуть transform'ом
// контейнер — сделать его опорой для fixed-шапки, и она улетела бы вниз; мерить контейнер — 0.
test('двигаем и меряем саму закреплённую шапку, контейнер темы не трогаем', () => {
  assert.match(код, /const ШАПКА_ЗАКРЕПЛЕНА = '\.jtn2-header\.is-jtn2-sticky';/);
  assert.doesNotMatch(код, /jtn2-sticky-portal/);
  const сдвиг = код.match(/function шапкаСдвиг\(px\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(сдвиг, /пд\.querySelector\(ШАПКА_ЗАКРЕПЛЕНА\)/);
  assert.match(сдвиг, /сдвинутая\.style\.removeProperty\('transform'\)/, 'тема открепила шапку — наш сдвиг с неё снимаем');
  // Замер 05.12 на живой 3443: у закреплённой шапки тема держит transform своим !important —
  // обычный inline transform вычислялся в none, и шапка не уезжала (снимок экрана). Только !important.
  assert.match(сдвиг, /ш\.style\.setProperty\('transform', `translateY\(\$\{-px\}px\)`, 'important'\)/);
  assert.doesNotMatch(сдвиг, /\.style\.transform = `/, 'без !important тема перебивает сдвиг');
  assert.match(сдвиг, /classList\.contains\(МЕНЮ_ОТКРЫТО\)/);
  assert.match(код, /const МЕНЮ_ОТКРЫТО = 'jmx-menu-open';/);
});

test('тема закрепила или открепила шапку, открыла меню — узнаём сразу', () => {
  assert.match(код, /new родитель\.MutationObserver\(запланировать\)/);
  assert.match(код, /attributeFilter: \['class'\]/);
  const снятие = код.match(/function снять\(\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(снятие, /тема\.disconnect\(\)/);
});

// Там же: кнопка «наверх» z 1000, баннер cookie z 2147482000, шапка z 1; у предков рамки
// нет своих слоёв (всё static, без transform/opacity) — копия с z-index 0 над страницей, под ними.
test('копия под шапкой, кнопкой «наверх» и баннером cookie; рисуется с нижнего холста Fabric', () => {
  assert.match(код, /const СЛОЙ_Z = '0';/);
  assert.match(код, /canvas\.lower-canvas/);
  assert.match(код, /if \(!холст\.width \|\| !холст\.height\) continue;/, 'холст нулевого размера drawImage не берёт — бросил бы');
  assert.match(код, /drawImage\(/);
});

// Назад из корзины браузер может вернуть страницу из bfcache без перезапуска скриптов —
// снятое при уходе уже не вернулось бы. Снимаем только при настоящем уходе.
// Снимок живой 3443 05.12: копия шириной только с макет (351 из 375) — по бокам в полосках
// мелькала прокручиваемая под ней страница (рамка выбранной модели, кружок цвета). Копия — на всю
// ширину рамки: фон страницы конструктора, поверх — карточка сцены, на ней макет.
test('копия на всю ширину рамки: фон страницы, карточка сцены, макет', () => {
  const г = код.match(/function геометрия\(\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(г, /левый: р\.left/);
  assert.match(г, /ширина: р\.width/);
  const рис = код.match(/function перерисовать\(г\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(рис, /getComputedStyle\(д\.body\)\.backgroundColor/);
  assert.match(рис, /getElementById\('stage'\)/);
  assert.ok(рис.indexOf('fillRect') < рис.indexOf('drawImage'), 'сначала фон, потом макет');
});

// Снимок 05.12: строка кнопок «SPACE / СКАЧАТЬ МАКЕТ / В КАРТОЧКУ» лежит в #views над холстом
// (HTML, в копию не попадает) — копия начиналась пустой белой полосой ~47 px. Клиент: «от верха
// футболки до низа шорт» — закрепляем ровно холсты макета, место над клавиатурой дорого.
test('закрепляется область холстов макета («от верха футболки до низа шорт»), не весь #views', () => {
  const о = код.match(/function областьМакета\(\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(о, /canvas\.lower-canvas/);
  assert.match(о, /Math\.min\(/);
  assert.match(о, /Math\.max\(/);
  const г = код.match(/function геометрия\(\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(г, /областьМакета\(\)/);
  const рис = код.match(/function перерисовать\(г\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(рис, /областьМакета\(\)/);
});

test('уход в bfcache (persisted) ничего не снимает', () => {
  assert.match(код, /окно\.addEventListener\('pagehide', \(e\) => \{ if \(!e\.persisted\) снять\(\); \}\)/);
});

// Окно заказа и таблица размеров открываются ВНУТРИ рамки, а копия висит над всей страницей —
// закрыла бы им верх. Пока окно открыто: копии нет, шапка на месте. Узнаём сразу, не по прокрутке.
test('открыто окно конструктора (заказ, таблица размеров) — копию прячем, шапку возвращаем', () => {
  assert.match(код, /const ОКНО = '\.order-overlay';/);
  const тело = код.match(/function обновить\(\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(тело, /д\.querySelector\(ОКНО\)/);
  assert.match(код, /new окно\.MutationObserver\(запланировать\)/);
  assert.match(код, /\.observe\(д\.body, \{ childList: true \}\)/);
  const снятие = код.match(/function снять\(\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  assert.match(снятие, /\.disconnect\(\)/);
});

test('поля, которые подводим под макет: все текстовые поля опций и количество', () => {
  assert.match(код, /const ПОЛЕ = 'input\.opt-in\[type="text"\], #opt-qty';/);
  assert.match(код, /addEventListener\('focusin', /);
});

test('уход со страницы снимает с родителя всё: слушатели, слой копии, сдвиг шапки', () => {
  const тело = код.match(/function снять\(\) \{([\s\S]*?)\n  \}/)?.[1] || '';
  for (const ч of ["removeEventListener('scroll'", "removeEventListener('resize'", "removeEventListener('focusin'", 'слой.remove()', 'шапкаСдвиг(0)']) {
    assert.ok(тело.includes(ч), 'снять(): ' + ч);
  }
});

// ── проводка в конструкторе ───────────────────────────────────────────────────────────

test('конструктор включает модуль после сборки панели (нужны поля и «Оформить заказ»)', () => {
  assert.match(app, /import \{ включитьЛипкийМакет \} from '\.\/MobileSticky\.js\?v=[\w-]+';/);
  const старт = app.match(/\n  async start\(\)\s*\{([\s\S]*?)\n  \}/)[1];
  const панель = старт.indexOf('this.buildPanel();');
  const включение = старт.indexOf('включитьЛипкийМакет(this)');
  assert.ok(панель >= 0 && включение > панель, 'после buildPanel()');
  const т = app.match(/core\/FontListNav\.js\?v=([\w-]+)/)?.[1];
  assert.equal(app.match(/\.\/MobileSticky\.js\?v=([\w-]+)/)?.[1], т, 'новый модуль — с токеном выкладки');
  assert.equal(код.match(/core\/StickyMath\.js\?v=([\w-]+)/)?.[1], т);
});
