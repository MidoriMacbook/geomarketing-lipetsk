import { premisesDifferences, residentsCoverage } from './premises-data.js';

export const SCORE_NOTE = 'Баллы сравнивают точки только внутри этого расчёта.';
export const CAFE_SCOPE = 'В выборку «Кофейня» входят кафе, магазины кофе, кондитерские и магазины выпечки. Наличие кофе и обслуживание на месте стоит проверить.';
export const SCORE_SCALE = 'Баллы можно сравнивать в пределах одного расчёта. При смене района, категории, данных, веса сетей или поправок шкала пересчитывается.';
const countPlural = new Intl.PluralRules('ru-RU');
const countLabel = (value, units) => {
  if (!Number.isFinite(value)) return 'Нет данных';
  const count = Math.round(value);
  return `${count.toLocaleString('ru-RU')} ${units[countPlural.select(count)] || units.many}`;
};
export const competitorCountText = value => countLabel(value, { one: 'конкурент', few: 'конкурента', many: 'конкурентов' });

export function placeCounts(rec) {
  return {
    residents: countLabel(rec.residents_in_radius, { one: 'житель', few: 'жителя', many: 'жителей' }),
    competitors: competitorCountText(rec.competitors_in_radius),
  };
}

export function placeDifference(rec) {
 const value=rec?.comparison_to_best;
 if(rec?.selection_method!=='cluster_maxima_v1'||!value||!Number.isFinite(value.distance_m)||!Number.isInteger(value.shared_houses))return '';
 const distance=Math.round(value.distance_m).toLocaleString('ru-RU');
 const fraction=value.shared_residents_fraction;
 const overlap=Number.isFinite(fraction)&&fraction>=0&&fraction<=1
  ?fraction===0?'Общих жителей в радиусах нет':`Общих жителей с лучшим местом — ${(fraction*100).toLocaleString('ru-RU',{maximumFractionDigits:1})} % от числа жителей в радиусе этого места`
  :'Доля общих жителей не оценена';
 return `Расстояние до лучшего места — ${distance} м. ${overlap}.`;
}
export const OSM_LIMITATION = 'OpenStreetMap может быть неполной или устаревшей. Оценка жителей не является переписью населения.';
export const scoreValue = value => Number.isFinite(value) && value >= 0 && value <= 1 ? Math.round(value * 100) : null;
export const scoreText = value => scoreValue(value) === null ? 'Не оценено' : `${scoreValue(value)} из 100`;
export function localTimestamp(value) {
 const date=value===null||value===undefined?null:new Date(value);
 return date&&Number.isFinite(date.getTime())?date.toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}):'дата не указана';
}
export function qualityReasons(coded=[],extra=[],freshness) {
 const labels={osm_coverage:OSM_LIMITATION,mixed_fetch_dates:'Дома и конкуренты получены в разное время; даты указаны отдельно.',
  unknown_freshness:'Неизвестна дата домов или конкурентов; свежесть не оценена.',
  stale_data:'Самый ранний набор старше 7 дней; проверьте изменения на месте.'};
 const texts=[OSM_LIMITATION,...coded.map(item=>labels[item?.code]||item?.text),...extra];
 if(freshness==='stale')texts.push(labels.stale_data);
 if(freshness==='unknown')texts.push(labels.unknown_freshness);
 const seen=new Set();
 return texts.filter(text=>{
  if(typeof text!=='string'||!text.trim())return false;
  const key=text.toLocaleLowerCase('ru').replace(/\s+/gu,' ').replace(/[.!;\s]+$/u,'');
  if(seen.has(key))return false;seen.add(key);return true;
 });
}

const categories = {
 cafe:['заведение','заведения','заведений','отмечено'], pharmacy:['аптека','аптеки','аптек'],
 grocery:['продуктовый магазин','продуктовых магазина','продуктовых магазинов','отмечен'],
 bakery:['пекарня','пекарни','пекарен'], dentist:['стоматология','стоматологии','стоматологий'],
 beauty:['салон красоты','салона красоты','салонов красоты','отмечен'],
 fast_food:['точка быстрого питания','точки быстрого питания','точек быстрого питания'],
 florist:['цветочный магазин','цветочных магазина','цветочных магазинов','отмечен'],
 pet:['зоомагазин','зоомагазина','зоомагазинов','отмечен'], fitness:['фитнес-студия','фитнес-студии','фитнес-студий']
};
export function categoryPlural(business) {
 return Object.hasOwn(categories,business) ? categories[business][2] : null;
}

export function radiusMetric(rec,context) {
 const n=rec.competitors_in_radius;
 if(!Number.isSafeInteger(n)||n<0)return ['Нет данных','Отметки'];
 const counts=context.correction_context?.counts;
 if(context.adjusted||counts?.added||counts?.removed)return [String(n),'С вашими поправками'];
 const name=categoryPlural(context.business);
 if(!['osm','cache'].includes(context.source)||context.legacy||(context.saved_at&&typeof context.adjusted!=='boolean'))return [String(n),'Отметок в радиусе'];
 if(!n)return ['0','В OSM нет отметок'+(name?' '+name:'')];
 const label=name ? name[0].toLocaleUpperCase('ru')+name.slice(1) : 'Заведений';
 return [String(n),label+' по данным OSM'];
}

export function marksInRadius(rec, context) {
 const n=rec.competitors_in_radius;
 if (!Number.isSafeInteger(n) || n<0 || !(rec.radius_m>0)) return 'Нет данных об отметках';
 const radius=rec.radius_m.toLocaleString('ru-RU')+' м';
 const counts=context.correction_context?.counts;
 const quantity=n.toLocaleString('ru-RU');
 const form=countPlural.select(n);
 if (context.adjusted || counts?.added || counts?.removed) {
   return `С вашими поправками в радиусе ${radius} учтено ${countLabel(n,{one:'заведение',few:'заведения',many:'заведений'})}`;
 }
 const names=Object.hasOwn(categories,context.business) && categories[context.business];
 if (!names || !['osm','cache'].includes(context.source) || context.legacy || (context.saved_at && typeof context.adjusted !== 'boolean')) return `Отметок в радиусе ${radius} — ${quantity}`;
 const [one,few,many,verb='отмечена']=names;
 const phrase=form==='one' ? verb : form==='few' ? 'отмечены' : 'отмечено';
 return `В радиусе ${radius} `+(n===0 ? 'в OSM нет отметок '+many : `${phrase} ${quantity} ${{one,few,many}[form]}`);
}

// У старых записей может не быть границы поиска. Текст предупреждений не является данными.
export function coverageOf(rec, context) {
 if (!rec) return 'unknown';
 if (['complete','partial','unknown'].includes(rec.house_coverage)) return rec.house_coverage;
 if (typeof rec.premises?.partial_residents === 'boolean')
   return rec.premises.partial_residents ? 'partial' : 'complete';
 return residentsCoverage(context, rec, rec.radius_m);
}
export const coverageText = status => ({complete:'Полный',partial:'Частичный'})[status] || 'Нет сведений';
export function coverageWarning(status) {
 if (status === 'partial') return 'Часть радиуса выходит за границу выборки домов. Жители за этой границей не учтены.';
 return status === 'complete' ? '' : 'Охват домов неизвестен.';
}

export function comparisonLines(first,other,context,{fullCoverage=true}={}) {
 if(!Number.isFinite(first.radius_m)||first.radius_m!==other.radius_m)return [];
 const delta=premisesDifferences(first,other,{fullCoverage,sameCalculation:true});
 const lines=[];
 const direction=value=>value>0?'больше':'меньше';
 const count=(value,one,few,many)=>countLabel(Math.abs(value),{one,few,many});
 const residents=delta.residents === null ? null : Math.round(delta.residents);
 if(residents)lines.push('Рядом примерно на '+count(residents,'жителя','жителя','жителей')+' '+direction(residents)+'.');
 const n=delta.competitors;
 if(n){
   const adjusted=context.adjusted||context.correction_context?.counts?.added||context.correction_context?.counts?.removed;
   const osm=['osm','cache'].includes(context.source)&&!context.legacy&&(!context.saved_at||typeof context.adjusted==='boolean');
   const start=adjusted?'С вашими поправками учтено':osm?'В OSM отмечено':'Учтено';
   const amount=Math.abs(n)===1?'одно заведение':count(n,'заведение','заведения','заведений');
   lines.push(start+' на '+amount+' '+direction(n)+'.');
 }
 if(delta.nearest!==null){
   const d=Math.round(first.nearest_competitor_m)-Math.round(other.nearest_competitor_m);
   if(d)lines.push('До ближайшей отметки на '+Math.abs(d).toLocaleString('ru-RU')+' м '+(d>0?'дальше':'ближе')+'.');
 }
 if(!lines.length)lines.push([delta.nearest,delta.residents,n].every(Number.isFinite)
   ? 'Показатели охвата и расстояния совпадают.' : 'Сведений для полного сравнения недостаточно.');
 return lines;
}
