import { scoreText, marksInRadius, placeCounts } from './result-format.js';
import { isPremises, manualPlaceId, placeLabel } from './map-analysis.js';
import { isAlternative, recommendationLabel, validPlaceRole } from './place-role.js';
import { state } from './state.js';
import { $, fmt, coords, distance, STORAGE_KEY, node, button, dateText, sourceText, storageStatus, dataDate, reveal, motionReduced, animateUI, exitSnapshot, setRevealed } from './ui.js';
import { checkedQuality, checkedExplanation } from './data-quality.js';
import { fieldChecksBlock, removeFieldChecks, refreshFieldChecks } from './field-checks.js';

let updateReportAvailability = () => {};
let clearSaveFeedback = () => {};
let feedbackPlaceId = null;
const mobileSaving=matchMedia('(max-width:600px), (max-width:950px) and (max-height:500px) and (pointer:coarse)');
const validNetworkWeight = weight => [0, .5, 1].includes(weight);
const networkWeightText = item => validNetworkWeight(item.network_weight) ? item.network_weight.toLocaleString('ru-RU') : '—';
mobileSaving.addEventListener('change',()=>updateSaveButtons());

export function configureSaved(callbacks) {
  updateReportAvailability = callbacks.updateReportAvailability;
}

export function validSaved(item) {
  const r = item && item.recommendation;
  return item && typeof item.id === 'string' && typeof item.analysis_id === 'string' && item.analysis_id.length > 0 && typeof item.business_name === 'string' && typeof item.district_name === 'string' && typeof item.saved_at === 'string' && Number.isFinite(Date.parse(item.saved_at)) && ['osm', 'cache', 'demo'].includes(item.source) && (item.data_date === null || (typeof item.data_date === 'string' && Number.isFinite(Date.parse(item.data_date)))) && typeof item.warning === 'string' && item.parameters && Number.isFinite(item.parameters.radius_m) && item.parameters.radius_m > 0 && Number.isFinite(item.parameters.alpha) && item.parameters.alpha > 0 && r && [r.rank, r.lat, r.lng, r.score, r.residents_in_radius, r.radius_m, r.competitors_in_radius].every(Number.isFinite) && Number.isInteger(r.rank) && ((r.rank >= 1 && r.rank <= 3 && r.origin !== 'manual') || (r.rank === 0 && r.origin === 'manual')) && r.score >= 0 && r.score <= 1 && r.lat >= -90 && r.lat <= 90 && r.lng >= -180 && r.lng <= 180 && r.radius_m === item.parameters.radius_m && Number.isInteger(r.competitors_in_radius) && r.competitors_in_radius >= 0 && r.residents_in_radius >= 0 && (r.nearest_competitor_m === null || (Number.isFinite(r.nearest_competitor_m) && r.nearest_competitor_m >= 0)) && item.id === (r.origin==='manual'?manualPlaceId(item.analysis_id,r):`${item.analysis_id}:${r.rank}`);
}

export function readSaved() {
  // Ошибки доступа передаются выше: подмена недоступного хранилища пустым списком теряет данные.
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw === null) return [];
  try {
    const values = JSON.parse(raw);
    if (!Array.isArray(values) || values.length > 12 || !values.every(validSaved) || new Set(values.map(i => i.id)).size !== values.length) throw new Error('invalid');
    return values.map(item=>{
      const clean={...item,recommendation:{...item.recommendation}};
      if (!isPremises(clean.recommendation)) delete clean.recommendation.premises;
      if ('data_quality' in clean&&!checkedQuality(clean.data_quality))delete clean.data_quality;
      if (!validNetworkWeight(clean.network_weight)) delete clean.network_weight;
      if ('explanation' in clean.recommendation&&!checkedExplanation(clean.recommendation.explanation))delete clean.recommendation.explanation;
      if (!validPlaceRole(clean.recommendation)) {
        delete clean.recommendation.role;
        delete clean.recommendation.alternative_comparison;
      }
      return clean;
    });
  }
  catch {
    const error = new Error('invalid');
    error.raw = raw;
    throw error;
  }
}

export function loadSaved() {
  try {
    state.saved = readSaved();
    state.repairStorageRaw = null;
    return true;
  }
  catch (error) {
    state.saved = [];
    state.repairStorageRaw = error.message === 'invalid' ? error.raw : null;
    storageStatus(error.message === 'invalid' ? 'Сохранённые данные повреждены. Список не восстановлен. Новое сохранение заменит повреждённую запись.' : 'Хранилище браузера недоступно. Расчёт работает, но места не удастся сохранить.');
    return false;
  }
}

export async function mutateSaved(mutate, allowRepair = false, removedId = null, report = storageStatus) {
  // Web Locks упорядочивают чтение, изменение и запись между вкладками одного origin.
  let persisted = false;
  try {
    if (!navigator.locks?.request) {
      report('В этом браузере согласованное сохранение недоступно. Изменения не сохранены. Используйте актуальный браузер и защищённое соединение.');
      return { success:false, persisted:false };
    }
    return await navigator.locks.request(`${STORAGE_KEY}.write`, async () => {
      let latest;
      try {
        latest = readSaved();
      }
      catch (error) {
        // Заменяем только ту повреждённую запись, о которой уже сообщено пользователю этой вкладки.
        if (allowRepair && error.message === 'invalid' && error.raw === state.repairStorageRaw) latest = [];
        else throw error;
      }
      const result = mutate(latest);
      if (result.next) { localStorage.setItem(STORAGE_KEY, JSON.stringify(result.next)); persisted = true; }
      let cleanupFailed = false;
      if (persisted && removedId !== null && !result.next.some(item => item.id === removedId)) {
        try { await removeFieldChecks(removedId, { readSaved, savedLockHeld:true }); }
        catch { cleanupFailed = true; }
      }
      state.saved = result.next || latest;
      state.repairStorageRaw = null;
      renderSaved();
      updateSaveButtons(!!result.next);
      report(cleanupFailed ? 'Место удалено. Не удалось очистить его проверку; данные проверки сохранены в браузере.' : result.message);
      return { success:true, persisted, cleanupFailed };
    });
  }
  catch (error) {
    report(persisted ? 'Изменения сохранены. Не удалось обновить отображение; обновите страницу.' : error.message === 'invalid' ? 'Сохранённые данные повреждены. Изменения не сохранены. Обновите страницу, чтобы проверить запись.' : 'Хранилище браузера недоступно. Изменения не сохранены. Попробуйте другой браузер или разрешите хранение данных сайта.');
    return { success:false, persisted };
  }
}

export function createSaveFeedback(linkLabel = 'Открыть сохранённые') {
  const element = node('div', 'place-save-feedback');
  const message = node('p', 'confirmation-label');
  message.setAttribute('role', 'status');
  const link = node('a', '', linkLabel);
  link.href = '#saved-section';
  link.hidden = true;
  let savedId = null;

  link.addEventListener('click', event => {
    event.preventDefault();
    document.dispatchEvent(new Event('gm:leave-results'));
    const card = [...$('saved-list').children].find(item => item.dataset.savedId === savedId);
    const target = card?.querySelector('h3') || $('saved-title');
    for (let parent = target.parentElement; parent; parent = parent.parentElement) {
      if (parent.tagName === 'DETAILS') parent.open = true;
    }
    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
    target.tabIndex = -1;
    target.focus({preventScroll:true});
    target.scrollIntoView({behavior:motionReduced()?'instant':'smooth',block:'center'});
  });
  element.append(message, link);
  return {
    element, link,
    show(text, id = null) {
      if (!element.isConnected) { storageStatus(text); return; }
      clearSaveFeedback();
      $('storage-status').hidden = true;
      savedId = id;
      feedbackPlaceId = id;
      link.hidden = !id;
      message.textContent = text;
      clearSaveFeedback = () => {
        link.hidden = true;
        message.textContent = '';
        feedbackPlaceId = null;
      };
    },
  };
}

export async function savePlace(rec, {compare=false, feedback=null}={}) {
  if (!state.current) return;
  // Фиксируем расчёт до ожидания блокировки: за это время фильтры и ответы могут измениться.
  const id = rec.origin==='manual'?manualPlaceId(state.current.analysis_id,rec):`${state.current.analysis_id}:${rec.rank}`;
  const item = {
    id,
    analysis_id: state.current.analysis_id,
    business: state.current.business,
    adjusted: Boolean(state.current.correction_context?.counts?.added || state.current.correction_context?.counts?.removed),
    business_name: state.current.business_name,
    district: state.current.district,
    district_name: state.current.district_name,
    saved_at: new Date().toISOString(),
    source: state.current.source,
    data_date: dataDate(state.current),
    ...(state.current.data_quality?{data_quality:structuredClone(state.current.data_quality),data_meta:structuredClone(state.current.data_meta||{})}:{}),
    ...(state.current.calculated_at?{calculated_at:state.current.calculated_at}:{}),
    ...(state.current.network_competition?.eligible && validNetworkWeight(state.current.network_competition.weight)
      ? { network_weight: state.current.network_competition.weight } : {}),
    warning: [state.current.notice,
    state.current.warning].filter(Boolean).join(' '),
    parameters: {
      ...state.current.parameters
    },
    recommendation: {
      ...rec
    }
  };
  let notice;
  const result=await mutateSaved(latest => {
    if (latest.some(p => p.id === id)) return {
      message: 'Это место из этого расчёта уже сохранено.'
    };
    if (latest.length >= 12) return {
      message: 'Можно сохранить до 12 мест. Удалите одно из списка, чтобы добавить новое.'
    };
    return {
      next: [...latest,
      item],
      message: 'Место сохранено'
    };
  }, true, null, feedback ? message => { notice = message; } : storageStatus);
  const saved=state.saved.some(p=>p.id===id);
  if (feedback && notice) feedback.show(notice, result.success && saved ? id : null);
  if(result.success&&saved&&compare&&state.comparison.size<3){state.comparison.add(id);renderSaved();}
  return {...result,saved,id};
}

export function updateSaveButtons(feedback = false) {
  document.querySelectorAll('[data-testid="save-place"]').forEach(b => {
    const exists = state.saved.some(p => p.id === `${state.current?.analysis_id}:${b.dataset.rank}`);
    const newlySaved = exists && !b.classList.contains('is-saved');
    b.classList.toggle('is-saved', exists);
    b.setAttribute('aria-pressed', String(exists));
    const selected=exists&&state.comparison.has(`${state.current?.analysis_id}:${b.dataset.rank}`);
    const label=mobileSaving.matches?(selected?'В сравнении':exists?(state.comparison.size>=3?'Сохранено':'Добавить в сравнение'):'Сохранить'):(exists?'Сохранено':'Сохранить');
    if (b.textContent !== label+(exists?' ✓':'')) {
      b.replaceChildren(node('span', 'save-label', label));
      if (exists) { const check = node('span', 'save-check', ' ✓'); check.setAttribute('aria-hidden', 'true'); b.append(check); }
    }
    const rec = state.current?.recommendations.find(place => place.rank === Number(b.dataset.rank));
    const place = isAlternative(rec) ? recommendationLabel(rec) : `место ${b.dataset.rank}`;
    b.setAttribute('aria-label', `${label} — ${place}${exists&&state.comparison.size>=3&&!selected?' — выбор сравнения заполнен':''}`);
    if (feedback && newlySaved) reveal(b, 'save-feedback', { duration: 'fast' });
  });
}

export function renderSaved() {
  if (feedbackPlaceId && !state.saved.some(item => item.id === feedbackPlaceId)) clearSaveFeedback();
  const previous = new Map([...$('saved-list').children].map(card => [card.dataset.savedId, { card, rect: card.getBoundingClientRect() }]));
  const nextIds = new Set(state.saved.map(item => item.id));
  for (const [id, { card }] of previous) if (!nextIds.has(id)) { exitSnapshot(card, 'saved-remove'); card.remove(); }
  state.comparison = new Set([...state.comparison].filter(id => state.saved.some(item => item.id === id)));
  $('saved-count').textContent = `${state.saved.length} / 12`;
  $('nav-saved-count').textContent = state.saved.length;
  $('nav-saved-count').hidden = !state.saved.length;
  setRevealed($('saved-empty'), !state.saved.length, 'empty');
  $('export-csv').disabled = !state.saved.length;
  state.saved.forEach(item => {
    // Снимок с данным ID неизменяем. Сохраняем оставшиеся карточки и их стандартные
    // узлы раскрытия и ввода при событиях хранилища, чтобы не терять фокус.
    if (previous.has(item.id)) {
      const card = previous.get(item.id).card;
      card.querySelector('[data-testid="compare-place"]').checked = state.comparison.has(item.id);
      return;
    }
    const rec = item.recommendation, card = node('article', 'saved-card');
    card.dataset.testid = 'saved-card';
    card.dataset.savedId = item.id;
    card.append(node('h3', '', `${item.business_name} · ${placeLabel(rec)}`), node('p', '', item.district_name));
    const marks=marksInRadius(rec,{...item,legacy:typeof item.adjusted!=='boolean'});
    card.append(node('p', 'saved-stats', `≈ ${placeCounts(rec).residents} · ${marks}`));
    if (isPremises(rec) && rec.premises.partial_residents) card.append(node('p', 'hint', 'Часть радиуса выходит за границу выборки домов.'));
    card.append(node('p','saved-score',`${scoreText(rec.score)} — только внутри своего расчёта`));
    const metadata=node('details','saved-metadata');
    metadata.append(node('summary','','Координаты и даты'),node('p','',coords(rec)),
      node('p','',`Данные: ${dateText(item.data_date)} · ${sourceText(item.source)}`),
      node('p','',`Сохранено: ${dateText(item.saved_at)}`));
    if(item.warning)metadata.append(node('p','',item.warning));
    card.append(metadata);
    const actions = node('div', 'saved-card-actions'), label = node('label'), checkbox = node('input');
    checkbox.type = 'checkbox';
    checkbox.dataset.testid = 'compare-place';
    checkbox.checked = state.comparison.has(item.id);
    checkbox.setAttribute('aria-label', `Сравнить ${item.business_name}, ${item.district_name}, ${placeLabel(rec)}`);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked && state.comparison.size >= 3) {
        checkbox.checked = false;
        storageStatus('Для сравнения можно выбрать до трёх мест.');
        return;
      }
      checkbox.checked ? state.comparison.add(item.id) : state.comparison.delete(item.id);
      renderComparison();
      updateSaveButtons();
    });
    label.append(checkbox, node('span', '', 'Сравнить'));
    const remove = button('Удалить', 'action-tertiary', () => mutateSaved(latest => ({
      next: latest.filter(p => p.id !== item.id),
      message: 'Место удалено из этого браузера.'
    }), false, item.id));
    remove.setAttribute('aria-label', `Удалить ${item.business_name}, ${placeLabel(rec)}`);
    actions.append(label, remove);
    const open = button('Открыть на карте', 'button secondary', () => {
      document.dispatchEvent(new CustomEvent('gm:saved-place-open', { detail: { item } }));
    });
    open.dataset.testid = 'saved-place-open';
    open.setAttribute('aria-label', `Открыть на карте: ${item.business_name}, ${placeLabel(rec)}`);
    actions.prepend(open);
    card.append(actions);
    card.append(fieldChecksBlock(item.id, { readSaved }));
    $('saved-list').append(card);
  });
  refreshFieldChecks();
  for (const card of $('saved-list').children) {
    const before = previous.get(card.dataset.savedId)?.rect;
    if (!before) reveal(card, 'saved-enter');
    else {
      const after = card.getBoundingClientRect(), x = before.left - after.left, y = before.top - after.top;
      if (x || y) animateUI(card, [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'translate(0, 0)' }], 'saved-flip');
    }
  }
  renderComparison();
  updateReportAvailability();
}

export function comparisonRows() {
  return state.saved.filter(p => state.comparison.has(p.id));
}

export function fillTable(body, items, showWeights = items.some(item => validNetworkWeight(item.network_weight))) {
  body.replaceChildren();
  items.forEach(item => {
    const r = item.recommendation, tr = node('tr'), title = node('td', '', `${item.business_name} · ${placeLabel(r)}`);
    title.append(node('small', '', item.district_name), node('small','comparison-coordinates',coords(r)));
    if (showWeights) title.append(node('small', '', `Вес сетей ${networkWeightText(item)}`));
    tr.append(title, node('td', '', fmt(r.residents_in_radius)), node('td', '', `${fmt(r.radius_m)} м`), node('td', '', fmt(r.competitors_in_radius)), node('td', '', distance(r.nearest_competitor_m)), node('td', '', dateText(item.data_date)), node('td', '', scoreText(r.score)));
    body.append(tr);
  });
}

export function renderComparison() {
  const rows = comparisonRows();
  const comparison = $('comparison'), wasVisible = !comparison.hidden;
  const focusHidden=!rows.length&&comparison.contains(document.activeElement);
  setRevealed(comparison, !!rows.length, 'comparison');
  fillComparison(rows);
  if (wasVisible && rows.length) reveal(comparison.querySelector('table'), 'comparison-update', { duration: 'fast' });
  updateReportAvailability();
  document.dispatchEvent(new CustomEvent('gm:comparison-changed'));
  if(focusHidden){
    const target=[...document.querySelectorAll('#saved-list [data-testid="compare-place"]')].at(-1)||$('saved-title');
    if(target.tagName!=='INPUT')target.tabIndex=-1;
    target.focus({preventScroll:true});
  }
}

const compactComparison=matchMedia('(max-width:600px)');
let comparisonHead;
export const placeComparisonMetrics = [
  ['Жителей ≈', rec => fmt(rec.residents_in_radius)],
  ['Конкуренты в радиусе', rec => fmt(rec.competitors_in_radius)],
  ['Радиус', rec => `${fmt(rec.radius_m)}\u00a0м`],
  ['Ближайший конкурент', rec => distance(rec.nearest_competitor_m)],
  ['Балл из 100', rec => scoreText(rec.score)],
];

export function appendComparisonRows(body, items, fields) {
  for (const [title, value] of fields) {
    const row = node('tr'), name = node('th', '', title);
    name.scope = 'row';
    row.append(name, ...items.map(item => node('td', '', value(item))));
    body.append(row);
  }
}
function fillComparison(rows){
  const table=$('comparison').querySelector('table'),head=table.tHead,body=table.tBodies[0];
  const showWeights=rows.some(item=>validNetworkWeight(item.network_weight));
  const caption=table.caption??table.createCaption();
  caption.className='comparison-competitors-note';
  caption.textContent='Конкуренты — число меток в радиусе.'+(showWeights?' Вес сетей меняет их вклад в балл.':'');
  if(showWeights&&rows.some(item=>!validNetworkWeight(item.network_weight)))caption.append(' Прочерк означает, что вес для этого места не указан.');
  comparisonHead??=head.innerHTML;
  table.classList.toggle('comparison-transposed',compactComparison.matches);
  table.parentElement.setAttribute('aria-label',compactComparison.matches?'Сравнение мест по показателям':'Таблица сравнения, доступна горизонтальная прокрутка');
  if(!compactComparison.matches){head.innerHTML=comparisonHead;fillTable(body,rows,showWeights);return;}
  const header=node('tr'),label=node('th','','Показатель');label.scope='col';header.append(label);
  for(const item of rows){
    const r=item.recommendation;
    const cell=node('th','',r.origin==='manual'?placeLabel(r):recommendationLabel(r));cell.scope='col';
    header.append(cell);
  }
  head.replaceChildren(header);body.replaceChildren();
  const [residents, competitors, radius, nearest, score] = placeComparisonMetrics.map(([name, value]) => [name, item => value(item.recommendation)]);
  const fields=[
    residents, competitors,
    ...(showWeights?[['Вес сетей',networkWeightText]]:[]),
    radius, nearest, score,
    ['Дата данных',item=>dateText(item.data_date)],
    ['Категория',item=>item.business_name],['Область',item=>item.district_name]
  ];
  appendComparisonRows(body, rows, fields);
}
compactComparison.addEventListener('change',()=>fillComparison(comparisonRows()));
