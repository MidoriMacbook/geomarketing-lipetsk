import { categoryPlural, comparisonLines, coverageOf, coverageWarning, scoreText, marksInRadius, placeCounts } from './result-format.js';
import { isPremises, manualPlaceId, placeLabel } from './map-analysis.js';
import { isAlternative, recommendationLabel, validPlaceRole } from './place-role.js';
import { state } from './state.js';
import { $, fmt, coords, distance, STORAGE_KEY, node, button, dateText, sourceText, storageStatus, dataDate, cancelUI, reveal, motionReduced, animateUI, exitSnapshot, setRevealed } from './ui.js';
import { checkedQuality, checkedExplanation } from './data-quality.js';
import { fieldChecksBlock, removeFieldChecks, refreshFieldChecks } from './field-checks.js';

let updateReportAvailability = () => {};
let clearSaveFeedback = () => {};
let feedbackPlaceId = null;
const validNetworkWeight = weight => [0, .5, 1].includes(weight);
const networkWeightText = item => !validNetworkWeight(item.network_weight) ? '—' :
  item.network_weight === 1 ? 'Полностью' : item.network_weight === .5 ? 'С половинным весом' : 'Исключены из оценки';

export function configureSaved(callbacks) {
  updateReportAvailability = callbacks.updateReportAvailability;
  document.addEventListener('click',closeSavedMenus);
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
    const first = !card || card === $('saved-list').firstElementChild;
    const start = first ? $('saved-section').closest('.mobile-secondary-details') || $('saved-section') : card;
    cancelUI($('saved-section'));
    cancelUI(card || target);
    start.scrollIntoView({behavior:motionReduced()?'instant':'smooth',block:'start'});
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

export async function savePlace(rec, {feedback=null}={}) {
  if (!state.current) return;
  // Фиксируем расчёт до ожидания блокировки: за это время фильтры и ответы могут измениться.
  const id = rec.origin==='manual'?manualPlaceId(state.current.analysis_id,rec):`${state.current.analysis_id}:${rec.rank}`;
  const item = {
    id,
    analysis_id: state.current.analysis_id,
    business: state.current.business,
    adjusted: state.current.correction_context?.counts
      ? Boolean(state.current.correction_context.counts.added || state.current.correction_context.counts.removed)
      : state.openedScenarioId ? state.current.adjusted : false,
    business_name: state.current.business_name,
    district: state.current.district,
    district_name: state.current.district_name,
    saved_at: new Date().toISOString(),
    source: state.current.source,
    data_date: dataDate(state.current),
    ...(state.current.data_quality?{data_quality:structuredClone(state.current.data_quality),data_meta:structuredClone(state.current.data_meta||{})}:{}),
    ...(state.current.calculated_at?{calculated_at:state.current.calculated_at}:{}),
    ...(validNetworkWeight(state.current.network_competition?.weight)
      ? { network_weight: state.current.network_competition.weight } : {}),
    warning: [state.current.notice,
    state.current.warning].filter(Boolean).join(' '),
    parameters: {
      ...state.current.parameters
    },
    recommendation: {
      ...rec,
      house_coverage: coverageOf(rec, state.current)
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
  return {...result,saved,id};
}

export function updateSaveButtons(feedback = false) {
  document.querySelectorAll('[data-testid="save-place"]').forEach(b => {
    const exists = state.saved.some(p => p.id === `${state.current?.analysis_id}:${b.dataset.rank}`);
    const newlySaved = exists && !b.classList.contains('is-saved');
    b.classList.toggle('is-saved', exists);
    b.setAttribute('aria-pressed', String(exists));
    const label=exists?'Сохранено':'Сохранить';
    b.disabled=exists;
    if (b.textContent !== label+(exists?' ✓':'')) {
      b.replaceChildren(node('span', 'save-label', label));
      if (exists) { const check = node('span', 'save-check', ' ✓'); check.setAttribute('aria-hidden', 'true'); b.append(check); }
    }
    const rec = state.current?.recommendations.find(place => place.rank === Number(b.dataset.rank));
    const place = isAlternative(rec) ? recommendationLabel(rec) : `место ${b.dataset.rank}`;
    b.setAttribute('aria-label', `${label} — ${place}`);
    if (feedback && newlySaved) reveal(b, 'save-feedback', { duration: 'fast' });
  });
}

export function savedName(item) {
  return typeof item.custom_name === 'string' ? item.custom_name.trim().slice(0, 60) : '';
}

export function comparisonLabel(item, rows) {
  const name = savedName(item);
  if (name && rows.filter(row => savedName(row) === name).length === 1) return name;
  const rec = item.recommendation;
  const label = coords(rec);
  return rows.some(row => row !== item && coords(row.recommendation) === label)
    ? rec.lat.toFixed(7) + ', ' + rec.lng.toFixed(7) : label;
}

function placeNameForm(item,edit) {
  const form = node('form', 'saved-name-form');
  const label = node('label', '', 'Название для себя');
  const input = node('input');
  input.type = 'text';
  input.maxLength = 60;
  input.value = savedName(item);
  input.autocomplete = 'off';
  label.append(input);
  const submit = node('button', 'button secondary', 'Сохранить название');
  submit.type = 'submit';
  const notice = node('span', 'hint');
  notice.setAttribute('role','status');
  form.hidden=true;
  const close=()=>{
    if(submit.disabled)return;
    form.hidden=true;
    edit.setAttribute('aria-expanded','false');
    edit.focus({preventScroll:true});
  };
  edit.setAttribute('aria-expanded','false');
  edit.addEventListener('click',()=>{
    if(!form.hidden)return close();
    const current=state.saved.find(place=>place.id===item.id);
    input.value=savedName(current || item);
    notice.textContent='';
    form.hidden=false;
    edit.setAttribute('aria-expanded','true');
    input.focus();
  });
  form.addEventListener('keydown',event=>{
    if(event.key==='Escape'){ event.stopPropagation(); event.preventDefault(); close(); }
  });
  const cancel=button('Отмена','action-tertiary',close);
  const actions=node('div','saved-edit-actions');
  actions.append(submit,cancel);
  form.append(label, actions, notice);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const name = input.value.trim();
    submit.disabled = cancel.disabled = input.disabled = true;
    const result=await mutateSaved(latest => {
      if (!latest.some(row => row.id === item.id)) return {message:'Место уже удалено.'};
      return {
        next:latest.map(row => row.id === item.id ? {...row, custom_name:name} : row),
        message:name ? 'Название сохранено' : 'Название удалено'
      };
    }, false, null, message => { notice.textContent = message; });
    submit.disabled = cancel.disabled = input.disabled = false;
    if(result.persisted && result.success)close();
  });
  return form;
}

export function savedCoordinates(rec) {
  return rec.origin==='manual' ? rec.lat.toFixed(7)+', '+rec.lng.toFixed(7) : coords(rec);
}

function savedTitle(item) {
  return [savedName(item), item.business_name, placeLabel(item.recommendation)].filter(Boolean).join(' · ');
}

function addSavedHeader(card,item) {
  const title=node('h3','',savedTitle(item));
  const head=node('div','saved-card-title');
  const edit=node('button','saved-icon saved-edit');
  edit.type='button';
  edit.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" fill="none"><path d="M4 20l5-1 12-12-5-5L4 14zM13 5l5 5"/></svg>';
  const label=[item.business_name,item.district_name,placeLabel(item.recommendation),savedCoordinates(item.recommendation)].join(', ');
  edit.setAttribute('aria-label','Изменить название — '+label);
  const form=placeNameForm(item,edit);
  const menu=node('div','saved-actions-menu');
  menu.hidden=true;
  const more=button('⋯','saved-icon saved-more',()=>setMenu(menu.hidden));
  more.setAttribute('aria-label','Ещё действия для места — '+label);
  more.setAttribute('aria-expanded','false');
  function setMenu(open,focus=true){
    menu.hidden=!open;
    more.setAttribute('aria-expanded',String(open));
    if(focus)(open?remove:more).focus();
  }
  const remove=button('Удалить место','action-tertiary',async()=>{
    setMenu(false);
    if(!window.confirm('Удалить «'+title.textContent+'» и отметки проверки из этого браузера?'))return;
    const next=card.nextElementSibling || card.previousElementSibling;
    const result=await mutateSaved(latest=>({
      next:latest.filter(p=>p.id!==item.id), message:'Место удалено из этого браузера.'
    }),false,item.id);
    if(result.persisted){
      const target=next?.querySelector('h3')||$('saved-section').closest('details')?.querySelector('summary')||$('saved-title');
      if(target.tagName!=='SUMMARY')target.tabIndex=-1;
      target.focus();
    }
  });
  menu.append(remove);
  head.append(title,edit,more);
  card.append(head,menu,form);
  card.addEventListener('keydown',event=>{
    if(!menu.hidden && event.key==='Escape'){
      event.preventDefault();event.stopPropagation();setMenu(false);
    }
  });
  card.addEventListener('focusout',event=>{
    if(!menu.hidden && event.relatedTarget && !menu.contains(event.relatedTarget) && event.relatedTarget!==more)setMenu(false,false);
  });
}

function closeSavedMenus(event) {
  for(const toggle of document.querySelectorAll('.saved-more[aria-expanded=true]')){
    const card=toggle.closest('.saved-card');
    const menu=card.querySelector('.saved-actions-menu');
    if(toggle.contains(event.target)||menu.contains(event.target))continue;
    toggle.setAttribute('aria-expanded','false');
    menu.hidden=true;
  }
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
      card.querySelector('h3').textContent = savedTitle(item);
      const input = card.querySelector('.saved-name-form input');
      if (input.form.hidden) input.value = savedName(item);
      card.querySelector('[data-testid="compare-place"]').checked = state.comparison.has(item.id);
      return;
    }
    const rec = item.recommendation, card = node('article', 'saved-card');
    card.dataset.testid = 'saved-card';
    card.dataset.savedId = item.id;
    addSavedHeader(card,item);
    card.append(node('p', '', item.district_name));
    const marks=marksInRadius(rec,item);
    card.append(node('p', 'saved-stats', `≈ ${placeCounts(rec).residents} · ${marks}`));
    if (rec.origin==='manual') card.append(node('p','',savedCoordinates(rec)));
    const warning=coverageWarning(coverageOf(rec));
    if (warning) card.append(node('p','hint',warning));
    card.append(node('p','saved-score',`${rec.origin === 'manual' ? '≈ ' : ''}${scoreText(rec.score)} — только внутри своего расчёта`));
    const metadata=node('details','saved-metadata');
    metadata.append(node('summary','','Подробнее'),...(rec.origin==='manual'?[]:[node('p','',coords(rec))]),
      node('p','',`Данные: ${dateText(item.data_date)} · ${sourceText(item.source)}`),
      node('p','',`Сохранено: ${dateText(item.saved_at)}`));
    const external = node('a', 'external-point', 'Открыть в OpenStreetMap ↗');
    external.href = `https://www.openstreetmap.org/?mlat=${rec.lat}&mlon=${rec.lng}#map=18/${rec.lat}/${rec.lng}`;
    external.target = '_blank';
    external.rel = 'noopener noreferrer';
    metadata.append(external);
    if(item.warning)metadata.append(node('p','',item.warning));
    const actions = node('div', 'saved-card-actions'), label = node('label'), checkbox = node('input');
    checkbox.type = 'checkbox';
    checkbox.dataset.testid = 'compare-place';
    checkbox.checked = state.comparison.has(item.id);
    checkbox.setAttribute('aria-label', `Сравнить ${item.business_name}, ${item.district_name}, ${placeLabel(rec)}, ${savedCoordinates(rec)}`);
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
    actions.append(label);
    const open = button('Открыть на карте', 'button secondary', () => {
      document.dispatchEvent(new CustomEvent('gm:saved-place-open', { detail: { item: state.saved.find(saved=>saved.id===item.id) ?? item } }));
    });
    open.dataset.testid = 'saved-place-open';
    open.setAttribute('aria-label', `Открыть на карте: ${item.business_name}, ${placeLabel(rec)}, ${savedCoordinates(rec)}`);
    actions.prepend(open);
    card.append(actions,metadata);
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

export function renderComparison() {
  const rows = comparisonRows();
  const comparison = $('comparison'), wasVisible = !comparison.hidden;
  const focusHidden=rows.length<2&&comparison.contains(document.activeElement);
  setRevealed(comparison, rows.length>=2, 'comparison');
  $('saved-next').textContent=rows.length===1?'Выберите ещё одно место.':'';
  $('saved-next').hidden=rows.length!==1;
  $('saved-compare').hidden=rows.length<2 && !(state.saved.length===2 && !rows.length);
  $('saved-compare').textContent=rows.length ? `Сравнить ${rows.length} места` : 'Сравнить эти два места';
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

export const placeComparisonMetrics = [
  ['Жителей ≈', rec => fmt(rec.residents_in_radius)],
  ['Учтено заведений', rec => Number.isFinite(rec.competitors_in_radius)?fmt(rec.competitors_in_radius):'Нет данных'],
  ['Радиус', rec => `${fmt(rec.radius_m)}\u00a0м`],
  ['До ближайшей отметки', rec => Number.isFinite(rec.nearest_competitor_m)?distance(rec.nearest_competitor_m):'Нет данных'],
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

function fillComparison(rows) {
  if(rows.length<2)return;
  const table=$('comparison').querySelector('table');
  const head=table.tHead, body=table.tBodies[0];
  const same=get=>rows.every(item=>get(item)===get(rows[0]));
  const common=[], varying=[];
  const weightVisible=rows.some(item=>validNetworkWeight(item.network_weight)&&item.network_weight!==1);
  const qualifiers=[
    ['Район',item=>item.district_name],
    ['Вид бизнеса',item=>item.business_name],
    ['Дата данных',item=>dateText(item.data_date)],
    ['Радиус',item=>`${fmt(item.recommendation.radius_m)} м`],
    ['Поправки',item=>typeof item.adjusted==='boolean'?(item.adjusted?'Есть':'Нет'):'Нет сведений'],
    ['Влияние заведений',item=>String(item.parameters.alpha).replace('.',',')],
  ];
  if(weightVisible)qualifiers.push(['Учёт сетей',networkWeightText]);
  for (const [label,get] of qualifiers) {
    if(!same(get)) varying.push([label,get]);
    else if(label!=='Влияние заведений' && !(label==='Поправки' && get(rows[0])==='Нет')) {
      common.push(label==='Учёт сетей' ? (rows[0].network_weight===0?'Сети исключены из оценки':'Сети учитываются с половинным весом') :
        label==='Поправки'?'Поправки — '+get(rows[0]).toLocaleLowerCase('ru'):get(rows[0]));
    }
  }
  $('comparison-context').textContent=common.join(' · ');
  const comparable=same(item=>item.analysis_id) && same(item=>item.source) && same(item=>item.district) && same(item=>item.business) && same(item=>item.data_date)
    && same(item=>item.network_weight) && same(item=>item.adjusted) && !varying.length;
  const summary=$('comparison-differences');
  summary.replaceChildren();
  const first=rows[0].recommendation;
  const severalManual = rows.filter(item => item.recommendation.origin === 'manual').length > 1;
  const pointName = (item, target = false) => {
    const rec = item.recommendation;
    if (rec.origin !== 'manual') return (target ? '№ ' : 'место № ') + rec.rank;
    const label = target ? 'помещения' : 'ваше помещение';
    return severalManual ? label + ' «' + comparisonLabel(item, rows) + '»' : label;
  };
  if(comparable){
    if(rows.length===3)summary.append(node('p','comparison-base','База сравнения — '+pointName(rows[0])+'.'));
    const statuses=new Set(rows.map(item=>coverageOf(item.recommendation)));
    const pairs=node('div','comparison-pairs');
    for(const item of rows.slice(1)){
      const other=item.recommendation;
      const group=node('div');
      group.append(node('h4','','Чем '+pointName(rows[0])+' отличается от '+pointName(item, true)));
      const list=node('ul');
      const fullCoverage = coverageOf(first)==='complete' && coverageOf(other)==='complete';
      for(const line of comparisonLines(first,other,rows[0],{fullCoverage}))list.append(node('li','',line));
      group.append(list);
      pairs.append(group);
    }
    summary.append(pairs);
    if(statuses.has('partial'))summary.append(node('p','comparison-boundary','У границы района часть домов может быть не учтена.'));
    if(statuses.has('unknown'))summary.append(node('p','comparison-boundary','Охват домов неизвестен. Разница жителей для таких точек не показана.'));
  } else summary.append(node('p','','Разные расчёты. Сверьте параметры и даты. Баллы сопоставимы только внутри одного расчёта.'));
  const caption=table.caption??table.createCaption();
  caption.className='comparison-competitors-note';
  const osm=rows.every(item=>['osm','cache'].includes(item.source)&&item.adjusted===false);
  const category=categoryPlural(rows[0].business);
  const sameCategory=category && same(item=>item.business);
  const source=rows.every(item=>item.adjusted===true)?'С вашими поправками. ':osm?'По данным OSM. ':'';
  caption.textContent=source+'Расстояния по прямой.'+(weightVisible?' Вес сетей меняет вклад отметок в балл.':'');
  if(weightVisible&&rows.some(item=>!validNetworkWeight(item.network_weight)))caption.append(' Прочерк означает, что вес не указан.');
  table.classList.add('comparison-transposed');
  table.parentElement.setAttribute('aria-label','Сравнение мест по показателям');
  const header=node('tr'),label=node('th','','Показатель');label.scope='col';header.append(label);
  for(const item of rows){
    const name=placeLabel(item.recommendation);
    const cell=node('th');cell.scope='col';cell.append(node('span','',name));
    if(savedName(item))cell.append(node('small','',savedName(item)));
    if((severalManual && item.recommendation.origin==='manual') || rows.filter(row=>placeLabel(row.recommendation)===name).length>1)cell.append(node('small','',savedCoordinates(item.recommendation)));
    const coverage=coverageOf(item.recommendation);
    if(coverage!=='complete')cell.append(node('small','',coverage==='partial'?'Часть охвата':'Охват неизвестен'));
    header.append(cell);
  }
  head.replaceChildren(header);body.replaceChildren();
  const [residents, competitors, , nearest, score] = placeComparisonMetrics.map(([name, value]) => [name, item => value(item.recommendation)]);
  if(osm&&sameCategory)competitors[0]='Отметки '+category+' в радиусе';
  score[1]=item=>(item.recommendation.origin==='manual'?'≈ ':'')+scoreText(item.recommendation.score);
  appendComparisonRows(body,rows,[residents,competitors,nearest,...(comparable?[score]:[]),...varying]);
  $('comparison-notice').hidden=!comparable;
  $('comparison-notice').textContent='100 баллов — лучший результат в этом расчёте. Число жителей не показывает, сколько будет покупателей.';
}
