"""Плотность отмеченных в OSM заведений в готовых кругах поиска."""
from math import isfinite
from statistics import median

from src.config import DISTRICTS
from src.domain.businesses import BUSINESS_CATALOG
from src.domain.city_data import estimate_area_residents, in_circle
from src.domain.data_reliability import assess_data_reliability


def _per_1000(count, residents):
    if residents <= 0:
        return None
    density = count / residents * 1000
    return density if isfinite(density) else None


def describe_area(bundle, district_key):
    district = DISTRICTS[district_key]
    populations = {key: estimate_area_residents(bundle['houses'], area)
                   for key, area in DISTRICTS.items()}
    residents = populations[district_key]
    reference_areas = [(area, populations[key]) for key, area in DISTRICTS.items()
                       if key != district_key and populations[key] > 0]
    categories = []
    for key, business in BUSINESS_CATALOG.items():
        assessment = assess_data_reliability(bundle, district, key)
        count = assessment['metrics']['area_objects']
        rows = bundle['competitors'][key]
        reference_values = []
        for area, population in reference_areas:
            density = _per_1000(sum(in_circle(row, area) for row in rows), population)
            if density is not None:
                reference_values.append(density)
        categories.append({
            'key': key,
            'label': business['name'],
            'count': count,
            'per_1000': _per_1000(count, residents),
            'reference_per_1000': median(reference_values) if reference_values else None,
            'reference_areas': len(reference_values),
            'reliability': {field: assessment[field] for field in ('level', 'reason', 'code')},
        })

    return {
        'district': {'key': district_key, 'label': district['name'], 'radius_m': district['radius'],
                     'estimated_residents': residents},
        'categories': categories,
    }
