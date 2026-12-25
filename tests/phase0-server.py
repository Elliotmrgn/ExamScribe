"""Loopback-only Phase 0 launcher. Requires only Python 3."""
import json
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent
env = dict(line.split("=", 1) for line in
           (HERE.parent / ".env.phase0.local").read_text(encoding="utf-8-sig").splitlines()
           if "=" in line and not line.startswith("#"))
url = env["SUPABASE_URL"]
key = env["SUPABASE_PUBLISHABLE_KEY"]
if url != "https://epnjwcwlfgaztgnludci.supabase.co" or not re.fullmatch(r"sb_publishable_[\w-]+", key):
    raise ValueError("Expected the examscribe-dev URL and publishable key")
config = f"const base={json.dumps(url)},apikey={json.dumps(key)};\n"
routes = {
    "/": ("text/html", (HERE / "phase0.html").read_bytes()),
    "/client.js": ("text/javascript", config.encode() + (HERE / "phase0-client.js").read_bytes()),
}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Avoid logging confirmation URLs.

    def do_GET(self):
        path = self.path.partition("?")[0]
        if self.headers.get("Host") != "localhost:3000" or path not in routes:
            self.send_error(404)
            return
        mime, body = routes[path]
        self.send_response(200)
        self.send_header("Content-Type", mime + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; "
                         "frame-ancestors 'none'; form-action 'none'; connect-src " + url)
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 3000), Handler) as server:
        print("Open http://localhost:3000/ | Ctrl+C to stop", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
