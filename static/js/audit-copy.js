import { deliveryVersion } from './data-delivery.js';
import { button, node } from './ui.js';

export function createAuditCopy(analysis, point, osmId) {
  const block = node('div', 'audit-copy');
  const description = node('p', 'hint', 'Копируются район, категория, координаты, версия данных и ID объекта, если он известен.');
  const fields = [
    ['Район', analysis.district_name],
    ['Категория', analysis.business_name],
    ['Координаты', Number.isFinite(point.lat) && Number.isFinite(point.lng)
      ? point.lat.toFixed(5) + ', ' + point.lng.toFixed(5) : null],
    ['Версия данных', deliveryVersion(analysis)],
  ];
  if (osmId) fields.push(['ID OpenStreetMap', osmId]);
  const content = fields.map(([label, value]) => label + ': ' + (value || 'не указано')).join('\n');

  const status = node('p', 'hint');
  status.setAttribute('role', 'status');
  status.hidden = true;
  const text = node('textarea', 'audit-copy-text');
  text.readOnly = true;
  text.rows = 4;
  text.hidden = true;
  text.value = content;
  text.setAttribute('aria-label', 'Сведения для сверки');

  const copy = button('Скопировать сведения для сверки', 'button secondary', async () => {
    try {
      await navigator.clipboard.writeText(content);
      status.textContent = 'Сведения скопированы.';
      text.hidden = true;
    } catch {
      text.hidden = false;
      text.focus({ preventScroll: true });
      text.select();
      status.textContent = 'Скопируйте выделенный текст.';
    }
    status.hidden = false;
  });
  const details = node('details', 'audit-copy-disclosure');
  details.append(node('summary', '', 'Сведения для сверки'), description, copy, status, text);
  block.append(details);
  return block;
}
