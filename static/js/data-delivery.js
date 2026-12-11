// Общие тексты статуса обновления и панели происхождения данных без побочных эффектов.
export function deliverySummary(data) {
  return data?.data_delivery?.mode === 'daily'
    ? 'Выгрузка OpenStreetMap собирается раз в сутки. Дата относится к исходной выгрузке. Проверка версии сохраняет текущий расчёт.'
    : '';
}

export function deliveryVersion(data) {
  const version = data?.data_delivery?.version;
  return typeof version === 'string' && version.trim() ? version : null;
}

export function refreshMessage(data, previousVersion = null) {
  if (data?.data_delivery?.mode === 'daily') {
    const { fetched_at, status } = data.data_delivery;
    const version = deliveryVersion(data);
    if (version && version !== previousVersion && Number.isFinite(fetched_at) && fetched_at > 0) {
      const date = new Date(fetched_at * 1000).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' });
      return status === 'unavailable'
        ? `Не удалось проверить обновления. Расчёт использует доступную выгрузку от ${date}.`
        : `Расчёт обновлён на выгрузке от ${date}.`;
    }
    const messages = {
      updated: 'Новая версия данных получена. Расчёт обновлён; дата выгрузки указана выше.',
      unchanged: 'Новых данных пока нет. Используется последняя выгрузка; её исходная дата сохранена.',
      checking: 'Проверка обновлений уже выполняется. Пока показана доступная версия.',
      unavailable: 'Не удалось проверить обновления. Сохранены доступные данные и их исходная дата.'
    };
    return messages[data.data_delivery.status] || 'Используется последняя доступная ежедневная выгрузка.';
  }
  const fresh = data?.source === 'osm' && ['houses', 'competitors'].every(key => data.data_meta?.[key]?.cached === false);
  return fresh
    ? 'Данные получены из OpenStreetMap, расчёт обновлён. Числа могут остаться прежними, если в источнике нет изменений.'
    : `Свежие данные получены не полностью. Расчёт использует доступную копию. ${data?.warning || 'Проверьте даты источников выше и повторите обновление позже.'}`;
}
