"""Подсчёт по снимку city.json. Не изменяет каталог или выгрузку."""
import json
import math
import sys
from datetime import datetime
from pathlib import Path

from verify_practical import independent


def identity(record):
    assert record['osm_id'] and record['osm_type']
    return f"{record['osm_type']}:{record['osm_id']}"


def city(row):
    return 52.50 <= row[0] <= 52.72 and 39.35 <= row[1] <= 39.80


def experiment(bundle, center, points):
    lat, lng = center
    scale = 111000 * math.cos(math.radians(lat))
    trial = dict(bundle, competitors={'cafe': points})
    stats, scores, evaluate, grid, _ = independent(trial, center, center)
    best = grid[scores.index(max(scores))]
    local = sum(math.hypot((y-lat)*111000, (x-lng)*scale) <= 1000 for y, x in points)
    print(local, stats['shops'], lat+best[1]/111000, lng+best[0]/scale, evaluate(best))
    return best, evaluate


def main():
    root = Path(__file__).resolve().parents[1]
    fixture = json.loads((root / 'docs/research/cafe-tags.json').read_text(encoding='utf8'))
    bundle = json.loads(Path(sys.argv[1]).read_text(encoding='utf8'))
    assert bundle['version'] == fixture['version']
    ids = {}
    for key, rows in bundle['competitors'].items():
        records = bundle['provenance']['competitors'][key]['records']
        ids[key] = [identity(record) for row, record in zip(rows, records, strict=True) if city(row)]
    for key, values in ids.items():
        overlap = {other: sorted(set(values) & set(group)) for other, group in ids.items()
                   if other != key and set(values) & set(group)}
        print(key, len(values), len(set(values)), overlap)

    rows = bundle['competitors']['cafe']
    records = bundle['provenance']['competitors']['cafe']['records']
    strict = []
    for row, record in zip(rows, records, strict=True):
        info = fixture['objects'][identity(record)]
        assert datetime.fromisoformat(info['timestamp'].replace('Z', '+00:00')).timestamp() <= record['fetched_at']
        tags = info['tags']
        assert tags.get('amenity') == 'cafe' or tags.get('shop') in {'coffee', 'pastry', 'confectionery'}
        if tags.get('amenity') == 'cafe' and 'coffee_shop' in tags.get('cuisine', '').split(';'):
            strict.append(row)
    print('strict', sum(map(city, strict)), len(strict))
    for center in [(52.5935, 39.4800), (52.6122, 39.5843)]:
        before, _ = experiment(bundle, center, rows)
        after, evaluate = experiment(bundle, center, strict)
        print('shift', math.dist(before, after), 'old #1', evaluate(before))


if __name__ == '__main__':
    main()
