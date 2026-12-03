// Проводка стрелок ↑↓ и сдвига списка шрифтов в конструкторе (клиент 03.12, видео).
// Само поведение — в core/FontListNav.js и проверено на заглушках (FontListNav.test.js);
// здесь — что конструктор его зовёт, и в правильном месте обработчика клика.
//
// ⚠️ Тест читает ИСХОДНИК: jsdom в проекте нет. Поведение глазами — в браузере (CLAUDE.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const читать = (путь) => readFileSync(new URL(путь, import.meta.url), 'utf8');
const код = читать('../src/js/ui/app.browser.js').replace(/^\s*\/\/.*$/gm, '');
const проводка = () => {
  const m = код.match(/\n  wireOptionCard\(opt\)\s*\{([\s\S]*?)\n  \}/);
  assert.ok(m, 'метод wireOptionCard() должен существовать');
  return m[1];
};
const кликШрифта = () => {
  const m = проводка().match(/querySelectorAll\('\.font-opt'\)\.forEach\(\(b\) => \{\s*b\.onclick = \(e\) => \{([\s\S]*?)\n      \};/);
  assert.ok(m, 'обработчик клика по шрифту должен существовать');
  return m[1];
};

test('модуль списка подключён с токеном, своей копии логики в конструкторе нет', () => {
  assert.match(код, /import \{ шагСтрелкой, сдвигМышью, сдвигПодКурсор \} from '\.\.\/core\/FontListNav\.js\?v=[\w-]+';/);
  assert.doesNotMatch(код, /_шрифтСтрелкой|_сдвинутьСписок|соседнийШрифт\(/);
});

test('стрелки висят на списке шрифтов и знают фокус и зазор строк', () => {
  assert.match(проводка(),
    /const списокШрифтов = body\.querySelector\('\.font-list'\);\s*if \(списокШрифтов\) списокШрифтов\.onkeydown = \(e\) => шагСтрелкой\(списокШрифтов, e, \{\s*вФокусе: document\.activeElement,\s*запас: parseFloat\(getComputedStyle\(списокШрифтов\)\.rowGap\) \|\| 0,?\s*\}\);/);
});

test('клик: сдвиг и фокус — только от мыши и только после проверки замка', () => {
  const тело = кликШрифта();
  const замок = тело.indexOf("if (b.classList.contains('locked')) return;");
  const мышь = тело.indexOf("const мышью = сдвигМышью(e, matchMedia('(hover: hover) and (pointer: fine)').matches);");
  assert.ok(замок >= 0, 'клик по закрытому шрифту ничего не делает');
  assert.ok(мышь > замок, 'решение о сдвиге — после проверки замка');
  assert.match(тело, /if \(мышью\) \{\s*b\.focus\(\{ preventScroll: true \}\);\s*сдвигПодКурсор\(b\.closest\('\.font-list'\), b, e\.clientY\);\s*\}/,
    'фокус (Safari на Mac) и сдвиг — под одним условием; на телефоне фокус закрыл бы клавиатуру');
  assert.equal((тело.match(/сдвигПодКурсор\(/g) || []).length, 1);
  assert.equal((тело.match(/\.focus\(/g) || []).length, 1);
});

test('прокручивается только сам список: scrollIntoView в рамке 3443 двигает и страницу', () => {
  assert.doesNotMatch(проводка(), /scrollIntoView/);
  assert.doesNotMatch(читать('../src/js/core/FontListNav.js').replace(/^\s*\/\/.*$/gm, ''), /scrollIntoView/);
});

// Замер 03.12: после стрелки кнопка в фокусе с клавиатуры, и глобальная `:focus-visible`
// (2,5 px + отступ 2 px) рисовала вторую рамку поверх подсветки `.active`, срезанную слева
// краем списка (запас 2 px). При стрелках фокус всегда на выбранном шрифте — его видно и так.
// Обводку снимаем ТОЛЬКО у выбранного: Tab на невыбранную кнопку по-прежнему её показывает.
test('у выбранного шрифта в фокусе нет второй рамки, у невыбранного — есть', () => {
  const css = читать('../src/css/stand.css');
  assert.match(css, /\.font-list \.font-opt\.active:focus-visible \{ outline: none; \}/);
  assert.doesNotMatch(css, /\.font-opt:focus-visible \{ outline: none/, 'фокус Tab\'ом не прятать');
});

test('токены подняты целиком: index.html → stand.css и main → app → FontListNav и canvas', () => {
  const index = читать('../index.html');
  const main = читать('../src/js/main.browser.js');
  const app = читать('../src/js/ui/app.browser.js');
  const т = app.match(/core\/FontListNav\.js\?v=([\w-]+)/)?.[1];
  assert.ok(т, 'FontListNav грузится с токеном, как прочие модули');
  assert.equal(index.match(/main\.browser\.js\?v=([\w-]+)/)?.[1], т, 'index.html → main.browser.js');
  assert.equal(index.match(/stand\.css\?v=([\w-]+)/)?.[1], т, 'новый stand.css — с новым токеном');
  assert.equal(main.match(/app\.browser\.js\?v=([\w-]+)/)?.[1], т, 'main.browser.js → app.browser.js');
  assert.equal(app.match(/canvas\.browser\.js\?v=([\w-]+)/)?.[1], т, 'canvas.browser.js правлен — новый токен');
});
