import {isAlternative} from './place-role.js';

const demand = { higher: 'Выше среднего среди точек расчёта', similar: 'Близок к среднему среди точек расчёта', lower: 'Ниже среднего среди точек расчёта', unknown: 'Не оценен' };
const alternativeDemand = { higher: 'Выше среднего по основным местам', similar: 'Близок к среднему по основным местам', lower: 'Ниже среднего по основным местам', unknown: 'Не оценён' };
const competition = { low: 'Слабое влияние на оценку', moderate: 'Умеренное влияние на оценку', high: 'Сильное влияние на оценку' };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const strings = value => Array.isArray(value) && value.length <= 64 && value.every(text => typeof text === 'string' && text.length <= 2000);

// Тот же осторожный контракт v1, что у подробного объяснения. Модуль не зависит от DOM,
// поэтому краткое представление остаётся пригодным и для старых снимков.
function assessed(value) {
  const metrics = value?.metrics;
  return object(value) && value.version === 1 && Object.hasOwn(demand, value.demand_level)
    && Object.hasOwn(competition, value.competition_level) && object(metrics)
    && ['houses_in_radius', 'houses_per_km2', 'model_demand', 'competition_pressure', 'competition_multiplier'].every(key => Number.isFinite(metrics[key]) && metrics[key] >= 0)
    && (metrics.nearest_demand_center_m === null || Number.isFinite(metrics.nearest_demand_center_m) && metrics.nearest_demand_center_m >= 0)
    && ['strengths', 'risks', 'field_checks'].every(key => strings(value[key]));
}

export function recommendationBrief(rec) {
  const explanation = assessed(rec?.explanation) ? rec.explanation : null;
  const nearest = rec?.nearest_competitor_m;
  return {
    demand: explanation ? (isAlternative(rec) ? alternativeDemand : demand)[explanation.demand_level] : 'Не оценен',
    competition: explanation ? competition[explanation.competition_level]+(rec?.competitors_in_radius===0?' — учитываются и конкуренты за радиусом':'') : 'Не оценена',
    nearest: nearest === null ? 'Не найдены в данных области' : Number.isFinite(nearest) && nearest >= 0 ? `${Math.round(nearest).toLocaleString('ru-RU')} м` : 'Не оценено',
    check: explanation?.field_checks.find(text => text.trim() && !/конкурент.*OSM/i.test(text)) || 'Проверьте помещение, доступ и поток посетителей.'
  };
}

export function recommendationDecision(rec) {
  const explanation=assessed(rec?.explanation)?rec.explanation:null;
  const count=rec?.competitors_in_radius;
  const facts=[],format=value=>Math.round(value).toLocaleString('ru-RU');
  const metrics=explanation?.metrics;
  if(Number.isSafeInteger(count)&&count>=0)facts.push(count===0
    ? !isAlternative(rec) && explanation?.demand_level==='higher'?'Спрос выше среднего. В радиусе нет учтённых заведений':'В радиусе нет учтённых заведений'
    :`Учтено заведений в радиусе — ${format(count)}`);
  if(Number.isFinite(rec?.residents_in_radius)&&rec.residents_in_radius>=0)facts.push(`≈ ${format(rec.residents_in_radius)} жителей в радиусе`);
  if(Number.isFinite(metrics?.nearest_demand_center_m)&&metrics.nearest_demand_center_m>=0)facts.push(`До расчётного центра группы домов — ${format(metrics.nearest_demand_center_m)} м`);
  if(Number.isFinite(metrics?.houses_per_km2)&&metrics.houses_per_km2>=0)facts.push(`Плотность домов: ${format(metrics.houses_per_km2)} на км²`);
  return {headline:facts[0]||'Причина не определена по доступным данным',reasons:facts.slice(1,3)};
}
