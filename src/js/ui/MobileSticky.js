// Телефон: макет формы закреплён при прокрутке (ТЗ клиента 05.12, docs/ТЗ-мобильная-форма-2026-12-05.md).
//
// Конструктор стоит на странице 3443 в <iframe scrolling="no">, а скрипт страницы растягивает рамку на
// всю высоту: прокручивается СТРАНИЦА, и sticky/fixed внутри рамки к экрану телефона не привязать.
// Поэтому конструктор (тот же домен) ставит на родительской странице КОПИЮ макета: держит её вверху
// экрана, подталкивает закреплённую шапку темы, подводит поле ввода под макет, а свайп вниз по копии
// возвращает форму на место. Страницу и тему не правим. Расчёты — core/StickyMath.js, здесь только DOM.
import { липкийМакет, прокруткаКПолю, вернутьФорму } from '../core/StickyMath.js?v=20261205a';

const УЗКИЙ = '(max-width: 900px)';             // раскладка «макет над панелью» (stand.css)
const ПОЛЕ = 'input.opt-in[type="text"]';       // фамилия, номер, текст логотипа
const ЗАЗОР = 8;                                // между копией и полем ввода
// Тема (jetron-v2/mobile-fix-v2.js) закрепляет САМУ шапку: класс is-jtn2-sticky, position: fixed,
// высота 54, z-index 1; её контейнер .jtn2-sticky-portal — relative нулевой высоты внизу страницы,
// его не трогаем (transform сделал бы его опорой для fixed-шапки). Замер живой 3443, 05.12.
const ШАПКА_ЗАКРЕПЛЕНА = '.jtn2-header.is-jtn2-sticky';
const ШАПКА = '.jtn2-header';
const МЕНЮ_ОТКРЫТО = 'jmx-menu-open';           // меню темы держит прокрутку — шапку не трогаем
// Над страницей, но под шапкой (z 1), кнопкой «наверх» (1000) и баннером cookie (2147482000):
// у предков рамки своих слоёв нет, поэтому 0 достаточно (замер 05.12).
const СЛОЙ_Z = '0';
const СВАЙП = 8;                                // px вниз по копии — «тянут форму»
const ОКНО = '.order-overlay';                  // окно заказа и таблица размеров (внутри рамки)

/**
 * Включить закреплённый макет. Работает только в рамке на том же домене; вне рамки — null.
 * @param {{ views: Map<string, { canvas: { on: Function } }> }} app  конструктор (UniformApp)
 * @param {Window} окно  окно конструктора (для тестов — заглушка)
 * @returns {{ обновить: Function, снять: Function, слой: HTMLElement } | null}
 */
export function включитьЛипкийМакет(app, окно = window) {
  let родитель;
  let пд;
  try {
    родитель = окно.parent;
    if (!родитель || родитель === окно) return null;
    пд = родитель.document; // чужой домен — бросает SecurityError
    if (!пд || !пд.body) return null;
  } catch {
    return null;
  }
  const рамка = окно.frameElement;
  if (!рамка) return null;
  const д = окно.document;
  const узкий = окно.matchMedia(УЗКИЙ);

  const слой = пд.createElement('div');
  слой.setAttribute('aria-hidden', 'true');
  слой.dataset.jetronSticky = '';
  Object.assign(слой.style, {
    position: 'fixed', top: '0', left: '0', zIndex: СЛОЙ_Z, display: 'none',
    pointerEvents: 'none', willChange: 'transform', touchAction: 'pan-y',
  });
  const копия = пд.createElement('canvas');
  Object.assign(копия.style, { display: 'block', width: '100%', height: '100%' });
  слой.append(копия);
  пд.body.append(слой);

  let кадр = 0;
  let грязно = true;
  let видна = false;
  let сдвигСейчас = 0;
  let сдвинутая = null; // шапка, на которой стоит наш transform
  const подписаны = new WeakSet();

  // translate не меняет высоту прямоугольника — меряем закреплённую шапку и со сдвигом.
  const высотаШапкиСейчас = () => {
    const ш = пд.querySelector(ШАПКА_ЗАКРЕПЛЕНА);
    return ш ? ш.getBoundingClientRect().height : 0;
  };

  // «От верха футболки до низа шорт» (клиент) — это холсты макета. Строка кнопок «SPACE / СКАЧАТЬ
  // МАКЕТ / В КАРТОЧКУ» над ними — HTML, в копию не попадает, и копия начиналась бы пустой полосой.
  // Координаты — в окне рамки. Холстов нет (ещё не построены) — весь #views.
  function областьМакета() {
    const views = д.getElementById('views');
    if (!views) return null;
    const холсты = [...views.querySelectorAll('canvas.lower-canvas')].map((х) => х.getBoundingClientRect()).filter((q) => q.width && q.height);
    if (!холсты.length) { const в = views.getBoundingClientRect(); return { top: в.top, bottom: в.bottom }; }
    return { top: Math.min(...холсты.map((q) => q.top)), bottom: Math.max(...холсты.map((q) => q.bottom)) };
  }

  function геометрия() {
    const в = областьМакета();
    if (!в) return null;
    const р = рамка.getBoundingClientRect();
    const заказ = д.getElementById('order-btn');
    const низ = заказ ? заказ.getBoundingClientRect().bottom : д.documentElement.scrollHeight;
    // Копия на всю ширину рамки: уже — и по бокам мелькает страница, что едет под ней (снимок 05.12).
    return {
      левый: р.left, ширина: р.width,
      верхМакета: р.top + в.top, высотаМакета: в.bottom - в.top,
      низКонструктора: р.top + низ, высотаШапки: высотаШапкиСейчас(),
    };
  }

  // Холсты пересоздаются при смене модели (buildViews) — подписываемся на новые при каждом обновлении.
  function подписаться() {
    for (const [, вид] of app.views || []) {
      const холст = вид && вид.canvas;
      if (холст && холст.on && !подписаны.has(холст)) {
        холст.on('after:render', () => { грязно = true; запланировать(); });
        подписаны.add(холст);
      }
    }
  }

  function перерисовать(г) {
    const views = д.getElementById('views');
    if (!views) return;
    const dpr = родитель.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(г.ширина * dpr));
    const h = Math.max(1, Math.round(г.высотаМакета * dpr));
    if (копия.width !== w || копия.height !== h) { копия.width = w; копия.height = h; }
    const ctx = копия.getContext('2d');
    const залить = (цвет, запасной) => (цвет && цвет !== 'rgba(0, 0, 0, 0)' && цвет !== 'transparent' ? цвет : запасной);
    // Как на экране: фон страницы конструктора, на нём карточка сцены, на ней макет. Координаты
    // в рамке: её левый край — 0, по вертикали отсчёт от верха макета.
    const фонСтраницы = окно.getComputedStyle(д.body).backgroundColor;
    ctx.fillStyle = залить(фонСтраницы, '#ffffff');
    ctx.fillRect(0, 0, w, h);
    const сцена = д.getElementById('stage');
    if (сцена) {
      const с = сцена.getBoundingClientRect();
      ctx.fillStyle = залить(окно.getComputedStyle(сцена).backgroundColor, '#ffffff');
      ctx.fillRect(с.left * dpr, 0, с.width * dpr, h);
    }
    const в = областьМакета();
    for (const холст of views.querySelectorAll('canvas.lower-canvas')) {
      if (!холст.width || !холст.height) continue; // drawImage бросает на холсте нулевого размера
      const q = холст.getBoundingClientRect();
      ctx.drawImage(холст, q.left * dpr, (q.top - в.top) * dpr, q.width * dpr, q.height * dpr);
    }
    грязно = false;
  }

  function шапкаСдвиг(px) {
    const ш = пд.querySelector(ШАПКА_ЗАКРЕПЛЕНА);
    if (!ш || пд.body.classList.contains(МЕНЮ_ОТКРЫТО)) px = 0; // меню темы считает шапку на месте
    // Тема открепила шапку (вернула в поток) — наш сдвиг с неё снимаем, иначе она уедет вверх в потоке.
    if (сдвинутая && сдвинутая !== ш) { сдвинутая.style.removeProperty('transform'); сдвинутая = null; сдвигСейчас = 0; }
    if (!ш || px === сдвигСейчас) return;
    // Тема держит у закреплённой шапки transform своим !important (замер 05.12: обычный inline
    // вычислялся в none, шапка стояла) — перебиваем только inline !important.
    if (px) ш.style.setProperty('transform', `translateY(${-px}px)`, 'important');
    else ш.style.removeProperty('transform');
    сдвинутая = px ? ш : null;
    сдвигСейчас = px;
  }

  function обновить() {
    кадр = 0;
    подписаться();
    // Открыто окно конструктора — копия над страницей закрыла бы ему верх: прячем, шапку на место.
    const г = узкий.matches && !д.querySelector(ОКНО) ? геометрия() : null;
    const с = г ? липкийМакет(г) : { видна: false, верх: 0, сдвигШапки: 0 };
    шапкаСдвиг(Math.round(с.сдвигШапки));
    if (!с.видна) {
      if (видна) { слой.style.display = 'none'; слой.style.pointerEvents = 'none'; видна = false; }
      return;
    }
    Object.assign(слой.style, {
      left: `${г.левый}px`, width: `${г.ширина}px`, height: `${г.высотаМакета}px`,
      transform: `translateY(${с.верх}px)`, display: 'block', pointerEvents: 'auto',
    });
    if (!видна || грязно) перерисовать(г);
    видна = true;
  }

  function запланировать() {
    if (!кадр) кадр = родитель.requestAnimationFrame(обновить);
  }

  // ── поле ввода сразу под макетом (клавиатура открывается позже фокуса и двигает страницу сама) ──
  let ждёмКлавиатуру = 0;
  function подвести(поле) {
    if (!узкий.matches || !поле.isConnected) return;
    const г = геометрия();
    if (!г) return;
    const верхПоля = рамка.getBoundingClientRect().top + поле.getBoundingClientRect().top;
    const цель = прокруткаКПолю({ прокрутка: родитель.scrollY, верхПоля, высотаМакета: г.высотаМакета, зазор: ЗАЗОР });
    if (Math.abs(цель - родитель.scrollY) > 1) родитель.scrollTo({ top: цель, behavior: 'auto' });
  }
  // Браузер после focusin сам ставит поле по центру экрана, а телефон ещё двигает страницу, когда
  // выезжает клавиатура: наше первое подведение может быть перебито — повторяем, когда всё встало.
  function приФокусе(e) {
    const поле = e.target;
    if (!поле || !поле.matches || !поле.matches(ПОЛЕ)) return;
    подвести(поле);
    const ещё = () => подвести(поле);
    const послеКлавиатуры = () => setTimeout(ещё, 120);
    const вв = родитель.visualViewport;
    if (вв) {
      вв.addEventListener('resize', послеКлавиатуры, { once: true });
      clearTimeout(ждёмКлавиатуру);
      ждёмКлавиатуру = setTimeout(() => вв.removeEventListener('resize', послеКлавиатуры), 900);
    }
    setTimeout(ещё, 350);
  }

  // ── свайп вниз по копии: форма встаёт на своё место, появляется шапка; вверх — обычная прокрутка ──
  let y0 = null;
  let потянули = false;
  const касание = (e) => { y0 = e.touches[0].clientY; потянули = false; };
  const тянут = (e) => {
    if (y0 === null) return;
    if (потянули) { e.preventDefault(); return; }
    if (e.touches[0].clientY - y0 <= СВАЙП) return;
    e.preventDefault();
    потянули = true;
    const г = геометрия();
    if (!г) return;
    const шапка = пд.querySelector(ШАПКА);
    const высотаШапки = шапка ? шапка.getBoundingClientRect().height : 0;
    родитель.scrollTo({ top: вернутьФорму({ прокрутка: родитель.scrollY, верхМакета: г.верхМакета, высотаШапки, зазор: ЗАЗОР }), behavior: 'smooth' });
  };
  const отпустили = () => { y0 = null; };
  слой.addEventListener('touchstart', касание, { passive: true });
  слой.addEventListener('touchmove', тянут, { passive: false });
  слой.addEventListener('touchend', отпустили, { passive: true });

  const наПрокрутку = () => запланировать();
  родитель.addEventListener('scroll', наПрокрутку, { passive: true });
  родитель.addEventListener('resize', наПрокрутку, { passive: true });
  if (родитель.visualViewport) родитель.visualViewport.addEventListener('resize', наПрокрутку, { passive: true });
  if (узкий.addEventListener) узкий.addEventListener('change', наПрокрутку);
  д.addEventListener('focusin', приФокусе);
  // Окна добавляются прямо в body рамки — узнаём об их появлении и закрытии сразу, не по прокрутке.
  const окна = new окно.MutationObserver(запланировать);
  окна.observe(д.body, { childList: true });
  // Тема закрепляет и открепляет шапку классом, меню открывает классом на body — тоже сразу.
  const тема = new родитель.MutationObserver(запланировать);
  тема.observe(пд.body, { attributes: true, attributeFilter: ['class'] });
  const шапкаТемы = пд.querySelector(ШАПКА);
  if (шапкаТемы) тема.observe(шапкаТемы, { attributes: true, attributeFilter: ['class'] });

  function снять() {
    окна.disconnect();
    тема.disconnect();
    родитель.removeEventListener('scroll', наПрокрутку);
    родитель.removeEventListener('resize', наПрокрутку);
    if (родитель.visualViewport) родитель.visualViewport.removeEventListener('resize', наПрокрутку);
    if (узкий.removeEventListener) узкий.removeEventListener('change', наПрокрутку);
    д.removeEventListener('focusin', приФокусе);
    if (кадр) родитель.cancelAnimationFrame(кадр);
    кадр = 0;
    шапкаСдвиг(0);
    слой.remove();
  }
  // Назад из корзины браузер может вернуть страницу из bfcache без перезапуска скриптов —
  // тогда всё должно остаться на месте. Снимаем только при настоящем уходе.
  окно.addEventListener('pagehide', (e) => { if (!e.persisted) снять(); });

  запланировать();
  return { обновить, снять, слой };
}
