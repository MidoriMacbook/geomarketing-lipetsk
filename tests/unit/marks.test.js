import test from 'node:test';
import assert from 'node:assert/strict';
import { marksInRadius } from '../../static/js/result-format.js';

test('Отметки, поправки и неизвестные значения',()=>{
 const label=(n,extra={})=>marksInRadius({competitors_in_radius:n,radius_m:350},{business:'cafe',source:'cache',...extra});
 for(const [count,words] of [[0,'в OSM нет отметок кофеен'],[1,'отмечена 1 кофейня'],[2,'отмечены 2 кофейни'],[5,'отмечено 5 кофеен'],[11,'отмечено 11 кофеен'],[21,'отмечена 21 кофейня']]){
   assert.equal(label(count),'В радиусе 350 м '+words);
 }
 assert.equal(label(null),'Нет данных об отметках');
 assert.equal(label(2,{business:'old'}),'Отметок в радиусе 350 м — 2');
 assert.match(label(0,{adjusted:true}),/поправками/);
 assert.doesNotMatch(label(0,{source:'demo'}),/OSM/);
 assert.match(label(1,{business:'grocery'}),/отмечен 1 продуктовый магазин/);
});
