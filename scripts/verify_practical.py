"""Offline acceptance probe. Run in the repository root with a pinned city.json."""
import hashlib
import json
import math
import os
import sys
import tempfile
import threading
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

for key in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS'):
    os.environ[key] = '1'
import numpy as np


def digest(values):
    return hashlib.sha256(np.asarray(values, dtype='<f8').tobytes()).hexdigest()


def independent(bundle, center, own, added=None):
    """No app imports. Evaluate from the archived arrays, including their outer margin."""
    lat, lng = center
    scale = 111000 * math.cos(math.radians(lat))

    def xy(row):
        return (row[1] - lng) * scale, (row[0] - lat) * 111000

    homes = [(*xy(h), h[2]) for h in bundle['houses'] if math.hypot(*xy(h)) <= 1000]
    shops = [xy(row) for row in bundle['competitors']['cafe']
             if all(round(mid - 1400 / unit, 6) <= val <= round(mid + 1400 / unit, 6)
                    for val, mid, unit in zip(row, center, (111000, scale)))]
    if added:
        shops.append(added)

    def evaluate(point):
        distances = [math.dist(h[:2], point) for h in homes]
        competitors = [math.dist(s, point) for s in shops]
        demand = sum(h[2] * math.exp(-(d / 350) ** 2) for d, h in zip(distances, homes))
        penalty = sum(math.exp(-(d / 280) ** 2) for d in competitors)
        return dict(xy=point, demand=demand, competition=penalty, raw=demand / (1 + 1.5 * penalty),
                    residents=sum(h[2] for h, d in zip(homes, distances) if d <= 350),
                    marks=sum(d <= 350 for d in competitors), nearest=min(competitors, default=None))

    axis = [i * 2000 / 59 - 1000 for i in range(60)]
    grid = [(x, y) for y in axis for x in axis]
    raw = [evaluate(pt)['raw'] if math.hypot(*pt) <= 1000 else 0 for pt in grid]
    peak = max(raw)
    scores = [v / peak for v in raw]
    u, v = [(x + 1000) * 59 / 2000 for x in xy(own)]
    idx = int(v) * 60 + int(u)
    tx, ty = u % 1, v % 1
    sample = sum(round(scores[idx + i + 60 * j], 3) * fx * fy
                 for i, fx in enumerate((1-tx, tx)) for j, fy in enumerate((1-ty, ty)))
    own_stats = dict(evaluate(xy(own)), coordinates=own, interpolated=sample)
    stats = dict(houses=len(homes), residents=sum(h[2] for h in homes), shops=len(shops),
                 peak=peak, own=own_stats)
    return stats, scores, evaluate, grid, homes


def run(bundle, client):
    import src.services.analysis_service as service
    original = service.analysis_payload
    log = []

    # Observe the actual scoring result, including hits in the correction cache.
    def capture(area, business, parameters, loaded, scored, *args, **kwargs):
        log.append(scored.scores)
        return original(area, business, parameters, loaded, scored, *args, **kwargs)

    def calculate(district, business='cafe', weight='1', added=None):
        params = dict(type=business, district=district, network_weight=weight,
                      competitor_details='1', include_alternatives='1', data_reliability='1')
        log.clear()
        with patch.object(service, 'analysis_payload', capture):
            url = '/api/calculate'
            if added is None:
                response = client.get(url, query_string=params)
            else:
                params['corrections'] = dict(added=added, removed=[])
                response = client.post(url, json=params)
        assert response.status_code == 200, response.data[:250]
        data = response.get_json()
        assert data['data_delivery']['version'] == bundle['version']
        grid, = log
        np.testing.assert_array_equal(np.round(grid, 3), data['grid']['scores'])
        rows = [dict(rank=r['rank'], lat=r['lat'], lng=r['lng'], role=r.get('role', 'primary'),
                     score=r['score'], residents=r['residents_in_radius'], marks=r['competitors_in_radius'],
                     nearest=r['nearest_competitor_m']) for r in data['recommendations']]
        return dict(grid=digest(grid), api_grid=digest(data['grid']['scores']), places=rows,
                    weight=data['network_competition']['weight']), grid

    out = {}
    for district, center, own in [('eleytsky', (52.5935, 39.4800), (52.59562, 39.48651)),
                                  ('center', (52.6122, 39.5843), (52.6155, 39.5818))]:
        stats, scores, evaluate, points, homes = independent(bundle, center, own)
        base, actual = calculate(district)
        np.testing.assert_allclose(scores, actual, atol=1e-12, rtol=0)
        selected = []
        for row in base['places']:
            x = (row['lng'] - center[1]) * 111000 * math.cos(math.radians(center[0]))
            y = (row['lat'] - center[0]) * 111000
            idx = round((y + 1000) * 59 / 2000) * 60 + round((x + 1000) * 59 / 2000)
            assert actual[idx] == row['score']
            point = points[idx]
            check = evaluate(point)
            assert abs(center[0] + point[1]/111000 - row['lat']) < 1e-6
            assert abs(center[1] + point[0]/111000/math.cos(math.radians(center[0])) - row['lng']) < 1e-6
            assert (check['residents'], check['marks'], round(check['nearest'])) == (
                row['residents'], row['marks'], row['nearest'])
            selected.append(dict(check, index=idx))
        first, last = selected[0]['xy'], selected[-1]['xy']
        shared = sum(h[2] for h in homes if max(math.dist(h[:2], p) for p in (first, last)) <= 350)
        added = dict(id='fieldcheck', **{k: base['places'][0][k] for k in ('lat', 'lng')})
        changed, adjusted_grid = calculate(district, added=[added])
        trial, expected, evaluate, _, _ = independent(bundle, center, own, added=first)
        np.testing.assert_allclose(expected, adjusted_grid, atol=1e-12, rtol=0)
        restored, _ = calculate(district, added=[])
        assert restored == base
        out[district] = dict(base=base, stats=stats, nodes=selected, shared=shared,
                             distance=math.dist(first, last), changed=changed, trial=trial,
                             fixed=evaluate(first), shift=math.dist(points[np.argmax(adjusted_grid)], first),
                             restored=True)
    shop = {w: calculate('center', 'grocery', w)[0] for w in ('1', '0.5', '0')}
    first = shop['0.5']['places'][0]
    shop['added'] = calculate('center', 'grocery', '0.5',
                              [dict(id='fieldcheck', lat=first['lat'], lng=first['lng'])])[0]
    assert len({r['grid'] for r in shop.values()}) == 4
    assert calculate('center', 'grocery', '0.5', [])[0] == shop['0.5']
    out['grocery'] = shop
    return out


def main():
    raw = Path(sys.argv[1]).read_bytes()
    bundle = json.loads(raw)

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.send_header('Content-Length', str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server, tempfile.TemporaryDirectory() as cache:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        os.environ.update(CITY_DATA_URL=f'http://127.0.0.1:{server.server_port}/city.json', CACHE_DIR=cache)
        sys.path.insert(0, str(Path.cwd()))
        from app import create_app
        result = run(bundle, create_app().test_client())
        server.shutdown()
    result.update(version=bundle['version'], file_sha256=hashlib.sha256(raw).hexdigest(),
                  date=datetime.fromtimestamp(bundle['fetched_at'], timezone(timedelta(hours=3))).isoformat(),
                  houses=len(bundle['houses']), categories=len(bundle['competitors']))
    Path(sys.argv[2]).write_text(json.dumps(result, indent=2, ensure_ascii=False)+'\n', encoding='utf8')


if __name__ == '__main__':
    main()
