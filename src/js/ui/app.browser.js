import { loadCartEdit, hydrateCartImages, mountCartEditNotice, appendCartEdit, uniformSnapshot, legacyUniform } from '/wp-content/plugins/jetron-privacy/assets/cart-editor.js?v=20261116-edit2';
// Оркестратор стенда: конфиг → канвас → панель управления → живая цена.
// Браузерный слой (.browser.js, вне node:test). Источник правды о размещениях — this.edit
// (чистая модель EditHistory: undo + перенос между зонами). Канвас лишь отображает.
// Цена считается тестируемой calculatePrice из core/.
import { CanvasView } from './canvas.browser.js?v=20260925b';
import { calculatePrice } from '../core/PriceCalculator.js?v=20260925b';
import { indexCatalogPrices, resolveFormPrice, resolveFormSizes, resolveFormSizeGrid, resolveFormProductUrl, resolveLinePrice, indexColorHexes, applyColorHexes } from '../core/CatalogPrices.js?v=20260925b';
import { ageOptions, normalizeAge, ВОЗРАСТ_ПО_УМОЛЧАНИЮ } from '../core/AgeOptions.js?v=20260925b';
import { filterGridBySizes } from '../core/SizeMatch.js?v=20260925b';
import { buildOrder } from '../core/OrderSummary.js?v=20260925b';
import { createState, setPlacement, removePlacement } from '../core/EditHistory.js?v=20260925b';
import { applyZoneOverrides, resolveBrandBox, resolveBrandColor, resolveFrameBox, EDITOR_FRAME_KEYS } from '../core/ZoneOverrides.js?v=20260925b';
import { productLink } from '../core/ProductLink.js?v=20260925b';
import { linkedNumberColor, linkedNumberFont, linkedLetterFont, шрифтНомера, шрифтПоКлику, латиницаЗакрытаНаСпине, ведомыеПерерисовать, цветЗнака, источникЗнака } from '../core/TextColor.js?v=20260925b';
import { needsViewsRebuild } from '../core/ViewsRebuild.js?v=20260925b';
import { обеспечитьУзелМоделей } from '../core/ModelHost.js?v=20260925b';
// `clearDraft` намеренно НЕ импортируется: чистить черновик в конструкторе нечем и незачем.
// Клиент просил обратного — «зашёл в корзину, оформил, обновил страницу», то есть черновик
// обязан пережить и корзину, и оформление. Умирает он сам, по сроку в 24 часа.
import { saveDraft, loadDraft } from '../core/DraftStorage.js?v=20260925b';
import { snapshotOf, sanitizeDraft } from '../core/DraftShape.js?v=20260925b';
import { соседнийШрифт } from '../core/FontListNav.js?v=20261203a';

const money = (n) => `${n.toLocaleString('ru-RU')} ₽`;
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));
const VIEW_LABEL = { front: 'Перед', back: 'Спина', shoulder: 'Плечо' };

// Что пускаем в загрузку логотипа.
//
// Клиент 13.09 прислал снимок выборщика файлов: его логотип в `.webp` показан СЕРЫМ, то есть
// выбрать его нельзя. Запрета в коде нет — `prepareImage()` не смотрит на MIME вообще и webp
// прочитал бы. Виноват был один `accept="image/*"`: мобильные выборщики раскрывают его в свой
// жёсткий список типов, и webp в него попадает не всегда. Поэтому рядом с `image/*` перечислены
// РАСШИРЕНИЯ: выборщики, которые не понимают групповую маску, сопоставляют по ним.
// ⚠️ Список расширений и поведение `prepareImage()` держать согласованными: добавишь формат
// сюда — убедись, что браузер умеет его декодировать в <img>, иначе выбор пройдёт,
// а в макет попадёт пустота.
const UPLOAD_ACCEPT = 'image/*,.png,.jpg,.jpeg,.webp,.gif,.bmp,.svg';

// Иконка «волшебная палочка» для кнопки «Удалить фон» (по эскизу клиента: чёрная палочка + жёлтые искры).
// Инлайн-SVG вместо картинки: масштабируется, без лишнего запроса, легко перекрасить.
const WAND_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
  <line x1="3.4" y1="20.6" x2="14" y2="10" stroke="#111" stroke-width="3.4" stroke-linecap="round"/>
  <line x1="12.4" y1="11.6" x2="15" y2="9" stroke="#fff" stroke-width="1.1" stroke-linecap="round"/>
  <path d="M17 2.5l.86 2.14 2.14.86-2.14.86L17 8.5l-.86-2.14L14 5.5l2.14-.86z" fill="#F5C518"/>
  <path d="M20.8 8.6l.56 1.4 1.4.56-1.4.56-.56 1.4-.56-1.4-1.4-.56 1.4-.56z" fill="#F5C518"/>
  <path d="M11.4 3.4l.5 1.24 1.24.5-1.24.5-.5 1.24-.5-1.24-1.24-.5 1.24-.5z" fill="#F5C518"/>
</svg>`;

export class UniformApp {
  constructor({ config, viewsEl, panelEl }) {
    this.config = config;
    this.viewsEl = viewsEl;
    this.panelEl = panelEl;

    // Перёд и спина показываются одновременно (ТЗ 2.2): по одному CanvasView на вид.
    this.views = new Map(); // viewName -> CanvasView
    this.formId = config.forms[0].id;
    this.colorId = config.forms[0].colorId; // выбор идёт от цвета (ТЗ §2.1): цвет → карусель форм
    // Клиент 09.09: «90% покупателей берут детскую форму, зачем им сразу показывать завышенную
    // цену». Открываемся на детской — см. AgeOptions.ВОЗРАСТ_ПО_УМОЛЧАНИЮ.
    this.ageCategory = ВОЗРАСТ_ПО_УМОЛЧАНИЮ;
    this.size = ''; // конкретный размер (клиент 2026-07-15: «размеры не могу выбрать»)
    this.gaiters = false;
    this.quantity = 1;
    this.jetron = { chest: false, back: false };
    // Размещения на макете — производная от кэша опций: ключ `${view}:${zoneKey}` → {type,value,fontId,color}.
    this.edit = createState();
    // Дизайн-конструктор 2026-07-12 (2 голосовых клиента):
    // optCache — введённые данные опции, ПЕРЕЖИВАЮТ выключение (щёлкнул OFF → данные целы).
    // optShown — показана ли опция на макете (тумблер ON/OFF).
    // openOpt — id раскрытой карточки (аккордеон: открыта только одна, «не хватит места»).
    this.optCache = {}; // id → { name,number,fontId,color } | { image } | { text } | { number }
    this.optShown = {}; // id → bool
    this.openOpt = null; // id раскрытой опции
    this.extraOpen = false; // «Комплектация» свёрнута (клиент 2026-07-15: «итого ушло вниз, подтяни выше»)
    this.textColor = (config.textColors && config.textColors[1]) ? config.textColors[1].hex : '#111111'; // чёрный по умолчанию
  }

  get form() {
    return this.config.forms.find((f) => f.id === this.formId);
  }

  // Зоны текущей формы: собственные zones, иначе именованный zoneSet
  // (напр. singleFront для линеек с отдельным фото переда), иначе общий шаблон.
  get formZones() {
    const named = this.form.zoneSet && this.config.zoneSets
      ? this.config.zoneSets[this.form.zoneSet]
      : null;
    const base = this.form.zones || named || this.config.zoneTemplate || [];
    // Переопределения координат из редактора зон (zones.json) поверх базовых зон формы.
    return applyZoneOverrides(base, this.formId, this.config.zoneOverrides);
  }

  // Per-form кадрирование фона (crops.json): доля мокапа, которую оставляем (режем серые поля).
  // null → показываем изображение целиком. Пишет редактор зон (Phase 2), читает setBackground.
  get formCrop() {
    return (this.config.bgCrops && this.config.bgCrops[this.formId]) || null;
  }

  // Все формы выбранного цвета — это и есть «карусель» из ТЗ §2.1.
  formsForColor(colorId) {
    return this.config.forms.filter((f) => f.colorId === colorId);
  }

  // Русское склонение числительных: 1 модель / 2 модели / 5 моделей.
  plural(n, one, few, many) {
    const m10 = n % 10;
    const m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) return few;
    return many;
  }

  // Есть ли в строке кириллица (диапазон U+0400..U+04FF).
  hasCyrillic(s) { return /[\u0400-\u04FF]/.test(s || ''); }

  fontById(fontId) { return (this.config.fonts || []).find((f) => f.id === fontId); }

  defaultFontId() {
    const def = (this.config.fonts || []).find((f) => f.default);
    return def ? def.id : ((this.config.fonts || [])[0] || { id: 'rpl' }).id;
  }

  // Шрифт для ОТРИСОВКИ (ТЗ §10.3/§11.2): если выбран латинский шрифт, а текст с
  // кириллицей — рисуем шрифтом РПЛ (по умолчанию), чтобы не было пустых квадратов.
  resolveFont(fontId, text) {
    const f = this.fontById(fontId);
    if (this.hasCyrillic(text) && f && !f.cyrillic) return this.defaultFontId();
    return fontId;
  }

  // Настройки загрузки из конфига (ТЗ §4) с безопасными значениями по умолчанию.
  uploadCfg() {
    return Object.assign(
      { maxUploadMB: 15, compressOverMB: 1.5, maxDimension: 1600, quality: 0.85 },
      this.config.upload || {}
    );
  }

  // Готовит файл логотипа к вставке (ТЗ §4): отклоняет файлы тяжелее лимита,
  // тяжёлые фото вписывает в maxDimension px и кодирует в web-формат (webp, иначе jpeg).
  // Проверку качества картинки не делаем. Возвращает { url } или { error }.
  prepareImage(file) {
    const cfg = this.uploadCfg();
    const MB = 1024 * 1024;
    if (file.size > cfg.maxUploadMB * MB) {
      return Promise.resolve({
        error: `Файл больше ${cfg.maxUploadMB} МБ. Загрузите изображение поменьше.`,
      });
    }
    // Лёгкие файлы вставляем как есть — но data: URL, а не blob:. Разница видна только
    // после перезагрузки страницы: blob: живёт ровно до закрытия вкладки, и черновик
    // покупателя (п. 7 клиента 07.09) вернул бы битую картинку вместо логотипа.
    // Байты не трогаем: пережатие в jpeg убило бы прозрачный фон логотипа.
    if (file.size <= cfg.compressOverMB * MB) {
      return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve({ url: String(reader.result) });
        reader.onerror = () => resolve({ error: 'Не удалось прочитать изображение. Попробуйте другой файл.' });
        reader.readAsDataURL(file);
      });
    }
    // Тяжёлые — вписываем в maxDimension и пережимаем в web-формат.
    return new Promise((resolve) => {
      const img = new Image();
      const objUrl = URL.createObjectURL(file);
      img.onload = () => {
        const longSide = Math.max(img.naturalWidth, img.naturalHeight);
        const scale = longSide > cfg.maxDimension ? cfg.maxDimension / longSide : 1;
        const w = Math.round(img.naturalWidth * scale);
        const h = Math.round(img.naturalHeight * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(objUrl);
        let out = canvas.toDataURL('image/webp', cfg.quality);
        if (!out.startsWith('data:image/webp')) {
          out = canvas.toDataURL('image/jpeg', cfg.quality); // fallback
        }
        // Исходник отдаём рядом: пережатая копия нужна холсту и черновику, а в ЗАКАЗ
        // обязан уехать тот файл, который выбрал покупатель (клиент 22.09: «он говорит,
        // наоборот, я старался в хорошем качестве загрузить»).
        const чтец = new FileReader();
        чтец.onload = () => resolve({ url: out, original: String(чтец.result) });
        чтец.onerror = () => resolve({ url: out }); // не прочитался — едет пережатая копия
        чтец.readAsDataURL(file);
      };
      img.onerror = () => {
        URL.revokeObjectURL(objUrl);
        resolve({ error: 'Не удалось прочитать изображение. Попробуйте другой файл.' });
      };
      img.src = objUrl;
    });
  }

  get placements() {
    return this.edit.placements;
  }

  zonesFor(view) {
    return this.formZones.filter((z) => z.view === view);
  }

  // Виды к показу зависят от типа мокапа модели:
  //  • Композитный мокап (одна картинка = перёд+спина+гетры рядом, front===back) → ОДИН холст,
  //    на нём рисуются ВСЕ зоны (переда, спины, плеча) — иначе фамилия/номер спины не видны (клиент:
  //    «Всё, что добавите, сразу видно на макете слева»).
  //  • Раздельные картинки переда и спины (front!==back) → ДВА холста, каждый со своими зонами.
  viewList() {
    const im = this.form.images || {};
    if (im.front && im.back && im.front !== im.back) {
      return [{ id: 'front', label: 'Перёд' }, { id: 'back', label: 'Спина' }];
    }
    return [{ id: 'front', label: 'Макет' }];
  }

  // Композитный мокап: перёд и спина — одна и та же картинка (все зоны на одном холсте).
  _isComposite() {
    const im = this.form.images || {};
    return !!(im.front && im.back && im.front === im.back);
  }

  // Единственный (главный) холст — для композитного мокапа и как fallback.
  soleView() {
    return this.views.get('front') || this.views.values().next().value || null;
  }

  // Холст, на который наносится зона: свой вид, а если его нет (композит/плечо) — главный холст.
  // Так «всё, что добавили» всегда попадает на видимый макет.
  targetView(zone) {
    return this.views.get(zone.view) || this.soleView();
  }

  // Хранилище может быть запрещено целиком (приватный режим, строгий iframe, старый браузер):
  // обращение к самому `localStorage` бросает ДО первого вызова. Конструктор от этого не падает,
  // он просто работает без черновика.
  _storage() {
    try {
      return window.localStorage || null;
    } catch {
      return null;
    }
  }

  // Черновик покупателя (п. 7 клиента 07.09): «навставлял логотипов… обновил страницу — всё
  // сбросилось». Восстанавливаем ТОЛЬКО введённое, всё остальное конструктор досчитает сам.
  async _restoreDraft() {
    this.cartEdit = await loadCartEdit('uniform');
    if (this.cartEdit) {
      const snapshot = await hydrateCartImages(this.cartEdit.legacy ? legacyUniform(this.cartEdit,this) : this.cartEdit.snapshot,'uniform');
      const safe = sanitizeDraft(snapshot.draft, this.config);
      if (safe) Object.assign(this,safe);
      this.size = typeof snapshot.draft?.size === 'string' ? snapshot.draft.size : '';
      this.quantity = this.cartEdit.quantity;
      this.logoOriginals = snapshot.logoOriginals || {};
      this._draftReady = true;
      return;
    }
    const storage = this._storage();
    const safe = storage ? sanitizeDraft(loadDraft(storage), this.config) : null;
    if (safe) Object.assign(this, safe);
    // Флаг ставится в самом конце: до него запись черновика запрещена, иначе первая же
    // отрисовка пустого конструктора затёрла бы хорошую запись прошлого захода.
    this._draftReady = true;
  }

  // Пишем на каждое изменение: покупатель не жмёт «сохранить», он просто работает.
  // Счётчик `droppedImages` продолжаем получать: он нужен для решения, сохранился черновик
  // или нет, даже теперь, когда покупателю о потере логотипа не сообщают (см. ниже).
  _saveDraft() {
    if (!this._draftReady || this.cartEdit) return;
    const storage = this._storage();
    if (!storage) return;
    const res = saveDraft(storage, snapshotOf(this));
    this._draftLostImages = res.droppedImages || 0;
    this._renderDraftNote(res);
    return res;
  }

  // Одно предложение под «Итого» и только по делу: пока всё сохранилось — места не занимает.
  //
  // 🔴 Решение клиента 13.09 (снимок с телефона, «уберите пожалуйста эту надпись»): о том, что
  // тяжёлый логотип не влез в черновик, покупателю БОЛЬШЕ НЕ СООБЩАЕМ. Прежде здесь стоял текст
  // «Логотип слишком тяжёлый…», и он говорил правду: черновик ограничен 3 МБ (DRAFT_MAX_BYTES),
  // логотипы лежат в `optCache` исходными байтами (пережимать нельзя — прозрачный фон), и со
  // второго тяжёлого логотипа они из черновика выбрасываются. Теперь это происходит МОЛЧА:
  // покупатель обновит страницу и увидит форму без логотипов. Владелец о цене предупреждён
  // и выбрал так. ⚠️ Не возвращать «по здравому смыслу» — решение владельца, а не недосмотр.
  // Причину можно убрать по-настоящему: класть в черновик уменьшенную копию логотипа
  // (PNG с прозрачностью), тогда надпись не понадобилась бы вовсе. Не делалось сознательно.
  _renderDraftNote(res) {
    const el = this.panelEl && this.panelEl.querySelector('#draft-note');
    if (!el) return;
    // Остаётся единственный случай: браузер вообще не даёт хранить (приватный режим, запрет
    // site data). Тут молчать нельзя — покупатель потеряет ВЕСЬ набор, а не одну картинку.
    const текст = res.saved
      ? ''
      : 'Настройки не сохраняются в этом браузере: после перезагрузки страницы их придётся ввести заново.';
    el.textContent = текст;
    el.hidden = !текст;
  }

  // Восстановление идёт тем же путём, что и обычный ввод: кэш опций → applyOption().
  // Второго способа «оживить» черновик в коде нет и не заводим — он разъехался бы с первым.
  _applyRestoredOptions() {
    for (const opt of this.config.placementOptions || []) {
      if (this.optionActive(opt)) this.applyOption(opt);
    }
  }

  // 🔴 Шрифты НЕ держат первую отрисовку (клиент 15.09: «очень долгая загрузка конструктора,
  // я бы конечно давно ушёл со страницы»). Раньше цепочка была строго последовательной —
  // каталог, потом ВСЕ шрифты, потом монограмма, — и холст не появлялся, пока не приедет
  // последний файл: замер боевого дал готовую страницу на 324 мс и последний ресурс на 2132 мс.
  //
  // ⚠️ На критическом пути осталась ТОЛЬКО монограмма: её ставит `renderJetron` во время
  // первой отрисовки. Цены каталога туда не входят — замер 15.09 показал, что ни `renderAll`,
  // ни `renderJetron` их не читают, а `buildPanel` берёт лишь статический `config.prices`.
  // Раньше их ждали перед всем, и мокап уходил в сеть только на 1815 мс: сам запрос
  // `admin-ajax.php?action=jetron_prices` длится 532 мс, а весь критический путь — 438 мс.
  async start() {
    // Черновик первым: из него видно, какие шрифты нужны холсту прямо сейчас.
    await this._restoreDraft();
    const цены = this.loadCatalogPrices();          // в фоне, холст её не ждёт
    const шрифты = this.loadFonts(this._шрифтыЧерновика());
    await this.loadBranding();

    this.buildViews();
    await this.renderAll();                          // ← здесь покупатель видит форму

    this.buildPanel();
    this.buildColorPicker();
    this._applyRestoredOptions();
    this._installResizeRefit();

    // Цены приезжают позже и уточняют три вещи. ⚠️ `applyColorHexes` внутри `loadCatalogPrices`
    // красит кружки палитры и рассчитан на то, что идёт ДО `buildColorPicker()` — раз он теперь
    // идёт после, палитру перерисовываем здесь, иначе оттенки останутся базовыми из конфига.
    // `ageOptions` без каталога отдаёт оба возраста и не бросает, поэтому панель, собранная
    // раньше цен, показывает обе кнопки и сужается тут (у Champion взрослой нет вовсе).
    цены.then(() => {
      this.buildColorPicker();
      this.renderSizeBar();
      this.updatePrice();
    }).catch(() => {});

    // Перерисовка ОДИН раз и только после стартовой. Защиты от одновременных `renderAll` в коде
    // нет, поэтому подписываемся здесь, ниже `await this.renderAll()`: даже если шрифты уже
    // приехали, `then` встанет в микрозадачу и выполнится после этого блока, а не посреди него.
    // Перерисовать нужно: подгонка текста считает ширину глифов, и до прихода шрифта она мерит
    // sans-serif. Карточки не трогаем — образцы в палитре подхватят шрифт сами, это делает CSS.
    шрифты.then(() => this.renderAll({ keepCards: true })).catch(() => {});
  }

  // ⚫ Крестик выхода жил здесь с 17.07.2026 («из самого конструктора нет выхода, добавьте
  // крестик») и удалён 02.09.2026 по прямой просьбе клиента: «если человек нажмёт —
  // конструктор закроется? А дальше что?.. там же будет в телефоне сверху шапка, это
  // менюшка, а в компьютере тоже менюшка». Запереть покупателя удаление не может:
  // на боевом конструктор — iframe на странице WP 3443, шапка сайта всегда снаружи.
  // Сторож против возврата — `tests/ExitButton.test.js`. Прежний код: `git show 13b0e9f`.
  // Доступная ширина под ряд холстов = ширина сцены минус её внутренние отступы.
  // Меряем именно #stage (родителя), т.к. сам #views центрируется и сжимается по контенту.
  _availWidth() {
    const stage = this.viewsEl.parentElement;
    if (!stage) return 776;
    const cs = getComputedStyle(stage);
    const w = stage.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
    return Math.max(w, 260);
  }

  // Сколько высоты остаётся холсту. Критерий приёмки клиента 31.08 — «на ноутбуке 1366×768
  // конструктор помещается без вертикальной прокрутки», а до правки холст вписывался только
  // по ширине и переливал страницу на 250 px.
  //
  // ⚠️ На мобильной раскладке (брейкпоинт 900) высоту НЕ режем и возвращаем 0: там палитра
  // и эскизы стоят отдельными строками ПОД формой, вертикальная прокрутка законна, а клиент
  // 2026-07-16 просил ровно обратного — «форма во весь экран без полей».
  _availHeight() {
    if (typeof window === 'undefined') return 0;
    if (window.innerWidth <= 900) return 0;
    const top = this.viewsEl ? this.viewsEl.getBoundingClientRect().top : 70;
    const models = document.querySelector('#modelpick');
    const modelsH = models ? models.getBoundingClientRect().height : 150;
    // Замер 31.08 на 1366×768: рамка .canvas-wrap вокруг холста 26 px (padding 12 сверху и снизу
    // + бордюр) + зазор до ряда эскизов 14 px + низ сцены под ним 56 px + запас 4 px на разницу
    // шрифтов и полос прокрутки у клиента.
    // ⚠️ Было 144, потому что первый замер снимали со СЛОМАННОЙ плашкой линейки: из-за лишнего
    // закрывающего маркера в комментарии `stand.css` у `.line-badge` терялся `position: absolute`,
    // плашка стояла в потоке и съедала ~48 px высоты `#views`. После починки комментария строка
    // освободилась (так и было задумано с 24.07), и прежний RESERVE начал резать холст впустую:
    // низ сцены вставал на 691 при разрешённых 740, то есть 49 px высоты холста пропадали зря.
    // Замер после правки, 1366×768, все 8 линеек кликами по эскизам: перелив 0 у каждой, низ
    // сцены 735-736, высота холста упирается ровно в бюджет (454-455 px), а ширина расходится
    // по пропорции линейки — Champion 412, Legend 407, Winner 398, Фаворит 399, Волна 397,
    // Space 395, New 374, Star 368. До правки Champion был 372×410.
    // ⚠️ Проверять сменой формы ТОЛЬКО кликом по эскизу. Прямой вызов `buildViews()` из консоли
    // даёт холст 600×800 и перелив 341 — это не дефект, а обход `_displayWidth`/`_availHeight`.
    const RESERVE = 100;
    return Math.max(0, Math.round(window.innerHeight - top - modelsH - RESERVE));
  }

  // Размер холста подстраивается под экран: на десктопе — как раньше (все виды в один ряд),
  // на планшете — 2 в ряд, на телефоне — один большой холст на всю ширину (а не крошечные 210px).
  _displayWidth(n) {
    const gap = 20, chrome = 26; // gap между колонками + паддинг/бордер .canvas-wrap
    const avail = this._availWidth();
    // Телефон (узкий экран ≤560): всегда один холст во всю ширину. Клиент 2026-07-16 —
    // «во весь экран без полей». Раньше при одном виде срабатывала десктопная ветка (300+26
    // влезало в avail) и холст застревал на 300px — теперь на телефоне сразу full-width.
    if (typeof window !== 'undefined' && window.innerWidth <= 560) {
      return Math.max(150, Math.min(520, Math.round(avail - 6)));
    }
    // Один композитный холст (перёд+спина+гетры на одной картинке) — показываем КРУПНО, почти
    // во всю ширину сцены, а не куцым 300px. Клиент 2026-07-17 (Safari): «картинка маленькая».
    // Клиент 2026-07-18: «форма максимально крупно» — потолок поднят 500→600 (исходник мокапа
    // 900px, при 600 CSS всё ещё даунскейл, значит резко). avail-26 не даёт вылезти за сцену.
    // Два раздельных вида (front≠back) остаются по 300px в ряд — там 300 оправдан.
    if (n === 1) {
      return Math.max(300, Math.min(avail - 26, 600));
    }
    const deskDW = n >= 3 ? 210 : 300;
    const rowNeed = n * (deskDW + chrome) + (n - 1) * gap;
    if (avail >= rowNeed) return deskDW; // десктоп: поведение не меняется
    if (n >= 2 && avail >= 2 * (240 + chrome) + gap) { // планшет: 2 в ряд
      return Math.max(150, Math.min(300, Math.floor((avail - gap) / 2) - chrome));
    }
    // Телефон: один холст на всю ширину. Клиент 2026-07-16 — «во весь экран без полей».
    // На мобиле обёртка .canvas-wrap без паддинга/бордера (см. stand.css @560), поэтому вычитаем
    // не 26 (десктопный chrome), а ~6 — холст растягивается почти до краёв экрана.
    return Math.max(150, Math.min(520, Math.round(avail - 6)));
  }

  // Перестроить холсты при смене ширины экрана / повороте телефона (с дебаунсом).
  // Размещения переживают перестройку — они хранятся в this.edit, renderAll их восстановит.
  _installResizeRefit() {
    if (this._resizeInstalled) return;
    this._resizeInstalled = true;
    let t;
    const refit = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const dw = this._displayWidth(this.viewList().length);
        if (Math.abs(dw - (this._lastDisplayWidth || 0)) < 8) return; // мелкие дрожания игнорируем
        this.buildViews();
        this.renderAll({ keepCards: true });
      }, 180);
    };

    // ⚠️ Внутри iframe событие window.resize НЕ приходит: ширина рамки меняется вместе
    // с родительской страницей, а окно вложенного документа об этом не уведомляют.
    // Замер 31.07: ширина 812 → 375, событий resize = 0, холст застрял на 600px в сцене
    // 367px и обрезался слева. Поэтому следим за КОРОБКОЙ своего корня, а не за окном.
    // Реагируем только на ширину: высота меняется от самого холста, и слушать её — петля.
    if (typeof ResizeObserver === 'function') {
      const root = document.getElementById('app') || document.body;
      let lastW = 0;
      const ro = new ResizeObserver((entries) => {
        const w = Math.round(entries[0] && entries[0].contentRect ? entries[0].contentRect.width : 0);
        if (!w || Math.abs(w - lastW) < 2) return;
        lastW = w;
        refit();
      });
      ro.observe(root);
      this._resizeObserver = ro;
    }

    // Подстраховка. ResizeObserver — основной механизм, но он привязан к циклу отрисовки
    // и в некоторых средах события не доставляет (проверено 31.07: ни одного срабатывания
    // при изменении ширины с 380 до 837). Раз речь о живом магазине, добавляем дешёвую
    // сверку раз в секунду: одно чтение ширины, и выход, если она не менялась.
    // Без проверки document.hidden сознательно: страница может считаться скрытой (например,
    // конструктор в рамке на неактивной вкладке), и тогда поворот экрана остался бы незамеченным
    // до следующего действия покупателя. Цена вопроса — одно чтение ширины в секунду.
    this._widthPoll = setInterval(() => {
      const el = document.getElementById('app') || document.body;
      if (!el) return;
      const w = Math.round(el.getBoundingClientRect().width);
      if (!w || w === this._polledWidth) return;
      this._polledWidth = w;
      refit();
    }, 1000);

    window.addEventListener('resize', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const dw = this._displayWidth(this.viewList().length);
        if (Math.abs(dw - (this._lastDisplayWidth || 0)) < 8) return; // мелкие дрожания игнорируем
        this.buildViews();
        // keepCards: не пере-рендерим карточки опций при ресайзе. Иначе появление
        // полосы прокрутки (открыли «Шрифт и цвет» → страница выросла → скроллбар сузил
        // окно на ~15px → resize) стирало DOM карточки и мгновенно закрывало выпадашку
        // шрифта. Клиент 2026-07-16: «не могу выбрать шрифт, открывается и сразу закрывается».
        this.renderAll({ keepCards: true });
      }, 180);
    }, { passive: true });
  }

  // 🔴 Шрифты грузятся ПАРАЛЛЕЛЬНО. Раньше здесь стоял `await face.load()` ВНУТРИ цикла,
  // и каждый следующий файл стартовал только после конца предыдущего. Замер боевого 15.09:
  // 23 промежутка из 24 последовательные, окно 937 мс на проводном канале при задержке ~25 мс,
  // 1 679 КБ — это 75 % веса всей страницы. На телефоне задержка 150-300 мс умножается на 23
  // захода, а не на один; отсюда жалоба клиента «очень долгая загрузка, я бы давно ушёл».
  // ⚠️ Порядок `fontsReady` теперь произвольный — он и раньше никем не читался, но если
  // когда-нибудь понадобится порядок из конфига, брать его из `config.fonts`, а не отсюда.
  // 🔴 ЛЕНИВО: на старте грузим только те шрифты, что реально нужны, остальные — по требованию.
  // Замер боевого 15.09 на мобильном канале (1,6 Мбит/с, задержка 150 мс) дал цену 23 шрифтов
  // на старте: холст появлялся на 12 967 мс, а с заблокированными шрифтами — на 5 418 мс.
  // Разница 7,5 секунды. Сайт на h2, лимита соединений нет — шрифты отнимали именно ПОЛОСУ
  // у мокапа (1,79 МБ против 75 КБ).
  //
  // `loadFonts()` без аргумента — все (так их догружает палитра). `loadFonts([id…])` — только
  // названные. Уже загруженные и уже летящие пропускаем: метод зовут из нескольких мест.
  async loadFonts(ids = null) {
    if (!this.fontsReady) this.fontsReady = [];
    if (!this._шрифтыВПути) this._шрифтыВПути = new Map();
    const нужны = (this.config.fonts || [])
      .filter((f) => !ids || ids.includes(f.id))
      .filter((f) => !this.fontsReady.includes(f.id));
    await Promise.all(нужны.map((f) => {
      if (this._шрифтыВПути.has(f.id)) return this._шрифтыВПути.get(f.id);
      const обещание = (async () => {
        try {
          const face = new FontFace(f.id, `url("${encodeURI(f.file)}")`);
          await face.load();
          document.fonts.add(face);
          this.fontsReady.push(f.id);
        } catch {
          // шрифт не критичен для стенда — падаем на sans-serif
        } finally {
          this._шрифтыВПути.delete(f.id);
        }
      })();
      this._шрифтыВПути.set(f.id, обещание);
      return обещание;
    }));
  }

  // Какие шрифты нужны, чтобы восстановленный черновик нарисовался правильно.
  // 🔴 Шрифт ПО УМОЛЧАНИЮ здесь обязателен, и это не перестраховка. Клиент 18.09 (голосовое):
  // «начинаешь забивать фамилию и номер — РПЛ не применяется… надо нажать на RPL, и тогда
  // применится». Причина: в optCache `fontId` появляется только когда покупатель сам ткнул
  // в палитру, а отрисовка подставляет дефолт неявно (`c.fontId || this.defaultFontId()`).
  // Пока список собирался из одного optCache, FontFace `rpl` не регистрировался вовсе, холст
  // молча падал на системный sans — и в PNG заказа уезжал чужой шрифт, а спецификация честно
  // писала «РПЛ». РПЛ весит 41 КБ против 1,79 МБ всех шрифтов, ради которых делалась ленивость.
  _шрифтыЧерновика() {
    const из = new Set([this.defaultFontId()]);
    for (const c of Object.values(this.optCache || {})) {
      if (c && c.fontId) из.add(c.fontId);
      if (c && c.numberFontId) из.add(c.numberFontId); // свой шрифт номера (25.09)
    }
    return [...из].filter(Boolean);
  }

  // Какие шрифты нужны УЖЕ НАРИСОВАННОМУ макету — берём их из размещений через `resolveFont`
  // (он же откатывает латинский клубный шрифт на РПЛ, когда текст кириллицей), плюс дефолт,
  // который подставляется неявно. Нужен перед сведением PNG: см. `_composeMockupCanvas`.
  _шрифтыМакета() {
    const из = new Set([this.defaultFontId()]);
    for (const p of Object.values(this.placements || {})) {
      if (p && p.type === 'text') из.add(this.resolveFont(p.fontId, p.value));
    }
    return [...из].filter(Boolean);
  }

  // Монограмму бренда «JS» грузим один раз в HTMLImageElement, чтобы renderJetron ставил её
  // синхронно на грудь и шорты. Две версии: чёрная (на светлой ткани) и белая (на тёмной) —
  // renderJetron выбирает по яркости ткани под зоной. Нет файла → текстовый фолбэк «JS».
  async loadBranding() {
    const b = this.config.branding || {};
    const load = async (src) => {
      if (!src) return null;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = encodeURI(src);
      });
      return img;
    };
    // ⚠️ Обе картинки ПАРАЛЛЕЛЬНО. Раньше стояли два `await` подряд, и замер боевого 15.09
    // поймал это в живом виде: чёрная 1084 → 1376 мс, белая стартовала только на 1378.
    // Монограмма ждётся перед первой отрисовкой, поэтому лишние 300 мс тут видны покупателю.
    // Свой catch у каждой: отказ одной не должен лишать нас второй.
    const [чёрная, белая] = await Promise.all([
      load(b.logo).catch(() => null),          // нет знака — фолбэк на текст «JS»
      load(b.logoInverse).catch(() => null),   // нет белой версии — возьмём чёрную
    ]);
    this.brandingImg = чёрная;
    this.brandingImgWhite = белая;
  }

  buildViews() {
    const list = this.viewList();
    const base = this.config.canvas || { width: 900, height: 1200, displayWidth: 450 };
    const displayWidth = this._displayWidth(list.length);
    const maxHeight = this._availHeight();
    const план = { key: list.map((v) => v.id).join('|'), displayWidth, maxHeight };

    // Смена расцветки НЕ повод сносить холсты: состав видов и размеры те же. Снос давал
    // клиентские «блоки скачут» — плашка линейки пропадала, карточка пустела, а новый холст
    // рождался 600×800 и тянул раскладку. Подробности — в `core/ViewsRebuild.js`.
    if (this.views.size === list.length && !needsViewsRebuild(this._viewsPlan, план)) return;
    this._viewsPlan = план;

    // Пересоздаём канвасы (модель могла смениться → появилось/пропало плечо).
    for (const v of this.views.values()) v.dispose();
    this.views.clear();
    this.viewsEl.innerHTML = '';
    this._lastDisplayWidth = displayWidth;

    for (const v of list) {
      const col = document.createElement('div');
      col.className = 'canvas-col';
      const wrap = document.createElement('div');
      wrap.className = 'canvas-wrap';
      const canvasEl = document.createElement('canvas');
      wrap.appendChild(canvasEl);
      // Одиночную картинку не подписываем — она и так одна (клиент 2026-07-12).
      if (list.length > 1) {
        const label = document.createElement('div');
        label.className = 'canvas-label';
        label.textContent = v.label;
        col.appendChild(label);
      }
      col.appendChild(wrap);
      this.viewsEl.appendChild(col);

      const view = new CanvasView(canvasEl, { ...base, displayWidth, maxHeight });
      view.onChange = () => this.updatePrice();
      view.onZoneClick((key) => this.selectZone(key));
      this.views.set(v.id, view);
    }
  }

  // Правая панель-конструктор (дизайн клиента 2026-07-12): заголовок → список опций-карточек
  // (аккордеон + тумблер ON/OFF + крестик) → доп.опции (размер/гетры/джетрон/кол-во) → итог + CTA.
  buildPanel() {
    const p = this.config.prices;
    this.panelEl.innerHTML = `
      <div id="size-first" class="size-first"></div>

      <div id="opt-list" class="opt-list"></div>

      <section id="opt-extra" class="opt-extra">
        <button id="extra-toggle" class="extra-toggle" type="button" aria-expanded="${this.extraOpen ? 'true' : 'false'}">
          <span>Комплектация</span><span class="chev">▾</span>
        </button>
        <div id="extra-body" class="extra-body" ${this.extraOpen ? '' : 'hidden'}>
          <label class="extra-check"><input type="checkbox" id="opt-gaiters" ${this.gaiters ? 'checked' : ''}> <span>Гетры <em>+${money(p.gaiters)}</em></span></label>
          <div class="extra-block qty-block">
            <span class="extra-label">Комплектов</span>
            <div class="qty-stepper">
              <button type="button" id="qty-minus" aria-label="Меньше">−</button>
              <input type="number" id="opt-qty" min="1" value="${this.quantity}" inputmode="numeric">
              <button type="button" id="qty-plus" aria-label="Больше">+</button>
            </div>
          </div>
        </div>
      </section>

      <section id="price-box" class="price-box">
        <button id="price-lines-toggle" class="price-lines-toggle" type="button" aria-expanded="false">
          <span>Детализация</span><span class="chev">▾</span>
        </button>
        <div id="price-lines" class="price-lines" hidden></div>
        <div class="price-foot">
          <span class="price-foot-label">Итого</span>
          <span id="price-total" class="price-total"></span>
        </div>
        <p id="draft-note" class="hint draft-note" hidden></p>
        <button id="order-btn" class="cta">Оформить заказ</button>
      </section>
    `;

    mountCartEditNotice(this.cartEdit,this.panelEl);
    if(this.cartEdit)this.panelEl.querySelector('#order-btn').textContent='Сохранить изменения';

    // «Комплектация» — сворачиваемый блок (клиент 2026-07-15), чтобы «Итого» было выше.
    const extraToggle = this.panelEl.querySelector('#extra-toggle');
    const extraBody = this.panelEl.querySelector('#extra-body');
    extraToggle.onclick = () => {
      this.extraOpen = !this.extraOpen;
      extraBody.hidden = !this.extraOpen;
      extraToggle.setAttribute('aria-expanded', this.extraOpen ? 'true' : 'false');
    };

    // Верхний блок «сначала размер» рисуется отдельно и ПЕРЕрисовывается: buildPanel зовут
    // ровно один раз, а состав кнопок, подписи и выбранный размер меняются по ходу.
    this.renderSizeBar();
    this.panelEl.querySelector('#opt-gaiters').onchange = (e) => { this.gaiters = e.target.checked; this.updatePrice(); };

    const qty = this.panelEl.querySelector('#opt-qty');
    const setQty = (n) => { this.quantity = Math.max(1, n || 1); qty.value = this.quantity; this.updatePrice(); };
    qty.onchange = () => setQty(+qty.value);
    this.panelEl.querySelector('#qty-minus').onclick = () => setQty(this.quantity - 1);
    this.panelEl.querySelector('#qty-plus').onclick = () => setQty(this.quantity + 1);

    this.panelEl.querySelector('#order-btn').onclick = () => this.showOrder();
    const linesToggle = this.panelEl.querySelector('#price-lines-toggle');
    linesToggle.onclick = () => {
      const lines = this.panelEl.querySelector('#price-lines');
      const open = lines.hidden;
      lines.hidden = !open;
      linesToggle.setAttribute('aria-expanded', String(open));
      linesToggle.classList.toggle('open', open);
    };

    this.renderOptionCards();
  }

  // Блок выбора цвета и модели на тёмной сцене (дизайн 2026-07-12).
  //
  // Пишет в ДВА хоста, а не в один: клиент 31.08 (11:20) уводит палитру влево от макета,
  // а карусель эскизов оставляет прямо под макетом. Пока оба блока лежали в одном #colorpick
  // и рисовались одним innerHTML, развести их по раскладке было нечем.
  //
  // Надписей над блоками больше нет — все три убраны по его же просьбе («убрать все ненужные
  // надписи над этими блоками», критерий: конструктор помещается в один экран ноутбука
  // 1366×768). Имя цвета при этом не потеряно: оно живёт в `title`/`aria-label` каждого свотча.
  // Кнопка «Скачать макет» уехала на плашку внутрь картинки (`_renderLineBadge`).
  buildColorPicker() {
    const palHost = document.getElementById('colorpick');
    // ⚠️ Узел эскизов НЕ требуем, а обеспечиваем. Раньше здесь стоял ранний выход по его
    // отсутствию, и он молча гасил палитру целиком: замер на боевом 06.09 дал 0 свотчей
    // вместо 15 у покупателя со старой разметкой в кэше и свежим скриптом. Разбор — в
    // шапке `core/ModelHost.js`.
    const modHost = обеспечитьУзелМоделей(palHost);
    if (!palHost || !modHost) return;
    const colors = this.config.colors || [];
    palHost.innerHTML = `
      <div class="color-palette">
        ${colors.map((c) => `<button class="pcolor ${c.id === this.colorId ? 'active' : ''}"
           data-color="${c.id}" title="${escapeHtml(c.name)}" aria-label="${escapeHtml(c.name)}"
           style="background:${c.hex}"></button>`).join('')}
      </div>
    `;

    palHost.querySelectorAll('.pcolor').forEach((b) => {
      b.onclick = async () => {
        if (b.dataset.color === this.colorId) return;
        this.colorId = b.dataset.color;
        const first = this.formsForColor(this.colorId)[0];
        if (first) this.formId = first.id;
        // ⚠️ `buildColorPicker()` здесь звать НЕЛЬЗЯ — ровно та же починка, что ниже у моделей.
        // Клиент 01.09: «у цветов сделать так же как у формы, не перекидывать курсор на первый
        // цвет». Палитра — ПОЛНЫЙ список `config.colors`, от выбора он не зависит: меняется
        // только `.active`. Перерисовка innerHTML сбрасывала `scrollLeft` палитры в 0 (замер:
        // 362 → 0), и на телефоне лента уезжала к первому цвету. Переставляем класс руками,
        // а перерисовываем только карусель — её состав у другого цвета действительно другой.
        palHost.querySelectorAll('.pcolor.active').forEach((a) => a.classList.remove('active'));
        b.classList.add('active');
        this._buildModelCarousel();
        this.buildViews();
        await this.renderAll();
      };
    });
    this._buildModelCarousel();
  }

  // Карусель эскизов моделей. Вынесена из `buildColorPicker()`, чтобы смена цвета
  // перерисовывала только её и не трогала DOM палитры (иначе теряется её прокрутка).
  _buildModelCarousel() {
    const modHost = document.getElementById('modelpick');
    if (!modHost) return;
    const models = this.formsForColor(this.colorId);
    modHost.innerHTML = `
      <div class="model-carousel">
        ${models.map((f) => `<button class="model-card ${f.id === this.formId ? 'active' : ''}"
           data-form="${f.id}" title="${escapeHtml(f.line)} ${escapeHtml(f.color)}">
           <span class="model-thumb"><img src="${encodeURI(f.images.front)}" alt="${escapeHtml(f.line)}" loading="lazy"></span>
        </button>`).join('')}
      </div>
    `;
    modHost.querySelectorAll('.model-card').forEach((b) => {
      b.onclick = async () => {
        if (b.dataset.form === this.formId) return;
        this.formId = b.dataset.form;
        // ⚠️ `buildColorPicker()` здесь звать НЕЛЬЗЯ, и это не оптимизация, а починка.
        // Клиент 31.08 (10:53): «нажимаете на самую правую — бегунок обратно в левое
        // перекидывается… чтобы форма осталась на месте и просто выделялась рамкой именно
        // та, которую нажали». Перерисовка innerHTML сбрасывает `scrollLeft` карусели.
        // Смена модели внутри одного цвета не меняет ни палитру, ни состав карусели —
        // значит достаточно переставить `.active` и перестроить холсты.
        modHost.querySelectorAll('.model-card.active').forEach((a) => a.classList.remove('active'));
        b.classList.add('active');
        this.buildViews();
        await this.renderAll();
      };
    });
  }

  // ── Модель опций (аккордеон + кэш + тумблер) ─────────────────────────────
  // Опция описана в config.placementOptions; зоны и цены берутся из formZones (единый источник).

  availableOptions() {
    const zoneKeys = new Set(this.formZones.map((z) => `${z.view}:${z.key}`));
    return (this.config.placementOptions || []).filter((opt) =>
      this.optionPkeys(opt).every((pk) => zoneKeys.has(pk))
    );
  }

  optionById(id) { return (this.config.placementOptions || []).find((o) => o.id === id); }

  // Зоны опции: name_number → [nameZone, numberZone]; остальные → [zone].
  optionPkeys(opt) {
    return opt.kind === 'name_number' ? [opt.nameZone, opt.numberZone] : [opt.zone];
  }

  zoneByPkey(pkey) {
    const key = pkey.split(':').slice(1).join(':');
    return this.formZones.find((z) => z.key === key) || null;
  }

  // Цена опции = сумма цен её зон (номер на шортах/спине бесплатен → 0).
  optionPrice(opt) {
    let sum = 0;
    for (const pk of this.optionPkeys(opt)) {
      const z = this.zoneByPkey(pk);
      if (z) sum += z.price || 0;
    }
    return sum;
  }

  // Введены ли данные (тумблер показывается только если есть что показывать).
  optionHasData(opt) {
    const c = this.optCache[opt.id];
    if (!c) return false;
    if (opt.kind === 'name_number') return !!(c.name || c.number);
    if (opt.kind === 'upload') return !!c.image;
    if (opt.kind === 'number') return !!c.number;
    return !!(c.text || c.image); // text_or_upload
  }

  // Активна = есть данные И тумблер ON (иначе на макет не наносим).
  optionActive(opt) { return this.optionHasData(opt) && this.optShown[opt.id] !== false; }

  // Нанести данные опции на канвас + в модель размещений.
  applyOption(opt) {
    const c = this.optCache[opt.id] || {};
    const draw = (pkey, entry) => {
      const zone = this.zoneByPkey(pkey);
      if (!zone) return;
      const view = this.targetView(zone);
      this.edit = setPlacement(this.edit, pkey, entry);
      if (!view) return;
      if (entry.type === 'text') view.placeText(zone, entry.value, this.resolveFont(entry.fontId, entry.value), entry.color);
      else if (entry.type === 'image') {
        // placeImage асинхронный: пока картинка грузится, renderJetron уже отработал и пропустил
        // дубль логотипа на шортах (_placeShortsLogo выходит, если картинка ещё не готова, и ждёт
        // «следующего рендера», которого никто не назначал). Клиент 30.07 на видео: «добавляем
        // логотип на груди, он не выскакивает, если начну щёлкать — появляется». Повторяем
        // раскладку штатных знаков после загрузки.
        view.placeImage(zone, entry.value)
          .then(() => this.renderJetron())
          .catch(() => { /* картинка не загрузилась — на макете её просто нет */ });
      }
    };
    if (opt.kind === 'name_number') {
      const fontId = c.fontId || this.defaultFontId();
      // Клиент 25.09: у номера свой шрифт, по умолчанию — шрифт фамилии. Номер на шортах
      // зеркалит эту же запись (`_placeShortsNumber`), поэтому идёт тем же шрифтом.
      const номерШрифт = шрифтНомера(c, fontId);
      const color = c.color || this.textColor;
      if (c.name) draw(opt.nameZone, { type: 'text', value: c.name, fontId, color });
      else this.removePk(opt.nameZone);
      if (c.number) draw(opt.numberZone, { type: 'text', value: c.number, fontId: номерШрифт, color });
      else this.removePk(opt.numberZone);
    } else if (opt.kind === 'upload') {
      if (c.image) draw(opt.zone, { type: 'image', value: c.image });
    } else if (opt.kind === 'number') {
      // Цвет и шрифт ведомые: 30.08 клиент просил привязать номер на груди к надписям на
      // спине по цвету, 31.08 — по шрифту. Своей карточки выбора у номера на груди нет,
      // поэтому раньше он выходил значениями по умолчанию: на скриншоте чёрным при белой
      // спине и чужим шрифтом.
      const color = linkedNumberColor(this.config.placementOptions, this.optCache, this.textColor);
      const fontId = linkedNumberFont(this.config.placementOptions, this.optCache, this.defaultFontId());
      if (c.number) draw(opt.zone, { type: 'text', value: c.number, fontId, color });
    } else { // text_or_upload
      // Клиент 13.09 голосовым: «логотип на груди большой и логотип на спине под номером —
      // их шрифты, ну и цвет тоже… нужно привязать к шрифту фамилии и номера». Раньше оба
      // брали общий дефолт, и «ФК ПРАГМА» выходила чужим шрифтом рядом с «MATVEEV 7».
      // Привязка идёт ДЕФОЛТОМ, а не жёстко: свой выбор покупателя в карточке сильнее —
      // иначе выбор шрифта в этой опции перестал бы что-либо значить.
      const вед = this._ведомыеОтСпины();
      if (c.image) draw(opt.zone, { type: 'image', value: c.image });
      else if (c.text) draw(opt.zone, { type: 'text', value: c.text, fontId: c.fontId || вед.fontId, color: c.color || вед.color });
    }
  }

  // Шрифт и цвет, которые ведомая надпись берёт со спины, пока покупатель не выбрал свои.
  // Одно место на отрисовку и на карточку опции: разъехавшись, они дали бы подсвеченный
  // в карточке шрифт, не совпадающий с тем, что нарисовано на макете.
  // ⚠️ С 25.09 шрифт надписям даёт ФАМИЛИЯ, а не номер (голосовое 13:35: «шрифт на груди
  // логотипа и под номером, он привязан к фамилии»): у номера бывает латинский клубный шрифт.
  _ведомыеОтСпины() {
    return {
      fontId: linkedLetterFont(this.config.placementOptions, this.optCache, this.defaultFontId()),
      color: linkedNumberColor(this.config.placementOptions, this.optCache, this.textColor)
    };
  }

  removePk(pkey) {
    if (!(pkey in this.placements)) return;
    this.edit = removePlacement(this.edit, pkey);
    const zone = this.zoneByPkey(pkey);
    const view = zone && this.targetView(zone);
    if (view) view.removeFromZone(zone.key);
  }

  // Убрать опцию с макета, НЕ трогая кэш (клиент: «щёлкает и смотрит»).
  hideOption(opt) {
    for (const pk of this.optionPkeys(opt)) this.removePk(pk);
  }

  // Тумблер ON/OFF — прячет/возвращает без повторной загрузки.
  toggleOption(opt) {
    if (!this.optionHasData(opt)) return;
    const on = this.optShown[opt.id] !== false;
    this.optShown[opt.id] = !on;
    if (this.optShown[opt.id]) this.applyOption(opt);
    else this.hideOption(opt);
    this.renderJetron();
    this.renderOptionCards();
    this.updatePrice();
  }

  // Аккордеон: открыть карточку, закрыв предыдущую.
  openOption(id) {
    this.openOpt = this.openOpt === id ? null : id;
    this.renderOptionCards();
    if (this.openOpt) {
      const card = this.panelEl.querySelector(`.opt-card[data-opt="${id}"]`);
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  // Крестик: реально очищает кэш → кнопка загрузки снова становится «плюсом».
  deleteOption(opt) {
    this.hideOption(opt);
    delete this.optCache[opt.id];
    delete this.optShown[opt.id];
    if (this.logoOriginals) { delete this.logoOriginals[opt.id]; }
    this.renderJetron();
    this.renderOptionCards();
    this.updatePrice();
  }

  // Обновить кэш опции и синхронизировать макет.
  // Клиент 2026-07-16: любой ВВОД/ПРАВКА данных авто-включает тумблер ON — даже если раньше
  // его выключили вручную («после его отключения дальнейшее изменение происходило только вручную»).
  // Пустое поле (стёрли всё) — прячем с макета, состояние тумблера не трогаем.
  setOptData(opt, patch) {
    this.optCache[opt.id] = Object.assign({}, this.optCache[opt.id], patch);
    if (this.optionHasData(opt)) {
      this.optShown[opt.id] = true; // авто-ON при любом вводе данных
      this.applyOption(opt);
    } else {
      this.hideOption(opt);
    }
    // Номер на груди ведомый по цвету (клиент 30.08) и по шрифту (31.08). Своих карточек
    // выбора у него нет, поэтому смена на спине обязана перерисовать и его — иначе привязка
    // сработала бы только при следующем вводе номера, то есть на глаз выглядела бы как её
    // отсутствие. ⚠️ Условие держит `ВЕДУЩИЕ_ПОЛЯ`, а не список полей здесь: шрифт добавили
    // в значения 31.08, а сюда забыли, и на экране грудь оставалась прежним шрифтом.
    if (opt.kind === 'name_number' && ведомыеПерерисовать(patch)) {
      for (const o of this.availableOptions()) {
        if (!this.optionActive(o)) continue;
        // Текстовые «логотипы» ведомые с 13.09 — но только пока это ТЕКСТ: загруженную
        // картинку перерисовывать незачем, шрифт и цвет её не касаются. Свой выбор
        // покупателя переживёт перерисовку, его держит `c.fontId ||` в applyOption().
        const свой = this.optCache[o.id] || {};
        const ведомый = o.kind === 'number' || (o.kind === 'text_or_upload' && !свой.image);
        if (ведомый) this.applyOption(o);
      }
    }
    this.renderJetron();
    this.updatePrice();
  }

  // Map размещений → сериализуемый массив для buildOrder (контракт корзины/U1).
  placementsArray() {
    const out = [];
    for (const [composite, p] of Object.entries(this.placements)) {
      const [view, ...rest] = composite.split(':');
      out.push({ view, zoneKey: rest.join(':'), type: p.type, value: p.value, fontId: p.fontId, color: p.color });
    }
    return out;
  }

  // Модалки внутри iframe: position:fixed якорится ко ВСЕЙ высоте iframe, а не к видимой
  // области родительской страницы. На встроенном сайте (конструктор в iframe на странице
  // WooCommerce) окно уезжает за экран — клиент 2026-07-16: «таблица размеров сползает вниз».
  // Если мы в iframe того же origin — позиционируем оверлей абсолютно в текущую видимую
  // полосу iframe и держим её при прокрутке. Cross-origin/standalone — мягко остаёмся на fixed.
  _mountOverlay(overlay) {
    document.body.appendChild(overlay);
    try {
      if (window.self === window.top) return; // не встроено — обычный fixed из CSS
      const fe = window.frameElement;         // null или бросит при cross-origin
      if (!fe) return;
      const pv = window.parent;
      const card = overlay.querySelector('.order-card');
      // Высота липкой/фиксированной шапки родителя В ДАННЫЙ МОМЕНТ. Тема сайта прячет шапку
      // при прокрутке вниз и выезжает ей навстречу при прокрутке вверх — считаем динамически на
      // каждый скролл (клиент 2026-07-17: «верх таблицы заползает под шапку», «из корзины нет выхода»).
      const parentHeaderBottom = () => {
        try {
          const pd = pv.document;
          let b = 0;
          pd.querySelectorAll('header, #masthead, #wpadminbar, .sticky, [class*="header" i], [class*="sticky" i], [role="banner"]').forEach((el) => {
            const cs = pv.getComputedStyle(el);
            if (cs.position !== 'fixed' && cs.position !== 'sticky') return;
            const rr = el.getBoundingClientRect();
            // только то, что реально закрывает верх экрана прямо сейчас
            if (rr.top <= 2 && rr.height > 8 && rr.height < 250 && rr.width > (pv.innerWidth || 0) * 0.5) {
              b = Math.max(b, rr.bottom);
            }
          });
          return b;
        } catch { return 0; }
      };
      const reposition = () => {
        const r = fe.getBoundingClientRect();
        const vh = pv.innerHeight || document.documentElement.clientHeight;
        const hdr = parentHeaderBottom();
        const top = Math.max(0, hdr - r.top);                 // старт ниже шапки родителя
        const bottom = Math.min(fe.clientHeight, vh - r.top); // низ видимой полосы iframe
        const h = Math.max(0, bottom - top);
        if (h <= 0) return; // iframe полностью за экраном — не трогаем
        overlay.style.position = 'absolute';
        overlay.style.top = top + 'px';
        overlay.style.left = '0';
        overlay.style.right = '0';
        overlay.style.bottom = 'auto';
        overlay.style.height = h + 'px';
        overlay.style.overflow = 'hidden';   // модалка не вылезает за видимую полосу
        overlay.style.alignItems = 'center';
        // карточка скроллится ВНУТРИ полосы → липкие шапка (с крестиком) и подвал всегда видны
        if (card) card.style.maxHeight = h + 'px';
      };
      reposition();
      const onMove = () => reposition();
      pv.addEventListener('scroll', onMove, { passive: true });
      pv.addEventListener('resize', onMove, { passive: true });
      const origRemove = overlay.remove.bind(overlay);
      overlay.remove = () => {
        pv.removeEventListener('scroll', onMove);
        pv.removeEventListener('resize', onMove);
        origRemove();
      };
    } catch { /* cross-origin — остаёмся на fixed, деградация мягкая */ }
  }

  // Оформление заказа (ТЗ §6): выбор размера (детское/взрослое) → таблица размеров →
  // предложение гетр → итог → «В корзину» (на боевом уходит в WooCommerce + на почту grc2@bk.ru).
  showOrder() {
    const overlay = document.createElement('div');
    overlay.className = 'order-overlay';
    const card = document.createElement('div');
    card.className = 'order-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-label', 'Оформление заказа');
    overlay.appendChild(card);
    this._mountOverlay(overlay);

    const close = () => overlay.remove();
    overlay.onclick = (e) => { if (e.target === overlay) close(); };

    const render = () => {
      const order = buildOrder({
        formPrice: this.currentFormPrice(),
        config: this.config,
        formId: this.formId,
        ageCategory: this.ageCategory,
        gaiters: this.gaiters,
        jetron: this.jetron,
        quantity: this.quantity,
        placements: this.placementsArray()
      });
      this.lastOrder = order; // отладочный доступ + будущая отправка в WooCommerce (U1)

      // Клиент 2026-07-27: «фамилия и номер разъединены отдельно, номер без цены — объединить,
      // написать Иванов 23, 600 рублей». Зоны одной ценовой группы (priceGroup) сливаем в ОДНУ строку:
      // значения через пробел, цена группы показывается один раз. Порядок групп — как в order.items.
      const mergedItems = (() => {
        const groups = new Map();
        for (const i of order.items) {
          const g = i.priceGroup || i.zoneKey;
          if (!groups.has(g)) groups.set(g, []);
          groups.get(g).push(i);
        }
        const out = [];
        for (const [g, list] of groups) {
          if (list.length === 1) { out.push(list[0]); continue; }
          const opt = (this.config.placementOptions || []).find((o) => o.id === g);
          const value = list.map((i) => (i.text ? i.text : (i.type === 'image' ? 'логотип' : ''))).filter(Boolean).join(' ');
          out.push({
            view: list[0].view,
            label: opt ? opt.title : list.map((i) => i.label).join(' + '),
            text: value,
            type: 'text',
            price: Math.max(...list.map((i) => i.price || 0))
          });
        }
        return out;
      })();

      const itemsRows = mergedItems.length
        ? mergedItems.map((i) => `<tr>
            <td>${i.label}</td>
            <td class="dim">${(VIEW_LABEL[i.view] || i.view).toLowerCase()}</td>
            <td>${i.text ? escapeHtml(i.text) : (i.type === 'image' ? 'логотип' : '')}</td>
            <td class="num">${i.price ? money(i.price) : '—'}</td>
          </tr>`).join('')
        : `<tr><td colspan="4" class="dim">Нанесений нет — чистая форма.</td></tr>`;

      card.innerHTML = `
        <div class="order-head">
          <h2>Оформление заказа</h2>
          <button class="order-close" aria-label="Закрыть">×</button>
        </div>
        <div class="order-body">
          <div class="order-row"><span>Модель</span><b><span class="dot" style="background:${order.colorHex}"></span>${order.formName}</b></div>

          <h3 style="margin:14px 0 6px">1. Размер</h3>
          <div class="row">
            ${this.ageOptionsNow().map((age) => (
    `<label><input type="radio" name="ord-age" value="${age}" ${this.ageCategory === age ? 'checked' : ''}> ${age === 'adult' ? 'Взрослый' : 'Детский'} (${money(this.formPriceFor(age))})</label>`
  )).join('')}
          </div>
          ${this.sizeTableHtml(this.ageCategory)}

          <h3 style="margin:14px 0 6px">2. Гетры</h3>
          <label><input type="checkbox" id="ord-gaiters" ${this.gaiters ? 'checked' : ''}> Добавить гетры (+${money(this.config.prices.gaiters)})</label>

          <h3 style="margin:14px 0 6px">3. Нанесения</h3>
          <table class="order-items">
            <thead><tr><th>Нанесение</th><th>Где</th><th>Значение</th><th class="num">Цена</th></tr></thead>
            <tbody>${itemsRows}</tbody>
          </table>

          <div class="order-totals">
            <div class="pline"><span>Размер</span><span>${this.size ? escapeHtml(this.size) : '—'}</span></div>
            <div class="pline"><span>Форма</span><span>${money(order.price.formPrice)}</span></div>
            ${order.price.placementTotal ? `<div class="pline"><span>Нанесение</span><span>${money(order.price.placementTotal)}</span></div>` : ''}
            ${order.price.gaitersPrice ? `<div class="pline"><span>Гетры</span><span>${money(order.price.gaitersPrice)}</span></div>` : ''}
            ${order.price.discountPct ? `<div class="pline discount"><span>Скидка Джетрон</span><span>−${Math.round(order.price.discountPct * 100)}%</span></div>` : ''}
            <div class="pline"><span>За комплект</span><span>${money(order.price.perKit)}</span></div>
            <div class="pline"><span>Комплектов</span><span>${order.quantity}</span></div>
          </div>
          <div class="order-grand">Итого: <b>${money(order.price.grandTotal)}</b></div>
        </div>
        <p class="hint">Данные и файлы макета используются для подготовки и выполнения заказа. <a href="/privacy-policy/" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:underline">Политика конфиденциальности</a>.</p>
        <div class="order-foot">
          <button class="order-close ghost">Продолжить редактирование</button>

<button id="order-confirm">В корзину</button>
        </div>`;

      card.querySelectorAll('.order-close').forEach((b) => { b.onclick = close; });
      card.querySelectorAll('input[name="ord-age"]').forEach((r) => {
        r.onchange = () => {
          this.ageCategory = r.value;
          this.size = ''; // размерные ряды детской/взрослой различаются — сбрасываем выбор
          this.syncPanelControls();
          this.updatePrice();
          render();
        };
      });
      // Выбор конкретного размера — клик по строке или радиокнопке.
      card.querySelectorAll('.size-row').forEach((tr) => {
        tr.onclick = () => {
          this.size = tr.dataset.size;
          render();
        };
      });
      card.querySelector('#ord-gaiters').onchange = (e) => {
        this.gaiters = e.target.checked;
        this.syncPanelControls();
        this.updatePrice();
        render();
      };
      if(this.cartEdit)card.querySelector('#order-confirm').textContent='Сохранить изменения';
      card.querySelector('#order-confirm').onclick = async () => {

        const foot = card.querySelector('.order-foot');
        const btn = card.querySelector('#order-confirm');
        if (!this.size) {
          // Клиент 2026-07-15: размер обязателен, но раньше его нельзя было выбрать.
          const hint = card.querySelector('.size-hint');
          if (hint) {
            hint.classList.add('need');
            hint.innerHTML = 'Пожалуйста, выберите размер из таблицы';
            hint.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
          return;
        }
        const woo = this.config.woo || await this._wooConfig();
        if (!woo || !woo.productId) {
          // Standalone/preview без WooCommerce: показываем что заказ собран.
          foot.innerHTML = `<p class="hint" style="margin:0">Заказ собран: макет, файлы и надписи готовы к передаче.</p>`;
          return;
        }
        btn.disabled = true;
        btn.textContent = this.cartEdit ? 'Сохраняем…' : 'Добавляем…';
        try {
          const png = await this.mockupDataURL('image/jpeg', 0.85);
          const spec = this._specText(this.lastOrder);
          const base = String(woo.siteUrl || '').replace(/\/$/, '');
          const form = document.createElement('form');
          form.method = 'POST';
          form.action = `${base}/?add-to-cart=${encodeURIComponent(woo.productId)}`;
          form.target = '_top';
          form.style.display = 'none';
          const add = (n, v) => { const i = document.createElement('input'); i.type = 'hidden'; i.name = n; i.value = v; form.appendChild(i); };

          add('quantity', String(this.lastOrder.quantity || 1));
          add('jetron_spec', spec);
          add('jetron_size', this.size);
          add('jetron_total', String(this.lastOrder.price.grandTotal));
          // Спецификация для пересчёта цены НА СЕРВЕРЕ (jetron-orders.php). Число выше сервер
          // ценой не считает — только сверяет с собственным расчётом: иначе цену корзины можно
          // было бы поставить любую, подменив поле в браузере.
          add('jetron_order', JSON.stringify({
            age: this.ageCategory,
            model: (this.form && this.form.line) || '',
            color: (this.form && this.form.color) || '',
            size: this.size,
            groups: [...new Set(this.usedZones().map((z) => z.priceGroup))],
            gaiters: !!this.gaiters,
            jetron: { chest: !!(this.jetron && this.jetron.chest), back: !!(this.jetron && this.jetron.back) }
          }));
          if (png) add('jetron_png', png);
          await appendCartEdit(form,uniformSnapshot(this,snapshotOf),this.cartEdit);
          // Исходники логотипов уходят в заказ отдельными файлами (клиент 15.09: «в заказе
          // не подтянулся файл с логотипом, пришлось человека просить присылать отдельно»).
          // Приёмник уже есть в теме — WC_Cart_Logo_Jetronsport ждёт массив ID вложений
          // в `additional.logos` и сам пишет метки заказа и рисует ссылки. Раньше уезжал
          // только сведённый макет, исходник не покидал браузер вовсе.
          if (!form.elements.namedItem('jtn_editor_state')) for (const o of (this.config.placementOptions || [])) {
            const c = this.optCache[o.id];
            if (c && c.image && this.optionActive(o)) {
              // Исходный файл покупателя, если он у нас есть: пережатая копия годится
              // для экрана, но не для печати (клиент 22.09 просил «именно тем файлом»).
              const исходник = this.logoOriginals && this.logoOriginals[o.id];
              add('jetron_logos[]', исходник || c.image);
            }
          }
          document.body.appendChild(form);
          form.submit();
        } catch (e) {
          btn.disabled = false;
          btn.textContent = this.cartEdit ? 'Сохранить изменения' : 'В корзину';
          foot.insertAdjacentHTML('beforeend', `<p class="hint" style="color:#c0392b;margin:6px 0 0">Не удалось добавить в корзину: ${escapeHtml(e.message)}. Попробуйте ещё раз.</p>`);
        }
      };
    };

    render();
  }

  /**
   * Верхний блок панели: размерная категория, таблица размеров и выбранный размер.
   *
   * Клиент 09.09 голосовым: «переносим вот эти кнопки из комплектации, детская и взрослая,
   * в самый верх… по умолчанию стоит детская… а внизу кнопка таблица размеров, человек её
   * открывает, видит, какие есть размеры, сразу выбирает размер, а дальше уже пошёл по
   * конструктору рисовать. Потому что, допустим, какого-то размера не будет, чтобы он лишнее
   * время своё не тратил на заполнение этого конструктора». До этого размер прятался в
   * свёрнутой «Комплектации», а выбрать его можно было только в модалке заказа — то есть
   * ПОСЛЕ всей работы над макетом.
   */
  renderSizeBar() {
    const box = this.panelEl && this.panelEl.querySelector('#size-first');
    if (!box) return;
    box.innerHTML = `
      <div class="seg" id="age-seg"></div>
      <div class="size-first-row">
        <button id="size-btn" class="linkbtn" type="button">Таблица размеров</button>
        <span class="size-chosen">${this.size ? `Размер: <b>${escapeHtml(this.size)}</b>` : 'Размер не выбран'}</span>
      </div>`;
    this.renderAgeSeg();
    box.querySelector('#size-btn').onclick = () => this.showSizes();
  }

  /**
   * Размерные категории, которые можно предложить на текущей расцветке.
   * Клиент 09.09: «если он нажал на чемпион, зачем показывать взрослую цену, если её у нас
   * в природе нет». Каталог знает ответ, конфиг — нет.
   */
  ageOptionsNow() {
    return ageOptions(this.catalogPrices, {
      line: this.form && this.form.line,
      color: this.form && this.form.color,
    });
  }

  /**
   * Перерисовать сегмент «Детская | Взрослая».
   *
   * Цены на кнопках больше НЕТ. Клиент 09.09 (голосовое 08:42) по собственному скриншоту:
   * «я открыл форму New, цена внизу итого стоит правильно, 780, а взрослая-детская стоит
   * 1090 и 1280… предлагаю взрослая-детская цены там убрать, пускай внизу она стоит и всё…
   * просто надпись взрослая и детская, покрупнее сделаем». Расхождение было настоящим:
   * подписи брались из запасного прайса конфига, а «Итого» — из каталога, и на New они
   * расходились втрое. Цена на экране теперь одна, внизу.
   *
   * Рисуем отдельным методом, а не в `buildPanel()`: ту зовут ровно один раз за жизнь
   * страницы, а состав кнопок зависит от расцветки — на Чемпионе взрослой нет вовсе.
   */
  renderAgeSeg() {
    const box = this.panelEl && this.panelEl.querySelector('#age-seg');
    if (!box) return;
    const ПОДПИСЬ = { adult: 'Взрослая', child: 'Детская' };
    const опции = this.ageOptionsNow();
    box.innerHTML = опции.map((age) => (
      `<button class="seg-btn ${age === this.ageCategory ? 'active' : ''}" data-age="${age}">${ПОДПИСЬ[age]}</button>`
    )).join('');
    box.querySelectorAll('.seg-btn').forEach((b) => {
      b.onclick = () => {
        this.ageCategory = b.dataset.age;
        this.size = ''; // размерные ряды детской и взрослой различаются — выбор сбрасываем
        this.updatePrice();
      };
    });
  }

  // Синхронизировать контролы левой панели с состоянием, изменённым внутри модалки заказа.
  syncPanelControls() {
    this.renderSizeBar();
    const g = this.panelEl.querySelector('#opt-gaiters');
    if (g) g.checked = this.gaiters;
  }

  // Таблица размеров (ТЗ 6): показываем сетки из конфига для всех категорий.
  /** Сетка размеров под возраст: сперва таблица модели из ACF (клиент 31.07 показал видео —
   * она уже заведена у него в админке WooCommerce, по каждой модели своя), иначе — сетка
   * из конфига конструктора, отфильтрованная по размерам карточки (старый путь, запасной).
   */
  gridForAge(ageCategory) {
    const modelGrid = this.catalogPrices
      ? resolveFormSizeGrid(this.catalogPrices, {
        line: this.form && this.form.line,
        color: this.form && this.form.color,
        ageCategory,
      })
      : null;
    if (modelGrid) return modelGrid;

    const grid = this.config.sizes?.[ageCategory];
    if (!grid) return null;
    const sizes = this.catalogPrices
      ? resolveFormSizes(this.catalogPrices, {
        line: this.form && this.form.line,
        color: this.form && this.form.color,
        ageCategory,
      })
      : [];
    return filterGridBySizes(grid, sizes);
  }

  /**
   * Таблица размеров, в которой размер ВЫБИРАЕТСЯ. Одна на два места — верхний блок панели
   * и модалку заказа.
   *
   * Клиент 09.09: «у нас в конструкторе две таблицы размеров, в комплектации и в заказе.
   * В комплектации нельзя выбрать размер, а в заказе можно». Две разных таблицы и были
   * причиной: справочная в «Комплектации» и выбирающая в заказе. Теперь разметка общая,
   * а обработчики свои у каждого места.
   */
  sizeTableHtml(cat) {
    // Клиент 30.07: набор размеров у линеек разный, показываем ровно тот, что в карточке.
    const grid = this.gridForAge(cat);
    if (!grid) return '';
    return `<table class="order-items size-select">
      <thead><tr><th aria-label="Выбор"></th>${grid.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>
      <tbody>${grid.rows.map((row) => {
    // В заказ уходит однозначная подпись: у формы бирочный размер и российский —
    // РАЗНЫЕ шкалы (бирка L это 46 (S) RU), одна буква без пояснения путает менеджера.
    const второй = row.length > 1 && row[1] && row[1] !== '—' ? ` (${row[1]})` : '';
    const sz = String(row[0]) + второй;
    const on = this.size === sz;
    return `<tr class="size-row${on ? ' sel' : ''}" data-size="${escapeHtml(sz)}">
          <td class="pick"><input type="radio" name="ord-size" value="${escapeHtml(sz)}" ${on ? 'checked' : ''}></td>
          ${row.map((cell) => `<td>${escapeHtml(String(cell))}</td>`).join('')}
        </tr>`;
  }).join('')}</tbody>
    </table>
    <p class="size-hint">${this.size ? `Выбран размер: <b>${escapeHtml(this.size)}</b>` : 'Выберите размер из таблицы выше'}</p>`;
  }

  showSizes() {
    // Раньше показывали ОБЕ сетки сразу: клиент 30.07 попросил только ту, что относится к выбору.
    // С 09.09 таблица не справочная, а выбирающая: покупатель узнаёт про размер ДО того, как
    // потратит время на макет («допустим, какого-то размера не будет… чтобы он лишнее время
    // своё не тратил на заполнение этого конструктора»).
    const grid = this.gridForAge(this.ageCategory);
    const overlay = document.createElement('div');
    overlay.className = 'order-overlay';
    overlay.innerHTML = `
      <div class="order-card" role="dialog" aria-label="Таблица размеров">
        <div class="order-head">
          <h2>Таблица размеров</h2>
          <button class="order-close" aria-label="Закрыть">×</button>
        </div>
        <div class="order-body">
          ${grid ? `<h3 style="margin:14px 0 6px">${escapeHtml(grid.title || 'Размеры')}</h3>` : ''}
          ${this.sizeTableHtml(this.ageCategory)}
          <p class="hint">Замеряйте по росту/обхвату груди. При сомнении между размерами берите больший.</p>
        </div>
      </div>`;
    this._mountOverlay(overlay);
    const close = () => overlay.remove();
    overlay.querySelectorAll('.order-close').forEach((b) => { b.onclick = close; });
    overlay.onclick = (e) => { if (e.target === overlay) close(); };
    // Клик по строке — это и есть выбор: закрываем сразу, чтобы человек вернулся к макету.
    overlay.querySelectorAll('.size-row').forEach((tr) => {
      tr.onclick = () => {
        this.size = tr.dataset.size;
        this.renderSizeBar();
        this._saveDraft();
        close();
      };
    });
  }

  // Собрать все виды (перёд/спина/плечо) в один canvas без служебных рамок.
  async _composeMockupCanvas() {
    // ⚠️ Шрифты ленивые (см. `loadFonts`): к моменту сведения нужный мог ещё не приехать —
    // тогда в заказ уедет PNG, нарисованный системным sans, а спецификация назовёт РПЛ.
    // Дожидаемся ровно те шрифты, которыми рисуем, и перерисовываем, если что-то доехало.
    const былоШрифтов = (this.fontsReady || []).length;
    await this.loadFonts(this._шрифтыМакета());
    if ((this.fontsReady || []).length !== былоШрифтов) await this.renderAll({ keepCards: true });

    const loadImg = (url) => new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = url;
    });
    const imgs = [];
    for (const [name, view] of this.views) {
      imgs.push({ name, img: await loadImg(view.toDataURL()) });
    }
    if (!imgs.length) return null;

    const gap = 24;
    const pad = 24;
    // Композит — один холст, подпись не нужна (клиент 2026-07-12); при двух видах подписываем.
    const labelH = imgs.length > 1 ? 34 : 0;
    const maxH = Math.max(...imgs.map((e) => e.img.height));
    const totalW = imgs.reduce((s, e) => s + e.img.width, 0) + gap * (imgs.length - 1) + pad * 2;
    const totalH = maxH + labelH + pad * 2;

    const c = document.createElement('canvas');
    c.width = totalW;
    c.height = totalH;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, totalW, totalH);
    ctx.fillStyle = '#16202e';
    ctx.font = '600 22px -apple-system, Segoe UI, Arial, sans-serif';
    ctx.textAlign = 'center';

    let x = pad;
    for (const e of imgs) {
      if (labelH) ctx.fillText(VIEW_LABEL[e.name] || e.name, x + e.img.width / 2, pad + 24);
      ctx.drawImage(e.img, x, pad + labelH);
      x += e.img.width + gap;
    }
    return c;
  }

  // Скачать макет одним PNG.
  async downloadImage() {
    const c = await this._composeMockupCanvas();
    if (!c) return;
    const a = document.createElement('a');
    a.download = `jetron-${this.formId}.png`;
    a.href = c.toDataURL('image/png');
    a.click();
  }

  // Макет как data-URL для передачи в корзину WooCommerce (JPEG компактнее, фон уже белый).
  async mockupDataURL(type = 'image/jpeg', quality = 0.85) {
    const c = await this._composeMockupCanvas();
    return c ? c.toDataURL(type, quality) : '';
  }

  // Человекочитаемая спецификация заказа для менеджера (прикладывается к позиции корзины/заказа).
  _specText(o) {
    if (!o) return '';
    const money = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' \u20bd';
    const L = [];
    // Клиент 07.09 вычеркнул из корзины «(цвет: …)», «Размерная категория» и строку про логотип
    // Jetron. Проверено, что смысл не теряется: formName это «Champion Белый», то есть цвет в нём
    // уже есть; сетки не пересекаются по написанию (детские 4XS…L против взрослых «44 RU (XS)»…),
    // поэтому возраст читается из самого размера, а размер обязателен — без него корзина не примет.
    L.push(`Модель: ${o.formName}`);
    L.push(`Размер: ${this.size}`);
    L.push(`Комплектов: ${o.quantity}`);
    if (o.items && o.items.length) {
      L.push('Нанесения:');
      for (const it of o.items) {
        const val = it.type === 'text' ? `«${it.text}»` : 'логотип/изображение';
        // Печатаем ФАКТИЧЕСКИ НАРИСОВАННЫЙ шрифт, а не выбранный: при латинском шрифте и
        // кириллице в тексте resolveFont откатывает на РПЛ (защита от пустых квадратов),
        // и в производство обязан уйти тот, что реально на макете.
        const шрифт = it.type === 'text'
          ? (this.fontById(this.resolveFont(it.fontId, it.text)) || {}).name
          : null;
        L.push(`  - ${it.label}: ${val}${шрифт ? ` (шрифт: ${шрифт})` : ''}`);
      }
    } else {
      L.push('Нанесения: нет');
    }
    L.push(`Гетры: ${o.gaiters ? 'да' : 'нет'}`);
    const p = o.price;
    const parts = [`форма ${money(p.formPrice)}`];
    if (p.placementTotal) parts.push(`нанесение ${money(p.placementTotal)}`);
    if (p.gaitersPrice) parts.push(`гетры ${money(p.gaitersPrice)}`);
    if (p.discountPct) parts.push(`скидка -${Math.round(p.discountPct * 100)}%`);
    L.push(`Расчёт конструктора: ${parts.join(', ')}; за комплект ${money(p.perKit)}; ИТОГО ${money(p.grandTotal)}`);
    return L.join('\n');
  }

  // Конфиг WooCommerce отдаётся статикой woo.json (пишется mu-плагином) — минуя антибот.
  /**
   * Настройки WooCommerce для «в корзину». Успех запоминаем, сорванный запрос — нет.
   *
   * Раньше кэшировался ЛЮБОЙ исход, включая `null` от оборвавшейся сети: одна потерянная
   * секунда на первом «Оформить заказ» — и покупатель до перезагрузки страницы видел
   * «Заказ собран» вместо корзины, хотя заказа не было. Два разных `null` теперь
   * различаются: ответ сервера «файла нет» (404 — стенд без WooCommerce, ответ
   * стабильный, его помним) и несостоявшийся запрос (помнить нечего).
   */
  async _wooConfig() {
    if (this._woo !== undefined) return this._woo;
    try {
      const r = await fetch('woo.json', { cache: 'no-store' });
      this._woo = r.ok ? await r.json() : null;
      return this._woo;
    } catch {
      return null;
    }
  }

  async renderAll({ keepCards = false } = {}) {
    const composite = this._isComposite();
    // Показываем рамку только у зон, для которых есть доступная опция нанесения.
    // Так на макете нет «пустых» рамок под ещё не реализованные зоны (фамилия/номер — см. docs).
    const optPkeys = new Set();
    for (const o of this.availableOptions()) for (const pk of this.optionPkeys(o)) optPkeys.add(pk);
    const usable = (z) => optPkeys.has(`${z.view}:${z.key}`);
    for (const [viewName, view] of this.views) {
      const img = this.form.images[viewName];
      // Плечо (и любой вид без мокапа) — нейтральный холст: лого показывается отдельной картинкой (ТЗ §9.3).
      if (img) await view.setBackground(encodeURI(img), this.formCrop);
      else view.setNeutral();
      // Композит: единственный холст владеет ВСЕМИ зонами; иначе — только зонами своего вида.
      const zones = (composite ? this.formZones : this.zonesFor(viewName)).filter(usable);
      view.renderZones(zones);
      // восстановить размещения из состояния (ключ размещения — всегда `${zone.view}:${zone.key}`)
      for (const zone of zones) {
        const p = this.placements[`${zone.view}:${zone.key}`];
        if (!p) continue;
        if (p.type === 'text') view.placeText(zone, p.value, this.resolveFont(p.fontId, p.value), p.color);
        else if (p.type === 'image') await view.placeImage(zone, p.value);
      }
    }
    this.renderJetron();
    this._renderLineBadge();
    if (!keepCards) this.renderOptionCards();
    this.updatePrice();
    // Хук для редактора зон (?zones=edit): после каждой перерисовки заново
    // делает пунктирные рамки перетаскиваемыми. В обычном режиме не установлен.
    if (this._afterRender) this._afterRender();
  }

  // Брендинг Джетрон (ТЗ §5, логотип подтверждён клиентом 2026-07-14): картинка «JETRON.RU»
  // на груди и такая же под номером на спине — файл jetron-logo.png (config.branding.logo).
  // Нет картинки → текстовый фолбэк. Рисуется только визуально; скидка −5%/−5% считается
  // в calculatePrice независимо от отрисовки.
  renderJetron() {
    // Штатный фирменный знак Jetron (клиент 2026-07-22): монограмма «JS» ВСЕГДА на груди справа
    // и на шортах слева — это часть бренда, не опция и не скидка. На спине логотипа нет.
    // Клиент 2026-07-22: знак больше не прячется, когда покупатель наносит текст на грудь, и его
    // можно сдвинуть в редакторе зон (позиция сохраняется под ключом chest_brand/shorts_brand).
    for (const v of this.views.values()) v.clearStatic();

    this._placeBrand('chest_logo_large', 'chest_brand'); // грудь справа
    this._placeBrand('shorts_number', 'shorts_brand');   // шорты слева
    this._placeShortsNumber();                           // дубль номера со спины на шортах (белым)
    this._placeShortsLogo();                             // дубль клубного лого с груди слева на шортах
    if (this._afterRender) this._placeEditorFrames();    // рамки дублей — только в режиме ?zones=edit
  }

  // Ставит бренд-монограмму. Бокс: сохранённая админом позиция (zoneOverrides[form][brandKey]) либо
  // по умолчанию центрирован на зоне-якоре. Цвет: по умолчанию считается по яркости ткани под зоной
  // (тёмная → белый знак, светлая → чёрный), но админ может задать СВОЙ цвет для расцветки —
  // клиент 04.09 просил палитру, потому что «что-нибудь заглючит, а нужно будет синий».
  // Картинку помечаем brandKey и регистрируем в view.brandObjects — редактор делает её перетаскиваемой.
  _placeBrand(anchorKey, brandKey) {
    const zone = this.formZones.find((z) => z.key === anchorKey);
    const view = zone && this.targetView(zone);
    if (!zone || !view) return;
    const box = resolveBrandBox(this.config.zoneOverrides, this.formId, brandKey, zone.box);
    const ручной = resolveBrandColor(this.config.zoneOverrides, this.formId, brandKey);
    const цвет = цветЗнака(view.bgLuminanceAt(box), ручной);
    const { файл, перекрасить } = источникЗнака(цвет);
    const готовый = файл === 'white' ? (this.brandingImgWhite || this.brandingImg) : this.brandingImg;
    const logo = перекрасить && готовый ? this._перекраситьЗнак(готовый, перекрасить) : готовый;
    // clip:false — бренд подгоняется в бокс точно, а в редакторе его двигают за пределы исходного
    // бокса; фиксированный clipPath обрезал бы сдвинутый знак. Покупателю знак неподвижен (evented:false).
    const obj = logo
      ? view.placeStaticImage(box, logo, { clip: false })
      : view.placeStaticText(box, 'JS', цвет);
    obj.brandKey = brandKey;
    if (!view.brandObjects) view.brandObjects = new Map();
    view.brandObjects.set(brandKey, obj);
  }

  // Перекраска знака в произвольный цвет из палитры. Знак — плоский силуэт с ЖЁСТКОЙ альфой
  // (замерено 04.09: 109 283 непрозрачных пикселя, все одного цвета, полупрозрачных ноль),
  // поэтому хватает заливки с composite 'source-in': цвет останется ровно там, где у исходника
  // непрозрачные пиксели, а на краях не будет цветной каймы. Ни SVG, ни лишних файлов не нужно.
  // Результат кэшируем: смена расцветки зовёт _placeBrand заново, а перерисовывать 779×311
  // на каждый клик по палитре незачем.
  _перекраситьЗнак(imgEl, цвет) {
    if (!this._кэшЗнака) this._кэшЗнака = new Map();
    const готово = this._кэшЗнака.get(цвет);
    if (готово) return готово;
    const w = imgEl.naturalWidth || imgEl.width;
    const h = imgEl.naturalHeight || imgEl.height;
    if (!w || !h) return imgEl; // картинка ещё не догрузилась — лучше исходник, чем пустой холст
    const холст = document.createElement('canvas');
    холст.width = w; холст.height = h;
    const ctx = холст.getContext('2d');
    ctx.drawImage(imgEl, 0, 0, w, h);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = цвет;
    ctx.fillRect(0, 0, w, h);
    this._кэшЗнака.set(цвет, холст);
    return холст;
  }

  // Дубль номера со спины на шортах (клиент 2026-07-23): «номер на шортах включён в стоимость».
  // Контент зеркалит покупательский back_number, цвет ВСЕГДА белый (белых шорт нет). Позицию
  // админ двигает в редакторе — храним под собственным ключом shorts_number_dup (как бренд),
  // отдельным от полосок shorts_brand. Нет номера у покупателя → на шортах пусто.
  _placeShortsNumber() {
    const p = this.placements['back:back_number'];
    const value = p && p.value;
    if (!value) return;
    const zone = this.formZones.find((z) => z.key === 'shorts_number');
    const view = zone && this.targetView(zone);
    if (!zone || !view) return;
    // Клиент 12.09: «номер на спине — рамка, ты её двигаешь, и номер внутри пропорционально
    // изменяется, так же бы на шортах». Поэтому бокс читается как РАМКА (resolveFrameBox), а не
    // как габарит знака: placeStaticNumber сажает цифру внутрь по чернилам тем же _seatNumber,
    // что и спину, и «7» с «22» вписываются в одну и ту же рамку.
    const box = resolveFrameBox(this.config.zoneOverrides, this.formId, 'shorts_number_dup', zone.box);
    const font = this.resolveFont(p.fontId, value);
    const obj = view.placeStaticNumber(box, value, '#ffffff', font);
    // В brandObjects НЕ кладём: там живут объекты, которые тянут за сам объект. Дубль двигают рамкой.
    view.frameContent.set('shorts_number_dup', obj);
  }

  // Дубль клубного логотипа на шортах (клиент 2026-07-23): «логотип на шортах включён в стоимость».
  // Зеркалит уже отрисованный на холсте логотип с груди слева (chest_logo_small) — берём его
  // загруженный HTMLImageElement, чтобы не грузить картинку повторно. Позицию админ двигает в
  // редакторе (ключ shorts_logo_dup, как бренд). Нет лого у покупателя → на шортах пусто.
  _placeShortsLogo() {
    const zone = this.formZones.find((z) => z.key === 'shorts_logo');
    const view = zone && this.targetView(zone);
    if (!zone || !view) return;
    const src = view.userObjects && view.userObjects.get('chest_logo_small');
    if (!src) return;
    const imgEl = src.getElement ? src.getElement() : src._element;
    if (!imgEl || !imgEl.complete || !imgEl.naturalWidth) return; // ещё грузится — покажем на следующем рендере
    // Как и у номера: бокс — это РАМКА, а не габарит картинки. Двигают рамку, лого вписывается.
    const box = resolveFrameBox(this.config.zoneOverrides, this.formId, 'shorts_logo_dup', zone.box);
    const obj = view.placeStaticImage(box, imgEl, { clip: false });
    view.frameContent.set('shorts_logo_dup', obj);
  }

  // Рамки дублей на шортах — ТОЛЬКО для редактора зон. Покупателю их нет: ключей дублей нет
  // в placementOptions, поэтому обычный renderZones рамку не создаёт, и раньше админу
  // приходилось тянуть сам объект. Признак редактора — установленный им хук _afterRender.
  // Рамка ставится даже когда содержимого нет (номер не введён): админ размечает макет заранее.
  _placeEditorFrames() {
    const ЯКОРЬ = { shorts_number_dup: 'shorts_number', shorts_logo_dup: 'shorts_logo' };
    for (const key of EDITOR_FRAME_KEYS) {
      const zone = this.formZones.find((z) => z.key === ЯКОРЬ[key]);
      const view = zone && this.targetView(zone);
      if (!zone || !view) continue;
      const box = resolveFrameBox(this.config.zoneOverrides, this.formId, key, zone.box);
      view.addEditorFrame(key, box);
    }
  }

  // Куда ведёт кнопка на плашке. Клиент 2026-08-28: она должна открывать карточку ИМЕННО той
  // расцветки, что на экране, а не раздел каталога по линейке. Адрес берём из того же каталога,
  // что уже отдал цену и сетку размеров — просить у клиента 45 ссылок не нужно. Каталога нет
  // (демо-стенд, WooCommerce выключен) или позиция не сопоставилась — ссылки нет, и кнопки
  // тоже нет: раздела каталога по линейке на сайте не существует. Развилка в ProductLink.js.
  _productLink() {
    const form = this.form;
    if (!form) return null;
    const url = form.productUrl || (this.catalogPrices
      ? resolveFormProductUrl(this.catalogPrices, {
        line: form.line,
        color: form.color,
        ageCategory: this.ageCategory,
      })
      : '');
    return productLink({ ...form, productUrl: url });
  }

  // Строка над макетом: слева ярлык линейки, справа кнопка перехода.
  //
  // Клиент 2026-07-22 просил показывать линейку текущей формы, 24.07 — держать ярлык в
  // левом-верхнем углу поверх картинки. 2026-08-28 добавил: «справа наверху кнопку перейти
  // в карточку», которая ведёт в карточку показанной расцветки. Раньше это было ОДНО целое —
  // кнопка, подписанная названием линейки, и она читалась как ярлык, а не как действие
  // (замечание клиента 27.08). Теперь ярлык и действие разведены: название осталось слева
  // и кликабельным быть перестало, кнопка встала справа. Вложить <button> в <button> нельзя,
  // поэтому обёртка стала <div>.
  _renderLineBadge() {
    if (typeof document === 'undefined') return;
    // Обёртка лежит первым ребёнком #views и абсолютно позиционируется CSS (JS раскладку
    // не трогает — на этом плашка один раз «улетала» над полем, клиент 2026-07-22).
    const host = this.viewsEl;
    const line = this.form && this.form.line;
    if (!host) return;
    let badge = host.querySelector('.line-badge');
    const link = this._productLink();
    // Плашка держится на линейке, а не на ссылке: с 2026-09-07 адреса карточки может не быть
    // вовсе (у девяти пар из 90 товара в WooCommerce не существует), и уронив всю плашку
    // мы унесли бы вместе с ней «Скачать макет» — кнопку, к ссылке отношения не имеющую.
    if (!line) { if (badge) badge.remove(); return; }
    // Прежняя версия плашки была <button>; при обновлении с неё элемент надо заменить, иначе
    // на странице останется кнопка-обёртка со старым onclick на всю строку.
    if (badge && badge.tagName !== 'DIV') { badge.remove(); badge = null; }
    if (!badge) {
      badge = document.createElement('div');
      badge.className = 'line-badge';
    }
    if (host.firstChild !== badge) host.insertBefore(badge, host.firstChild);

    const title = `Открыть карточку: ${line}, ${this.form.color || ''}`.replace(/,\s*$/, '');
    badge.classList.toggle('line-badge--card', !!link);
    // Три пилюли: ярлык линейки слева, «Скачать макет» по центру, переход в карточку справа.
    // Клиент 31.08 (11:11): «кнопку „Скачать макет“ перекинем в саму фотографию, между
    // кнопками названия линейки и „в карточку“, по середине сверху». Центрирование держит
    // grid `1fr auto 1fr` в CSS, а не space-between: иначе середина съезжала бы вслед за
    // разной шириной боковых пилюль. Третьей пилюли может не быть — колонка под неё в сетке
    // остаётся, и «Скачать макет» не съезжает вбок.
    badge.innerHTML = `<span class="line-badge-pill line-badge-name">${escapeHtml(line)}</span>`
      + `<button type="button" id="download-btn" class="line-badge-pill line-badge-dl"`
      + ` title="Скачать макет" aria-label="Скачать макет">Скачать макет</button>`
      + (link
        ? `<button type="button" class="line-badge-pill line-badge-cta" title="${escapeHtml(title)}"`
          + ` aria-label="${escapeHtml(title)}">${escapeHtml(link.label)}</button>`
        : '');
    // ⚠️ Обработчики вешаются при КАЖДОЙ перерисовке намеренно: `_renderLineBadge()` живёт
    // внутри `updatePrice()` (ссылка на карточку зависит от возраста), и innerHTML выше
    // каждый раз выбрасывает прежние узлы вместе с их onclick.
    if (link) badge.querySelector('.line-badge-cta').onclick = () => this._goToLineCatalog();
    badge.querySelector('.line-badge-dl').onclick = () => this.downloadImage();
  }

  // Переход в каталог по линейке. Как и выход из конструктора: правим верхнее окно, если
  // встроены в страницу товара same-origin; иначе — текущее окно.
  _goToLineCatalog() {
    const link = this._productLink();
    if (!link) return;
    const target = link.href;
    try {
      if (window.top && window.top !== window.self) {
        window.top.location.href = target;
        return;
      }
    } catch { /* кросс-домен: уводим текущее окно */ }
    window.location.href = target;
  }

  // Клик по зоне на макете открывает соответствующую карточку опции (аккордеон).
  // Ключи зон уникальны между видами, поэтому вид определяем по самой зоне (работает и на композите).
  selectZone(key) {
    const zone = this.formZones.find((z) => z.key === key);
    if (!zone) return;
    const pkey = `${zone.view}:${zone.key}`;
    const opt = this.availableOptions().find((o) => this.optionPkeys(o).includes(pkey));
    if (opt) {
      this.openOpt = opt.id;
      this.renderOptionCards();
      const card = this.panelEl.querySelector(`.opt-card[data-opt="${opt.id}"]`);
      if (card) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  // ── Карточки опций (аккордеон + тумблер ON/OFF + крестик удаления) ────────
  renderOptionCards() {
    const list = this.panelEl.querySelector('#opt-list');
    if (!list) return;
    const opts = this.availableOptions();
    list.innerHTML = opts.map((opt) => this.optionCardHtml(opt)).join('');
    opts.forEach((opt) => this.wireOptionCard(opt));
  }

  optionCardHtml(opt) {
    const active = this.optionActive(opt);
    const hasData = this.optionHasData(opt);
    const open = this.openOpt === opt.id;
    const price = this.optionPrice(opt);
    const priceLabel = price > 0 ? `+${money(price)}` : 'бесплатно';
    // Тумблер показываем только когда есть данные (клиент: без данных опция не активна).
    const toggle = hasData
      ? `<button class="opt-toggle ${active ? 'on' : ''}" data-act="toggle" aria-label="Показать на макете" aria-pressed="${active}"><span class="knob"></span></button>`
      : '';
    return `
      <div class="opt-card ${active ? 'active' : ''} ${open ? 'open' : ''}" data-opt="${opt.id}">
        <div class="opt-head" data-act="head" role="button" tabindex="0">
          <div class="opt-head-text">
            <span class="opt-title">${escapeHtml(opt.title)}</span>
            ${opt.subtitle ? `<span class="opt-sub">${escapeHtml(opt.subtitle)}</span>` : ''}
          </div>
          <div class="opt-head-right">
            ${toggle}
            <span class="opt-price">${priceLabel}</span>
            <span class="opt-chev">▾</span>
          </div>
        </div>
        ${open ? `<div class="opt-body">${this.optionBodyHtml(opt)}</div>` : ''}
      </div>`;
  }

  optionBodyHtml(opt) {
    const c = this.optCache[opt.id] || {};
    const uploadBtn = (has, label) => `
      <div class="opt-upload-row">
        <label class="opt-upload ${has ? 'has' : ''}">
          <input type="file" accept="${UPLOAD_ACCEPT}" data-field="image" hidden>
          <span class="opt-upload-icon">${has ? '✓' : '+'}</span>
          <span class="opt-upload-text">${has ? 'Файл загружен' : label}</span>
          ${has ? '<span class="opt-del" data-act="del" role="button" aria-label="Удалить" title="Удалить">×</span>' : ''}
        </label>
        <button type="button" class="opt-rmbg ${has ? '' : 'is-idle'}" data-act="rmbg" title="Убрать однотонный фон логотипа">
          <span class="opt-rmbg-icon" aria-hidden="true">${WAND_SVG}</span>
          <span class="opt-rmbg-text">Удалить фон</span>
        </button>
      </div>
      <p class="opt-note" data-role="note" hidden></p>`;

    if (opt.kind === 'name_number') {
      // Потолки длины (клиент 24.09 спрашивал, защищены ли поля ввода). Раньше потолка
      // не было вовсе: в «Фамилию» и «Номер» влезала строка любой длины и уезжала в заказ.
      // Значения подобраны так, чтобы настоящий заказ в них заведомо помещался — самая
      // длинная двойная фамилия короче 24 знаков, игровой номер больше трёх цифр не бывает.
      // ⚠️ На макете номер НЕ обрезается (три знака берёт только образец в превью шрифта,
      // fontSampleText) — до этой правки «12345» так и печаталось бы на спине.
      // ⚠️ Это опрятность, а не защита: браузеру верить нельзя, maxlength снимается
      // в инструментах разработчика. Настоящий предел стоит на сервере — потолок
      // спецификации в jetron-constructor.php и разбор в jetron_orders_parse.
      return `
        <div class="opt-fields">
          <input class="opt-in" type="text" data-field="name" placeholder="Фамилия" maxlength="24" value="${escapeHtml(c.name || '')}">
          <input class="opt-in opt-in-sm" type="text" data-field="number" placeholder="№" inputmode="numeric" maxlength="3" value="${escapeHtml(c.number || '')}">
        </div>
        ${this.fontColorHtml(c, {}, this._палитраОткрыта(opt.id), true)}`;
    }
    if (opt.kind === 'upload') {
      return uploadBtn(!!c.image, 'Загрузить логотип');
    }
    if (opt.kind === 'number') {
      return `<input class="opt-in" type="text" data-field="number" placeholder="${escapeHtml(opt.placeholder || 'Номер')}" inputmode="numeric" maxlength="3" value="${escapeHtml(c.number || '')}">`;
    }
    // text_or_upload — текст ИЛИ логотип.
    // Клиент 20.09, голосовое 14:42 (говорил про футболки, но правило общее): «убрать надпись
    // добавить текст, она не нужна, просто мы внутри в этом поле напишем добавить текст,
    // и люди и так поймут». Раньше над полем не стояло ничего и его не находили, потом
    // появилась отдельная подпись; теперь эти слова живут в самой подсказке поля.
    // ⚠️ Прежняя подсказка «Напишите название клуба или спонсора» снята сознательно: она
    // объясняла СОДЕРЖАНИЕ, а человек не понимал самого факта, что здесь можно писать.
    // ⛔ Белый фон полю НЕ давать: карточка ВЫКЛЮЧЕННОЙ опции тоже белая, и поле в ней
    // сливается. Прежний кремовый различим и на белой карточке, и на зелёной у включённой.
    return `
      <input class="opt-in" type="text" data-field="text" placeholder="Добавить текст" maxlength="40" value="${escapeHtml(c.text || '')}" ${c.image ? 'disabled' : ''}>
      <div class="opt-or">или</div>
      ${uploadBtn(!!c.image, 'Загрузить логотип')}
      ${c.image ? '' : this.fontColorHtml(c, this._ведомыеОтСпины(), this._палитраОткрыта(opt.id))}`;
  }

  // Образец для превью шрифта: текст рисуется САМИМ шрифтом, чтобы человек листал
  // и сразу видел, как будет выглядеть (клиент 2026-07-12). Латинские шрифты кириллицу
  // не держат — им даём латинский образец, иначе были бы пустые квадраты.
  fontSampleText(f, c) {
    const num = (c.number || '10').slice(0, 3);
    if (f.cyrillic) return `${c.name || 'Фамилия'} ${num}`;
    const name = (c.name && !this.hasCyrillic(c.name)) ? c.name : 'PLAYER';
    return `${name} ${num}`;
  }

  // Вход в настройки надписи: две кнопки «Шрифт» и «Цвет» в одну строку, по виду такие же,
  // как поля фамилии и номера (клиент 19.09 голосовым: покупательница не нашла мелкую серую
  // ссылку «Шрифт и цвет»; вариант «две кнопки» согласован голосовым 15:30).
  // ⛔ Механика прежняя: список выезжает ВНИЗ прямо в карточке и сдвигает блоки под собой.
  // Всплывающего окна поверх макета быть не должно — на телефоне оно закроет форму, и человек
  // перестанет видеть, как меняется надпись, пока выбирает шрифт (клиент переспрашивал дважды).
  // `дефолты` — то, что опция унаследует, пока покупатель не выбрал своё (с 13.09 текстовые
  // «логотипы» берут шрифт и цвет со спины). Подсветка обязана показывать нарисованное,
  // иначе в карточке активен один шрифт, а на макете стоит другой.
  // `открыта` — какая панель раскрыта: '' | 'font' | 'color'.
  // `спина` — это карточка «Фамилия и номер» (клиент 25.09: у номера свой шрифт, правило
  // клика — `шрифтПоКлику`). У остальных опций `false`, поведение прежнее.
  fontColorHtml(c, дефолты = {}, открыта = '', спина = false) {
    const fonts = this.config.fonts || [];
    const colors = this.config.textColors || [];
    const curColor = c.color || дефолты.color || this.textColor;
    const curFont = this._шрифтПалитры(c, спина, дефолты.fontId);
    // Клиент 2026-07-16 «не могу выбрать шрифт»: латинские шрифты не держат кириллицу,
    // при русском тексте отрисовка молча падала на РПЛ (кнопка «выбиралась», превью не менялось).
    // Блокируем такие шрифты с понятной подсказкой — видно, почему выбрать нельзя.
    // ⚠️ С 25.09 у «Фамилии и номера» латиница открыта, как только есть номер: клик по ней
    // меняет цифру, а русская фамилия остаётся своим шрифтом (см. `_латиницаЗакрыта`).
    const латЗакрыта = this._латиницаЗакрыта(c, спина);
    const имяШрифта = (this.fontById(curFont) || {}).name || '';
    return `
      <div class="opt-fc">
        <div class="seg opt-fc-row">
          <button type="button" class="seg-btn${открыта === 'font' ? ' active' : ''}" data-fc="font"
            aria-pressed="${открыта === 'font'}" aria-label="Шрифт надписи">Шрифт<small data-role="fc-font">${escapeHtml(имяШрифта)}</small>
          </button>
          <button type="button" class="seg-btn${открыта === 'color' ? ' active' : ''}" data-fc="color"
            aria-pressed="${открыта === 'color'}" aria-label="Цвет надписи">Цвет<small class="opt-fc-dot" data-role="fc-color" style="background:${escapeHtml(curColor)}"></small>
          </button>
        </div>
        <div class="font-list" role="listbox" aria-label="Шрифт" ${открыта === 'font' ? '' : 'hidden'}>
          ${fonts.map((f) => `<button type="button" class="font-opt ${f.id === curFont ? 'active' : ''}${латЗакрыта && !f.cyrillic ? ' locked' : ''}"
             data-font="${f.id}" role="option" aria-selected="${f.id === curFont}" aria-disabled="${латЗакрыта && !f.cyrillic}" title="${латЗакрыта && !f.cyrillic ? 'Шрифт без кириллицы — выберите шрифт с русскими буквами' : escapeHtml(f.name)}">
             <span class="font-opt-sample" style="font-family:'${f.id}', sans-serif">${escapeHtml(this.fontSampleText(f, c))}</span>
             <span class="font-opt-name">${escapeHtml(f.name)}${f.cyrillic ? '' : ' · лат.'}</span>
          </button>`).join('')}
        </div>
        <div class="swatches color-row" ${открыта === 'color' ? '' : 'hidden'}>
          ${colors.map((col) => `<button class="color-sw ${col.hex === curColor ? 'active' : ''}" data-color="${col.hex}" title="${escapeHtml(col.name)}" style="background:${col.hex}"></button>`).join('')}
        </div>
      </div>`;
  }

  // ── Раздельный шрифт фамилии и номера (клиент 25.09) ─────────────────────────────────
  // Правило клика и замков — в `core/TextColor.js` (`шрифтПоКлику`, `латиницаЗакрытаНаСпине`),
  // здесь только состояние палитры. ☠️ Привязки к курсору НЕТ и не возвращать: её отменил
  // клиент в 15:21 («никто не догадается переставить курсор на фамилию»).

  // Закрыты ли латинские шрифты в палитре этой карточки.
  //  • «Фамилия и номер»: только русская фамилия без номера — иначе клик по латинице
  //    меняет цифру, и закрывать её нельзя;
  //  • остальные опции — как было с 16.07: есть кириллица в тексте, значит латиница закрыта.
  _латиницаЗакрыта(c, спина) {
    if (спина) return латиницаЗакрытаНаСпине(this.hasCyrillic(c.name), !!c.number);
    return this.hasCyrillic([c.name, c.number, c.text].filter(Boolean).join(' '));
  }

  // Шрифт, который подсвечивает палитра и называет кнопка «Шрифт».
  // У «Фамилии и номера» при вписанном номере это шрифт НОМЕРА: он меняется от каждого клика,
  // то есть это последний выбранный. Без номера — шрифт фамилии.
  // `унаследованный` — шрифт, который опция берёт со спины (у текстовых логотипов).
  _шрифтПалитры(c, спина, унаследованный) {
    const фамилия = c.fontId || унаследованный || this.defaultFontId();
    return спина && c.number ? шрифтНомера(c, фамилия) : фамилия;
  }

  // Какая панель настроек надписи раскрыта в карточке: '' | 'font' | 'color'.
  // Состояние живёт в памяти, а не в разметке: после выбора шрифта карточка перерисовывается,
  // и список обязан остаться раскрытым — иначе выбор идёт вслепую по одному клику.
  _палитраОткрыта(optId) {
    this._fcOpen = this._fcOpen || {};
    return this._fcOpen[optId] || '';
  }

  // Переключить панель: повторное нажатие той же кнопки закрывает, соседняя — подменяет.
  // Открыта всегда ровно одна, иначе карточка вырастет вдвое (клиент: высоту не увеличивать).
  _переключитьПалитру(optId, какая, body) {
    this._fcOpen = this._fcOpen || {};
    const стало = this._fcOpen[optId] === какая ? '' : какая;
    this._fcOpen[optId] = стало;
    const список = body.querySelector('.font-list');
    const цвета = body.querySelector('.swatches.color-row');
    if (список) список.hidden = стало !== 'font';
    if (цвета) цвета.hidden = стало !== 'color';
    body.querySelectorAll('.seg-btn[data-fc]').forEach((к) => {
      const on = к.dataset.fc === стало;
      к.classList.toggle('active', on);
      к.setAttribute('aria-pressed', String(on));
    });
    return стало;
  }

  // ── Стрелки и сдвиг списка шрифтов (клиент 03.12, видео) ─────────────────────────────
  // Выбор делает обычный клик по кнопке: замки латиницы, шрифт номера, подпись «Шрифт»
  // и догрузка шрифта живут в одном обработчике, своей копии логики здесь нет.
  // ⚠️ Двигаем только `scrollTop` списка: scrollIntoView в рамке 3443 прокручивает и страницу.

  // ↑/↓ в списке: соседний незакрытый шрифт. С модификатором стрелка остаётся системной.
  _шрифтСтрелкой(список, e) {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); // иначе вместе со шрифтом поедет страница
    const кнопки = [...список.querySelectorAll('.font-opt')];
    // От кнопки в фокусе (могли дойти Tab'ом), иначе от выбранной.
    const вФокусе = кнопки.indexOf(document.activeElement);
    const от = вФокусе >= 0 ? вФокусе : кнопки.findIndex((к) => к.classList.contains('active'));
    const i = соседнийШрифт(кнопки.map((к) => к.classList.contains('locked')), от, e.key === 'ArrowDown' ? 1 : -1);
    if (i < 0) return; // край списка, по кругу не идём
    const сосед = кнопки[i];
    сосед.click();
    сосед.focus({ preventScroll: true });
    // Показать соседа целиком и с запасом на зазор строк: вплотную к краю при масштабе 125 %
    // срезались его рамка и кольцо `.active` (замер 03.12).
    const запас = parseFloat(getComputedStyle(список).rowGap) || 0;
    const к = сосед.getBoundingClientRect();
    const с = список.getBoundingClientRect();
    if (к.top - запас < с.top) список.scrollTop -= с.top - к.top + запас;
    else if (к.bottom + запас > с.bottom) список.scrollTop += к.bottom - с.bottom + запас;
  }

  // После щелчка мышью — список вверх ровно на расстояние до следующего незакрытого шрифта,
  // и тот встаёт под курсор. Мгновенно: плавная прокрутка при частых щелчках оставляет под
  // курсором промежуток между кнопками. В конце списка сдвигаться некуда — штатно.
  _сдвинутьСписок(кнопка) {
    const список = кнопка.closest('.font-list');
    if (!список) return;
    const кнопки = [...список.querySelectorAll('.font-opt')];
    const i = соседнийШрифт(кнопки.map((к) => к.classList.contains('locked')), кнопки.indexOf(кнопка), 1);
    if (i < 0) return;
    список.scrollTop += кнопки[i].getBoundingClientRect().top - кнопка.getBoundingClientRect().top;
  }

  // Пересчитать блокировку латинских шрифтов при вводе русского текста (без пере-рендера
  // карточки, чтобы не терять фокус в поле). Клиент 2026-07-16 «не могу выбрать шрифт».
  // С 25.09 у «Фамилии и номера» латиница открывается, как только вписан номер (клик по ней
  // поменяет цифру), и закрывается снова, если номер стёрли, а фамилия русская.
  updateFontLocks(card, opt) {
    const c = this.optCache[opt.id] || {};
    const спина = opt.kind === 'name_number';
    const cyr = this._латиницаЗакрыта(c, спина);
    // Подсветку и подпись на кнопке трогаем только у «Фамилии и номера»: у остальных опций
    // подсвеченный шрифт учитывает унаследованный со спины, его считает fontColorHtml.
    const текущий = спина ? this._шрифтПалитры(c, true) : null;
    card.querySelectorAll('.font-opt').forEach((b) => {
      const f = this.fontById(b.dataset.font);
      const locked = cyr && f && !f.cyrillic;
      b.classList.toggle('locked', locked);
      b.setAttribute('aria-disabled', String(locked));
      b.title = locked ? 'Шрифт без кириллицы — выберите шрифт с русскими буквами' : (f ? f.name : '');
      if (текущий) {
        const on = b.dataset.font === текущий;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', String(on));
      }
    });
    if (текущий) {
      const подпись = card.querySelector('[data-role="fc-font"]');
      if (подпись) подпись.textContent = (this.fontById(текущий) || {}).name || '';
    }
  }

  wireOptionCard(opt) {
    const card = this.panelEl.querySelector(`.opt-card[data-opt="${opt.id}"]`);
    if (!card) return;

    const head = card.querySelector('[data-act="head"]');
    head.onclick = (e) => {
      if (e.target.closest('[data-act="toggle"]')) return;
      this.openOption(opt.id);
    };
    head.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.openOption(opt.id); } };

    const toggle = card.querySelector('[data-act="toggle"]');
    if (toggle) toggle.onclick = (e) => { e.stopPropagation(); this.toggleOption(opt); };

    const body = card.querySelector('.opt-body');
    if (!body) return;

    // Текстовые поля: обновляем кэш без полной перерисовки (не теряем фокус),
    // только подсвечиваем активность карточки на месте.
    body.querySelectorAll('input[type="text"]').forEach((inp) => {
      inp.oninput = () => {
        this.setOptData(opt, { [inp.dataset.field]: inp.value.trim() });
        card.classList.toggle('active', this.optionActive(opt));
        this.refreshToggle(card, opt);
        this.updateFontLocks(card, opt); // русский текст → запереть латинские шрифты
      };
    });

    // Шрифты на старте больше не грузятся (см. `loadFonts`), поэтому образцы в палитре надо
    // подтянуть в тот момент, когда покупатель её раскрыл. Регистрация FontFace сама
    // перерисует образцы — они DOM, а не холст, и живут на `font-family`.
    // ☠️ Крючок переехал с прежнего `details.opt-font` на кнопку «Шрифт» (19.09): потерять его
    // здесь — вернуть дефект 15.09, когда в заказ уезжал макет чужим шрифтом.
    body.querySelectorAll('.seg-btn[data-fc]').forEach((кнопка) => {
      кнопка.onclick = () => {
        const палитра = this._переключитьПалитру(opt.id, кнопка.dataset.fc, body);
        if (палитра === 'font') this.loadFonts().catch(() => {});
      };
    });
    if (this._палитраОткрыта(opt.id) === 'font') this.loadFonts().catch(() => {}); // раскрыта с прошлой отрисовки

    // Шрифт: список превью, каждый образец нарисован своим шрифтом.
    body.querySelectorAll('.font-opt').forEach((b) => {
      b.onclick = (e) => {
        if (b.classList.contains('locked')) return; // латинский шрифт при русском тексте — нельзя
        body.querySelectorAll('.font-opt').forEach((x) => {
          const on = x === b;
          x.classList.toggle('active', on);
          x.setAttribute('aria-selected', String(on));
        });
        // Клиент 03.12: дальше листают стрелками ↑↓. Фокус ставим сами — Safari на Mac
        // кнопке по щелчку мышью его не даёт, и стрелки после клика молчали бы.
        b.focus({ preventScroll: true });
        // Клиент 03.12: после щелчка мышью список сдвигается на строку, под курсором уже
        // следующий шрифт — щёлкают, не двигая мышь. Только там, где мышь главная: на телефоне
        // список прыгал бы под пальцем. Клик стрелкой и с клавиатуры приходит с detail 0.
        if (e.detail > 0 && matchMedia('(hover: hover) and (pointer: fine)').matches) this._сдвинутьСписок(b);
        // Клиент 25.09 (15:21): у «Фамилии и номера» решает латиница, а не курсор. Шрифт
        // с кириллицей меняет обе надписи; латинский при русской фамилии — только номер.
        const шрифт = this.fontById(b.dataset.font) || { id: b.dataset.font };
        const c = this.optCache[opt.id] || {};
        this.setOptData(opt, opt.kind === 'name_number'
          ? шрифтПоКлику(шрифт, this.hasCyrillic(c.name))
          : { fontId: b.dataset.font });
        // Подпись на кнопке «Шрифт» — вручную: renderAll({ keepCards: true }) карточки не пересобирает.
        const подпись = body.querySelector('[data-role="fc-font"]');
        if (подпись) подпись.textContent = (this.fontById(b.dataset.font) || {}).name || '';
        // ⚠️ Выбранный шрифт мог ещё не приехать: тогда подгонка текста померит sans-serif
        // и надпись сядет не по рамке. Дожидаемся именно его и перерисовываем.
        this.loadFonts([b.dataset.font])
          .then(() => this.renderAll({ keepCards: true }))
          .catch(() => {});
      };
    });
    // Клиент 03.12 (видео): «нажимаю курсор вниз, и номера сами меняются».
    const списокШрифтов = body.querySelector('.font-list');
    if (списокШрифтов) списокШрифтов.onkeydown = (e) => this._шрифтСтрелкой(списокШрифтов, e);

    // Цвет шрифта.
    body.querySelectorAll('.color-sw').forEach((b) => {
      b.onclick = () => {
        body.querySelectorAll('.color-sw').forEach((x) => x.classList.toggle('active', x === b));
        this.setOptData(opt, { color: b.dataset.color });
        const кружок = body.querySelector('[data-role="fc-color"]');
        if (кружок) кружок.style.background = b.dataset.color;
      };
    });

    // Загрузка файла.
    const file = body.querySelector('input[type="file"]');
    if (file) file.onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      const note = body.querySelector('[data-role="note"]');
      const res = await this.prepareImage(f);
      if (res.error) {
        if (note) { note.textContent = res.error; note.hidden = false; }
        e.target.value = '';
        return;
      }
      // ⚠️ НЕ в optCache: он целиком уходит в черновик (snapshotOf), а там лимит 3 МБ.
      this.logoOriginals = this.logoOriginals || {};
      if (res.original) { this.logoOriginals[opt.id] = res.original; }
      else { delete this.logoOriginals[opt.id]; }
      this.setOptData(opt, { image: res.url });
      this.renderOptionCards();
    };

    // Крестик удаления (внутри upload-кнопки).
    const del = body.querySelector('[data-act="del"]');
    if (del) del.onclick = (e) => { e.preventDefault(); e.stopPropagation(); this.deleteOption(opt); };

    // «Удалить фон» — убирает однотонную подложку логотипа (частый случай: лого на белом квадрате).
    const rmbg = body.querySelector('[data-act="rmbg"]');
    if (rmbg) rmbg.onclick = async (e) => {
      e.preventDefault(); e.stopPropagation();
      const note = body.querySelector('[data-role="note"]');
      const c = this.optCache[opt.id] || {};
      if (!c.image) {
        if (note) { note.textContent = 'Сначала загрузите логотип, затем уберём фон.'; note.hidden = false; }
        return;
      }
      if (rmbg.classList.contains('busy')) return;
      rmbg.classList.add('busy');
      const prev = rmbg.querySelector('.opt-rmbg-text').textContent;
      rmbg.querySelector('.opt-rmbg-text').textContent = 'Убираем…';
      try {
        const out = await this.removeBackground(c.image);
        this.setOptData(opt, { image: out });
        this.renderOptionCards();
      } catch (err) {
        if (note) { note.textContent = 'Не получилось убрать фон у этого изображения.'; note.hidden = false; }
        rmbg.classList.remove('busy');
        rmbg.querySelector('.opt-rmbg-text').textContent = prev;
      }
    };
  }

  // Убирает однотонный фон логотипа: заливка от краёв по похожему цвету → прозрачность (PNG с альфой).
  // Лёгкий, без внешних библиотек и сервера — работает офлайн и на телефоне. Рассчитан на лого
  // на сплошной подложке (белый/цветной квадрат); сложные фото-фоны не трогает точечно.
  removeBackground(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const w = img.naturalWidth, h = img.naturalHeight;
          const cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          const ctx = cv.getContext('2d');
          ctx.drawImage(img, 0, 0);
          const imgData = ctx.getImageData(0, 0, w, h);
          const px = imgData.data;
          // Опорный цвет фона = среднее по четырём углам.
          const corners = [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]];
          let br = 0, bg = 0, bb = 0;
          for (const [x, y] of corners) { const i = (y * w + x) * 4; br += px[i]; bg += px[i + 1]; bb += px[i + 2]; }
          br /= 4; bg /= 4; bb /= 4;
          const tol = 42;               // допуск по цвету
          const tol2 = tol * tol * 3;
          const visited = new Uint8Array(w * h);
          const stack = [];
          const tryPush = (x, y) => {
            if (x < 0 || y < 0 || x >= w || y >= h) return;
            const p = y * w + x;
            if (visited[p]) return;
            visited[p] = 1;
            const i = p * 4;
            const dr = px[i] - br, dg = px[i + 1] - bg, db = px[i + 2] - bb;
            if (dr * dr + dg * dg + db * db <= tol2) { px[i + 3] = 0; stack.push(p); }
          };
          for (let x = 0; x < w; x++) { tryPush(x, 0); tryPush(x, h - 1); }
          for (let y = 0; y < h; y++) { tryPush(0, y); tryPush(w - 1, y); }
          while (stack.length) {
            const p = stack.pop();
            const x = p % w, y = (p - x) / w;
            tryPush(x - 1, y); tryPush(x + 1, y); tryPush(x, y - 1); tryPush(x, y + 1);
          }
          ctx.putImageData(imgData, 0, 0);
          resolve(cv.toDataURL('image/png'));
        } catch (err) { reject(err); }
      };
      img.onerror = () => reject(new Error('image load failed'));
      img.src = src;
    });
  }

  // Обновить состояние тумблера в шапке карточки без полной перерисовки списка.
  refreshToggle(card, opt) {
    const right = card.querySelector('.opt-head-right');
    if (!right) return;
    const hasData = this.optionHasData(opt);
    let toggle = right.querySelector('[data-act="toggle"]');
    if (hasData && !toggle) {
      toggle = document.createElement('button');
      toggle.className = 'opt-toggle on';
      toggle.dataset.act = 'toggle';
      toggle.setAttribute('aria-label', 'Показать на макете');
      toggle.innerHTML = '<span class="knob"></span>';
      toggle.onclick = (e) => { e.stopPropagation(); this.toggleOption(opt); };
      right.insertBefore(toggle, right.firstChild);
    } else if (!hasData && toggle) {
      toggle.remove();
    } else if (toggle) {
      const active = this.optionActive(opt);
      toggle.classList.toggle('on', active);
      toggle.setAttribute('aria-pressed', String(active));
    }
  }

  // Занятые зоны = зоны активных опций → цена за весь комплект (единый источник — formZones).
  usedZones() {
    const out = [];
    const seen = new Set();
    for (const opt of this.availableOptions()) {
      if (!this.optionActive(opt)) continue;
      for (const pk of this.optionPkeys(opt)) {
        const z = this.zoneByPkey(pk);
        if (!z || seen.has(z.key)) continue;
        seen.add(z.key);
        out.push({ key: z.key, priceGroup: z.priceGroup || z.key, price: z.price || 0 });
      }
    }
    return out;
  }

  // Цена изделия из карточек товаров WooCommerce (клиент 27.07). Плагин отдаёт список позиций
  // {model,color,age,price}; сопоставляем по линейке+цвету+возрасту. Каталог недоступен (демо на
  // GitHub Pages, WooCommerce выключен, сеть) — молча остаёмся на прайсе конфига.
  async loadCatalogPrices() {
    try {
      const res = await fetch('/wp-admin/admin-ajax.php?action=jetron_prices', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const items = data && data.data && data.data.items;
      if (Array.isArray(items) && items.length) this.catalogPrices = indexCatalogPrices(items);
      // Оттенки кружков палитры — из фильтра каталога (клиент 09.09: «привяжи автоматически»).
      // Тем же ответом, тем же сопоставлением по имени. Вызов стоит ДО buildColorPicker()
      // в boot(), поэтому перерисовывать палитру отдельно не нужно.
      const colors = data && data.data && data.data.colors;
      if (Array.isArray(colors) && colors.length) {
        applyColorHexes(this.config.colors, indexColorHexes(colors));
      }
    } catch {
      // тишина: запасной прайс уже в конфиге
    }
  }

  // Цена текущей формы: карточка товара → цена линейки → прайс конфига.
  //
  // Средняя ступень появилась 09.09 по голосовому клиента («цены приравниваем к фактическим»):
  // у трёх расцветок Фаворита взрослой карточки в каталоге нет, и общий запасной прайс конфига
  // продавал их за 1280 вместо 1680. Цену линейки берём у её же соседних расцветок, чтобы
  // не заводить вторую таблицу цен, которая разъедется с WooCommerce.
  formPriceFor(ageCategory) {
    const конфиг = this.config.prices.form[ageCategory];
    if (!this.catalogPrices) return конфиг;
    const line = this.form && this.form.line;
    const поЛинейке = resolveLinePrice(this.catalogPrices, { line, ageCategory });
    return resolveFormPrice(this.catalogPrices, {
      line,
      color: this.form && this.form.color,
      ageCategory
    }, поЛинейке == null ? конфиг : поЛинейке);
  }

  currentFormPrice() { return this.formPriceFor(this.ageCategory); }

  updatePrice() {
    // Расцветка могла смениться под ногами (карусель форм, палитра). Взрослого Чемпиона
    // в природе нет — значит выбор возраста подтягиваем в границы доступного ДО расчёта,
    // иначе посчитаем цену несуществующей позиции по запасному прайсу конфига.
    this.ageCategory = normalizeAge(this.ageCategory, this.ageOptionsNow());
    this.renderSizeBar();
    // Цена и адрес карточки берутся по ОДНОМУ ключу «линейка + цвет + возраст», значит меняются
    // вместе. Переключатель «Взрослый/Детский» звал только updatePrice — кнопка осталась бы
    // на карточке прежнего возраста, и человек увидел бы на макете одну цену, а в карточке другую.
    this._renderLineBadge();
    // Черновик пишется здесь, потому что updatePrice зовут ВСЕ изменения покупателя.
    this._saveDraft();
    const r = calculatePrice({
      formPrice: this.currentFormPrice(),
      prices: this.config.prices,
      ageCategory: this.ageCategory,
      usedZones: this.usedZones(),
      gaiters: this.gaiters,
      jetron: this.jetron,
      quantity: this.quantity
    });
    const lines = [
      ['Форма', r.formPrice],
      ['Нанесение', r.placementTotal],
      ['Гетры', r.gaitersPrice]
    ].filter(([, v]) => v > 0);
    const linesEl = this.panelEl.querySelector('#price-lines');
    const totalEl = this.panelEl.querySelector('#price-total');
    if (!totalEl) return;
    if (linesEl) {
      linesEl.innerHTML = lines.map(([k, v]) => `<div class="pline"><span>${k}</span><span>${money(v)}</span></div>`).join('');
      if (r.discountPct > 0) {
        linesEl.innerHTML += `<div class="pline discount"><span>Скидка Джетрон</span><span>−${Math.round(r.discountPct * 100)}%</span></div>`;
      }
      if (this.quantity > 1) {
        linesEl.innerHTML += `<div class="pline"><span>За комплект × ${this.quantity}</span><span>${money(r.total)}</span></div>`;
      }
    }
    totalEl.textContent = money(r.total * this.quantity);

    // Микро-взаимодействие: лёгкий «удар» суммы при её изменении.
    const grand = r.total * this.quantity;
    if (this._lastGrand !== undefined && this._lastGrand !== grand) {
      totalEl.classList.remove('bump');
      void totalEl.offsetWidth; // reflow, чтобы перезапустить анимацию
      totalEl.classList.add('bump');
    }
    this._lastGrand = grand;
  }
}
