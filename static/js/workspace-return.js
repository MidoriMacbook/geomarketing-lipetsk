import { state } from './state.js';
import { animateUI } from './ui.js';

let initialized=false;
export function initWorkspaceReturn(){
 if(initialized)return;initialized=true;
 const context=document.getElementById('hero-return-context');
 function sync(){
  const current=state.current;
  const candidates=[...state.saved.map(item=>({date:item.saved_at,data:item,label:'Сохранённое место'})),...state.scenarios.map(item=>({date:item.updated_at||item.saved_at,data:item.analysis,label:'Сохранённый расчёт'}))];
  candidates.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
  const recent=current?{data:current,label:state.openedScenarioId?'Открыт сохранённый расчёт':'Последний расчёт'}:candidates[0];
  const text=recent?`${recent.label} · ${recent.data.district_name} · ${recent.data.business_name}`:'';
  const appeared=context.hidden&&!!text;
  context.textContent=text;context.title=text;context.hidden=!text;
  if(appeared)animateUI(context,[{opacity:0},{opacity:1}],'workspace-return',{duration:'fast'});
 }
 document.addEventListener('gm:analysis-rendered',sync);
 document.addEventListener('gm:comparison-changed',sync);
 document.addEventListener('gm:scenarios-changed',sync);
 sync();
}
