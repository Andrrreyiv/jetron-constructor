// Проводка стрелок ↑↓ и сдвига списка шрифтов (клиент 03.12, видео).
//   1. После выбора шрифта стрелки ↑↓ меняют шрифт, макет перерисовывается сразу.
//   2. После щелчка мышью список сдвигается на строку: под курсором следующий шрифт,
//      можно щёлкать, не двигая мышь. Только на компьютере — на телефоне список прыгал бы
//      под пальцем (так и сказано клиенту).
// Стрелка не выбирает шрифт сама, а жмёт соседнюю кнопку: замки латиницы, раздельный шрифт
// номера (`шрифтПоКлику`), подпись «Шрифт» и догрузка шрифта живут в одном обработчике клика.
//
// ⚠️ Тест читает ИСХОДНИК: jsdom в проекте нет. Поведение глазами — в браузере (CLAUDE.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const читать = (путь) => readFileSync(new URL(путь, import.meta.url), 'utf8');
const код = читать('../src/js/ui/app.browser.js').replace(/^\s*\/\/.*$/gm, '');
const метод = (сигнатура, имя) => {
  const m = код.match(new RegExp(`\\n  ${сигнатура}\\s*\\{([\\s\\S]*?)\\n  \\}`));
  assert.ok(m, `метод ${имя} должен существовать`);
  return m[1];
};
const проводка = () => метод('wireOptionCard\\(opt\\)', 'wireOptionCard()');
const стрелка = () => метод('_шрифтСтрелкой\\(список, e\\)', '_шрифтСтрелкой()');
const сдвиг = () => метод('_сдвинутьСписок\\(кнопка\\)', '_сдвинутьСписок()');

test('у каждого списка шрифтов есть обработчик стрелок', () => {
  assert.match(проводка(), /querySelector\('\.font-list'\)[\s\S]*?onkeydown = \(e\) => this\._шрифтСтрелкой\(/);
});

test('стрелки: только ↑ и ↓ без модификаторов, страница при этом не едет', () => {
  const тело = стрелка();
  assert.match(тело, /'ArrowDown'/);
  assert.match(тело, /'ArrowUp'/);
  assert.match(тело, /e\.altKey \|\| e\.ctrlKey \|\| e\.metaKey \|\| e\.shiftKey/,
    'с модификатором стрелка остаётся системной');
  assert.match(тело, /e\.preventDefault\(\)/, 'иначе вместе со шрифтом прокрутится страница');
});

test('стрелка выбирает соседа тем же кликом, пропуская закрытые шрифты', () => {
  const тело = стрелка();
  assert.match(тело, /соседнийШрифт\(/);
  assert.match(тело, /classList\.contains\('locked'\)/);
  assert.match(тело, /\.click\(\)/, 'выбор — через обработчик клика, а не своя копия логики');
  assert.match(тело, /\.focus\(\{ preventScroll: true \}\)/);
});

test('прокручивается только сам список: scrollIntoView в рамке 3443 двигает и страницу', () => {
  for (const тело of [стрелка(), сдвиг()]) {
    assert.doesNotMatch(тело, /scrollIntoView/);
    assert.match(тело, /scrollTop/);
  }
});

// Замер 03.12 в рамке: после 12 нажатий ↓ выбранная строка вставала вплотную к краю списка,
// и при масштабе 125 % её нижняя рамка и кольцо `.active` срезались на долю пикселя.
test('выбранный стрелкой шрифт встаёт с запасом на зазор строк, а не вплотную к краю', () => {
  const тело = стрелка();
  assert.match(тело, /getComputedStyle\(список\)\.rowGap/, 'запас берётся из вёрстки, а не числом в коде');
  assert.match(тело, /к\.top - запас < с\.top/);
  assert.match(тело, /к\.bottom \+ запас > с\.bottom/);
});

test('клик по шрифту даёт кнопке фокус: Safari на Mac сам его не даёт, и стрелки молчали бы', () => {
  assert.match(проводка(), /b\.focus\(\{ preventScroll: true \}\)/);
});

test('сдвиг списка — только от мыши и только там, где мышь главная', () => {
  const тело = проводка();
  assert.match(тело, /b\.onclick = \(e\) =>/);
  assert.match(тело, /e\.detail > 0 && matchMedia\('\(hover: hover\) and \(pointer: fine\)'\)\.matches/,
    'клик стрелкой и с клавиатуры (detail 0) и касание пальцем список не двигают');
  assert.match(тело, /this\._сдвинутьСписок\(b\)/);
  const тс = сдвиг();
  assert.match(тс, /соседнийШрифт\(/, 'под курсор встаёт следующий НЕзакрытый шрифт');
  assert.match(тс, /getBoundingClientRect\(\)\.top/, 'шаг меряется по кнопкам, вместе с зазором');
});

// Замер 03.12: после стрелки кнопка в фокусе с клавиатуры, и глобальная `:focus-visible`
// (2,5 px + отступ 2 px) рисовала вторую рамку поверх подсветки `.active`, срезанную слева
// краем списка (запас 2 px). При стрелках фокус всегда на выбранном шрифте — его видно и так.
// Обводку снимаем ТОЛЬКО у выбранного: Tab на невыбранную кнопку по-прежнему её показывает.
test('у выбранного шрифта в фокусе нет второй рамки, у невыбранного — есть', () => {
  const css = читать('../src/css/stand.css');
  assert.match(css, /\.font-list \.font-opt\.active:focus-visible \{ outline: none; \}/);
  assert.doesNotMatch(css, /\.font-opt:focus-visible \{ outline: none/, 'фокус Tab\'ом не прятать');
  const index = читать('../index.html');
  const т = читать('../src/js/ui/app.browser.js').match(/core\/FontListNav\.js\?v=([\w-]+)/)?.[1];
  assert.equal(index.match(/stand\.css\?v=([\w-]+)/)?.[1], т, 'новый stand.css — с новым токеном');
});

test('токен цепочки поднят целиком: index.html → main → app → FontListNav', () => {
  const index = читать('../index.html');
  const main = читать('../src/js/main.browser.js');
  const app = читать('../src/js/ui/app.browser.js');
  const т1 = index.match(/main\.browser\.js\?v=([\w-]+)/)?.[1];
  const т2 = main.match(/app\.browser\.js\?v=([\w-]+)/)?.[1];
  const т3 = app.match(/core\/FontListNav\.js\?v=([\w-]+)/)?.[1];
  assert.ok(т3, 'FontListNav грузится с токеном, как прочие модули');
  assert.equal(т1, т3, 'index.html должен звать main.browser.js с новым токеном');
  assert.equal(т2, т3, 'main.browser.js должен звать app.browser.js с новым токеном');
});
