import {state} from './state.js';
import {cancelUI,motionReduced} from './ui.js';
import {renderComparison} from './saved-places.js';

function openSavedComparison() {
  // Только явная кнопка может выбрать пару. Не заменяем выбор флажками.
  if (!state.comparison.size && state.saved.length===2) {
    for (const item of state.saved) state.comparison.add(item.id);
    for (const checkbox of document.querySelectorAll('#saved-list [data-testid="compare-place"]')) checkbox.checked=true;
    renderComparison();
  }
  const target=state.comparison.size>=2 ? document.getElementById('comparison-title')
    : document.querySelector('#saved-list [data-testid="compare-place"]:not(:checked)');
  if (!target) return;
  document.dispatchEvent(new Event('gm:leave-results'));
  for(let parent=target.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
  // scrollIntoView uses the animated rectangle, including its initial translation.
  for(const id of ['saved-section','comparison'])cancelUI(document.getElementById(id));
  if (target.tagName!=='INPUT') target.tabIndex=-1;
  target.focus({preventScroll:true});
  target.scrollIntoView({behavior:motionReduced()?'instant':'smooth',block:target.tagName==='INPUT'?'center':'start'});
}

function syncComparisonGuide(){
  const panel=document.getElementById('comparison-guide');
  const count=state.comparison.size;
  panel.hidden=state.saved.length<2;
  panel.dataset.ready=String(count>=2);
  const label=document.getElementById('comparison-guide-count') ?? document.getElementById('comparison-guide-open');
  label.textContent=count>=2 ? `Сравнить ${count} места`
    : count===1 ? 'Выбрать ещё одно место' : state.saved.length===2 ? 'Сравнить эти два места' : 'Выбрать места для сравнения';
}

export function initComparisonGuide(){
  for(const id of ['comparison-guide-open','saved-compare']) document.getElementById(id).addEventListener('click',openSavedComparison);
  document.addEventListener('gm:comparison-changed',syncComparisonGuide);
  syncComparisonGuide();
}
