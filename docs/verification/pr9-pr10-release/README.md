# Выпуск PR № 9 и приёмка PR № 10

## PR № 9 на основном Render

Выпуск `e4cda0ae1dfcdd28eaa48b5c21e54e373b3426ba`. Дерево `714db5b2886f8ea1e870db57096db2da10d22629` совпало с проверенным. Render подтвердил выпуск через Git-хеши главной страницы и четырёх статических файлов. `/healthz` и фактическое изображение Open Graph отвечают HTTP 200. Изображение размещено на основном домене, размер 1200 × 630 px. [PR № 9](https://github.com/MidoriMacbook/geomarketing-lipetsk/pull/9) · [CI кандидата](https://github.com/MidoriMacbook/geomarketing-lipetsk/actions/runs/47167884729) · [Сверка выпуска](production-fingerprint.json)

На 375×667 в WebKit и 390×844 в Chromium в Елецком открыли «Сверить заведения» у зоомагазинов с нулём отметок. Форма объясняет, что заведения могли остаться без отметок. При контролируемом HTTP 503 для запроса обзора отобразилось отдельное сообщение о недоступности.

В «Центр × Продуктовый магазин» сохранено место № 1 с координатами `52.611131134524356, 39.58354558601603`. Ссылка из подтверждения привела к этой записи. После перезагрузки запись открылась с прежними координатами, совпавшими с экспортом CSV. Обзор и расчёт использовали одну полную выгрузку от **6 декабря 2026 года, 15:17 МСК**, версия `5977364e4deea67fcf0fd9b8df07580cf70476d3adff09301b2570c46efe9cbe`. Фактических HTTP 503 от Render в двух итоговых проходах не было. [Выгрузка](https://raw.githubusercontent.com/MidoriMacbook/geomarketing-lipetsk/5a2ff0ab0f27f022c8b3d878fe9681895fd3fd3f/city.json) · [Протокол 375 px](render-375.json) · [Протокол 390 px](render-390.json)

Точка возврата `b3f27f3c76feb4a326484bc7f977f0f16d116c18`. Откат не потребовался. [Предыдущий выпуск](https://github.com/MidoriMacbook/geomarketing-lipetsk/commit/b3f27f3c76feb4a326484bc7f977f0f16d116c18)

## PR № 10 от выпущенного main

Голова `edef6f69d075ebbd4f59dd1b737520901c6aae16`, дерево `66da5d9ce7031d7a70a34d7fc0d611f321c88531`. Выпущенный `main@e4cda0a` входит в историю ветки. Дерево совпало с испытанной сборкой `16da0e4`. Серверная модель сохранена. [PR № 10](https://github.com/MidoriMacbook/geomarketing-lipetsk/pull/10) · [Итоговый CI](https://github.com/MidoriMacbook/geomarketing-lipetsk/actions/runs/47830472422)

Из совместной сборки перенесены четыре разрешения конфликтов:

- `static/index.html` сохранил оба входа, «Настройки карты», дополнительные слои и повтор расчёта.
- `static/js/map-inspector.js` сохранил подтверждение для рекомендации, выбор помещения начинается в явном режиме.
- `static/js/saved-places.js` использует общую обратную связь со ссылкой на конкретную запись.
- `tests/smoke/map-inspection.spec.js` проверяет выбор точки в явном режиме.

На публичном HTTPS использована та же выгрузка `5977364e…`. Во всех четырёх сочетаниях движка и ширины пройден путь «Центр × Кофейня → `52.6155, 39.5818` → место № 1 → возврат к пину → сохранить → открыть после перезагрузки». В радиусе 350 м около **5 217 жителей** у помещения и **8 037** у рекомендации. Ближайшая известная отметка в 409 и 479 м соответственно. Отдельно проверены тап по свободному участку, сохранение обычного пина, CSV и открытие старой ручной записи без перезаписи. Подтверждение и ссылка были доступны на коротком экране. Подложка загружена с серверов OpenStreetMap и видна в 25 из 25 контрольных точек карты в каждом прогоне. [Временный HTTPS-preview](https://boot-listed-escape-commodity.trycloudflare.com/)

| Движок и экран | Подтверждения |
|---|---|
| Chromium 375×667 | [Протокол](chromium-375/public-receipt.json) · [Сравнение](chromium-375/mobile-comparison.png) · [Карта](chromium-375/mobile-osm-pin.png) · [Сохранение](chromium-375/mobile-save.png) |
| Chromium 390×844 | [Протокол](chromium-390/public-receipt.json) · [Сравнение](chromium-390/mobile-comparison.png) · [Карта](chromium-390/mobile-osm-pin.png) · [Сохранение](chromium-390/mobile-save.png) |
| WebKit 375×667 | [Протокол](webkit-375/public-receipt.json) · [Сравнение](webkit-375/mobile-comparison.png) · [Карта](webkit-375/mobile-osm-pin.png) · [Сохранение](webkit-375/mobile-save.png) |
| WebKit 390×844 | [Протокол](webkit-390/public-receipt.json) · [Сравнение](webkit-390/mobile-comparison.png) · [Карта](webkit-390/mobile-osm-pin.png) · [Сохранение](webkit-390/mobile-save.png) |

На закреплённой выгрузке `7782fe7b…` для «Центр × Кофейня» и «Елецкий × Кофейня» совпали сетки, координаты, порядок и неокруглённые баллы всех основных и запасных мест. В эмуляции Chromium щипок изменил масштаб и оставил 0 пинов, короткий тап после него поставил один. Safari на физическом iPhone остаётся открытой проверкой. [Эталоны](reference.json) · [Закреплённая выгрузка](https://raw.githubusercontent.com/MidoriMacbook/geomarketing-lipetsk/f0ca354905fef8b4dc405624591460b3133b3e58/city.json) · [Щипок в эмуляции](pinch-chromium.json)

Снимки выпуска PR № 9. [Ноль отметок на 375 px](render-375-zero.png) · [Недоступность на 375 px](render-375-unavailable.png) · [Подтверждение на 390 px](render-390-save.png) · [Запись после перезагрузки на 390 px](render-390-saved.png)
