"""Загрузка пригодных данных, доступных демонаборов и подготовка результата расчёта."""
import logging
from dataclasses import replace
from datetime import datetime, timezone
from functools import lru_cache
import numpy as np

from src.config import MIN_HOUSES, DEMO_HALF_SIZE_M, LOW_DATA_RESIDENTS, CITY_DATA_URL
from src.domain.businesses import BUSINESS_CATALOG
from src.domain.corrections import Corrections, recommendation_deltas
from src.domain.models import Area, LoadedData
from src.domain.network_competitors import weight_available
from src.domain.data_quality import assess_data_quality
from src.domain.data_reliability import unavailable_data_reliability
from src.domain.explanations import explain_recommendations
from src.domain.scoring import score_locations
from src.services import osm_service as osm
from src.services import city_feed_service as city_feed
from src.utils.formatting import cache_metadata, analysis_payload
from src.utils.validation import UserError, validate_data

logger = logging.getLogger(__name__)

DEMO_HOUSES = {
    'eleytsky': [
        [52.5934, 39.4795, 420], [52.5925, 39.4812, 380], [52.5948, 39.4770, 510],
        [52.5912, 39.4835, 290], [52.5955, 39.4820, 350], [52.5941, 39.4800, 460],
    ],
    'universitetsky': [
        [52.6052, 39.5047, 600], [52.6067, 39.5022, 340], [52.6038, 39.5077, 280],
        [52.6079, 39.5062, 310], [52.6059, 39.5037, 450],
    ],
    'center': [
        [52.6134, 39.5855, 520], [52.6110, 39.5801, 330], [52.6155, 39.5890, 410],
        [52.6085, 39.5840, 270], [52.6120, 39.5830, 480],
    ],
}
DEMO_COMPETITORS = {
    'cafe': {
        'eleytsky': [[52.5928, 39.4790], [52.5950, 39.4815]],
        'universitetsky': [[52.6062, 39.5042], [52.6045, 39.5067]],
        'center': [[52.6128, 39.5850], [52.6100, 39.5815], [52.6150, 39.5880]],
    },
    'pharmacy': {
        'eleytsky': [[52.5940, 39.4805], [52.5915, 39.4830]],
        'universitetsky': [[52.6072, 39.5057]],
        'center': [[52.6118, 39.5835], [52.6090, 39.5850]],
    },
}

def load_data(area: Area, business: str, refresh: bool, *, data_reliability: bool = False) -> LoadedData:
    """Возвращаем пригодные строки, источник, предупреждения и происхождение кэша."""
    feed_warning = None
    if CITY_DATA_URL:
        try:
            return city_feed.load(area, business, refresh, data_reliability=data_reliability)
        except city_feed.FeedUnavailable as exc:
            feed_warning = str(exc)
    try:
        options = {'cached_only': True} if CITY_DATA_URL else {}
        with osm.loading_budget():
            houses, h_cached = osm.get_houses(area, refresh if not CITY_DATA_URL else False, **options)
            competitors, c_cached = osm.get_competitors(business, area, refresh if not CITY_DATA_URL else False, **options)
        houses, competitors = validate_data(houses, competitors)
        if len(houses) < MIN_HOUSES:
            raise RuntimeError(f'в OpenStreetMap найдено слишком мало домов ({len(houses)})')
        metadata = cache_metadata(h_cached, c_cached)
        warnings = sorted({info['warning'] for info in metadata.values() if info['warning']})
        if feed_warning:
            warnings.append(feed_warning)
        if any(info['stale'] for info in metadata.values()):
            warnings.append('Сохранённым данным больше 7 дней. Обновите их перед принятием решения.')
        return LoadedData(houses, competitors, ('cache' if h_cached and c_cached else 'osm'),
                          ' '.join(warnings) or None, metadata,
                          {'mode': 'daily', 'status': 'unavailable', 'interval_hours': 24}
                          if CITY_DATA_URL else None,
                          competitor_ids=getattr(c_cached, 'competitor_ids', ()),
                          competitor_details=getattr(c_cached, 'competitor_details', {}))
    except Exception as exc:  # noqa: BLE001
        if CITY_DATA_URL:
            raise UserError('Ежедневная выгрузка временно недоступна, а для этой области '
                            'нет пригодной сохранённой копии. Повторите проверку позже.') from exc
        if area['custom']:   # для произвольной области демо-данных нет
            if isinstance(exc, RuntimeError) and 'мало домов' in str(exc):
                raise UserError('В этой области в OpenStreetMap почти нет размеченных жилых домов. '
                                'Выберите другое место или увеличьте радиус.') from exc
            raise UserError('Не удалось загрузить данные OpenStreetMap. '
                            'Повторите через минуту или выберите готовый район.') from exc
        district = area['key']
        if district not in DEMO_HOUSES or district not in DEMO_COMPETITORS.get(business, {}):
            raise UserError('Не удалось загрузить пригодные данные домов и конкурентов '
                            'OpenStreetMap для выбранных района и типа бизнеса. '
                            'Сохранённой копии и демонстрационного набора для этой пары нет. '
                            'Повторите позже или выберите другой район.') from exc
        houses = np.array(DEMO_HOUSES[district], dtype=float)
        competitors = np.array(DEMO_COMPETITORS[business][district], dtype=float)
        logger.warning('Using demo data for %s: %s', district, exc)
        return LoadedData(houses, competitors, 'demo',
                          'Демонстрационные данные: OpenStreetMap сейчас недоступен или неполон. '
                          'Пример показывает работу интерфейса и не подходит для выбора помещения.')


def _weights(competitors, network_ids, network_weight):
    if network_weight == 1:
        return None
    return np.array([network_weight if row['source'] == 'osm' and row['id'] in network_ids else 1
                     for row in competitors], dtype=float)


@lru_cache(maxsize=16)
def _cached_score(version, business, center, half, houses_bytes, competitors_bytes, corrections=None, weights=None, *,
                  include_alternatives=False):
    # Числовые входы входят в ключ вместе с датой и версией. Даже при
    # неизменной дате источника другая версия массива даёт отдельный результат.
    houses = np.frombuffer(houses_bytes, dtype=float).reshape(-1, 3)
    competitors = np.frombuffer(competitors_bytes, dtype=float).reshape(-1, 2)
    return score_locations(houses, competitors, center, half, BUSINESS_CATALOG[business],
                           competitor_weights=np.frombuffer(weights, dtype=float) if weights is not None else None,
                           include_alternatives=include_alternatives)


def _score_with_corrections(area, business, loaded, half, corrections, network_weight, *, include_alternatives):
    effective, context = corrections.apply(loaded)
    base_weights = _weights(context['base_competitors'], loaded.network_ids, network_weight)
    effective_weights = _weights(effective, loaded.network_ids, network_weight)
    version = (
        area['key'], (loaded.delivery or {}).get('version'),
        *(loaded.metadata.get(kind, {}).get('fetched_at') for kind in ('houses', 'competitors')),
    )
    scoring_inputs = (version, business, area['center'], half, loaded.houses.tobytes())
    baseline = _cached_score(*scoring_inputs, loaded.competitors.tobytes(),
                             weights=base_weights.tobytes() if base_weights is not None else None,
                             include_alternatives=include_alternatives)
    if corrections.added or corrections.removed:
        adjusted = np.array([(row['lat'], row['lng']) for row in effective], dtype=float).reshape(-1, 2)
        scored = _cached_score(*scoring_inputs, adjusted.tobytes(), corrections,
                               weights=effective_weights.tobytes() if effective_weights is not None else None,
                               include_alternatives=include_alternatives)
        loaded = replace(loaded, competitors=adjusted)
    else:
        scored = baseline
    return loaded, scored, baseline, effective, context, effective_weights


def analyze(area: Area, business: str, refresh: bool = False, *, corrections: Corrections | None = None,
            competitor_details: bool = False, network_weight: float | None = None,
            data_reliability: bool = False, include_alternatives: bool = False,
            previous_data_version: str | None = None) -> dict:
    if business not in BUSINESS_CATALOG:
        raise UserError('Неизвестный тип бизнеса. Выберите тип из списка.')
    parameters = BUSINESS_CATALOG[business]
    load_options = {'data_reliability': True} if data_reliability else {}
    loaded = load_data(area, business, refresh, **load_options)
    half = DEMO_HALF_SIZE_M if loaded.source == 'demo' else area['radius']
    notice = None
    if loaded.source != 'demo' and loaded.houses[:, 2].sum() < LOW_DATA_RESIDENTS:
        notice = ('В OpenStreetMap для этого района мало размеченных жилых домов, '
                  'поэтому спрос может быть занижен, а результат неточен.')
    # Качество данных относится к OSM. Личные поправки не меняют сведения об источнике.
    original_competitor_count = len(loaded.competitors)
    eligible = weight_available(loaded.network_coverage)
    applied_weight = network_weight if eligible and network_weight is not None else 1
    if corrections is None:
        effective = loaded.describe_competitors() if network_weight is not None or competitor_details else None
        weights = _weights(effective, loaded.network_ids, applied_weight)
        scored = score_locations(loaded.houses, loaded.competitors, area['center'], half, parameters,
                                 competitor_weights=weights, include_alternatives=include_alternatives)
    else:
        if loaded.source == 'demo':
            raise UserError('Поправки доступны для расчётов по данным OpenStreetMap.')
        incoming_version = (loaded.delivery or {}).get('version')
        unavailable = ()
        if refresh and previous_data_version and incoming_version and incoming_version != previous_data_version:
            available = set(loaded.competitor_ids)
            unavailable = tuple(key for key in corrections.removed if key not in available)
            if unavailable:
                corrections = replace(corrections, removed=tuple(key for key in corrections.removed if key in available))
        loaded, scored, baseline, effective, context, weights = _score_with_corrections(
            area, business, loaded, half, corrections, applied_weight, include_alternatives=include_alternatives)
        if unavailable:
            context['unavailable_removed'] = list(unavailable)
    calculated_at = datetime.now(timezone.utc)
    explanations = explain_recommendations(loaded.houses, loaded.competitors, area['center'],
                                           half, parameters, scored.recommendations, scored.centroids,
                                           competitor_weights=weights)
    if scored.alternatives:
        primary_demand = sum(item['metrics']['model_demand'] for item in explanations) / len(explanations)
        explanations.extend(explain_recommendations(loaded.houses, loaded.competitors, area['center'],
                                                    half, parameters, scored.alternatives, scored.centroids,
                                                    competitor_weights=weights, demand_reference=primary_demand))
    quality = assess_data_quality(
        source=loaded.source, metadata=loaded.metadata, house_count=len(loaded.houses),
        residents=int(loaded.houses[:, 2].sum()), competitor_count=original_competitor_count,
        warning=loaded.warning, notice=notice, now=calculated_at)
    payload = analysis_payload(area, business, parameters, loaded, scored, half, notice,
                               calculated_at=quality['assessed_at'], quality=quality,
                               explanations=explanations)
    if corrections is not None:
        payload['competitors'] = effective
        payload['correction_context'] = context
        for row, delta in zip(payload['recommendations'], recommendation_deltas(baseline, scored), strict=True):
            row['correction_delta'] = delta
    elif effective is not None:
        payload['competitors'] = effective
    if network_weight is not None:
        marked = 0
        for row in effective:
            if row['source'] == 'osm' and row['id'] in loaded.network_ids:
                row['is_chain'] = True
                marked += 1
        if corrections is not None:
            for row in context['base_competitors']:
                if row['id'] in loaded.network_ids:
                    row['is_chain'] = True
        payload['network_competition'] = {
            'weight': applied_weight, 'eligible': eligible, 'coverage': loaded.network_coverage,
            'marked': marked, 'total': len(effective),
        }
    if data_reliability:
        payload['data_reliability'] = loaded.data_reliability or unavailable_data_reliability()
    return payload
