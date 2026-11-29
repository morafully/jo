"""Serve only two fixed loopback QA routes and count exact matches."""
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import json
import tempfile
import time

out = Path(tempfile.mkdtemp(prefix="link-targets-", dir=Path(__file__).resolve().parent)) / "results.json"
routes = {"/qa-wrapped?" + "a" * 115 + "-QA_END": "wrapped", "/qa-osc8": "osc8", "/qa-baseline": "baseline"}
counts = dict.fromkeys([*routes.values(), "truncated_wrap", "other"], 0)
def save():
    out.write_text(json.dumps(counts, indent=2) + "\n")

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path not in routes:
            counts["truncated_wrap" if self.path.startswith("/qa-wrapped") else "other"] += 1
            save()
            self.send_error(404)
            return
        counts[routes[self.path]] += 1
        save()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(b"QA_TEST_ONLY")
    def log_message(self, *args):
        pass

with HTTPServer(("127.0.0.1", 0), Handler) as server:
    server.timeout = 1
    origin = "http://127.0.0.1:" + str(server.server_port)
    wrap_path, osc_path, base_path = routes
    save()
    print("QA_LINK_TEST_START", flush=True)
    print(origin + wrap_path, flush=True)
    print("\x1b]8;;" + origin + osc_path + "\x1b\\QA_OSC8_LABEL\x1b]8;;\x1b\\", flush=True)
    print(origin + base_path, flush=True)
    deadline = time.monotonic() + 330
    while not all(counts[key] for key in routes.values()) and time.monotonic() < deadline:
        server.handle_request()
print("QA_LINK_TEST_END", counts, flush=True)
