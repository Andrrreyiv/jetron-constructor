// Обёртка над Fabric.js v6 для стенда конструктора.
// Только браузерный слой (DOM + canvas) — не покрывается node:test, поэтому суффикс .browser.js.
// Вся чистая логика (цена, геометрия зон, валидация) вынесена в core/ и тестируется.
import * as fabric from 'fabric';
import { zoneToRect, fitFontSize, fitTextToRect, isNumberZone, fitInkToRect, inkAlignedCenter, FABRIC_BOX_RATIO, NUMBER_TOP_INSET_PX, clipRect} from '../core/ZoneManager.js?v=20260925b';
import { cropToImageRect } from '../core/ZoneOverrides.js?v=20260925b';
import { яркостьТкани } from '../core/TextColor.js?v=20260925b';
import { создатьСчётчикЗагрузок } from '../core/LatestLoad.js?v=20260925b';
import { capWidthByHeight, fitCanvasInCard, FRAME_ASPECT } from '../core/CanvasFit.js?v=20260925b';

export class CanvasView {
  constructor(canvasEl, canvasCfg) {
    // Белая карточка. Берём родителя ДО создания fabric.Canvas: Fabric оборачивает <canvas>
    // в свой .canvas-container и после этого parentElement указывал бы уже на обёртку Fabric.
    this.wrapEl = canvasEl.parentElement;
    const displayWidth = canvasCfg.displayWidth || canvasCfg.width;
    // Ширина, выбранная по горизонтали. Базой для расчёта карточки берём именно её, а не
    // canvas.getWidth(): холст сужается под свою картинку, и повторный setBackground считал бы
    // карточку от уже суженного холста — она бы уезжала вниз с каждым переключением расцветки.
    this.displayWidth = displayWidth;
    const displayHeight = displayWidth * (canvasCfg.height / canvasCfg.width);
    this.canvas = new fabric.Canvas(canvasEl, {
      width: displayWidth,
      height: displayHeight,
      preserveObjectStacking: true,
      selection: true,
      // Клиент 2026-07-16: на телефоне страница не скроллилась — Fabric перехватывал тач на холсте.
      // allowTouchScrolling пропускает вертикальный свайп странице (скролл работает поверх картинки).
      allowTouchScrolling: true
    });
    // Бюджет высоты под холст. 0 / undefined = не ограничивать (редактор зон, тесты).
    this.maxHeight = canvasCfg.maxHeight || 0;
    this.zoneOverlays = new Map(); // key -> fabric.Rect (пунктирная рамка зоны)
    this.userObjects = new Map();  // key -> объект, помещённый покупателем
    this.staticObjects = [];       // служебные надписи бренда (Jetron.ru) — не редактируются покупателем
    // Содержимое редакторских рамок (дубли на шортах): key -> статический объект. Отдельно от
    // brandObjects, потому что двигают их РАМКОЙ, а не за сам объект (клиент 12.09).
    this.frameContent = new Map();
    this._загрузки = создатьСчётчикЗагрузок(); // свой у каждого холста: перёд и спина грузятся врозь
    this._загрузкиЗон = new Map(); // key -> счётчик загрузки логотипа зоны (гонка renderAll, 03.12)
    this.onChange = () => {};
    this.canvas.on('object:modified', () => this.onChange());
    // Карточка должна иметь размер с первого кадра, до всякой картинки: иначе первый показ
    // и каждая пересборка холста дают проблеск по дефолтной пропорции 1200/900.
    this._applyCardSize();
  }

  get el() {
    return this.canvas;
  }

  // Размер белой карточки. Зависит ТОЛЬКО от выбранной ширины, бюджета высоты и постоянной
  // FRAME_ASPECT — от картинки не зависит вовсе (сторож: тест «размер карточки не зависит от
  // картинки» в tests/CanvasFit.test.js). Поэтому ставится СРАЗУ, не дожидаясь загрузки WebP.
  // Замер живого демо 02.09: пока это делалось после `await` в setBackground, карточка на смене
  // расцветки оставалась без инлайнового размера и обтягивала свежесозданный холст
  // displayWidth × (1200/900) — на телефоне 351×468 вместо 351×326, по 200-950 мс на КАЖДОМ
  // клике по цвету. Клиент 02.09: «главное, чтобы белая рамка не гуляла».
  _applyCardSize() {
    const base = this.displayWidth || this.canvas.getWidth();
    const cardWidth = this.maxHeight > 0 ? capWidthByHeight(base, FRAME_ASPECT, this.maxHeight) : base;
    const fit = fitCanvasInCard(cardWidth);
    if (this.wrapEl) {
      this.wrapEl.style.width = `${fit.cardWidth}px`;
      this.wrapEl.style.height = `${fit.cardHeight}px`;
    }
    return fit.cardWidth;
  }

  _rect(box) {
    return zoneToRect(box, { width: this.canvas.getWidth(), height: this.canvas.getHeight() });
  }

  // crop — per-form кадрирование фона (доля исходника, которую оставляем), режет серые поля мокапа.
  // null/полный кадр → показываем изображение целиком, как раньше.
  async setBackground(url, crop = null) {
    // ДО загрузки WebP: карточка от картинки не зависит, а её отсутствие видно глазом.
    const cardWidth = this._applyCardSize();
    // Номер загрузки. Покупатель кликает по цветам быстрее, чем грузятся мокапы, и порядок
    // ответов не гарантирован ничем — файлы разного веса. Замер 04.09: без этого 5 переключений
    // из 10 оставляли на холсте ЧУЖУЮ расцветку (разбор — core/LatestLoad.js).
    const загрузка = this._загрузки.начать();
    const img = await fabric.FabricImage.fromURL(url, { crossOrigin: 'anonymous' });
    // Пока грузились, покупатель выбрал другой цвет — эта картинка уже никому не нужна.
    if (!this._загрузки.актуальна(загрузка)) return;
    img.set({ selectable: false, evented: false });
    const rect = cropToImageRect(crop, img.width, img.height);
    if (rect) {
      // Fabric показывает подобласть источника через cropX/cropY + width/height (в пикселях источника).
      img.set({ cropX: rect.cropX, cropY: rect.cropY, width: rect.cropWidth, height: rect.cropHeight });
    }
    // scaleToWidth в этом билде Fabric v6 берёт натуральную ширину элемента, игнорируя обрезанную
    // width, поэтому кадрированный фон масштабировался неверно (влезала вся картинка). Считаем
    // масштаб явно от текущей (уже кадрированной) width — видимая область точно вписывается в холст.
    // Клиент 31.08: «на ноутбуке конструктор помещается без вертикальной прокрутки». Вписывания
    // по одной ширине для этого мало — высота едет следом за пропорцией мокапа, и на 1366×768
    // холст выходил 600×661, а страница переливалась на 250 px (замер 31.08). Пропорция известна
    // только здесь, после загрузки картинки, поэтому и сужаем здесь, до расчёта масштаба.
    // Клиент 02.09 (волна 5): «белая рамка одна, намертво зафиксирована, не гуляет вверх-вниз,
    // а внутри пускай плавают как хотят». Поэтому бюджет высоты считаем по ПОСТОЯННОЙ пропорции
    // карточки (FRAME_ASPECT), а не по пропорции текущего мокапа: раньше карточка меняла размер
    // на каждой линейке (ПК 439…501 по ширине, телефон 360…411 по высоте). Разбор — CanvasFit.js.
    const imgAspect = img.height / img.width;
    // Карточка уже выставлена выше, до загрузки, и от imgAspect не зависит — здесь картинка
    // влияет только на размер ХОЛСТА внутри карточки («внутри пускай плавают как хотят»).
    const fit = fitCanvasInCard(cardWidth, imgAspect);
    if (Math.abs(this.canvas.getWidth() - fit.canvasWidth) > 0.5) {
      this.canvas.setDimensions({ width: fit.canvasWidth });
    }
    const scale = this.canvas.getWidth() / img.width;
    img.set({ scaleX: scale, scaleY: scale });
    // Клиент 2026-07-22: у мокапов разная пропорция (Champion 3:4, Venom ~11:10 и др.), а высота холста
    // была жёстко 3:4. У широких макетов картинка после вписывания по ширине оказывалась ниже холста —
    // снизу оставалась пустая серая полоса под гетрами. Подгоняем высоту холста ровно под вписанную
    // картинку: серого поля не остаётся, и дробные координаты общего zoneTemplate ложатся на всю
    // картинку одинаково для любой пропорции (раньше на широких формах зоны были сжаты кверху).
    const fittedHeight = img.height * scale;
    if (Math.abs(this.canvas.getHeight() - fittedHeight) > 0.5) {
      this.canvas.setDimensions({ height: fittedHeight });
    }
    this.canvas.backgroundImage = img;
    this.canvas.requestRenderAll();
  }

  // Яркость ТКАНИ (0..255) под боксом-зоной (доли 0..1 холста). Нужна, чтобы выбрать цвет
  // бренд-монограммы: тёмная ткань → белый знак, светлая → чёрный. null, если фона нет.
  //
  // 🔴 Клиент 04.09: «логотип на груди чёрный, предвижу необходимость настройки цвета».
  // Замер по всем 15 расцветкам показал ДВЕ причины, обе лечатся здесь, и обе — про то,
  // ЧТО попадает в выборку, а не про порог 128:
  //   1) Мокап лежит на ЧИСТО БЕЛОМ листе, и бокс знака часто свисает за силуэт формы.
  //      На красной (winner-red) 36 % выборки были белым фоном, среднее выходило 156.5
  //      вместо 102 по самой ткани → «светлая» → ЧЁРНЫЙ знак на красной футболке.
  //      Худшие: жёлтые шорты 178 вместо 37, сиреневые 168 вместо 36, лаймовые 184 вместо 40 —
  //      везде ЧЁРНЫЙ знак на ЧЁРНЫХ шортах. Лечение: пиксели чистого фона (все каналы ≥ 250)
  //      в расчёт не берём.
  //   2) Среднее врёт на ДВУХЦВЕТНОЙ ткани. На champion-white знак стоит ровно на границе
  //      бордовой вставки и белого поля: среднее 128.8 при пороге 128 — монетка. Медиана
  //      берёт цвет БОЛЬШИНСТВА ткани под знаком (198 → чёрный) и не зависит от того,
  //      сколько процентов занял второй цвет.
  // Прогон обоих правил по 30 боксам (15 расцветок × грудь/шорты): совпало с глазом везде,
  // где знак хотя бы на четверть стоит на ткани.
  //
  // ⚠️ Даунсэмпл ОБЯЗАН быть без сглаживания: при `imageSmoothingEnabled = true` браузер
  // усредняет соседей ещё до нас и подмешивает белый фон обратно в пиксели ткани — тогда
  // отбраковка по «≥ 250» уже ничего не находит.
  // ⚠️ Мало ткани (< 25 % выборки) — это НЕ вопрос цвета, а знак, стоящий мимо формы
  // (позиция по умолчанию одна на все 44 расцветки, своя есть только у champion-white).
  // Чинится расстановкой в редакторе зон, здесь честно отдаём медиану всей выборки.
  bgLuminanceAt(box) {
    const bg = this.canvas.backgroundImage;
    if (!bg) return null;
    const el = bg.getElement ? bg.getElement() : bg._element;
    if (!el || !el.width) return null;
    const cropX = bg.cropX || 0, cropY = bg.cropY || 0;
    const w = bg.width, h = bg.height; // видимая (кадрированная) область источника
    const sx = Math.round(cropX + box.x * w);
    const sy = Math.round(cropY + box.y * h);
    const sw = Math.max(1, Math.round(box.w * w));
    const sh = Math.max(1, Math.round(box.h * h));
    const S = 16; // сетка выборки 16x16 = 256 точек: медиане нужно больше двух десятков значений
    const off = document.createElement('canvas');
    off.width = S; off.height = S;
    const ctx = off.getContext('2d', { willReadFrequently: true });
    try {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(el, sx, sy, sw, sh, 0, 0, S, S);
      // Сама статистика (отбраковка фона + медиана) живёт в core/TextColor.js под тестами:
      // вёрстку и Fabric тесты не стерегут, а числа выше стеречь обязаны.
      return яркостьТкани(ctx.getImageData(0, 0, S, S).data);
    } catch {
      return null; // taint/CORS — не критично, вызывающий возьмёт цвет по умолчанию
    }
  }

  // Нейтральный холст без мокапа тела — для вида «плечо» (ТЗ §9.3: лого отдельной картинкой сбоку).
  setNeutral(color = '#eef1f5') {
    this.canvas.backgroundImage = null;
    this.canvas.backgroundColor = color;
    this.canvas.requestRenderAll();
  }

  // Зоны текущего вида: покупателю рамка не рисуется (заказчик 2026-08-27 — «вид портят»),
  // но прямоугольник остаётся на холсте и ловит клик, открывающий нужный раздел панели.
  // Обводку возвращает только редактор зон, см. zone-editor.browser.js → armAll().
  renderZones(zones) {
    this.clearAll();
    for (const z of zones) {
      const r = this._rect(z.box);
      const overlay = new fabric.Rect({
        left: r.left, top: r.top, width: r.width, height: r.height,
        fill: 'transparent', stroke: null, strokeWidth: 0,
        selectable: false, evented: true, hoverCursor: 'pointer',
        objectCaching: false
      });
      overlay.zoneKey = z.key;
      this.zoneOverlays.set(z.key, overlay);
      this.canvas.add(overlay);
    }
    this.canvas.requestRenderAll();
  }

  // Рамка для дубля на шортах. Покупательской зоны под дубли нет (их ключей нет в
  // placementOptions, поэтому renderZones их не рисует), а тянуть за сам объект — ровно та
  // беда, на которую жаловался клиент 12.09. Рамка добавляется ПОСЛЕ renderZones: тот
  // начинается с clearAll и снёс бы её. Внешне — обычный оверлей зоны, поэтому редактор
  // вооружает её теми же синими ручками, а toDataURL гасит вместе с остальными.
  addEditorFrame(key, box) {
    const r = this._rect(box);
    const overlay = new fabric.Rect({
      left: r.left, top: r.top, width: r.width, height: r.height,
      fill: 'transparent', stroke: null, strokeWidth: 0,
      selectable: false, evented: true, hoverCursor: 'pointer',
      objectCaching: false
    });
    overlay.zoneKey = key;
    this.zoneOverlays.set(key, overlay);
    this.canvas.add(overlay);
    this.canvas.requestRenderAll();
    return overlay;
  }

  onZoneClick(handler) {
    this.canvas.on('mouse:down', (opt) => {
      const t = opt.target;
      if (t && t.zoneKey) handler(t.zoneKey);
    });
  }

  // Метрики «чернил» (реальных пикселей глифа) строки при заданном кегле. Fabric отдаёт только
  // коробку текста, поэтому меряем через 2D-контекст: actualBoundingBox* — это габарит самой краски.
  _inkMetrics(text, fontFamily, fontSize) {
    if (!this._inkCtx) this._inkCtx = document.createElement('canvas').getContext('2d');
    const ctx = this._inkCtx;
    // generic-семейства (sans-serif) нельзя брать в кавычки — иначе это имя шрифта, а не ключевое слово
    const fam = /^(sans-serif|serif|monospace)$/.test(fontFamily) ? fontFamily : `"${fontFamily}"`;
    ctx.font = `${fontSize}px ${fam}`;
    const m = ctx.measureText(String(text));
    return {
      width: m.actualBoundingBoxLeft + m.actualBoundingBoxRight,
      ascent: m.actualBoundingBoxAscent,
      descent: m.actualBoundingBoxDescent,
      leftOffset: -m.actualBoundingBoxLeft
    };
  }

  // Сажает номер в рамку по чернилам: без деформации, ограничивающая сторона впритык,
  // глиф прижат к верхней кромке (заказчик 2026-07-24) с отступом NUMBER_TOP_INSET_PX
  // (заказчик 2026-08-27 и 2026-08-31). Мутирует fontSize/left/top объекта.
  // ⚠️ Отступ в ПИКСЕЛЯХ холста, а не в долях высоты зоны: он лечит срез сглаженной верхней
  // строки глифа рамкой отсечения `_clipFor`, а сглаживание живёт в пикселях устройства.
  // Разбор замера — в комментарии к константе в ZoneManager.js.
  _seatNumber(obj, rect, text, fontFamily) {
    const REF = 100;
    const ink = this._inkMetrics(text, fontFamily, REF);
    const topInset = NUMBER_TOP_INSET_PX;
    const { fontSize } = fitInkToRect(rect, ink, { ref: REF, topInset });
    obj.set({ fontSize });
    if (typeof obj.initDimensions === 'function') obj.initDimensions();
    const k = fontSize / REF;
    const { centerX, centerY } = inkAlignedCenter(rect, {
      fontSize,
      boxWidth: obj.width,
      boxHeight: FABRIC_BOX_RATIO * fontSize,
      inkWidth: ink.width * k,
      inkAscent: ink.ascent * k,
      inkLeftOffset: ink.leftOffset * k,
      topInset
    });
    obj.set({ left: centerX, top: centerY });
    return fontSize;
  }

  _clipFor(zone) {
    // Запас со всех сторон: чернила номера садятся в кромку зоны край-в-край (так просил клиент),
    // и клип без запаса срезал их сглаженный край — «цифры обрезаются», замер 12.09.
    const r = clipRect(this._rect(zone.box));
    return new fabric.Rect({
      left: r.left, top: r.top, width: r.width, height: r.height,
      absolutePositioned: true
    });
  }

  placeText(zone, text, fontFamily, color) {
    this.removeFromZone(zone.key);
    const r = this._rect(zone.box);
    const obj = new fabric.IText(text, {
      left: r.left + r.width / 2,
      top: r.top + r.height / 2,
      originX: 'center', originY: 'center',
      fontFamily: fontFamily || 'sans-serif',
      fontSize: fitFontSize({ text, rect: r }),
      fill: color || '#ffffff',
      textAlign: 'center',
      clipPath: this._clipFor(zone)
    });
    // Точная подгонка по фактической ширине глифов выбранного шрифта: убирает зазор
    // между текстом и краем рамки (клиент 2026-07-22). fitFontSize выше — стартовая оценка.
    // Номерные зоны (заказчик 2026-07-24): цифра сажается по чернилам глифа — упирается в
    // ограничивающую сторону рамки без деформации и прижимается к верхней кромке.
    if (isNumberZone(zone.key)) this._seatNumber(obj, r, text, obj.fontFamily);
    else fitTextToRect(obj, r);
    // Клиент: не давать менять размер полей на макете — убираем ручки масштаба/поворота,
    // элемент остаётся выделяемым и удаляемым, но не тянется по размеру.
    // hasBorders:false — убираем бирюзовую рамку выделения Fabric. Клиент 2026-07-17 (Safari):
    // «появилась вторая рамка» — поверх пунктирной рамки зоны Fabric рисовал свою рамку выделения,
    // получалось две рамки. Удаление элемента идёт через × в панели (removeFromZone по ключу),
    // а не через выделение на холсте, поэтому рамка выделения не нужна и только путает.
    // Заказчик 2026-07-24 (голос): «каждый элемент закреплён в своей зоне… покупатель не должен
    // ничего никуда перемещать». Раньше перетаскивание не было залочено, и сдвинутый элемент
    // обрезался clipPath зоны — со стороны это выглядело как «лого и цифра пропадают».
    obj.set({ lockScalingX: true, lockScalingY: true, lockRotation: true, lockMovementX: true, lockMovementY: true, hasControls: false, hasBorders: false });
    obj.zoneKey = zone.key;
    this.userObjects.set(zone.key, obj);
    this.canvas.add(obj);
    this.canvas.setActiveObject(obj);
    this.canvas.requestRenderAll();
    this.onChange();
    return obj;
  }

  // Номер загрузки логотипа у зоны. Два прохода renderAll одновременно клали в зону две
  // картинки, а запоминалась одна — вторая оставалась на холсте сиротой и уезжала в макет
  // заказа (замер 03.12, tests/ZoneImageRace.test.js). Побеждает последняя начатая загрузка.
  _счётчикЗоны(key) {
    let счёт = this._загрузкиЗон.get(key);
    if (!счёт) {
      счёт = создатьСчётчикЗагрузок();
      this._загрузкиЗон.set(key, счёт);
    }
    return счёт;
  }

  async placeImage(zone, url) {
    this.removeFromZone(zone.key);
    const загрузка = this._счётчикЗоны(zone.key).начать();
    const r = this._rect(zone.box);
    const img = await fabric.FabricImage.fromURL(url, { crossOrigin: 'anonymous' });
    // Пока грузилась, зону заняли заново или очистили — эта картинка уже никому не нужна.
    if (!this._счётчикЗоны(zone.key).актуальна(загрузка)) return null;
    const scale = Math.min(r.width / img.width, r.height / img.height);
    img.set({
      left: r.left + r.width / 2,
      top: r.top + r.height / 2,
      originX: 'center', originY: 'center',
      scaleX: scale, scaleY: scale,
      clipPath: this._clipFor(zone)
    });
    // Клиент: не давать менять размер логотипа/картинки на макете — фиксируем масштаб и поворот.
    // hasBorders:false — та же бирюзовая рамка выделения Fabric, что и у текста (см. placeText). Убираем.
    img.set({ lockScalingX: true, lockScalingY: true, lockRotation: true, lockMovementX: true, lockMovementY: true, hasControls: false, hasBorders: false });
    img.zoneKey = zone.key;
    this.userObjects.set(zone.key, img);
    this.canvas.add(img);
    this.canvas.setActiveObject(img);
    this.canvas.requestRenderAll();
    this.onChange();
    return img;
  }

  // Надпись бренда «Jetron.ru» (ТЗ §5): рисуется в заданном боксе, не выделяется/не двигается.
  placeStaticText(box, text, color) {
    const r = this._rect(box);
    const fontSize = fitFontSize({ text, rect: r });
    const obj = new fabric.IText(text, {
      left: r.left + r.width / 2,
      top: r.top + r.height / 2,
      originX: 'center', originY: 'center',
      fontFamily: 'sans-serif',
      fontSize,
      fill: color || '#111111',
      textAlign: 'center',
      selectable: false, evented: false,
      clipPath: new fabric.Rect({ left: r.left, top: r.top, width: r.width, height: r.height, absolutePositioned: true })
    });
    this.staticObjects.push(obj);
    this.canvas.add(obj);
    this.canvas.requestRenderAll();
    return obj;
  }

  // Логотип бренда «JETRON.RU» картинкой (ТЗ §5): вписывается в бокс, не выделяется/не двигается.
  // imgEl — предзагруженный HTMLImageElement (грузится один раз в App.loadBranding).
  placeStaticImage(box, imgEl, { clip = true } = {}) {
    const r = this._rect(box);
    const img = new fabric.FabricImage(imgEl, {
      originX: 'center', originY: 'center',
      selectable: false, evented: false
    });
    const scale = Math.min(r.width / img.width, r.height / img.height);
    img.set({
      left: r.left + r.width / 2,
      top: r.top + r.height / 2,
      scaleX: scale, scaleY: scale,
      // clip:false — для бренд-монограммы, которую в редакторе двигают за пределы исходного бокса
      // (фиксированный clipPath обрезал бы сдвинутый знак). Знак и так вписан в бокс точно.
      clipPath: clip
        ? new fabric.Rect({ left: r.left, top: r.top, width: r.width, height: r.height, absolutePositioned: true })
        : undefined
    });
    this.staticObjects.push(img);
    this.canvas.add(img);
    this.canvas.requestRenderAll();
    return img;
  }

  // Дубль номера на шортах (клиент 2026-07-23): номер со спины отображается на шортах над
  // полосками Jetron, ВСЕГДА белым (белых шорт нет). Контент зеркалит покупательский номер,
  // позицию админ двигает в редакторе (как бренд) — поэтому clip:false и регистрация в brandObjects.
  // Подгонка с номерным стретчем, чтобы дубль совпадал по посадке с основным номером.
  placeStaticNumber(box, text, color, fontFamily) {
    const r = this._rect(box);
    const obj = new fabric.IText(String(text), {
      left: r.left + r.width / 2,
      top: r.top + r.height / 2,
      originX: 'center', originY: 'center',
      fontFamily: fontFamily || 'sans-serif',
      fontSize: fitFontSize({ text: String(text), rect: r }),
      fill: color || '#ffffff',
      textAlign: 'center',
      selectable: false, evented: false
    });
    this._seatNumber(obj, r, String(text), obj.fontFamily);
    this.staticObjects.push(obj);
    this.canvas.add(obj);
    this.canvas.requestRenderAll();
    return obj;
  }

  clearStatic() {
    for (const o of this.staticObjects) this.canvas.remove(o);
    this.staticObjects = [];
    if (this.brandObjects) this.brandObjects.clear(); // бренд-монограммы редактора зон — те же объекты
    if (this.frameContent) this.frameContent.clear(); // содержимое редакторских рамок — тоже статика
    this.canvas.requestRenderAll();
  }

  removeFromZone(key) {
    this._счётчикЗоны(key).начать(); // картинка зоны, что ещё грузится, сюда уже не ляжет
    const existing = this.userObjects.get(key);
    if (existing) {
      this.canvas.remove(existing);
      this.userObjects.delete(key);
      this.canvas.requestRenderAll();
    }
  }

  removeActive() {
    const active = this.canvas.getActiveObject();
    if (active && active.zoneKey) {
      this.removeFromZone(active.zoneKey);
      this.onChange();
    }
  }

  usedZoneKeys() {
    return [...this.userObjects.keys()];
  }

  clearAll() {
    for (const с of this._загрузкиЗон.values()) с.начать(); // и загрузки в пути — тоже
    for (const o of this.zoneOverlays.values()) this.canvas.remove(o);
    for (const o of this.userObjects.values()) this.canvas.remove(o);
    for (const o of this.staticObjects) this.canvas.remove(o);
    this.zoneOverlays.clear();
    this.userObjects.clear();
    this.staticObjects = [];
    if (this.frameContent) this.frameContent.clear();
    this.canvas.requestRenderAll();
  }

  // Экспорт вида в PNG без пунктирных рамок зон (они — служебные, не часть товара).
  toDataURL() {
    for (const o of this.zoneOverlays.values()) o.visible = false;
    this.canvas.discardActiveObject();
    this.canvas.renderAll();
    const url = this.canvas.toDataURL({ format: 'png', multiplier: 2 });
    for (const o of this.zoneOverlays.values()) o.visible = true;
    this.canvas.renderAll();
    return url;
  }

  dispose() {
    this.canvas.dispose();
  }
}
