"""Three passive loopback-only receipts for GUI file and URL tests."""
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import json
import tempfile
import time
root = Path(tempfile.mkdtemp(prefix="file-targets-", dir=Path(__file__).resolve().parent))
counts = dict.fromkeys(["absolute", "space", "table", "other"], 0)
def save():
    (root / "counts.json").write_text(json.dumps(counts))
class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        kind = {"/image-absolute": "absolute", "/image-space": "space", "/table-joined": "table"}.get(self.path, "other")
        counts[kind] += 1
        save()
        self.send_response(200)
        self.send_header("Cache-Control","no-store")
        self.end_headers()
        self.wfile.write(b"QA")
    def log_message(self, *args):
        pass
with HTTPServer(("127.0.0.1", 0), Handler) as server:
    server.timeout = 1
    origin = "http://127.0.0.1:" + str(server.server_port)
    save()
    print("QA_OPEN_FILE_BEGIN")
    for kind, name in [("absolute", "QA-plain.html"), ("space", "QA 带空格.html")]:
        page = root/name
        page.write_text('<meta charset="utf-8"><title>Jolin local test</title>QA FILE <img width="1" height="1" src="' + origin + '/image-' + kind + '">')
        print(page)
    part = origin + "/table-"
    print("│ " + part + " │")
    print("│ " + "joined".ljust(len(part)) + " │",flush=True)
    deadline = time.monotonic()+180
    while (not all(counts[k] for k in ("absolute", "space", "table"))) and time.monotonic()<deadline:
        server.handle_request()
    print("QA_OPEN_FILE_END", counts, flush=True)
