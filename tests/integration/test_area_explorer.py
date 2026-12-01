import json
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch

from app import app
from src.config import DISTRICTS
from src.domain.businesses import BUSINESS_CATALOG
from src.domain.city_data import make_bundle
from src.services import city_feed_service
from tests.unit.test_city_data import city_rows


class AreaExplorerApiTests(unittest.TestCase):
    def setUp(self):
        cache_root = self.enterContext(tempfile.TemporaryDirectory())
        self.path = Path(cache_root) / 'city-v1.json'
        self.enterContext(patch.multiple(city_feed_service, CACHE_FILE=self.path, _memory=None,
                                         _last_check=0, _last_error=None))
        self.download = self.enterContext(patch.object(city_feed_service, '_download', side_effect=OSError('offline')))
        self.client = app.test_client()

    def test_uses_one_validated_bundle_and_keeps_source_date_when_offline(self):
        center = list(DISTRICTS['center']['center'])
        bundle = make_bundle(city_rows(), {key: [center] for key in BUSINESS_CATALOG}, time.time() - 300)
        self.path.write_text(json.dumps(bundle), encoding='utf-8')
        result = self.client.get('/api/area-explorer?district=center')
        self.assertEqual(result.status_code, 200)
        data = result.get_json()
        self.assertEqual(data['data_delivery'], {'version': bundle['version'],
                                                  'fetched_at': bundle['fetched_at'], 'status': 'unavailable'})
        self.assertEqual(data['district'], {'key': 'center', 'label': DISTRICTS['center']['name'],
                                             'radius_m': 1000, 'estimated_residents': 500})
        cafe = next(row for row in data['categories'] if row['key'] == 'cafe')
        self.assertEqual((cafe['count'], cafe['per_1000'], cafe['reference_per_1000']), (1, 2, 0))
        self.assertEqual(cafe['reference_areas'], 9)
        self.download.assert_called_once()

    def test_invalid_or_missing_district_does_not_read_source(self):
        for query in ('', '?district=unknown'):
            with self.subTest(query=query):
                result = self.client.get(f'/api/area-explorer{query}')
                self.assertEqual(result.status_code, 400)
                self.assertEqual(result.get_json()['status'], 'error')
        self.download.assert_not_called()

    def test_invalid_local_file_and_unavailable_source_return_no_rows(self):
        self.path.write_text('{"schema": 1}', encoding='utf-8')
        result = self.client.get('/api/area-explorer?district=center')
        self.assertEqual(result.status_code, 503)
        self.assertEqual(result.get_json()['status'], 'error')
        self.assertNotIn('categories', result.get_json())
