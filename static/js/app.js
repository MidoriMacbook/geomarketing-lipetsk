import './result-sheet.js';
import { state } from './state.js';
import { initMobileWorkspace } from './mobile-workspace.js';
import { initComparisonGuide } from './comparison-guide.js';
import { initWorkspaceReturn } from './workspace-return.js';
import { deliveryVersion, refreshMessage } from './data-delivery.js';
import { clearKpiFocus } from './kpi-interactions.js';
import { $, fmt, STORAGE_KEY, showError, storageStatus, initMotion, setAnalysisState, setRevealed, initDialogMotion, openDialog, closeDialog, cancelRevealsWithin, motionReduced } from './ui.js';
import { configureSaved, loadSaved, renderSaved, updateSaveButtons, comparisonRows } from './saved-places.js';
import { exportCSV, printReport, updateReportAvailability, initCorrectionReportActions } from './report.js';
import { configureMap, initMap, clearAnalysisMap, clearPreview, updateCustomUI, drawPreview, drawMap, drawZones, fitArea, toggleLayer, updateCorrectionMap, beginMapCorrections } from './map.js';
import { selectPlace, showResult } from './recommendations.js';
import { configureScenarios, initScenarios, updateScenarioAvailability } from './scenarios.js';
import { validateScenario } from './scenario-storage.js';
import { cancelRequest, fetchCatalog, fetchCalculation, beginCatalogRequest, beginCalculationRequest, finishCatalogRequest, finishCalculationRequest } from './api.js';
import { initCorrections } from './corrections.js';
import { isAlternative } from './place-role.js';
import { createAuditCopy } from './audit-copy.js';
import { initAreaExplorer } from './area-explorer.js';
import { initPremises } from './premises.js';


function bootstrap() {
  initMotion();
  import('./choices.js').then(({initChoiceMenus})=>initChoiceMenus()).catch(()=>{});
  initDialogMotion($('model-dialog'));
  const formFields = ['district', 'business', 'radius'];
  let priorForm = {};
  const rememberForm = () => { priorForm = Object.fromEntries(formFields.map(id => [id, $(id).value])); };
  const approveLeaveCorrections = () => !corrections.hasUnsaved
    || window.confirm('Сменить расчёт? Несохранённые поправки будут сброшены. Чтобы оставить их, сохраните исследование.');
  const acceptParameterChange = id => {
    if ($(id).value === priorForm[id]) return false;
    if (approveLeaveCorrections()) { rememberForm(); return true; }
    $(id).value = priorForm[id];
    $(id).dispatchEvent(new Event('input', { bubbles: true }));
    return false;
  };
  let previousCorrectionMode = false;
  let premises;
  let correctionPending = false;
  let retryRefresh = false;
  let queuedExample = false;
  let catalogLoaded = false;
  const example = $('hero-example-link');
  const corrections = initCorrections({
    isAvailable: () => Boolean(state.current && !state.activeRequest && $('map').classList.contains('leaflet-container')
      && ($('district').value !== 'custom' || state.customPoint)
      && requestParams().toString() === state.currentRequestKey),
    fetchResult: (value, signal, { preparing }) => {
      const params = new URLSearchParams(state.currentRequestKey);
      params.set('network_weight', String(state.current.network_competition?.weight ?? 1));
      const visible = state.current;
      // Подготовка редактора сохраняет выдачу старого снимка до первой поправки.
      const includeAlternatives = !preparing || !state.openedScenarioId
        || visible.alternatives_requested === true || visible.recommendations.some(isAlternative);
      return fetchCalculation(params, signal, value, { includeAlternatives });
    },
    onEnter: options => beginMapCorrections({ preserveViewport: options.preserveViewport || Boolean(state.openedScenarioId) }),
    onMap(view) {
      updateCorrectionMap(view);
      if (Boolean(view.mode) !== previousCorrectionMode) {
        previousCorrectionMode = Boolean(view.mode);
        premises?.correctionChanged(previousCorrectionMode);
      }
    },
    onPending(pending) {
      correctionPending = pending;
      updateNetworkAvailability();
    },
    onResult(data) {
      const previous = state.current.recommendations.find(item => item.rank === state.selectedRank);
      if (!data.correction_context) data.adjusted=false;
      state.current = data;
      state.openedScenarioId = null;
      state.selectedRank = (previous && data.recommendations.find(item => item.lat === previous.lat && item.lng === previous.lng)?.rank)
        || data.recommendations[0]?.rank || 1;
      drawMap(data, { preserveViewport: true });
      drawZones();
      showResult(data, { preserveViewport: true });
      renderNetworks();
      setAnalysisState('success', data.recommendations.length ? 'Расчёт готов · выберите место на карте' : 'Расчёт готов · подходящих мест не найдено');
      updateScenarioAvailability();
    },
  });
  const explorer = initAreaExplorer({
    activeDistrict: () => $('district').value,
    retryCatalog: loadCatalog,
    calculate: calculateSelection,
  });
  function calculateSelection(district, business) {
    if (!approveLeaveCorrections()) return false;
    resetSelection({ preserveResult: true });
    $('district').value = district;
    $('business').value = business;
    state.customPoint = null;
    for (const id of ['district', 'business']) $(id).dispatchEvent(new Event('input', { bubbles: true }));
    rememberForm();
    updateParams();
    updateCustomUI();
    clearPreview();
    history.pushState(null, '', '#map-title');
    requestAnimationFrame(() => {
      const heading = $('map-title');
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      $('map-card').scrollIntoView({block:'start',behavior:'instant'});
    });
    run(false).then(()=>{
      if (state.current && location.hash==='#map-title' && !state.activeRequest) {
        $('map-card').scrollIntoView({block:'start',behavior:'instant'});
      }
    });
    return true;
  }
  function showExampleStatus(message = '') {
    $('hero-example-status').textContent = message;
    $('hero-example-status').hidden = !message;
  }
  document.addEventListener('click', event => {
    if (event.isTrusted && event.target.closest('a[href="#settings"], #hero-example-link, a[href="#area-explorer"]')) {
      delete $('hero-premises').dataset.awaitingCalculation;
    }
  }, true);
  example.addEventListener('click', event => {
    event.preventDefault();
    if (catalogLoaded) calculateSelection(example.dataset.district, example.dataset.business);
    else {
      queuedExample = true;
      showExampleStatus('Загружаем районы и категории…');
      if (!state.catalogRequest) loadCatalog();
    }
  });
  const cancelQueuedExample = () => { queuedExample = false; showExampleStatus(); };
  document.addEventListener('gm:settings-open', cancelQueuedExample);
  document.addEventListener('gm:explorer-open', cancelQueuedExample);
  $('hero-map-link').addEventListener('click', cancelQueuedExample);
  function updateNetworkAvailability() {
    $('network-weight').disabled = $('network-setting').hidden || Boolean(state.activeRequest) || correctionPending;
  }
  function renderNetworks() {
    const data = state.current;
    const active = data && ($('district').value !== 'custom' || state.customPoint) &&
      requestParams().toString() === state.currentRequestKey;
    const network = active ? data.network_competition : null;
    const hasNetworkCount = Boolean(network?.coverage && (network.eligible || network.marked > 0));
    $('network-panel').hidden = !active || Boolean(network?.coverage && !hasNetworkCount);
    $('network-count').hidden = !hasNetworkCount;
    $('network-setting').hidden = !network?.eligible;
    updateNetworkAvailability();
    $('network-weight').value = String(network?.weight ?? 1);
    if (network?.coverage) {
      $('network-count').querySelector('span').textContent = `Сетевых ${fmt(network.marked)} из ${fmt(network.total)}`;
      $('network-note').textContent = 'В выборке расчёта, включая окрестности. В OpenStreetMap отмечено как сеть. Отсутствие отметки не означает, что сети нет.';
    } else {
      $('network-note').textContent = 'В этом расчёте нет сведений о брендах. Конкуренты учитываются полностью.';
    }
  }
  function refreshFeedback(message = '', busy = false) {
    $('refresh-status').textContent = message;
    $('refresh-status').hidden = !message;
    $('refresh-data').setAttribute('aria-busy', String(busy));
    $('refresh-label').textContent = busy ? 'Обновляем…' : 'Обновить данные и пересчитать';
  }
  function networkFeedback(message = '') {
    $('network-feedback').textContent = message;
    $('network-feedback').hidden = !message;
  }
  function resetSelection({preserveResult=false}={}) {
    clearKpiFocus({immediate:true});
    cancelRequest();
    refreshFeedback();
    networkFeedback();
    corrections.setAnalysis(null);
    if(preserveResult&&state.current){
      renderNetworks();
      document.querySelectorAll('.kpis,.area-details-grid,#recommendation-list').forEach(cancelRevealsWithin);
      $('error').hidden=true;$('loading-hint').hidden=true;
      $('run').disabled=!state.catalog;$('refresh-data').disabled=true;$('run').textContent='Найти места';
      $('map-context').textContent=`Предыдущий расчёт · ${state.current.district_name} · ${state.current.business_name}`;
      setAnalysisState('initial','Параметры изменены · показан предыдущий расчёт');
      updateReportAvailability();updateScenarioAvailability();return;
    }
    state.current = null;
    state.currentRequestKey = null;
    state.openedScenarioId = null;
    renderNetworks();
    clearAnalysisMap();
    cancelRevealsWithin($('result'));
    $('result').hidden = true;
    setRevealed($('result-empty'), true, 'empty');
    for (const id of ['source', 'data-actions', 'result-data-links', 'result-actions', 'area-details']) $(id).hidden = true;
    document.querySelectorAll('.analysis-context-row, .kpis').forEach(element => { element.hidden = true; });
    $('source').textContent = '';
    $('result-audit').replaceChildren();
    $('data-quality')?.replaceChildren();
    $('calculation-reliability')?.remove();
    $('data-warning').hidden = true;
    delete $('trust-summary').dataset.resultSummary;
    delete $('trust-summary').dataset.compactSummary;
    $('error').hidden = true;
    $('loading-hint').hidden = true;
    $('result-empty').querySelector('h3').textContent = 'Готово к новому расчёту';
    $('result-empty').querySelector('p').textContent = 'Нажмите «Найти места», чтобы выполнить расчёт.';
    if (state.catalog) $('map-context').textContent = `${$('district').selectedOptions[0].textContent} · ${$('business').selectedOptions[0].textContent}`;
    $('run').disabled = !state.catalog;
    $('refresh-data').disabled = true;
    $('run').textContent = 'Найти места';
    setAnalysisState('initial');
    if ($('analysis-context') && state.catalog) $('analysis-context').textContent = `${$('district').selectedOptions[0].textContent} · ${$('business').selectedOptions[0].textContent}`;
    ['residents', 'houses', 'competitors', 'places'].forEach(key => $('kpi-'+key).textContent = '—');
    updateReportAvailability();
    updateScenarioAvailability();
  }
  function captureCurrent() {
    if (!state.current || !state.catalog) return null;
    const data=state.current,custom=data.analysis_context?.custom===true||data.district.startsWith('custom_')||data.district==='custom';
    return structuredClone({
      selection:{district:custom?'custom':data.district,business:data.business,
        custom_point:custom?(data.analysis_context?.center||data.center):null,
        area_radius_m:data.analysis_context?.requested_radius_m || (custom?Number(new URLSearchParams(state.currentRequestKey||'').get('radius'))||data.half_m:state.catalog.districts.find(d=>d.key===data.district)?.radius_m||data.half_m)},
      view:{threshold:+$('thr').value,selected_rank:state.selectedRank,
        layers:Object.fromEntries(['houses','competitors','centroids','zones'].map(key=>[key,$('layer-'+key).checked]))},
      analysis:data
    });
  }
  function requestParams() {
    const params=new URLSearchParams({district:$('district').value,type:$('business').value});
    if ($('district').value==='custom') {
      params.set('lat',state.customPoint[0].toFixed(5));
      params.set('lng',state.customPoint[1].toFixed(5));
      params.set('radius',$('radius').value);
    }
    return params;
  }
  function restoreScenario(record) {
    if (!validateScenario(record)) throw new Error('Сценарий повреждён. Открытие отменено.');
    const selection=record.selection;
    if (!state.catalog || !state.catalog.businesses.some(b=>b.key===selection.business)
      || (selection.district!=='custom'&&!state.catalog.districts.some(d=>d.key===selection.district))
      || (selection.district==='custom'&&![...$('radius').options].some(o=>+o.value===selection.area_radius_m))) {
      throw new Error('Область или категория этого сценария недоступна в текущем каталоге. Снимок можно сравнить или выгрузить.');
    }
    if (!approveLeaveCorrections()) return false;
    const item=structuredClone(record);
    resetSelection();
    $('district').value=item.selection.district;
    $('business').value=item.selection.business;
    state.customPoint=item.selection.custom_point;
    if(item.selection.district==='custom')$('radius').value=String(item.selection.area_radius_m);
    for(const id of ['district','business','radius'])$(id).dispatchEvent(new Event('input',{bubbles:true}));
    rememberForm();
    $('thr').value=String(item.view.threshold);$('thr-out').textContent=String(item.view.threshold);
    updateParams();updateCustomUI();clearPreview();
    state.current=item.analysis;state.selectedRank=item.view.selected_rank;
    state.currentRequestKey=requestParams().toString();state.openedScenarioId=item.id;
    renderNetworks();
    drawMap(state.current);drawZones();
    corrections.setAnalysis(state.current, { saved: true });
    for(const [key,enabled] of Object.entries(item.view.layers)){
      $('layer-'+key).checked=enabled;toggleLayer(key,enabled);
    }
    showResult(state.current);selectPlace(state.selectedRank,false);fitArea(state.current);
    setAnalysisState('success','Открыт сохранённый расчёт');
    $('refresh-data').disabled = false;
    updateReportAvailability();updateScenarioAvailability();
    $('map-title').tabIndex=-1;$('map-title').focus({preventScroll:true});
    $('map-card').scrollIntoView({behavior:motionReduced()?'instant':'smooth',block:'start'});
  }
  function updateParams() {
    if (!state.catalog) return;
    const b = state.catalog.businesses.find(b => b.key === $('business').value);
    $('business-parameters').textContent = `Радиус доступности ${fmt(b.radius_m)} м · коэффициент конкуренции ${b.alpha.toLocaleString('ru-RU')}.`;
    $('kpi-business').textContent = state.current?.business_name || b.name;
  }
  async function loadCatalog() {
    catalogLoaded = false;
    const controller = beginCatalogRequest();
    $('retry-catalog').hidden = true;
    $('catalog-status').hidden = false;
    $('catalog-status').firstChild.textContent = 'Загружаем районы и категории… ';
    if (!state.catalog) setAnalysisState('initial', 'Загружаем районы и категории…');
    try {
      const data = await fetchCatalog(controller.signal);
      if (data.status !== 'success'||!Array.isArray(data.businesses)||!data.businesses.length||!Array.isArray(data.districts)||!data.districts.length) throw new Error('catalog');
      state.catalog = data;
      $('district').replaceChildren(...data.districts.map(d => new Option(d.name, d.key)), new Option('Своя область на карте', 'custom'));
      $('business').replaceChildren(...data.businesses.map(b => new Option(b.name, b.key)));
      explorer.setDistricts(data.districts);
      $('district').disabled = false;
      $('business').disabled = false;
      $('run').disabled = false;
      $('catalog-status').hidden = true;
      rememberForm();
      updateParams();
      updateCustomUI();
      catalogLoaded = true;
      setAnalysisState('initial', 'Выберите район и категорию, затем нажмите «Найти места».');
      if (queuedExample) {
        cancelQueuedExample();
        calculateSelection(example.dataset.district, example.dataset.business);
      }
    }
    catch {
      $('catalog-status').firstChild.textContent = 'Не удалось загрузить районы и категории. ';
      $('retry-catalog').hidden = false;
      explorer.catalogUnavailable();
      if (queuedExample) showExampleStatus('Каталог недоступен. Нажмите «Обновить пример» для повтора.');
      setAnalysisState('error', 'Настройки недоступны · повторите загрузку');
    }
    finally {
      finishCatalogRequest(controller);
    }
  }
  async function run(refresh = false, networkWeight = null) {
    if (!state.catalog) {
      if (refresh) refreshFeedback('Сначала дождитесь загрузки настроек. При ошибке повторите их загрузку в панели анализа.');
      return;
    }
    cancelQueuedExample();
    const district = $('district').value;
    if (district === 'custom'&&!state.customPoint) {
      showError('Сначала кликните по карте, чтобы выбрать центр области.');
      if (refresh) refreshFeedback('Выберите центр своей области на карте, затем повторите обновление.');
      return;
    }
    const params = requestParams();
    const requestKey = params.toString(), preserveResult = !!state.current;
    const sameAnalysis = requestKey === state.currentRequestKey;
    const currentCorrections = sameAnalysis ? corrections.value : undefined;
    const reweighting = networkWeight !== null;
    const sourceVersion = sameAnalysis ? deliveryVersion(state.current) : null;
    const previous = reweighting ? state.current?.recommendations.find(item => item.rank === state.selectedRank) : null;
    params.set('network_weight', networkWeight ?? String(sameAnalysis ? state.current?.network_competition?.weight ?? 1 : 1));
    if (refresh) {
      params.set('refresh', '1');
      if (currentCorrections !== undefined && sourceVersion) params.set('previous_data_version', sourceVersion);
    }
    if (preserveResult) {
      cancelRequest();
      $('error').hidden = true;
    }
    else resetSelection();
    const version = state.requestVersion, request = beginCalculationRequest(), controller = request.controller;
    corrections.suspend();
    corrections.render();
    networkFeedback();
    $('run').disabled = true;
    $('refresh-data').disabled = true;
    refreshFeedback(refresh ? (state.current?.data_delivery?.mode === 'daily'
      ? 'Проверяем новую версию ежедневной выгрузки. Пока показан предыдущий расчёт.'
      : 'Запрашиваем свежие дома и конкурентов в OpenStreetMap. Это может занять до полутора минут.') : '', refresh);
    $('run').textContent = 'Ищем места…';
    $('loading-hint').hidden = false;
    $('loading-hint').textContent = preserveResult ? 'Готовим расчёт. Пока показан предыдущий результат.' : 'Готовим расчёт…';
    setAnalysisState(preserveResult ? 'refreshing' : 'calculating');
    if (!preserveResult) {
      $('result-empty').querySelector('h3').textContent = 'Ищем подходящие места';
      $('result-empty').querySelector('p').textContent = 'Сопоставляем жителей и конкурентов в выбранной области.';
    }
    try {
      const data = await fetchCalculation(params, controller.signal, currentCorrections);
      if (version !== state.requestVersion) return;
      if (data.status !== 'success'||!Array.isArray(data.recommendations)||!data.analysis_id) throw new Error('Invalid calculation response');
      const incomingVersion = deliveryVersion(data);
      if (reweighting && (!sourceVersion || incomingVersion !== sourceVersion)) {
        const reason = sourceVersion && incomingVersion
          ? 'Версия выгрузки изменилась.'
          : 'Подтвердить прежнюю версию выгрузки не удалось.';
        networkFeedback(`${reason} Сохранён прежний вес. Откройте «Сведения о данных» и выберите «Обновить данные и пересчитать».`);
        setAnalysisState('success', 'Показан предыдущий расчёт');
        return;
      }
      if (!data.correction_context) data.adjusted=false;
      state.current = data;
      state.openedScenarioId = null;
      state.currentRequestKey = requestKey;
      state.selectedRank = (previous && data.recommendations.find(item => item.lat === previous.lat && item.lng === previous.lng)?.rank)
        || data.recommendations[0]?.rank || 1;
      clearPreview();
      const preserveViewport = reweighting;
      drawMap(data, { preserveViewport });
      corrections.setAnalysis(data, { keepMode: currentCorrections !== undefined, refreshed: refresh });
      drawZones();
      showResult(data, { freshCalculation: !preserveViewport, preserveViewport });
      if (!preserveViewport) fitArea(data);
      setAnalysisState('success', data.recommendations.length ? 'Расчёт готов · выберите место на карте' : 'Расчёт готов · подходящих мест не найдено');
      if (refresh) {
        const obsolete = data.correction_context?.unavailable_removed;
        const note = obsolete?.length
          ? ` Исключения больше не нужны, потому что этих объектов нет в выгрузке: ${obsolete.join(', ')}. Остальные поправки сохранены.`
          : '';
        refreshFeedback(refreshMessage(data, sourceVersion) + note);
      }
    }
    catch (err) {
      if (version !== state.requestVersion)return;
      const message = request.timedOut?'Загрузка заняла слишком много времени. Повторите попытку или выберите готовый район.': err.user?err.message: err instanceof TypeError?'Нет связи с сервером. Проверьте интернет и повторите попытку.': 'Не удалось выполнить расчёт. Повторите попытку позже.';
      if (reweighting) {
        networkFeedback(`Сохранён прежний вес. ${message} При смене версии откройте «Сведения о данных» и обновите расчёт.`);
        setAnalysisState('success', 'Показан предыдущий расчёт');
        return;
      }
      retryRefresh = refresh;
      showError((preserveResult?'Обновить расчёт не удалось. Показан предыдущий успешный результат. ': '')+message);
      if (refresh) refreshFeedback(`${message}${preserveResult ? ' Предыдущий успешный расчёт сохранён.' : ''}`);
      setAnalysisState('error', preserveResult ? 'Обновление не удалось · показан предыдущий расчёт' : 'Расчёт недоступен · повторите попытку');
      if (!preserveResult) {
        $('result-empty').querySelector('h3').textContent = 'Расчёт пока недоступен';
        $('result-empty').querySelector('p').textContent = 'Повторите попытку или измените область поиска. Сохранённые места доступны ниже.';
      }
    }
    finally {
      finishCalculationRequest(request);
      if (version === state.requestVersion) {
        state.activeRequest = null;
        corrections.render();
        renderNetworks();
        $('run').disabled = false;
        $('refresh-data').disabled = !state.current || requestParams().toString() !== state.currentRequestKey;
        $('run').textContent = 'Найти места';
        $('loading-hint').hidden = true;
        updateReportAvailability();
        updateScenarioAvailability();
      }
    }
  }
  $('run').addEventListener('click', async () => {
    await run(false);
    if (state.activeRequest || $('mobile-settings-dialog').open) return;
    if ($('hero-premises').dataset.awaitingCalculation && document.documentElement.dataset.analysisState === 'success') {
      document.dispatchEvent(new Event('gm:premises-ready'));
      return;
    }
    if (!matchMedia('(min-width:951px)').matches) return;
    const rect = $('premises-open').getBoundingClientRect();
    if (rect.top < $('site-header').getBoundingClientRect().bottom + 8 || rect.bottom > innerHeight || rect.top > innerHeight / 3) {
      $('map-card').scrollIntoView({ block:'start', behavior:'instant' });
    }
  });
  $('network-weight').addEventListener('change', event => {
    if (!event.target.disabled) run(false, event.target.value);
  });
  $('retry-catalog').addEventListener('click', loadCatalog);
  $('retry-analysis').addEventListener('click', () => state.catalog ? run(retryRefresh) : loadCatalog());
  $('district').addEventListener('change', () => {
    if (!acceptParameterChange('district')) return;
    resetSelection({preserveResult:true});
    updateCustomUI({ chooseCenter: true });
    if ($('district').value === 'custom') $('map-context').textContent = 'Выберите центр своей области на карте';
  });
  $('business').addEventListener('change', () => {
    if (!acceptParameterChange('business')) return;
    resetSelection({preserveResult:true});
    updateParams();
  });
  $('radius').addEventListener('change', () => {
    if (!acceptParameterChange('radius')) return;
    resetSelection({preserveResult:true});
    drawPreview();
  });
  $('refresh-data').addEventListener('click', () => run(true));
  $('check-data-version').addEventListener('click', async event => {
    const button = event.currentTarget;
    const displayed = state.current;
    const district = state.catalog?.districts[0]?.key;
    if (!displayed || !district) return;
    button.disabled = true;
    refreshFeedback('Сверяем версию городской выгрузки…');
    try {
      const response = await fetch('/api/area-explorer?' + new URLSearchParams({ district }), {
        cache: 'no-store', signal: AbortSignal.timeout(15000)
      });
      const { data_delivery: delivery } = await response.json();
      if (!response.ok || !delivery?.version || delivery.status === 'unavailable') throw new Error();
      if (state.current !== displayed || state.activeRequest) return;
      const date = delivery.fetched_at
        ? ' от ' + new Date(delivery.fetched_at * 1000).toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' }) : '';
      refreshFeedback(delivery.version === deliveryVersion(displayed)
        ? 'На сайте доступна та же выгрузка' + date + '.'
        : 'На сайте доступна другая выгрузка' + date + '. Чтобы применить её, обновите данные и пересчитайте.');
    } catch {
      if (state.current === displayed && !state.activeRequest) refreshFeedback('Не удалось проверить версию. Повторите попытку. Текущий расчёт сохранён.');
    } finally {
      button.disabled = false;
    }
  });
  $('data-corrections').addEventListener('click', () => {
    const toggle = $('corrections-toggle');
    if (toggle.disabled) return;
    const begin = () => {
      if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
      $('corrections-panel').scrollIntoView({ block:'nearest' });
    };
    const dialog = $('source-dialog');
    if (!dialog.open) { begin(); return; }
    dialog.addEventListener('close', () => requestAnimationFrame(begin), { once:true });
    dialog.close();
  });
  document.addEventListener('gm:analysis-rendered', ({ detail: { data } }) => {
    const recommendation = data.recommendations.find(item => item.rank === state.selectedRank);
    $('result-audit').replaceChildren(createAuditCopy(data, recommendation ?? {
      lat: data.center?.[0], lng: data.center?.[1]
    }));
  });
  document.addEventListener('gm:recommendation-selected', ({ detail: { rank } }) => {
    const recommendation = state.current?.recommendations.find(item => item.rank === rank);
    if (recommendation) $('result-audit').replaceChildren(createAuditCopy(state.current, recommendation));
  });
  ['houses', 'competitors', 'centroids', 'zones'].forEach(key => $('layer-'+key).addEventListener('change', e => {clearKpiFocus();toggleLayer(key, e.target.checked);}));
  let raf = null;
  $('thr').addEventListener('input', e => {
    clearKpiFocus();
    $('thr-out').textContent = e.target.value;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(drawZones);
  });
  $('export-csv').addEventListener('click', exportCSV);
  $('print-report').addEventListener('click', () => printReport());
  $('comparison-print').addEventListener('click', () => printReport({ comparisonOnly: true }));
  const saveComparison = $('comparison-research-button');
  const saveScenario = $('scenario-save');
  function syncComparisonSave() {
    const rows = comparisonRows();
    const sameAnalysis = rows.length >= 2 && rows.every(item => item.analysis_id === state.current?.analysis_id);
    saveComparison.hidden = !sameAnalysis;
    saveComparison.disabled = !sameAnalysis || saveScenario.disabled;
    return !saveComparison.disabled;
  }
  saveComparison.addEventListener('click', () => {
    if (syncComparisonSave()) saveScenario.click();
  });
  document.addEventListener('gm:comparison-changed', syncComparisonSave);
  document.addEventListener('gm:analysis-rendered', syncComparisonSave);
  new MutationObserver(syncComparisonSave).observe(saveScenario, { attributes:true, attributeFilter:['disabled'] });
  syncComparisonSave();
  initCorrectionReportActions();
  $('model-button').addEventListener('click', () => openDialog($('model-dialog')));
  $('close-model').addEventListener('click', () => closeDialog($('model-dialog')));
  $('model-dialog').addEventListener('click', e => {
    if (e.target === $('model-dialog')) {
      const box = e.target.getBoundingClientRect();
      if (e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom) closeDialog(e.target);
    }
  });
  window.addEventListener('storage', event => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    const valid = loadSaved();
    renderSaved();
    updateSaveButtons();
    if (valid) storageStatus('Список сохранённых мест обновлён в другой вкладке.');
  });
  configureSaved({
    updateReportAvailability
  });
  configureScenarios({captureCurrent,restoreScenario});
  document.addEventListener('gm:scenario-saved', event => {
    const analysis = event.detail.analysis;
    if (analysis.analysis_id === state.current?.analysis_id) corrections.markSaved(analysis.correction_context?.applied);
  });
  initScenarios();
  premises = initPremises({
    canUse: () => Boolean(state.current && !state.activeRequest
      && ($('district').value !== 'custom' || state.customPoint)
      && requestParams().toString() === state.currentRequestKey),
    correctionMode: () => corrections.editing,
    prepareCustomArea(point) {
      if (!approveLeaveCorrections()) return false;
      $('district').value = 'custom';
      state.customPoint = [point.lat, point.lng];
      $('district').dispatchEvent(new Event('input', { bubbles: true }));
      rememberForm();
      resetSelection({ preserveResult: true });
      updateCustomUI({ chooseCenter: false });
      $('custom-hint').textContent = `Центр выбран: ${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}. Нажмите «Найти места».`;
      return true;
    },
  });
  configureMap({
    resetSelection: () => {
      if (!approveLeaveCorrections()) return false;
      resetSelection({ preserveResult: true });
    },
    selectPlace,
    correctionTap: point => corrections.mapTap(point),
    premisesTap: point => premises.mapTap(point),
    removeCompetitor: (point, colocated, opener) => corrections.removePoint(point, colocated, opener),
  });
  loadSaved();
  renderSaved();
  initMap();
  initMobileWorkspace();
  initComparisonGuide();
  initWorkspaceReturn();
  loadCatalog();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootstrap, {
  once: true
});
else bootstrap();
