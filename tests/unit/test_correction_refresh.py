"""Согласование исключений только при явном переходе на новую выгрузку."""
import unittest
from unittest.mock import patch

import numpy as np

from app import create_app
from src.domain.models import LoadedData
from src.services import analysis_service
from src.utils.validation import area_for


class CorrectionRefreshTests(unittest.TestCase):
    def test_removed_competitor_absent_from_new_version(self):
        lat, lng = area_for('center')['center']
        houses = np.array([[lat + index * 0.0001, lng - index * 0.0002, 300.0] for index in range(6)])
        competitors = np.array([[lat + 0.002, lng]])
        loaded = LoadedData(houses, competitors, 'cache', None, delivery={'version': 'new'},
                            competitor_ids=('way:22',))
        params = {'district': 'center', 'type': 'cafe',
                  'corrections': {'removed': ['node:10', 'way:22'],
                                  'added': [{'id': 'extra', 'lat': lat, 'lng': lng}]}}
        with patch.object(analysis_service, 'load_data', return_value=loaded), create_app().test_client() as client:
            endpoints = ({}, {'refresh': '1'}, {'refresh': '1', 'previous_data_version': 'new'},
                         {'previous_data_version': 'old'})
            for extra in endpoints:
                with self.subTest(extra=extra):
                    response = client.post('/api/calculate', json={**params, **extra})
                    self.assertEqual(response.status_code, 400)
            response = client.post('/api/calculate', json={
                **params, 'refresh': '1', 'previous_data_version': 'old',
            })
        self.assertEqual(response.status_code, 200, response.get_json())
        result = response.get_json()
        self.assertEqual(result['data_delivery']['version'], 'new')
        self.assertEqual(result['correction_context']['applied']['removed'], ['way:22'])
        self.assertEqual(result['correction_context']['unavailable_removed'], ['node:10'])
        self.assertEqual(result['correction_context']['counts'], {'added': 1, 'removed': 1})
