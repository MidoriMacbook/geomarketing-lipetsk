import { projectPoint } from './map-analysis.js';

const dot = '[+-]?\\d+(?:\\.\\d+)?';
const comma = '[+-]?\\d+(?:,\\d+)?';
const dotPair = new RegExp(`^(${dot})\\s*,\\s*(${dot})$`);
const commaPair = new RegExp(`^(${comma})\\s*;\\s*(${comma})$`);

export function parsePremisesCoordinates(raw) {
  const text = raw.trim();
  const match = text.match(dotPair) ?? text.match(commaPair);
  if (!match) return { error: 'Введите широту и долготу в одном из форматов, показанных под полем.' };
  const lat = Number(match[1].replace(',', '.')), lng = Number(match[2].replace(',', '.'));
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return { error: 'Широта должна быть от −90 до 90, долгота — от −180 до 180.' };
  }
  return { point: { lat, lng } };
}

// Дома передаются только из круга поиска. Даже при полной городской выгрузке
// за пределами этого круга в клиентской выборке домов нет.
export function residentsCoverage(analysis, point, radius) {
  if (!Array.isArray(analysis?.center) || analysis.center.length !== 2 ||
      ![...analysis.center, analysis.half_m, point?.lat, point?.lng, radius].every(Number.isFinite) ||
      radius <= 0 || analysis.half_m <= 0) return 'unknown';
  return Math.hypot(...projectPoint(point, analysis.center)) + radius > analysis.half_m + 1e-6
    ? 'partial' : 'complete';
}

export function premisesDifferences(own, recommendation, { fullCoverage, sameCalculation }) {
  const sameRadius = own.radius_m === recommendation.radius_m;
  const delta = field => Number.isFinite(own[field]) && Number.isFinite(recommendation[field])
    ? own[field] - recommendation[field] : null;
  return {
    residents: sameRadius && fullCoverage ? delta('residents_in_radius') : null,
    competitors: sameRadius ? delta('competitors_in_radius') : null,
    nearest: delta('nearest_competitor_m'),
    score: sameCalculation && Number.isFinite(own.score) && Number.isFinite(recommendation.score)
      ? Math.round(own.score * 100) - Math.round(recommendation.score * 100) : null
  };
}
