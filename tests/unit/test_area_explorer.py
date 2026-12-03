import unittest
from unittest.mock import patch

from src.domain.area_explorer import describe_area
from src.domain.businesses import BUSINESS_CATALOG


DISTRICTS = {
    'selected': {'name': 'Выбранный район', 'center': (52.52, 39.42), 'radius': 1000},
    'empty': {'name': 'Ноль точек', 'center': (52.55, 39.42), 'radius': 1000},
    'populated': {'name': 'Есть точки', 'center': (52.58, 39.42), 'radius': 1000},
    'no_residents': {'name': 'Нет оценки жителей', 'center': (52.61, 39.42), 'radius': 1000},
}


def rows_at(district, count):
    return [list(DISTRICTS[district]['center']) for _ in range(count)]


class AreaExplorerTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch('src.domain.area_explorer.DISTRICTS', DISTRICTS))
        points = rows_at('selected', 8) + rows_at('populated', 4) + rows_at('no_residents', 19)
        points.append([52.53, 39.42])  # В пределах внешнего запаса, за радиусом круга.
        self.bundle = {
            'houses': [[*DISTRICTS[key]['center'], population]
                       for key, population in [('selected', 1000), ('empty', 2000), ('populated', 500)]],
            'competitors': {key: points if key == 'cafe' else [] for key in BUSINESS_CATALOG},
        }

    def category(self, district, key='cafe'):
        return next(row for row in describe_area(self.bundle, district)['categories'] if row['key'] == key)

    def test_reference_uses_other_areas_including_measured_zero(self):
        result = describe_area(self.bundle, 'selected')
        self.assertEqual(len(result['categories']), 10)
        self.assertEqual(result['district']['estimated_residents'], 1000)
        cafe = self.category('selected')
        self.assertEqual((cafe['count'], cafe['per_1000']), (8, 8))
        self.assertEqual((cafe['reference_per_1000'], cafe['reference_areas']), (4, 2))
        self.assertIsNone(cafe['reliability']['level'])
        self.assertEqual(cafe['reliability']['code'], 'incomplete_metrics')

    def test_zero_competitors_and_unknown_population_are_distinct(self):
        empty = self.category('empty')
        self.assertEqual((empty['count'], empty['per_1000']), (0, 0))
        self.assertEqual(empty['reliability']['code'], 'no_area_objects')
        no_residents = self.category('no_residents')
        self.assertEqual(no_residents['count'], 19)
        self.assertIsNone(no_residents['per_1000'])
        self.bundle['houses'] = []
        unavailable = self.category('selected')
        self.assertIsNone(unavailable['reference_per_1000'])
        self.assertEqual(unavailable['reference_areas'], 0)
