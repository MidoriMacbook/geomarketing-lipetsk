# Выпуск PR № 12 и приёмка PR № 10

Проверено 13 декабря 2026 года. На основном сайте и в preview использовалась полная выгрузка от 11 декабря 2026 года, 22:54:21 МСК, версия `940af62ef0134e90558e7df7bcab2674fcec2fabb250ad2b4e4720410052c5fc`. В ней 23 532 дома и десять действующих категорий. [Выгрузка — raw](https://raw.githubusercontent.com/MidoriMacbook/geomarketing-lipetsk/bc5b1afefc0d618ec0890a34a9a7eafcd3794f12/city.json)

## Выпуск PR № 12

- Голова `42b922d79c78a9f547c8cb556b27a8c410934726`, база и предыдущий рабочий выпуск `1adf92a92051b6c6433ecd8bf44294261f296e04`. Дерево пробного слияния и выпуска совпало — `3955f15cdbc0f4b0ece7f82ef8055c51860896bd`. [PR № 12](https://github.com/MidoriMacbook/geomarketing-lipetsk/pull/12) · [CI](https://github.com/MidoriMacbook/geomarketing-lipetsk/actions/runs/48779983257) · [Выпуск `704fd6b`](https://github.com/MidoriMacbook/geomarketing-lipetsk/commit/704fd6b61fbfe6d90d020a62179c7dc23c267866)
- До выпуска на 375 и 390 px Chromium и WebKit прошли путь от примера до своего расчёта, двух сохранений, сравнения и возврата к пину. Перезагрузка и открытие сохранённых координат не запустили новый расчёт. HTML и API были доступны по публичному HTTPS, статические файлы того же дерева браузер получил по локальному адресу из-за ограничения туннеля. Дополнительно проверены короткий экран 320×568, поворот и клавиатурный переход на 1440 px. [Материалы кандидата](https://github.com/MidoriMacbook/geomarketing-lipetsk/tree/42b922d79c78a9f547c8cb556b27a8c410934726/docs/verification/review-mobile-journey)
- На основном Render `/healthz` вернул HTTP 200. Все 23 проверенных HTML, JS и CSS совпали с файлами коммита выпуска. В Chromium на 390 px и WebKit на 375 px датированный пример и свой расчёт запустились по отдельным действиям, а после перезагрузки запись открылась на исходных координатах `52.61235269506795, 39.587569127263855`. CSV содержит эту точку. Версия данных расчёта совпала с обзором района. Поле `retainedPin` в протоколах относится к отдельному сценарию сравнения. [Сверка файлов](render-fingerprint.json) · [Chromium](render-390.json) · [WebKit](render-375-webkit.json) · [Снимок записи](render-390-saved.png)

## Кандидат PR № 10

Ветка обновлена от `main@704fd6b`. Голова `65606c4585fa7bb7bb03f70f2a4f3d48dfb6a22b`, дерево кандидата и пробного слияния GitHub `ddab18cc6f3d15acc73d09bee2a0929ce758b3c9`. Пересечения разрешены в разметке, запуске расчёта, обработке точки, сохранённых местах и проверках карты. [PR № 10](https://github.com/MidoriMacbook/geomarketing-lipetsk/pull/10) · [CI](https://github.com/MidoriMacbook/geomarketing-lipetsk/actions/runs/49095847172) · [Временный HTTPS-preview](https://efficiently-press-basename-they.trycloudflare.com/) · [SHA и данные preview](https://efficiently-press-basename-they.trycloudflare.com/__release_probe)

В первом CI (`fcdf115`) касание для добавления конкурента попало в пин № 2 и открыло выноску места. Два smoke-теста теперь выбирают свободный участок карты и проверяют запрос пересчёта. Коммит `65606c4` затрагивает только три файла тестов. [Исходный CI](https://github.com/MidoriMacbook/geomarketing-lipetsk/actions/runs/49094270477) · [Кадр из WebKit](ci-webkit-pin-instead-of-tap.png)

| Движок | Ширина | Подложка и сравнение | Протокол |
|---|---:|---|---|
| Chromium | 375 | [Карта](chromium-375/mobile-osm-pin.png) · [Сравнение](chromium-375/mobile-comparison.png) · [Повторное открытие](chromium-375/mobile-reopened.png) | [JSON](chromium-375/public-receipt.json) |
| Chromium | 390 | [Карта](chromium-390/mobile-osm-pin.png) · [Сравнение](chromium-390/mobile-comparison.png) · [Повторное открытие](chromium-390/mobile-reopened.png) | [JSON](chromium-390/public-receipt.json) |
| WebKit | 375 | [Карта](webkit-375/mobile-osm-pin.png) · [Сравнение](webkit-375/mobile-comparison.png) · [Повторное открытие](webkit-375/mobile-reopened.png) | [JSON](webkit-375/public-receipt.json) |
| WebKit | 390 | [Карта](webkit-390/mobile-osm-pin.png) · [Сравнение](webkit-390/mobile-comparison.png) · [Повторное открытие](webkit-390/mobile-reopened.png) | [JSON](webkit-390/public-receipt.json) |

Во всех четырёх итоговых прогонах прошёл путь «Центр × Кофейня → `52.6155, 39.5818` → сравнить с местом № 1 → вернуться к пину → сохранить → открыть после перезагрузки». Точка также ставилась обычным тапом в явном режиме. Сохранилась обычная рекомендация, CSV содержал помещение, старая ручная запись открылась без перезаписи. Оригинальные тайлы OSM покрыли 25 из 25 контрольных точек видимой части карты в каждом итоговом прогоне. В одной попытке WebKit тайлы не загрузились за время ожидания. При повторе обе мобильные ширины прошли с подложкой. [Ответ preview на итоговом SHA](preview-snapshot.json)

Сравнение дополнительно проверено в Chromium на ширине 1440 px. [Настольный снимок](desktop-comparison.png)

Для помещения получилось около 5 217 жителей в радиусе 350 м, для места № 1 — 8 037. Ближайший учтённый конкурент находится в 409 и 479 м соответственно. В обоих кругах на этой выгрузке ноль отметок. Балл по сетке для помещения — около 60 из 100, для места № 1 — 100 из 100 в том же расчёте.

На закреплённой выгрузке `f0ca354` совпали хеши полной сетки, координаты, порядок и неокруглённые баллы всех основных и запасных мест для «Центр × Кофейня» и «Елецкий × Кофейня». [Результаты эталонов](cafe-reference.json)

Физический iPhone недоступен. Ручная проверка в Safari остаётся открытой для выбора точки тапом, щипка без случайной метки и возврата из сравнения.
