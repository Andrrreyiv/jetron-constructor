// Точка входа стенда: грузим конфиг → валидируем на границе → запускаем приложение.
import { validateConfig } from './core/ConfigLoader.js?v=20260925b';
import { validateOverrides, validateCrops } from './core/ZoneOverrides.js?v=20260925b';
import { applyAdminOverrides } from './core/AdminOverrides.js?v=20260925b';
import { применитьВид } from './core/Appearance.js?v=20260925b';
// Версионируем импорты изменённых модулей, чтобы обычная перезагрузка (не только Cmd+Shift+R)
// подтягивала свежий файл: ESM кешируется по URL, а ?v на index.html не бустит вложенные импорты.
import { UniformApp } from './ui/app.browser.js?v=20261119-print4';
import { initZoneEditor } from './ui/zone-editor.browser.js?v=20260925b';

async function boot() {
  const statusEl = document.getElementById('status');
  try {
    const res = await fetch('src/config/mock-config.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(`Конфиг не загрузился (HTTP ${res.status})`);
    const config = await res.json();

    const check = validateConfig(config);
    if (!check.ok) {
      statusEl.innerHTML = `<b>Конфиг невалиден:</b><br>${check.errors.join('<br>')}`;
      statusEl.hidden = false;
      return;
    }

    // Настройки из админ-страницы (admin.json пишет mu-плагин jetron-admin.php): цены нанесений,
    // размерные сетки, шрифты, цвета и каталог моделей. Раздел с битыми данными игнорируется
    // внутри applyAdminOverrides, поэтому кривая правка в админке не роняет конструктор.
    try {
      const ar = await fetch('admin.json', { cache: 'no-store' });
      if (ar.ok) Object.assign(config, applyAdminOverrides(config, await ar.json()));
    } catch { /* админка ещё не настроена — работаем на базовом конфиге */ }

    // Палитра цвета текста управляется из админки (colors.json пишет mu-плагин jetron-colors.php),
    // минуя антибот/WAF. Читается после валидации, чтобы битый файл не заблокировал запуск.
    try {
      const cr = await fetch('colors.json', { cache: 'no-store' });
      if (cr.ok) {
        const adm = await cr.json();
        if (Array.isArray(adm.textColors) && adm.textColors.length) config.textColors = adm.textColors;
      }
    } catch { /* остаёмся на палитре из mock-config.json */ }

    // Координаты зон нанесения правятся из редактора зон (zones.json пишет mu-плагин
    // jetron-zones.php, как colors.json). Формат: { <formId>: { <zoneKey>: {x,y,w,h} } }.
    // Битый файл не должен ронять стенд — при ошибке остаёмся на зонах из mock-config.json.
    // ⚠️ Статус загрузки запоминаем отдельно: сохранение из редактора пишет zones.json ЦЕЛИКОМ,
    // и если файл ЕСТЬ, но не разобрался, пустая база затрёт разметку всех форм. Различаем
    // «прочитан» / «файла нет» (первый запуск — законно) / «есть, но не разобран» (опасно).
    config.zonesLoad = 'failed';
    try {
      const zr = await fetch('zones.json', { cache: 'no-store' });
      if (zr.status === 404) {
        config.zonesLoad = 'missing';
      } else if (zr.ok) {
        const ov = await zr.json();
        if (validateOverrides(ov).ok) { config.zoneOverrides = ov; config.zonesLoad = 'ok'; }
      }
    } catch { /* остаёмся на зонах из mock-config.json, статус остаётся failed */ }

    // Кадрирование фона по формам (crops.json пишет тот же mu-плагин jetron-zones.php).
    // Формат тот же { <formId>: {x,y,w,h} }, поэтому валидируем тем же validateOverrides.
    // Битый файл не должен ронять стенд — при ошибке показываем мокапы целиком.
    try {
      const cropr = await fetch('crops.json', { cache: 'no-store' });
      if (cropr.ok) {
        const cr = await cropr.json();
        // crops.json — плоская форма { formId: {x,y,w,h} }, отдельный валидатор (не зоновый).
        if (validateCrops(cr).ok) config.bgCrops = cr;
      }
    } catch { /* остаёмся на нетронутых мокапах из mock-config.json */ }

    // Внешний вид сцены из админки (раздел «Внешний вид»). Ставим ДО создания приложения:
    // отступы сцены влияют на доступную ширину, а её JS читает при подгонке холста под карточку.
    // Не заданные поля остаются на умолчаниях `stand.css` — админка диктует только то, что в ней
    // трогали. Раздел уже вычищен в applyAdminOverrides, битым значениям сюда не дойти.
    применитьВид(config.appearance);

    const app = new UniformApp({
      config,
      viewsEl: document.getElementById('views'),
      panelEl: document.getElementById('panel')
    });
    await app.start();
    window.__jetronApp = app; // отладочный доступ для стенда/автотестов
    window.__jetronEditor = initZoneEditor(app); // админ-режим правки зон (?zones=edit); для покупателя — null
    statusEl.hidden = true;
  } catch (err) {
    statusEl.textContent = `Ошибка запуска стенда: ${err.message}`;
    statusEl.hidden = false;
  }
}

boot();
