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
  assert.match(код, /import \{ липкийМакет, прокруткаКПолю, вернутьФорму \} from '\.\.\/core\/StickyMath\.js\?v=[\w-]+';/);
  for (const ф of ['липкийМакет(', 'прокруткаКПолю(', 'вернутьФорму(']) assert.ok(код.includes(ф), ф);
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

test('шапку темы двигаем только когда её меню закрыто', () => {
  assert.match(код, /const ПОРТАЛ = '\.jtn2-sticky-portal';/);
  assert.match(код, /classList\.contains\(МЕНЮ_ОТКРЫТО\)/);
  assert.match(код, /const МЕНЮ_ОТКРЫТО = 'jmx-menu-open';/);
});

test('копия ниже шапки темы и рисуется с нижнего холста Fabric', () => {
  const z = Number(код.match(/const СЛОЙ_Z = '(\d+)';/)?.[1]);
  assert.ok(z > 0 && z < 2147482000, 'шапка темы — 2147482000, копия под ней');
  assert.match(код, /canvas\.lower-canvas/);
  assert.match(код, /drawImage\(/);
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

test('поля, которые подводим под макет: все текстовые поля опций', () => {
  assert.match(код, /const ПОЛЕ = 'input\.opt-in\[type="text"\]';/);
  assert.match(код, /addEventListener\('focusin', /);
});

test('уход со страницы снимает с родителя всё: слушатели, слой копии, сдвиг шапки', () => {
  assert.match(код, /окно\.addEventListener\('pagehide', снять/);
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
