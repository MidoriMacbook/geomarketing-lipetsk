import {state} from './state.js';
import {node,button,fmt,distance,motionReduced} from './ui.js';
import {createSaveFeedback,savePlace} from './saved-places.js';
import {CAFE_SCOPE,SCORE_SCALE,scoreText,placeCounts,marksInRadius,radiusMetric} from './result-format.js';
import {dataReliabilityBlock} from './data-reliability.js';
import {isAlternative,recommendationLabel,alternativeExplanation} from './place-role.js';

// Этот слой читает готовый расчёт. Он не меняет рекомендации или сетку сервера.
export function createMapInspector(map,{selectRecommendation=()=>{}}={}){
 let popup=null,data=null,anchor=null,opener=null;
 const mobile=matchMedia('(max-width:600px)');
 const slot=document.querySelector('.sheet-inspection');
 let docked=false;
 const inSheet=()=>mobile.matches && slot && slot.closest('#recommendations').dataset.sheetLayout==='true';
 mobile.addEventListener('change',()=>close());
 document.addEventListener('gm:sheet-layout-change',()=>close());
 document.addEventListener('gm:comparison-changed',()=>{
  const box=slot?.firstElementChild || popup?.getContent();
  const save=box?.querySelector?.('.map-inspection-save');
  if(!save)return;
  const saved=state.saved.some(item=>item.id===box.dataset.analysisId+':'+box.dataset.rank);
  save.disabled=saved;
  if(!saved){
   save.hidden=false;
   save.parentElement.classList.remove('map-inspection-saved');
  }
  save.textContent=saved?'Сохранено ✓':'Сохранить';
 });

 const token=name=>getComputedStyle(document.documentElement).getPropertyValue(name).trim();
 const layer=L.layerGroup().addTo(map);
 map.getPane('popupPane').style.zIndex='1000';
 function close(){slot?.replaceChildren();if(popup){if(popup.getElement())popup.getElement().inert=true;map.closePopup(popup);}popup=null;anchor=null;opener=null;docked=false;layer.clearLayers();}
 function dismiss(){
  const target=opener?.isConnected?opener:map.getContainer();
  close();target.focus({preventScroll:true});
 }
 function keepVisible(){
  if(!popup?.isOpen())return;
  const element=popup.getElement(),rect=map.getContainer().getBoundingClientRect();
  const sheet=document.getElementById('recommendations'),header=document.getElementById('site-header').getBoundingClientRect();
  const viewport=window.visualViewport;
  const viewportEnd=(viewport?.offsetTop??0)+(viewport?.height??innerHeight);
  const sheetTop=sheet.dataset.sheetActive==='true'&&sheet.dataset.snap==='peek'?sheet.getBoundingClientRect().top:viewportEnd;
  const bottom=Math.min(rect.bottom,sheetTop,viewportEnd)-12;
  const top=Math.max(rect.top,header.bottom)+12,left=Math.max(0,rect.left)+12,right=Math.min(innerWidth,rect.right)-12;
  const compact=mobile.matches&&element.querySelector('.map-inspection-compact');
  if(compact) {
   const firstDock = !docked;
   if(firstDock) {
    docked=true;
    map.getContainer().append(element);
    element.classList.add('map-inspection-docked');
   }
   const readingContext = compact.querySelector('.map-inspection-context');
   const layout = () => {
    const mapRect = map.getContainer().getBoundingClientRect();
    const visibleTop = Math.max(mapRect.top, header.bottom) + 12;
    const visibleBottom = Math.min(mapRect.bottom, sheetTop, viewportEnd) - 12;
    element.style.setProperty('--inspection-top', Math.max(0, visibleTop - mapRect.top) + 'px');
    map.getContainer().style.setProperty('--inspection-zoom-bottom', Math.max(32, mapRect.bottom - visibleBottom + 4) + 'px');
    const zoom = map.getContainer().querySelector('.leaflet-control-zoom');
    const popupBorder = element.getBoundingClientRect().height - compact.getBoundingClientRect().height;
    return (zoom?.getBoundingClientRect().top ?? visibleBottom) - visibleTop - popupBorder - 8;
   };
   let room = layout();
   if(readingContext?.hidden) {
    compact.scrollTop = 0;
    element.style.removeProperty('--inspection-max-height');
    const summaryHeight = compact.scrollHeight;
    // A pin can be tapped when most of the map is below the header. Reveal only the room the controls need.
    if(firstDock && room < summaryHeight && rect.top > header.bottom) {
     window.scrollBy({top:Math.ceil(Math.min(rect.top - header.bottom, summaryHeight - room)), behavior:'instant'});
     room = layout();
    }
    element.style.setProperty('--inspection-max-height', Math.max(0, Math.min(summaryHeight, room)) + 'px');
   } else {
    const available = bottom - top;
    const height = readingContext
     ? Math.max(0, Math.min(Math.max(172, available - 92), room))
     : Math.max(112, Math.floor((available + 24) * .45));
    element.style.setProperty('--inspection-max-height', height + 'px');
   }
   if(!compact.querySelector('#map-inspection-context:not([hidden]), .map-inspection-more:not([hidden])')) {
    const feedback = compact.querySelector('.place-save-feedback > a:not([hidden]), .place-save-feedback > p:not(:empty)');
    if(feedback) {
     const group = feedback.parentElement.getBoundingClientRect(), clip = compact.getBoundingClientRect();
     if(group.bottom > clip.bottom) compact.scrollTop += group.bottom - clip.bottom;
    }
   }
   if(!firstDock)return;
   const mapRect = map.getContainer().getBoundingClientRect();
   const overlay=element.getBoundingClientRect();
   const points=[anchor,...(data?.recommendations||[]).map(rec=>[rec.lat,rec.lng])];
   const paddingTop=Math.max(32,overlay.bottom-mapRect.top+28);
   const visibleBottom = Math.min(mapRect.bottom, sheetTop, viewportEnd);
   const paddingBottom=Math.max(58,mapRect.bottom-visibleBottom+40);
   if(mapRect.height-paddingTop-paddingBottom>=48){
    map.fitBounds(points,{paddingTopLeft:[32,paddingTop],paddingBottomRight:[64,paddingBottom],maxZoom:map.getZoom(),animate:false});
   }
   return;
  }
  // Раскрытая справка должна прокручиваться внутри видимой части карты.
  const card = element.querySelector('.map-inspection');
  if (card) {
   card.style.maxHeight = Math.max(112, bottom-top-52)+'px';
   card.style.overflowY = 'auto';
  }
  const box=element.getBoundingClientRect();
  const dx=box.right>right?box.right-right:box.left<left?box.left-left:0;
  const dy=box.top<top?box.top-top:box.bottom>bottom?box.bottom-bottom:0;
  if(dx||dy)map.panBy([dx,dy],{animate:!motionReduced(),duration:.3});
 }
 function show(point,content,focusClose=false){
  anchor=[point.lat,point.lng];
  const opened=popup=L.popup({className:'map-inspection-popup',closeButton:false,autoPan:false,keepInView:false,maxWidth:300,minWidth:240,offset:[0,-12]})
   .setLatLng(anchor).setContent(content).openOn(map);
  requestAnimationFrame(()=>{
   if(popup!==opened||!opened.isOpen())return;
   keepVisible();
   if(focusClose)content.querySelector('.map-inspection-close').focus({preventScroll:true});
  });
 }
 function card(title){
  const box=node('section','map-inspection');box.setAttribute('aria-label',title);box.setAttribute('role','region');
  // Быстрое нажатие на выноску после метки не должно масштабировать карту.
  box.addEventListener('click',event=>event.stopPropagation());
  const heading=node('div','map-inspection-heading'),h=node('h3','',title),x=button('×','map-inspection-close',dismiss);
  x.setAttribute('aria-label','Закрыть выноску');heading.append(h,x);box.append(heading);return box;
 }
 function facts(box,rec){
  box.classList.add('map-inspection-compact');
  const score=node('p','map-inspection-score',scoreText(rec.score));
  const reading=node('div','map-inspection-reading');
  reading.append(node('span','map-inspection-place-label',recommendationLabel(rec)),score);box.append(reading);
  const summary=node('div','map-inspection-mobile-summary');
  const radius=Number.isFinite(rec.radius_m)?'В радиусе '+distance(rec.radius_m):'Радиус неизвестен';
  const people=Number.isFinite(rec.residents_in_radius)?'≈ '+fmt(rec.residents_in_radius):'Нет данных';
  const metric=(value,label)=>{
   const group=node('div','inspection-metric');
   group.append(node('strong','',value),node('span','',label));
   return group;
  };
  summary.append(node('span','inspection-radius',radius),metric(people,'Жителей'),metric(...radiusMetric(rec,data)));
  const nearest=Number.isFinite(rec.nearest_competitor_m)?distance(rec.nearest_competitor_m):'нет данных';
  const line='До ближайшей отметки по прямой — '+nearest;
  summary.append(node('span','inspection-distance',line));
  box.append(summary,node('p','map-inspection-desktop-facts',(Number.isFinite(rec.residents_in_radius)?'≈ '+placeCounts(rec).residents:'Нет данных о жителях')+' · '+marksInRadius(rec,data)),
   node('p','map-inspection-desktop-facts',line));
 }
 function saveAction(box,rec,label,showDetails){
  const actions=node('div','map-inspection-actions');
  const feedback=createSaveFeedback();
  const save=button(label,'button primary map-inspection-save',async()=>{
   if (!data?.recommendations.includes(rec)) return;
   save.disabled=true;
   const result=await savePlace(rec,{feedback});
   if(!box.isConnected)return;
   save.disabled=false;
   if(result?.success&&result.saved){
    save.textContent='Сохранено';save.disabled=true;
    if(result.persisted){
     save.hidden=true;
     actions.prepend(feedback.element);
     actions.classList.add('map-inspection-saved');
    }
   }
   requestAnimationFrame(keepVisible);
  });
  const savedId=`${data.analysis_id}:${rec.rank}`;
  if(state.saved.some(item=>item.id===savedId)){
    save.textContent='Сохранено ✓';
    save.disabled=true;
  }
  const more=button('О месте','button secondary map-place-details',showDetails);
  more.append(node('span','map-details-chevron'));more.lastChild.setAttribute('aria-hidden','true');
  actions.append(save,more);
  box.append(actions,feedback.element);
 }
 function relativeNote(box, content=[]) {
  const note=node('p','map-inspection-note',content.length
   ? 'Оценка предварительная. '+SCORE_SCALE
   : 'Балл сравнивает места внутри одного расчёта.');
  const details=node('div',content.length?'map-inspection-context':'');
  details.hidden=true;details.id='map-inspection-context';details.append(note,...content);
  const info=button('i','map-inspection-info',()=>{
   details.hidden=!details.hidden;
   info.setAttribute('aria-expanded',String(!details.hidden));
   requestAnimationFrame(keepVisible);
  });
  info.title=content.length?'Пояснение оценки и данных':note.textContent;
  info.setAttribute('aria-label',info.title);
  info.setAttribute('aria-controls',details.id);
  info.setAttribute('aria-expanded','false');
  box.querySelector('.map-inspection-score').append(info);
  box.append(details);
 }
 function openPlace(rec,{trigger=null,fromKeyboard=false}={}){
  if (!data?.recommendations.includes(rec)) return;
  close();opener=trigger;const box=card(`${recommendationLabel(rec)} · оценка`);facts(box,rec);
  if (isAlternative(rec)) box.dataset.placeRole = 'alternative';
  if(rec.rank===1)box.append(node('p','best-label','Лучшее в этом расчёте'));
  if(data.data_reliability?.level==='low')box.append(node('p','low-note','Низкая полнота. Мало данных о заведениях. Проверьте их на месте.'));
  else box.append(dataReliabilityBlock(data,{compact:true}));
  saveAction(box,rec,'Сохранить',()=>{
   if (!box.isConnected || !data?.recommendations.includes(rec)) return;
   close();document.dispatchEvent(new CustomEvent('gm:place-details',{detail:{rank:rec.rank}}));
   if(!inSheet()){
    const item=document.querySelector(`#recommendation-list [data-rank="${rec.rank}"]`);
    const toggle=item?.querySelector('.mobile-rec-toggle');
    const mobileCard=toggle?.getClientRects().length;
    if(mobileCard && toggle.getAttribute('aria-expanded')==='false')toggle.click();
    (mobileCard?toggle:item?.querySelector('.place-select'))?.focus({preventScroll:true});
    item?.scrollIntoView({behavior:motionReduced()?'instant':'smooth',block:'start'});
   }
  });
  const context=[dataReliabilityBlock(data)];
  if(data.business==='cafe')context.push(node('p','hint',CAFE_SCOPE));
  const explanation = alternativeExplanation(rec, data.recommendations);
  if (explanation) context.push(node('p','map-inspection-difference',explanation));
  relativeNote(box,context);
  box.dataset.analysisId=data.analysis_id;
  box.dataset.rank=rec.rank;
  box.dataset.point=[rec.lat,rec.lng].join(',');
  if (inSheet()){
   slot.replaceChildren(box);
   if (fromKeyboard) box.querySelector('.map-inspection-close').focus({preventScroll:true});
  } else show(rec,box,fromKeyboard);
 }
 function openDemand(center,index){
  close();const box=card('Скопление жителей');box.append(node('p','',`≈ ${fmt(center.residents)} жителей в этой группе домов`));
  const related=data.recommendations.filter(rec=>rec.cluster_id===index+1);
  if(related.length){box.append(node('p','map-inspection-note','Связанные места для проверки:'));for(const rec of related)box.append(button(`${recommendationLabel(rec)} · ${scoreText(rec.score)}`,'button secondary',()=>{selectRecommendation(rec);openPlace(rec);}));}
  else box.append(node('p','map-inspection-note','В этом кластере нет отдельной рекомендации.'));
  show(center,box);
 }
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&(popup?.isOpen()||slot?.firstElementChild?.getClientRects().length)){event.preventDefault();dismiss();}});
 document.addEventListener('gm:sheet-settled',keepVisible);
 document.addEventListener('gm:show-place',event=>{
  const rec=data?.recommendations.find(item=>item.rank===event.detail.rank);
  if(inSheet() && rec)openPlace(rec,{trigger:document.activeElement});
 });
 document.addEventListener('gm:recommendation-selected',({detail})=>{
  if(!inSheet() || data?.analysis_id!==detail.analysisId || slot.closest('#recommendations').dataset.snap!=='expanded')return;
  const rec=data.recommendations.find(item=>item.rank===detail.rank && item.lat===detail.lat && item.lng===detail.lng);
  if(rec)openPlace(rec);
 });
 window.addEventListener('resize',()=>requestAnimationFrame(keepVisible));
 // У мобильной сводки нет Leaflet popup. Пока человек читает пояснение,
 // запоздалый кадр листа не должен сдвинуть карту под кнопкой поправок.
 function blocksAutoFrame(){
  return Boolean(popup?.isOpen() || slot?.querySelector('.map-inspection-info[aria-expanded="true"]'));
 }
 return {close,openPlace,openDemand,keepVisible,blocksAutoFrame,setData(next){close();data=next;}};
}
