// Телефон: макет формы закреплён при прокрутке (ТЗ клиента 05.12, docs/ТЗ-мобильная-форма-2026-12-05.md).
//
// Конструктор стоит на странице 3443 в <iframe scrolling="no">, а скрипт страницы растягивает рамку на
// всю высоту: прокручивается СТРАНИЦА, и sticky/fixed внутри рамки к экрану телефона не привязать.
// Поэтому конструктор (тот же домен) ставит на родительской странице КОПИЮ макета: держит её вверху
// экрана, подталкивает закреплённую шапку темы, подводит поле ввода под макет, а свайп вниз по копии
// возвращает форму на место. Страницу и тему не правим. Расчёты — core/StickyMath.js, здесь только DOM.
import { липкийМакет, прокруткаКПолю, вернутьФорму, местоДляМакета } from '../core/StickyMath.js?v=20261205a';

const УЗКИЙ = '(max-width: 900px)';             // раскладка «макет над панелью» (stand.css)
const ПОЛЕ = 'input.opt-in[type="text"], #opt-qty'; // фамилия, номер, текст логотипа, количество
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
// Телефон боком (и планшет): макет занял бы больше 60 % экрана — под ним не осталось бы настроек.
const ДОЛЯ_ЭКРАНА = 0.6;
// Клавиатура: копия ужимается, чтобы поле влезло над клавиатурой, но мельче 40 % — уже не макет.
const МЕЛКО = 0.4;
const КЛАВИАТУРА_МС = 1000;                     // столько после фокуса ждём выезда клавиатуры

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
  const вв = родитель.visualViewport || null;

  const слой = пд.createElement('div');
  слой.setAttribute('aria-hidden', 'true');
  слой.dataset.jetronSticky = '';
  Object.assign(слой.style, {
    position: 'fixed', top: '0', left: '0', zIndex: СЛОЙ_Z, display: 'none',
    pointerEvents: 'none', willChange: 'transform', touchAction: 'pan-y',
  });
  // Высота копии меняется (клавиатура) — холст держит пропорцию макета и встаёт по центру слоя.
  const копия = пд.createElement('canvas');
  Object.assign(копия.style, { display: 'block', height: '100%', width: 'auto', margin: '0 auto' });
  слой.append(копия);
  пд.body.append(слой);

  let снято = false;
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

  // Высота экрана без клавиатуры: на старых Android клавиатура ужимает и само окно — это не альбом.
  // Запоминаем наибольшую при той же ширине; повернули телефон — считаем заново.
  let ширинаЭкрана = null;
  let высотаЭкрана = 0;
  function экран() {
    if (родитель.innerWidth !== ширинаЭкрана) { ширинаЭкрана = родитель.innerWidth; высотаЭкрана = 0; }
    высотаЭкрана = Math.max(высотаЭкрана, родитель.innerHeight || 0);
    return высотаЭкрана;
  }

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

  // Координаты — в ВИДИМОЙ области: на iPhone с клавиатурой она сдвинута внутри окна (offsetTop),
  // а fixed привязан к окну, поэтому копию ставим на «сверху» ниже.
  function геометрия() {
    const в = областьМакета();
    if (!в) return null;
    const р = рамка.getBoundingClientRect();
    const заказ = д.getElementById('order-btn');
    const кнопка = заказ ? заказ.getBoundingClientRect() : null;
    // Скрытая кнопка даёт нулевой прямоугольник (bottom 0) — тогда конец конструктора по его высоте.
    const низ = кнопка && кнопка.height ? кнопка.bottom : д.documentElement.scrollHeight;
    const сверху = (вв && вв.offsetTop) || 0;
    // Копия на всю ширину рамки: уже — и по бокам мелькает страница, что едет под ней (снимок 05.12).
    return {
      левый: р.left, ширина: р.width, сверху,
      верхМакета: р.top + в.top - сверху, высотаМакета: в.bottom - в.top,
      низКонструктора: р.top + низ - сверху, высотаШапки: высотаШапкиСейчас(),
    };
  }

  function активноеПоле() {
    const а = д.activeElement;
    if (!а || !а.matches || !а.matches(ПОЛЕ)) return null;
    return !д.hasFocus || д.hasFocus() ? а : null;
  }

  // Полный размер, пока над клавиатурой помещаются макет и поле; иначе ужимаем — поле, в которое
  // печатают, важнее (ревью 05.12: iPhone SE). Клавиатуры нет — видимая высота большая, размер полный.
  function высотаКопии(г, поле = активноеПоле()) {
    if (!поле || !вв) return г.высотаМакета;
    const м = местоДляМакета({ видимаяВысота: вв.height, высотаПоля: поле.getBoundingClientRect().height, высотаМакета: г.высотаМакета, зазор: ЗАЗОР });
    return м >= г.высотаМакета * МЕЛКО ? м : 0;
  }

  const закреплять = (г) => узкий.matches && г.высотаМакета <= экран() * ДОЛЯ_ЭКРАНА;

  // Холсты пересоздаются при смене модели (buildViews) — подписываемся на новые при каждом обновлении.
  // Новый холст уже нарисован, а его after:render мы пропустили — помечаем копию сразу.
  function подписаться() {
    for (const [, вид] of app.views || []) {
      const холст = вид && вид.canvas;
      if (холст && холст.on && !подписаны.has(холст)) {
        холст.on('after:render', () => { грязно = true; запланировать(); });
        подписаны.add(холст);
        грязно = true;
      }
    }
  }

  const dpr = () => родитель.devicePixelRatio || 1;
  const размерКопии = (г) => ({ w: Math.max(1, Math.round(г.ширина * dpr())), h: Math.max(1, Math.round(г.высотаМакета * dpr())) });

  function перерисовать(г) {
    const views = д.getElementById('views');
    if (!views) return;
    const k = dpr();
    const { w, h } = размерКопии(г);
    if (копия.width !== w || копия.height !== h) { копия.width = w; копия.height = h; }
    const ctx = копия.getContext('2d');
    const залить = (цвет, запасной) => (цвет && цвет !== 'rgba(0, 0, 0, 0)' && цвет !== 'transparent' ? цвет : запасной);
    // Как на экране: фон страницы конструктора, на нём карточка сцены, на ней макет. Координаты
    // в рамке: её левый край — 0, по вертикали отсчёт от верха макета.
    const фонСтраницы = залить(окно.getComputedStyle(д.body).backgroundColor, '#ffffff');
    слой.style.background = фонСтраницы; // поля по бокам ужатой копии
    ctx.fillStyle = фонСтраницы;
    ctx.fillRect(0, 0, w, h);
    const сцена = д.getElementById('stage');
    if (сцена) {
      const с = сцена.getBoundingClientRect();
      ctx.fillStyle = залить(окно.getComputedStyle(сцена).backgroundColor, '#ffffff');
      ctx.fillRect(с.left * k, 0, с.width * k, h);
    }
    const в = областьМакета();
    for (const холст of views.querySelectorAll('canvas.lower-canvas')) {
      if (!холст.width || !холст.height) continue; // drawImage бросает на холсте нулевого размера
      const q = холст.getBoundingClientRect();
      ctx.drawImage(холст, q.left * k, (q.top - в.top) * k, q.width * k, q.height * k);
    }
    грязно = false;
  }

  function шапкаСдвиг(px) {
    const ш = пд.querySelector(ШАПКА_ЗАКРЕПЛЕНА);
    if (!ш || пд.body.classList.contains(МЕНЮ_ОТКРЫТО)) px = 0; // меню темы считает шапку на месте
    // Тема открепила шапку (вернула в поток) — наш сдвиг с неё снимаем, иначе она уедет вверх в потоке.
    if (сдвинутая && сдвинутая !== ш) { сдвинутая.style.removeProperty('transform'); сдвинутая = null; }
    сдвигСейчас = px;
    if (!ш) return;
    if (!px) {
      if (сдвинутая) { ш.style.removeProperty('transform'); сдвинутая = null; }
      return;
    }
    // Тема держит у закреплённой шапки transform своим !important (замер 05.12: обычный inline
    // вычислялся в none, шапка стояла) — перебиваем только inline !important. Сверяем со стилем на
    // самой шапке, а не с запомненным числом: перепишет его кто-то ещё — поставим заново.
    const ст = ш.style;
    if (ст.getPropertyValue('transform') !== `translateY(${-px}px)` || ст.getPropertyPriority('transform') !== 'important') {
      ш.style.setProperty('transform', `translateY(${-px}px)`, 'important');
    }
    сдвинутая = ш;
  }

  function спрятать() {
    if (видна) { слой.style.display = 'none'; слой.style.pointerEvents = 'none'; видна = false; }
  }

  function обновить() {
    кадр = 0;
    if (снято) return;
    подписаться();
    // Открыто окно конструктора — копия над страницей закрыла бы ему верх: прячем. Шапку оставляем,
    // где была: окно встало под неё по её месту в момент открытия (_mountOverlay), а вернём её —
    // ляжет на заголовок окна с крестиком (ревью 05.12).
    if (д.querySelector(ОКНО)) { шапкаСдвиг(сдвигСейчас); спрятать(); return; }
    const г = узкий.matches ? геометрия() : null;
    const высота = г && закреплять(г) ? высотаКопии(г) : 0;
    const с = высота ? липкийМакет({ ...г, высотаМакета: высота }) : { видна: false, верх: 0, сдвигШапки: 0 };
    шапкаСдвиг(Math.round(с.сдвигШапки));
    if (!с.видна) { спрятать(); return; }
    Object.assign(слой.style, {
      left: `${г.левый}px`, width: `${г.ширина}px`, height: `${высота}px`,
      transform: `translateY(${с.верх + г.сверху}px)`, display: 'block', pointerEvents: 'auto',
    });
    const { w, h } = размерКопии(г);
    if (!видна || грязно || копия.width !== w || копия.height !== h) перерисовать(г);
    видна = true;
  }

  function запланировать() {
    if (!снято && !кадр) кадр = родитель.requestAnimationFrame(обновить);
  }

  // ── поле ввода сразу под макетом (клавиатура открывается позже фокуса и двигает страницу сама) ──
  function подвести(поле) {
    if (снято || !поле.isConnected || !узкий.matches) return;
    const г = геометрия();
    if (!г || !закреплять(г)) return;
    const высота = высотаКопии(г, поле);
    if (!высота) return;
    const верхПоля = рамка.getBoundingClientRect().top + поле.getBoundingClientRect().top - г.сверху;
    const цель = прокруткаКПолю({ прокрутка: родитель.scrollY, верхПоля, высотаМакета: высота, зазор: ЗАЗОР });
    if (Math.abs(цель - родитель.scrollY) > 1) родитель.scrollTo({ top: цель, behavior: 'auto' });
  }
  // Браузер после focusin сам ставит поле по центру экрана, а телефон ещё двигает страницу, когда
  // выезжает клавиатура: наше первое подведение может быть перебито — повторяем, когда всё встало.
  let фокус = null;
  let когдаФокус = 0;
  function приФокусе(e) {
    const поле = e.target;
    if (!поле || !поле.matches || !поле.matches(ПОЛЕ)) return;
    фокус = поле;
    когдаФокус = Date.now();
    подвести(поле);
    setTimeout(() => подвести(поле), 350);
  }
  // Один постоянный слушатель видимой области: клавиатура выехала (или сменила высоту) вскоре после
  // фокуса — подводим поле ещё раз; позже — это прокрутка самого человека, её не перебиваем.
  const наВидимуюОбласть = () => {
    запланировать();
    if (фокус && Date.now() - когдаФокус < КЛАВИАТУРА_МС) { const поле = фокус; setTimeout(() => подвести(поле), 120); }
  };

  // ── свайп вниз по копии: форма встаёт на своё место, появляется шапка; вверх — обычная прокрутка ──
  // Решаем по ПЕРВОМУ движению: iOS отдаёт жест прокрутке уже на нём, ждать 8 px нельзя.
  let y0 = null;
  let наш = false;
  let вернули = false;
  const касание = (e) => { y0 = e.touches[0].clientY; наш = false; вернули = false; };
  const тянут = (e) => {
    if (y0 === null) return;
    if (e.touches.length !== 1) { y0 = null; return; } // щипок — жест браузера
    const dy = e.touches[0].clientY - y0;
    if (!наш) {
      if (!dy) return;
      if (dy < 0 || !e.cancelable) { y0 = null; return; } // вверх или прокрутка уже пошла — не спорим
      наш = true;
    }
    if (e.cancelable) e.preventDefault();
    if (вернули || dy <= СВАЙП) return;
    вернули = true;
    const г = геометрия();
    if (!г) return;
    const шапка = пд.querySelector(ШАПКА);
    const высотаШапки = шапка ? шапка.getBoundingClientRect().height : 0;
    const плавно = !(родитель.matchMedia && родитель.matchMedia('(prefers-reduced-motion: reduce)').matches);
    родитель.scrollTo({ top: вернутьФорму({ прокрутка: родитель.scrollY, верхМакета: г.верхМакета, высотаШапки, зазор: ЗАЗОР }), behavior: плавно ? 'smooth' : 'auto' });
  };
  const отпустили = () => { y0 = null; };
  слой.addEventListener('touchstart', касание, { passive: true });
  слой.addEventListener('touchmove', тянут, { passive: false });
  слой.addEventListener('touchend', отпустили, { passive: true });
  слой.addEventListener('touchcancel', отпустили, { passive: true });

  const наПрокрутку = () => запланировать();
  родитель.addEventListener('scroll', наПрокрутку, { passive: true });
  родитель.addEventListener('resize', наПрокрутку, { passive: true });
  if (вв) {
    вв.addEventListener('resize', наВидимуюОбласть, { passive: true });
    вв.addEventListener('scroll', наПрокрутку, { passive: true }); // iPhone: сдвиг при клавиатуре
  }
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
  // Раскрыли или свернули опцию — конструктор стал выше или ниже без прокрутки страницы.
  const размеры = окно.ResizeObserver ? new окно.ResizeObserver(запланировать) : null;
  if (размеры) размеры.observe(д.body);

  function снять() {
    снято = true;
    окна.disconnect();
    тема.disconnect();
    if (размеры) размеры.disconnect();
    родитель.removeEventListener('scroll', наПрокрутку);
    родитель.removeEventListener('resize', наПрокрутку);
    if (вв) { вв.removeEventListener('resize', наВидимуюОбласть); вв.removeEventListener('scroll', наПрокрутку); }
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
  // Вернулись из bfcache: запланированный до ухода кадр мог пропасть и запереть обновления.
  окно.addEventListener('pageshow', (e) => { if (e.persisted) { кадр = 0; запланировать(); } });

  запланировать();
  return { обновить, снять, слой };
}
