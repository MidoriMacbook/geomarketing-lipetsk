import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePremisesCoordinates, residentsCoverage, premisesDifferences } from '../../static/js/premises-data.js';

test('координаты принимают две однозначные записи и сохраняют порядок широта, долгота', () => {
  const expected = { point: { lat: 52.59610, lng: 39.48729 } };
  assert.deepEqual(parsePremisesCoordinates('52.59610, 39.48729'), expected);
  assert.deepEqual(parsePremisesCoordinates(' 52,59610; 39,48729 '), expected);
  for (const text of ['', '52,59610,39,48729', '52.59610 39.48729', '91, 39', '52, 181', '52x, 39']) {
    assert.ok(parsePremisesCoordinates(text).error, text);
  }
});

test('охват жителей использует реальную выборку домов внутри поискового круга', () => {
  const analysis = { center: [52, 39], half_m: 700 };
  assert.equal(residentsCoverage(analysis, {lat: 52, lng: 39}, 350), 'complete');
  assert.equal(residentsCoverage(analysis, {lat: 52 + 350 / 111000, lng: 39}, 350), 'complete');
  assert.equal(residentsCoverage(analysis, {lat: 52 + 351 / 111000, lng: 39}, 350), 'partial');
  assert.equal(residentsCoverage({}, {lat: 52, lng: 39}, 350), 'unknown');
});

test('разницы пропускают отсутствующее расстояние, неполный охват и баллы чужого расчёта', () => {
  const own = { radius_m: 350, residents_in_radius: 1500, competitors_in_radius: 1, nearest_competitor_m: null, score: .82 };
  const recommendation = { radius_m: 350, residents_in_radius: 2300, competitors_in_radius: 0, nearest_competitor_m: 120, score: 1 };
  assert.deepEqual(premisesDifferences(own, recommendation, { fullCoverage: false, sameCalculation: false }), {
    residents: null, competitors: 1, nearest: null, score: null
  });
  assert.deepEqual(premisesDifferences(own, recommendation, { fullCoverage: true, sameCalculation: true }), {
    residents: -800, competitors: 1, nearest: null, score: -18
  });
});
