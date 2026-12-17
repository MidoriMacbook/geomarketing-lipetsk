import test from 'node:test';
import assert from 'node:assert/strict';
import { marksInRadius, comparisonLines, radiusMetric } from '../../static/js/result-format.js';

test('Отметки, поправки и неизвестные значения',()=>{
 const label=(n,extra={})=>marksInRadius({competitors_in_radius:n,radius_m:350},{business:'cafe',source:'cache',...extra});
 for(const [count,words] of [[0,'в OSM нет отметок заведений'],[1,'отмечено 1 заведение'],[2,'отмечены 2 заведения'],[5,'отмечено 5 заведений'],[11,'отмечено 11 заведений'],[21,'отмечено 21 заведение']]){
   assert.equal(label(count),'В радиусе 350 м '+words);
 }
 assert.equal(label(null),'Нет данных об отметках');
 assert.equal(label(2,{business:'old'}),'Отметок в радиусе 350 м — 2');
 assert.match(label(0,{adjusted:true}),/поправками/);
 assert.doesNotMatch(label(0,{source:'demo'}),/OSM/);
 assert.match(label(1,{business:'grocery'}),/отмечен 1 продуктовый магазин/);
});

test('Различия относятся к первой точке и к одному источнику',()=>{
 const first={residents_in_radius:7862,competitors_in_radius:0,radius_m:350,nearest_competitor_m:448};
 const third={residents_in_radius:4792,competitors_in_radius:1,radius_m:350,nearest_competitor_m:303};
 const data={business:'cafe',source:'osm',adjusted:false};
 assert.deepEqual(comparisonLines(first,third,data),[
  'Рядом примерно на 3 070 жителей больше.',
  'В OSM отмечено на одно заведение меньше.',
  'До ближайшей отметки на 145 м дальше.'
 ]);
 const reverse=comparisonLines(third,first,data);
 assert.match(reverse[0],/меньше/);
 assert.match(reverse[1],/одно заведение больше/);
 assert.match(reverse[2],/ближе/);
 assert.match(comparisonLines(first,first,data)[0],/совпадают/);
 assert.equal(comparisonLines({...first,nearest_competitor_m:null},third,data).length,2);
 assert.deepEqual(comparisonLines({...first,radius_m:500},third,data),[]);
 assert.match(comparisonLines({...first,competitors_in_radius:3},third,{...data,adjusted:true})[1],/поправками.*2 заведения больше/);
 assert.doesNotMatch(comparisonLines(first,third,{source:'demo'}).join(' '),/OSM/);
 assert.deepEqual(radiusMetric(third,data),['1','Заведений по данным OSM']);
 assert.match(radiusMetric(first,data)[1],/нет отметок/);
 assert.match(radiusMetric(third,{...data,adjusted:true})[1],/поправками/);
 assert.equal(radiusMetric({...third,competitors_in_radius:null},data)[0],'Нет данных');
});

test('Неполный охват исключает вывод о разнице жителей, но сохраняет сведения об отметках',()=>{
 const a={radius_m:350,residents_in_radius:800,competitors_in_radius:1,nearest_competitor_m:60};
 const b={...a,residents_in_radius:50,competitors_in_radius:2,nearest_competitor_m:180};
 const result=comparisonLines(a,b,{}, {fullCoverage:false});
 assert.equal(result.length,2);
 assert.doesNotMatch(result.join(' '),/жител/);
 assert.match(comparisonLines(a,a,{}, {fullCoverage:false})[0],/недостаточно/);
});

test('Геометрия важнее текста риска, отсутствие геометрии не означает полный охват',async()=>{
 const {coverageOf}=await import('../../static/js/result-format.js');
 const context={center:[52.6,39.5],half_m:1000};
 const rec={lat:52.607,lng:39.5,radius_m:350,explanation:{risks:['Перевод изменён']}};
 assert.equal(coverageOf(rec,context),'partial');
 assert.equal(coverageOf({...rec,lat:52.6},context),'complete');
 assert.equal(coverageOf(rec,{}),'unknown');
 assert.equal(coverageOf({...rec,lat:NaN},context),'unknown');
 assert.equal(coverageOf({...rec,premises:{partial_residents:true}}),'partial');
 assert.equal(coverageOf({...rec,house_coverage:'unknown',premises:{partial_residents:false}}),'unknown');
});

test('Кондитерская и кафе в выборке не считаются подтверждёнными кофейнями',()=>{
 for(const id of ['node:7503475993','node:13039743706']){
  const ctx={business:'cafe',source:'osm',competitors:[{id}]};
  const point={radius_m:350,competitors_in_radius:1};
  assert.match(marksInRadius(point,ctx),/1 заведение/);
  assert.doesNotMatch(radiusMetric(point,ctx)[1],/кофеен/i);
 }
});
