from datetime import datetime, timedelta, timezone
from hashlib import sha256
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from threading import Thread

from src.domain.city_data import make_bundle, validate_bundle
from src.domain.provenance import ProvenancedRows

root = Path.cwd()
artifacts = root.parent / "niche-release-preview"
source_raw = (artifacts / "city-c9b25b1.json").read_bytes()
source = validate_bundle(json.loads(source_raw))
source_provenance = source["provenance"]
projected = make_bundle(
    ProvenancedRows(source["houses"], source_provenance["houses"]),
    {business: ProvenancedRows(rows, source_provenance["competitors"][business])
     for business, rows in source["competitors"].items()},
    source["fetched_at"],
)
projected_raw = json.dumps(projected, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()

(artifacts / "review-domain-city-with-is-chain.json").write_bytes(projected_raw)
def flags(bundle):
    return sum(record.get("is_chain") is True
               for metadata in bundle["provenance"]["competitors"].values()
               for record in metadata["records"])

assert flags(source) == 0 < flags(projected)
assert source["fetched_at"] == projected["fetched_at"]
assert source["houses"] == projected["houses"] and source["competitors"] == projected["competitors"]

class CitySource(BaseHTTPRequestHandler):
    statuses = []
    fail = False

    def do_GET(self):
        status = 503 if self.fail else 200
        self.statuses.append(status)
        self.send_response(status)
        body = b"" if self.fail else projected_raw
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass

process_probe = """
import json
from app import app
client = app.test_client()
response = client.get('/api/calculate?district=center&type=cafe&include_alternatives=1'
                      '&data_reliability=1&network_weight=1&refresh=1')
data = response.get_json()
assert response.status_code == 200 and data['status'] == 'success', data
print(json.dumps(data, ensure_ascii=True))
"""

def probe(project, cache, address):
    environment = {**os.environ, "CITY_DATA_URL": address, "CACHE_DIR": str(cache),
                   "PYTHONPATH": "", "PYTHONIOENCODING": "utf-8", "NO_PROXY": "127.0.0.1"}
    result = subprocess.run([sys.executable, "-c", process_probe], cwd=project, env=environment,
                            check=True, capture_output=True, encoding="utf-8")
    return json.loads(result.stdout)

with ThreadingHTTPServer(("127.0.0.1", 0), CitySource) as server, TemporaryDirectory(dir=artifacts) as scratch:
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    address = f"http://127.0.0.1:{server.server_port}/city.json"
    checks = {}
    try:
        for name, path in (("rollback", artifacts / "review-domain-48814-exact"), ("candidate", root)):
            CitySource.fail = False
            cache = Path(scratch) / name
            live = probe(path, cache, address)
            cache_file = cache / "city-v1.json"
            cached_bundle = json.loads(cache_file.read_bytes())
            assert cached_bundle == projected
            assert flags(cached_bundle) == flags(projected)
            CitySource.fail = True
            restored = probe(path, cache, address)
            assert cache_file.read_bytes() == projected_raw
            for phase in (live, restored):
                assert phase["data_delivery"]["version"] == projected["version"]
                assert phase["data_delivery"]["fetched_at"] == projected["fetched_at"]
            assert live["data_delivery"]["status"] == "updated"
            assert restored["data_delivery"]["status"] == "unavailable"
            assert restored["source"] == "cache"
            for key in ("grid", "recommendations", "data_reliability"):
                assert live.get(key) == restored.get(key), key
            checks[name] = {"freshLoad": live["data_delivery"], "coldRestart": restored["data_delivery"],
                            "warningAfterRestart": restored["warning"], "sourceAfterRestart": restored["source"],
                            "cacheBytesMatchProjectedSource": True, "persistedFlags": flags(cached_bundle),
                            "sameGridAndRecommendationsAfterRestart": True,
                            "sameDataReliabilityAfterRestart": True if "data_reliability" in live else None}
        assert CitySource.statuses == [200, 503, 200, 503]
    finally:
        server.shutdown()
        thread.join()

report = {"rollbackSha": "48814bd5cad27a5362f7d674f11f8e7234ff1d77",
          "originalBundle": {"commit": "c9b25b1", "version": source["version"],
                             "sha256": sha256(source_raw).hexdigest()},
          "projectedCollectorOutput": {"version": projected["version"], "isChainFlags": flags(projected),
                                       "sha256": sha256(projected_raw).hexdigest(),
                                       "fetchedAt": projected["fetched_at"],
                                       "moscow": datetime.fromtimestamp(projected["fetched_at"],
                                                   timezone(timedelta(hours=3))).isoformat()},
          "upstreamHttpStatus": CitySource.statuses, "checks": checks}
(artifacts / "review-domain-rollback-is-chain.json").write_text(
    json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps(report, ensure_ascii=True, indent=2))
