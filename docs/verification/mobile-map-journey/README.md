# Карта и выбор места на телефоне

[Повторная проверка после визуального ревью](review/README.md) включает исправленные таблицу, карту и сохранённые места. Ниже сохранены материалы первого прохода.

Кандидат в ветке `fix/mobile-map-journey`. База [661a85e](https://github.com/MidoriMacbook/geomarketing-lipetsk/commit/661a85ef805635304445061a9f900ad7fcb48977). На основном Render проверяли исходный выпуск. Снимки ниже сделаны на локальных сборках в отдельных профилях. Публикация ветки не меняет основной сайт.

## Контрольные данные

[Полная выгрузка OpenStreetMap](https://raw.githubusercontent.com/MidoriMacbook/geomarketing-lipetsk/adfa480897b611306e5c76db3f8d1f0d94489479/city.json) от 13 декабря 2026 года, 21:05:58 МСК. SHA данных `adfa480897b611306e5c76db3f8d1f0d94489479`, версия `d29238265f4e8950f548111e3834af009c43b856ba5b69a4adb97d7df7f1b4ba`. Дома и метки © участники OpenStreetMap, [ODbL](https://github.com/MidoriMacbook/geomarketing-lipetsk/blob/adfa480897b611306e5c76db3f8d1f0d94489479/CITY-DATA-LICENSE.md).

В двух экземплярах Flask (исходники из `git archive 661a85e` и текущее дерево) задали один CITY_DATA_URL, разные пустые кеши, штатную проверку полной копии. Для `/api/calculate` передали `type=cafe`, `district=center` или `eleytsky`, `include_alternatives=1`, `data_reliability=1`, `competitor_details=1`. Радиус 350 м, полный вес, без поправок. Сравнили байты JSON сетки с отсортированными ключами, затем массивы каждого места в порядке ответа. [До](main-reference.json) и [после](candidate-reference.json) совпали. Поля каждой строки идут в порядке «номер, роль, широта, долгота, исходный балл, жители, отметки». В Центре одно основное место и два запасных, в Елецком два основных и одно запасное. Серверный код не менялся.

## Результаты аудита

| Наблюдение | Что изменилось и как проверить |
| --- | --- |
| После сравнения пин № 3, выноска № 1 | В Елецком открыть № 1, сохранить прямо из сводки, через список сохранить № 3, сравнить и вернуться. Раньше оставались 100 баллов и 7 862 жителя при расстоянии 303 м. Теперь у № 3 видны 56 баллов, 4 792 жителя и одна кофейня. «О месте» открывает именно № 3. Проверка повторена в обратном порядке на тестовой выдаче. |
| Не видна кнопка карты | Цвет текста изменён с #FFF7E6 на #2D3A47. В обычном состоянии контраст 10,90 к 1, у кнопки «Готово» 9,83 к 1. Размеры 133×44 и 86×44 CSS px. Увеличение и уменьшение масштаба подписаны по-русски. |
| Шапка перехватывала нажатия | Раньше верх действия был на 23 px. Теперь на ПК он около 135 px при нижнем крае шапки 80 px. Проверены центры обеих кнопок через elementFromPoint до клика, переход с клавиатуры и возврат. Прямой вход, прокрутка, назад и вперёд обновляют активный раздел обзора. |
| Мало места на карте | Параметры, слои и «Ещё» собраны в строку. Нажатие по пину или номеру открывает одну нижнюю сводку. При крупном тексте доступен список в потоке. Основные метки круглые, запасные квадратные. |
| Ноль, неполные данные, поправки | Отметки в радиусе места отделены от района и выборки с окрестностями. Для неизвестных данных есть отдельная подпись. У старых записей без признака поправок источник не приписывается. Общие жители для отбора делятся на меньший охват, в сравнении кругов на карте — на объединённый. |
| Сохранение и сравнение | Сохранение не расставляет флажки. Предложенная пара выбирается только кнопкой. При выборе вручную сохраняется выбор до трёх из двенадцати записей. Баллы разных расчётов скрыты. Точки в выборе пары подписаны по реальным номерам. При снятии флажка прежняя таблица не попадает в печатный отчёт. |
| Своя точка | Ввод в двух форматах, выбор на карте, сравнение, возврат, имя в браузере и явная ссылка в OpenStreetMap. Проверены две реальные точки. После перезагрузки открылась исходная запись, второго запроса расчёта не было. CSV скачан. |

## Снимки в одинаковых состояниях

Высота — пересечение вертикального интервала карты с экраном от нижней границы шапки до верхней границы свёрнутого листа. Контролы внутри Leaflet остаются на карте. Кадры после открытия примера сняты после окончания прокрутки. [Измерения в CSS px](measurements.json) содержат границы, число загруженных тайлов, переполнение страницы, доступность шрифтов и проверку попадания в кнопки.

| Экран | До | После | Видно карты до → после |
| --- | --- | --- | --- |
| Chromium 375×667 | [Карта](before-chromium-375-map.png) | [Карта](after-chromium-375-map.png) | 193,25 → 386,86 |
| Chromium 390×844 | [Карта](before-chromium-390-map.png) | [Карта](after-chromium-390-map.png) | 370,97 → 489,52 |
| WebKit 390×844 | [Карта](before-webkit-390-map.png) | [Карта](after-webkit-390-map.png) | 312,27 → 489,52 |
| WebKit 375×667 | нет парного исходного кадра | [Карта](after-webkit-375-map.png) | 386,86 после |
| Chromium 1366×768 | [Карта](before-chromium-1366-map.png) | [Карта](after-chromium-1366-map.png) | 191,50 → 510 |
| Chromium 1440×900 | [Карта](before-chromium-1440-map.png) | [Карта](after-chromium-1440-map.png) | 323,55 → 510 |

| Экран и состояние | До | После |
| --- | --- | --- |
| Chromium 375, обложка | [До](before-chromium-375-start.png) | [После](after-chromium-375-start.png) |
| Chromium 375, место № 1 | [До](before-chromium-375-pin.png) | [После](after-chromium-375-pin.png) |
| Chromium 375, список | [До](before-chromium-375-sheet.png) | [После](after-chromium-375-sheet.png) |
| Chromium 375, сравнение | [До](before-chromium-375-compare.png) | [После](after-chromium-375-compare.png) |
| Chromium 375, возврат к № 3 | [До](before-chromium-375-back.png) | [После](after-chromium-375-back.png) |
| Chromium 390, обложка | [До](before-chromium-390-start.png) | [После](after-chromium-390-start.png) |
| Chromium 390, место № 1 | [До](before-chromium-390-pin.png) | [После](after-chromium-390-pin.png) |
| Chromium 390, список | [До](before-chromium-390-sheet.png) | [После](after-chromium-390-sheet.png) |
| Chromium 390, сравнение | [До](before-chromium-390-compare.png) | [После](after-chromium-390-compare.png) |
| Chromium 390, возврат к № 3 | [До](before-chromium-390-back.png) | [После](after-chromium-390-back.png) |
| Webkit 390, обложка | [До](before-webkit-390-start.png) | [После](after-webkit-390-start.png) |
| Webkit 390, место № 1 | [До](before-webkit-390-pin.png) | [После](after-webkit-390-pin.png) |
| Webkit 390, список | [До](before-webkit-390-sheet.png) | [После](after-webkit-390-sheet.png) |
| Webkit 390, сравнение | [До](before-webkit-390-compare.png) | [После](after-webkit-390-compare.png) |
| Webkit 390, возврат к № 3 | [До](before-webkit-390-back.png) | [После](after-webkit-390-back.png) |
| Chromium 1366, обложка | [До](before-chromium-1366-start.png) | [После](after-chromium-1366-start.png) |
| Chromium 1366, инструменты карты | [До](before-desktop-1366.png) | [После](after-chromium-1366-tools.png) |
| Chromium 1440, обложка | [До](before-chromium-1440-start.png) | [После](after-chromium-1440-start.png) |
| Chromium 1440, инструменты карты | [До](before-desktop-1440.png) | [После](after-chromium-1440-tools.png) |

[Елецкий, 52.59562, 39.48651](qa-chromium-375-premises-compare.png) · [Сохранённое](qa-chromium-375-saved.png) · [Открытие после перезагрузки](qa-chromium-375-restored.png) · [Центр, 52.6155, 39.5818](qa-webkit-390-premises-compare.png) · [Карта](qa-webkit-390-own.png) · [Запись](qa-webkit-390-restored.png) · [Обзор района](area.png) · [Сравнение на ПК](desktop-compare.png)

## Что проверяют тесты

- [Связь выбора и карточки](../../../tests/smoke/alternative-ui.spec.js), [клавиатура и якоря](../../../tests/smoke/map-return.spec.js), [жесты](../../../tests/smoke/sheet-scroll.spec.js), [выбор пары](../../../tests/smoke/mobile-workbench.spec.js).
- [Отказы, сохранение, имена и печать](../../../tests/smoke/review-mobile-journey.spec.js), [помещение](../../../tests/smoke/premises.spec.js), [поправки](../../../tests/smoke/personal-corrections.spec.js), [подписи чисел](../../../tests/unit/marks.test.js).
- На полном срезе выполнены расчёты и пользовательские маршруты со снимков. В штатных тестах Playwright используются тестовый сервер и подмены для пустых выборок, 503, сбоя хранения, смены версии, архивов, ошибок и сетевых весов. Отключение внешней сети в этих тестах не доказывает доступность карт по HTTPS. Для этого предусмотрен отдельный проход.
- Проверки движков не охватывают физический Safari, системную клавиатуру iOS и реальную работу с экранным диктором. Сессий с участниками не было. Сценарии подтверждают действия и значения на экране, но не позволяют утверждать, что все пользователи понимают их без объяснений.

## Итог локальных прогонов

| Набор | Результат |
| --- | --- |
| Python unittest | 207 из 207 |
| node --test | 133 из 133 |
| Playwright Chromium (Chrome) | 136 из 136 |
| Playwright WebKit | 136 из 136 |
| Проверка проекта, обложки и Material | 92 файла прошли структурную проверку, сборка обложки воспроизводится, код Material совпадает |

Полные прогоны Playwright выполнены без повторов на финальном коде в чистых профилях. Для двух движков использованы раздельные локальные порты и по три рабочих процесса. В Windows тесту с временным Git-репозиторием мешала пустая переменная `GIT_CONFIG_VALUE_0`. Повторный запуск unittest в изолированном процессе с нейтральной конфигурацией Git прошёл. В промежуточном прогоне во время смены разметки два окна Chromium получили разные версии HTML и JS. Добавлена совместимость кнопки сравнения с прежним HTML. В первом CI (`ef0a3f6`) при переходе из пояснения надёжности к поправкам на 375 px масштаб успевал измениться с 14 до 13. Воспроизвели локально, отправив событие завершения движения листа при открытом пояснении. Теперь отложенное кадрирование учитывает и мобильное пояснение, и переход к ручному управлению картой. [Регрессия с проверкой масштаба, центра и номера](../../../tests/smoke/reliability.spec.js).

| Файл сценариев | Chromium | WebKit |
| --- | ---: | ---: |
| [accessibility-touch.spec.js](../../../tests/smoke/accessibility-touch.spec.js) | 3 | 3 |
| [alternate-places.spec.js](../../../tests/smoke/alternate-places.spec.js) | 3 | 3 |
| [alternative-ui.spec.js](../../../tests/smoke/alternative-ui.spec.js) | 11 | 11 |
| [app.spec.js](../../../tests/smoke/app.spec.js) | 4 | 4 |
| [area-explorer.spec.js](../../../tests/smoke/area-explorer.spec.js) | 3 | 3 |
| [calculation-context.spec.js](../../../tests/smoke/calculation-context.spec.js) | 5 | 5 |
| [choices-controls.spec.js](../../../tests/smoke/choices-controls.spec.js) | 2 | 2 |
| [clear-results.spec.js](../../../tests/smoke/clear-results.spec.js) | 4 | 4 |
| [competitor-card.spec.js](../../../tests/smoke/competitor-card.spec.js) | 6 | 6 |
| [hero-transition.spec.js](../../../tests/smoke/hero-transition.spec.js) | 1 | 1 |
| [iphone-layout.spec.js](../../../tests/smoke/iphone-layout.spec.js) | 3 | 3 |
| [map-inspection.spec.js](../../../tests/smoke/map-inspection.spec.js) | 6 | 6 |
| [map-readability.spec.js](../../../tests/smoke/map-readability.spec.js) | 1 | 1 |
| [map-return.spec.js](../../../tests/smoke/map-return.spec.js) | 2 | 2 |
| [menu-motion.spec.js](../../../tests/smoke/menu-motion.spec.js) | 1 | 1 |
| [mobile-context.spec.js](../../../tests/smoke/mobile-context.spec.js) | 3 | 3 |
| [mobile-debug.spec.js](../../../tests/smoke/mobile-debug.spec.js) | 1 | 1 |
| [mobile-refinement.spec.js](../../../tests/smoke/mobile-refinement.spec.js) | 3 | 3 |
| [mobile-sheets.spec.js](../../../tests/smoke/mobile-sheets.spec.js) | 1 | 1 |
| [mobile-type.spec.js](../../../tests/smoke/mobile-type.spec.js) | 2 | 2 |
| [mobile-workbench.spec.js](../../../tests/smoke/mobile-workbench.spec.js) | 5 | 5 |
| [network-competitors.spec.js](../../../tests/smoke/network-competitors.spec.js) | 1 | 1 |
| [personal-corrections.spec.js](../../../tests/smoke/personal-corrections.spec.js) | 9 | 9 |
| [polish.spec.js](../../../tests/smoke/polish.spec.js) | 7 | 7 |
| [premises.spec.js](../../../tests/smoke/premises.spec.js) | 11 | 11 |
| [recommendation-journey.spec.js](../../../tests/smoke/recommendation-journey.spec.js) | 2 | 2 |
| [recommendation-presentation.spec.js](../../../tests/smoke/recommendation-presentation.spec.js) | 5 | 5 |
| [redesign.spec.js](../../../tests/smoke/redesign.spec.js) | 4 | 4 |
| [reliability.spec.js](../../../tests/smoke/reliability.spec.js) | 9 | 9 |
| [review-mobile-journey.spec.js](../../../tests/smoke/review-mobile-journey.spec.js) | 8 | 8 |
| [sheet-scroll.spec.js](../../../tests/smoke/sheet-scroll.spec.js) | 4 | 4 |
| [visual-consistency.spec.js](../../../tests/smoke/visual-consistency.spec.js) | 1 | 1 |
| [visual-polish.spec.js](../../../tests/smoke/visual-polish.spec.js) | 5 | 5 |

## Тексты и следующий этап

«Выбрать район и бизнес», «Вид бизнеса», «У меня уже есть помещение», «Повторить на текущих данных», «Как проверить заведения», «Скопления жителей», «Изменить список заведений», «Переместить точку», «Лучшее в этом расчёте», «Сравнить эти два места». [Список текстов](../../interface-texts.md) · [Сценарий показа](../../demo.md).

В метаданных полной копии адрес есть у 178 из 1 216 записей заведений (14,6 %). В 23 532 записях домов адреса не передаются. Это покрытие полей выгрузки, а не оценка адресов во всей базе OSM. Указать улицу по ближайшему заведению было бы ненадёжно. Для отдельной задачи поиска по адресу сначала нужно сохранить проверенные адресные теги домов и построить локальный указатель по улице, номеру и корпусу. Если найдено несколько домов, показать список с районом и подсветить варианты. Выбор точки подтверждает пользователь, при отсутствии совпадений остаются координаты и карта. Запросы адресов сторонним сервисам не отправляются. Калькулятор и новые категории остаются отдельными задачами.
