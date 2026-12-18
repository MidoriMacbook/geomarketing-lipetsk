import {button, node} from './ui.js';

// Leaflet может заменить DOM-узел при смене слоя. Привязываем действие к
// видимой иконке, а не к округлённым координатам или порядку слоёв.
const targets = new WeakMap();

function choose(entries, event) {
  const panel = node('dialog', 'marker-choice');
  const title = 'Что открыть на карте?';
  panel.setAttribute('aria-label', title);
  panel.append(node('h3', '', title));
  for (const {label, open, element} of entries) {
    panel.append(button(label, 'button secondary', () => {
      panel.close();
      if (element.isConnected && targets.get(element)?.open === open) open(event);
    }));
  }
  panel.append(button('Отмена', 'button secondary', () => panel.close()));
  panel.addEventListener('keydown', e => {
    if (e.key === 'Escape') e.stopPropagation();
  });
  const close = () => panel.close();
  document.addEventListener('gm:analysis-rendered', close);
  panel.addEventListener('close', () => {
    document.removeEventListener('gm:analysis-rendered', close);
    panel.remove();
  }, {once:true});
  document.body.append(panel);
  panel.showModal();
}

export function bindMapTarget(marker, label, open, kind) {
  const register = () => {
    const element = marker.getElement();
    const {lat, lng} = marker.getLatLng();
    targets.set(element, {label, open, element, kind, lat, lng});
  };
  marker.on('add', register);
  if (marker.getElement()) register();
  marker.on('click', event => {
    const hit = event.originalEvent;
    // Клавиатурный выбор адресован конкретной метке.
    if (!hit || !hit.detail) return open(event);
    const entries = document.elementsFromPoint(hit.clientX, hit.clientY)
      .map(el => targets.get(el)).filter(Boolean);
    // Для совпадающих заведений уже есть общая карточка и выбор по OSM ID.
    if (entries.length < 2 || entries.every(e => e.kind === 'shop' && e.lat === entries[0].lat && e.lng === entries[0].lng)) return open(event);
    marker.closeTooltip();
    choose(entries, event);
  });
}
