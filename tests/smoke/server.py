"""Локальный Waitress с настоящим расчётом и контролируемым загрузчиком."""
import os
import logging

os.environ.setdefault('OMP_NUM_THREADS', '1')
os.environ.setdefault('OPENBLAS_NUM_THREADS', '1')

from datetime import datetime, timezone
from unittest.mock import patch

import numpy as np
from waitress import serve

from app import create_app
from src.domain.models import LoadedData
from src.services import analysis_service
from src.utils.geo import to_latlng


def controlled_load_data(area, business, refresh, *, data_reliability=False):
    """Строит одинаковые исходные данные относительно выбранного центра."""
    lat, lng = area['center']
    # Три реальные зоны спроса вместо шести домов в одном общем радиусе.
    scale = min(1, area['radius'] / 1000)
    offsets = [(-600, 0, 600), (-580, 20, 700),
               (350, -600, 800), (370, -580, 900),
               (350, 600, 1000), (330, 580, 1100)]
    houses = np.array([[*to_latlng(np.array([x, y]) * scale, lat, lng), residents]
                       for x, y, residents in offsets], dtype=float)
    competitors = np.array([[lat, lng + 0.0005], [lat + 0.001, lng]], dtype=float)
    fetched_at = datetime.now(timezone.utc).timestamp()
    metadata = {kind: {'cached': True, 'fetched_at': fetched_at,
                       'stale': False, 'warning': None}
                for kind in ('houses', 'competitors')}
    delivery = {'mode': 'daily', 'status': 'current', 'version': 'smoke-grocery',
                'fetched_at': fetched_at} if business == 'grocery' else None
    return LoadedData(houses, competitors, 'cache', None, metadata, delivery=delivery,
                      competitor_ids=('node:123', 'way:123'),
                      network_coverage={'total': 5, 'tagged': 1} if business == 'grocery' else None,
                      network_ids=frozenset({'node:123'}) if business == 'grocery' else frozenset())


if __name__ == '__main__':
    # Параллельная загрузка локальных модулей создаёт кратковременную очередь.
    logging.getLogger('waitress.queue').setLevel(logging.ERROR)
    # Неожиданное обращение к внешнему источнику сразу прерывает проверку.
    with patch.object(analysis_service, 'load_data', controlled_load_data), \
         patch('requests.sessions.Session.request',
               side_effect=AssertionError('Внешняя сеть запрещена в smoke-сервере')):
        serve(create_app(), host='127.0.0.1', port=int(os.environ.get('SMOKE_PORT', '5017')), threads=4)
