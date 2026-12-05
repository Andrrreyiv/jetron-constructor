// Поведение закреплённого макета на заглушках страницы (ревью 05.12: склейку проверяли только
// поиском по исходнику). Заглушки повторяют замер живой 3443: шапка темы САМА fixed 54 px с классом
// is-jtn2-sticky, меню темы — класс jmx-menu-open на body, окна конструктора — .order-overlay в body
// рамки, клавиатура — visualViewport. Кадры (requestAnimationFrame) крутим руками.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { включитьЛипкийМакет } from '../src/js/ui/MobileSticky.js';

// ── заглушки ──────────────────────────────────────────────────────────────────────────

function стиль() {
  const важные = new Map();
  const с = {
    setProperty(k, v, p = '') { важные.set(k, { v: String(v), p }); },
    removeProperty(k) { важные.delete(k); },
    getPropertyValue(k) { return важные.get(k)?.v || ''; },
    getPropertyPriority(k) { return важные.get(k)?.p || ''; },
  };
  return с;
}
function слушатели() {
  const сп = new Map();
  return {
    addEventListener(т, ф) { if (!сп.has(т)) сп.set(т, new Set()); сп.get(т).add(ф); },
    removeEventListener(т, ф) { сп.get(т)?.delete(ф); },
    сколько(т) { return сп.get(т)?.size || 0; },
    отправить(т, e = {}) { for (const ф of [...(сп.get(т) || [])]) ф(e); },
  };
}
function классы(...исх) {
  const s = new Set(исх);
  return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c) };
}
const прямоуг = (top, height, left = 0, width = 375) => ({ top, bottom: top + height, height, left, right: left + width, width });

function сцена({ верхРамки = -300, высотаЭкрана = 812, ширина = 375, видимая = null, offsetTop = 0 } = {}) {
  const кадры = [];
  const рисунков = { n: 0 };
  // ── родительская страница ──
  const шапка = { classList: классы('jtn2-header', 'is-jtn2-sticky'), style: стиль(), getBoundingClientRect: () => прямоуг(0, 54) };
  const созданные = [];
  const все = [];
  const пд = {
    body: { classList: классы(), append(e) { созданные.push(e); } },
    createElement(тег) {
      const e = { тег, style: {}, dataset: {}, setAttribute() {}, append() {}, remove() { e.удалён = true; }, ...слушатели() };
      if (тег === 'canvas') { e.width = 0; e.height = 0; e.getContext = () => ({ fillRect() {}, drawImage() { рисунков.n++; }, set fillStyle(v) {} }); }
      все.push(e);
      return e;
    },
    querySelector(s) {
      if (s === '.jtn2-header.is-jtn2-sticky') return шапка.classList.contains('is-jtn2-sticky') ? шапка : null;
      if (s === '.jtn2-header') return шапка;
      return null;
    },
  };
  const вв = { height: видимая ?? высотаЭкрана, offsetTop, ...слушатели() };
  const прокрутки = [];
  const родитель = {
    document: пд, innerHeight: высотаЭкрана, innerWidth: ширина, devicePixelRatio: 2, scrollY: 1000, visualViewport: вв,
    requestAnimationFrame(ф) { кадры.push(ф); return кадры.length; },
    cancelAnimationFrame() {},
    scrollTo(o) { прокрутки.push(o); родитель.scrollY = o.top; },
    matchMedia: () => ({ matches: false }),
    MutationObserver: class { constructor(ф) { this.ф = ф; родитель.наблюдатели.push(this); } observe() {} disconnect() { this.отключён = true; } },
    наблюдатели: [],
    ...слушатели(),
  };
  // ── рамка конструктора ──
  const сост = { верхРамки, ширина };
  const холст = (top) => ({ width: 670, height: 654, getBoundingClientRect: () => прямоуг(top, 327, 20, 335) });
  const холсты = [холст(82)];
  const подписки = [];
  const fabric = (х) => ({ on(т, ф) { подписки.push({ х, т, ф }); }, lowerCanvasEl: х });
  const views = { getBoundingClientRect: () => прямоуг(35, 360), querySelectorAll: (s) => (s === 'canvas.lower-canvas' ? холсты : []) };
  const заказ = { getBoundingClientRect: () => прямоуг(1514, 53) };
  const д = {
    body: {}, documentElement: { scrollHeight: 1600 }, activeElement: null, окно: null,
    getElementById: (id) => ({ views, 'order-btn': заказ, stage: { getBoundingClientRect: () => прямоуг(16, 637, 4, 367) } }[id] || null),
    querySelector: (s) => (s === '.order-overlay' ? д.окноЗаказа : null), окноЗаказа: null,
    ...слушатели(),
  };
  const app = { views: new Map([['front', { canvas: fabric(холсты[0]) }]]) };
  const окно = {
    parent: родитель, document: д,
    frameElement: { getBoundingClientRect: () => прямоуг(сост.верхРамки, 1600, 0, сост.ширина) },
    matchMedia: () => ({ matches: ширина <= 900, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ backgroundColor: 'rgb(255, 255, 255)' }),
    MutationObserver: class { constructor(ф) { this.ф = ф; } observe() {} disconnect() {} },
    ResizeObserver: class { constructor(ф) { окно.поРазмеру = ф; } observe(э) { окно.следим = э; } disconnect() { окно.поРазмеру = null; } },
    ...слушатели(),
  };
  const л = включитьЛипкийМакет(app, окно);
  const крутить = () => { while (кадры.length) кадры.shift()(); };
  const слой = созданные.find((e) => e.тег === 'div');
  const копия = все.find((e) => e.тег === 'canvas');
  return { л, крутить, кадры, копия, сост, шапка, пд, родитель, вв, д, окно, app, слой, рисунков, холсты, холст, подписки, fabric, прокрутки };
}
const сдвигШапки = (с) => с.шапка.style.getPropertyValue('transform');

// ── закрепление и шапка ───────────────────────────────────────────────────────────────

test('макет ушёл за верх — копия видна, шапка спрятана сдвигом с !important', () => {
  const с = сцена({ верхРамки: -300 }); // верх холста −218
  с.крутить();
  assert.equal(с.слой.style.display, 'block');
  assert.equal(сдвигШапки(с), 'translateY(-54px)');
  assert.equal(с.шапка.style.getPropertyPriority('transform'), 'important');
});

test('макет подъехал к шапке — шапку подталкивает, копии нет', () => {
  const с = сцена({ верхРамки: -52 }); // верх холста 30 → толкнуть на 24
  с.крутить();
  assert.equal(сдвигШапки(с), 'translateY(-24px)');
  assert.notEqual(с.слой.style.display, 'block');
});

test('тема открепила шапку — наш сдвиг снят сразу', () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  с.шапка.classList.remove('is-jtn2-sticky');
  с.л.обновить();
  assert.equal(сдвигШапки(с), '');
});

test('сдвиг шапки стёр кто-то другой — следующим обновлением ставим заново', () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  с.шапка.style.removeProperty('transform');
  с.л.обновить();
  assert.equal(сдвигШапки(с), 'translateY(-54px)');
  с.шапка.style.setProperty('transform', 'translateY(-54px)'); // то же число, но без !important
  с.л.обновить();
  assert.equal(с.шапка.style.getPropertyPriority('transform'), 'important');
});

test('открыто меню темы — шапка на месте, закрыли — снова спрятана', () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  с.пд.body.classList.add('jmx-menu-open');
  с.л.обновить();
  assert.equal(сдвигШапки(с), '');
  с.пд.body.classList.remove('jmx-menu-open');
  с.л.обновить();
  assert.equal(сдвигШапки(с), 'translateY(-54px)');
});

// Ревью 05.12 (подтверждено по коду _mountOverlay): окно меряет шапку в момент открытия; вернём
// шапку следующим кадром — она ляжет на заголовок окна с крестиком. Пока окно открыто — не трогаем.
test('открыто окно заказа — копии нет, а шапку НЕ возвращаем (окно стоит по её текущему месту)', () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  с.д.окноЗаказа = {};
  с.л.обновить();
  assert.notEqual(с.слой.style.display, 'block');
  assert.equal(сдвигШапки(с), 'translateY(-54px)', 'шапка осталась там, где была при открытии окна');
  с.д.окноЗаказа = null;
  с.л.обновить();
  assert.equal(с.слой.style.display, 'block');
});

// ── размеры экрана ────────────────────────────────────────────────────────────────────

test('альбомная ориентация: макет выше 60 % экрана — не закрепляем и шапку не трогаем', () => {
  const с = сцена({ верхРамки: -300, высотаЭкрана: 375, ширина: 812 }); // 812 ≤ 900 — раскладка «узкая»
  с.крутить();
  assert.notEqual(с.слой.style.display, 'block');
  assert.equal(сдвигШапки(с), '');
});

test('клавиатура ужала окно (старый Android) — это не альбом, копия остаётся', () => {
  const с = сцена({ верхРамки: -300, высотаЭкрана: 667 });
  с.крутить();
  с.родитель.innerHeight = 380;
  с.вв.height = 380;
  с.л.обновить();
  assert.equal(с.слой.style.display, 'block');
});

test('поворот телефона в альбом — закрепление снимается, шапка на месте', () => {
  const с = сцена({ верхРамки: -300, высотаЭкрана: 812 });
  с.крутить();
  с.родитель.innerWidth = 812;
  с.родитель.innerHeight = 375;
  с.л.обновить();
  assert.notEqual(с.слой.style.display, 'block');
  assert.equal(сдвигШапки(с), '');
});

test('маленький экран с клавиатурой: копия ужимается, поле встаёт под ней над клавиатурой', () => {
  const с = сцена({ верхРамки: -300, высотаЭкрана: 667, видимая: 330 });
  const поле = { matches: (s) => s.includes('opt-in'), isConnected: true, getBoundingClientRect: () => прямоуг(900, 46) };
  с.д.activeElement = поле;
  с.крутить();
  assert.equal(с.слой.style.height, '268px', '330 − 46 − 16');
  с.д.отправить('focusin', { target: поле });
  const цель = с.прокрутки.at(-1).top;
  // поле в окне: −300 + 900 = 600 → встать на 268 + 8 = 276 → прокрутка +324
  assert.equal(цель, 1000 + 600 - 276);
});

test('над клавиатурой совсем мало места — копию не показываем, поле важнее', () => {
  const с = сцена({ верхРамки: -300, высотаЭкрана: 667, видимая: 170 }); // 170 − 46 − 16 = 108 < 40 % от 327
  с.д.activeElement = { matches: (s) => s.includes('opt-in'), isConnected: true, getBoundingClientRect: () => прямоуг(900, 46) };
  с.крутить();
  assert.notEqual(с.слой.style.display, 'block');
});

test('поле количества (#opt-qty, type=number) тоже подводится под макет', () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  const кол = { matches: (s) => s.split(',').some((x) => x.trim() === '#opt-qty'), isConnected: true, getBoundingClientRect: () => прямоуг(1400, 46) };
  с.д.отправить('focusin', { target: кол });
  assert.equal(с.прокрутки.length, 1);
});

// iOS: при открытой клавиатуре видимая область сдвинута внутри страницы (offsetTop > 0),
// а fixed привязан к странице — без поправки копия уехала бы за верх видимого.
test('видимая область сдвинута (iOS, offsetTop) — копия держится у её верха', () => {
  const с = сцена({ верхРамки: -300, offsetTop: 120 });
  с.крутить();
  assert.equal(с.слой.style.transform, 'translateY(120px)');
  assert.equal(с.вв.сколько('scroll'), 1, 'сдвиг видимой области приходит событием scroll у visualViewport');
});

// ── клавиатура и фокус ────────────────────────────────────────────────────────────────

test('переходы фокуса подряд не плодят слушателей видимой области', () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  const до = с.вв.сколько('resize');
  const поле = (y) => ({ matches: (s) => s.includes('opt-in'), isConnected: true, getBoundingClientRect: () => прямоуг(y, 46) });
  for (const y of [900, 960, 1020]) с.д.отправить('focusin', { target: поле(y) });
  assert.equal(с.вв.сколько('resize'), до);
});

test('клавиатура выехала вскоре после фокуса — поле подводится ещё раз; через секунду — нет', async () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  const поле = { matches: (s) => s.includes('opt-in'), isConnected: true, getBoundingClientRect: () => прямоуг(900, 46) };
  const настоящее = Date.now;
  let сейчас = настоящее();
  Date.now = () => сейчас;
  try {
    с.д.отправить('focusin', { target: поле });
    const после = с.прокрутки.length;
    с.вв.отправить('resize');
    await new Promise((r) => setTimeout(r, 200)); // 120 мс после клавиатуры, до повтора на 350 мс
    assert.equal(с.прокрутки.length, после + 1, 'подвели после выезда клавиатуры');
    сейчас += 1500;
    с.вв.отправить('resize');
    await new Promise((r) => setTimeout(r, 300)); // повтор на 350 мс уже прошёл
    assert.equal(с.прокрутки.length, после + 2, 'только повтор на 350 мс — прокрутку человека не перебиваем');
  } finally {
    Date.now = настоящее;
  }
});

// ── холсты ────────────────────────────────────────────────────────────────────────────

test('рамка стала шире без перерисовки Fabric — холст копии под новый размер', () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  assert.equal(с.копия.width, 750);
  с.сост.ширина = 390;
  с.л.обновить();
  assert.equal(с.слой.style.width, '390px');
  assert.equal(с.копия.width, 780, 'dpr 2');
});

test('холст пересоздан (поворот, смена модели) — копия перерисована сразу, без события Fabric', () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  const было = с.рисунков.n;
  const новый = с.холст(82);
  с.холсты[0] = новый;
  с.app.views.set('front', { canvas: с.fabric(новый) });
  с.л.обновить();
  assert.ok(с.рисунков.n > было, 'новый холст подписан — копия помечена к перерисовке');
});

// ── свайп по копии ────────────────────────────────────────────────────────────────────

const касание = (y, { cancelable = true, пальцев = 1 } = {}) => {
  const e = { touches: Array.from({ length: пальцев }, () => ({ clientY: y })), cancelable, отменено: false };
  e.preventDefault = () => { e.отменено = true; };
  return e;
};

test('свайп вниз: жест наш с первого пикселя (иначе родная прокрутка его перехватит), возврат один раз', () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  с.слой.отправить('touchstart', касание(100));
  const первый = касание(102);
  с.слой.отправить('touchmove', первый);
  assert.equal(первый.отменено, true, 'на 2 px уже отменяем — iOS шлёт первое движение рано');
  assert.equal(с.прокрутки.length, 0, 'но форму ещё не возвращаем');
  с.слой.отправить('touchmove', касание(115));
  с.слой.отправить('touchmove', касание(140));
  assert.equal(с.прокрутки.length, 1, 'возврат запускается один раз');
  assert.equal(с.прокрутки[0].behavior, 'smooth');
});

test('свайп: «уменьшить движение» — без плавной прокрутки; прерванное касание не доигрывается', () => {
  const с = сцена({ верхРамки: -300 });
  с.родитель.matchMedia = (q) => ({ matches: q === '(prefers-reduced-motion: reduce)' });
  с.крутить();
  с.слой.отправить('touchstart', касание(100));
  с.слой.отправить('touchmove', касание(120));
  assert.equal(с.прокрутки[0].behavior, 'auto');
  с.слой.отправить('touchstart', касание(100));
  с.слой.отправить('touchcancel', {});
  с.слой.отправить('touchmove', касание(140));
  assert.equal(с.прокрутки.length, 1, 'после touchcancel жест закончен');
});

test('свайп вверх, щипок двумя пальцами, неотменяемое движение — не наш жест', () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  с.слой.отправить('touchstart', касание(100));
  const вверх = касание(97);
  с.слой.отправить('touchmove', вверх);
  с.слой.отправить('touchmove', касание(140));
  assert.equal(вверх.отменено, false);
  assert.equal(с.прокрутки.length, 0, 'начали вверх — дальше жест браузера');
  с.слой.отправить('touchstart', касание(100, { пальцев: 2 }));
  с.слой.отправить('touchmove', касание(140, { пальцев: 2 }));
  assert.equal(с.прокрутки.length, 0, 'щипок');
  с.слой.отправить('touchstart', касание(100));
  const поздно = касание(140, { cancelable: false });
  с.слой.отправить('touchmove', поздно);
  assert.equal(с.прокрутки.length, 0, 'браузер уже прокручивает — не спорим');
});

// ── снятие и bfcache ──────────────────────────────────────────────────────────────────

test('после снятия события Fabric и прокрутка ничего не делают, шапка на месте', () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  с.л.снять();
  assert.equal(сдвигШапки(с), '');
  for (const п of с.подписки) п.ф();
  с.л.обновить();
  с.крутить();
  assert.equal(сдвигШапки(с), '');
  assert.equal(с.слой.удалён, true);
  for (const т of ['resize', 'scroll']) assert.equal(с.вв.сколько(т), 0, 'visualViewport ' + т);
  assert.equal(с.родитель.сколько('scroll'), 0);
});

test('возврат из bfcache (pageshow persisted) — кадр, потерянный в кэше, не запирает обновления', () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  с.окно.отправить('pagehide', { persisted: true });
  assert.notEqual(с.слой.удалён, true, 'в bfcache ничего не снимаем');
  с.сост.верхРамки = 400; // вернулись — страница уже в другом месте
  с.родитель.отправить('scroll');
  с.кадры.length = 0; // запланированный кадр браузер выбросил вместе со страницей
  с.окно.отправить('pageshow', { persisted: true });
  с.крутить();
  assert.notEqual(с.слой.style.display, 'block', 'пересчитали по новому месту');
});

test('свернули опцию — конструктор стал короче без прокрутки страницы: копия уезжает сразу', () => {
  const с = сцена({ верхРамки: -300 });
  с.крутить();
  assert.equal(с.слой.style.transform, 'translateY(0px)');
  assert.equal(с.окно.следим, с.д.body);
  с.д.getElementById = ((исх) => (id) => (id === 'order-btn' ? { getBoundingClientRect: () => прямоуг(300, 53) } : исх(id)))(с.д.getElementById);
  с.окно.поРазмеру();
  с.крутить();
  // низ кнопки в окне: −300 + 353 = 53 → копия 327 уехала вверх на 274
  assert.equal(с.слой.style.transform, 'translateY(-274px)');
});

test('кнопка «Оформить заказ» скрыта (нулевой размер) — конец конструктора по высоте рамки', () => {
  const с = сцена({ верхРамки: -300 });
  с.д.getElementById = ((исх) => (id) => (id === 'order-btn' ? { getBoundingClientRect: () => прямоуг(0, 0) } : исх(id)))(с.д.getElementById);
  с.л.обновить();
  assert.equal(с.слой.style.display, 'block', 'а не «конструктор пролистан» из-за bottom = 0');
});
