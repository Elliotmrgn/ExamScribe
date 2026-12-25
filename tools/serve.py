"""Static file server + POST /results endpoint so the browser harness can
hand full scraping diagnostics back as a file we can read."""
import http.server, socketserver, os, json, sys
from pathlib import Path
from urllib.parse import urlsplit
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tools', 'results.json')
OUT_LINES = os.path.join(ROOT, 'tools', 'results-lines.txt')
PORT = int(os.getenv('EXAMSCRIBE_PORT', '8123'))


def public_config():
    env = Path(ROOT) / '.env.phase0.local'
    values = dict(line.split('=', 1) for line in env.read_text(encoding='utf-8-sig').splitlines()
                  if '=' in line and not line.startswith('#')) if env.exists() else {}
    url = os.getenv('SUPABASE_URL', values.get('SUPABASE_URL', ''))
    key = os.getenv('SUPABASE_PUBLISHABLE_KEY', values.get('SUPABASE_PUBLISHABLE_KEY', ''))
    if re.fullmatch(r'https://[a-z0-9]+\.supabase\.co', url) and re.fullmatch(r'sb_publishable_[\w-]+', key):
        return {'url': url, 'key': key}
    return {}

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def send_head(self):
        if urlsplit(self.path).path == '/web/cloud-config.json':
            import io
            data = json.dumps(public_config()).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            return io.BytesIO(data)
        target = Path(self.translate_path(self.path)).resolve()
        if not (target.is_relative_to(Path(ROOT) / 'web') or
                target == Path(ROOT) / 'tests' / 'phase4.html' or
                (target.parent == Path(ROOT) / 'Example PDFs' and target.suffix.lower() == '.pdf')):
            return self.send_error(404)
        return super().send_head()

    def list_directory(self, path):
        return self.send_error(404)

    def do_POST(self):
        if self.path in ('/results', '/results-lines'):
            out = OUT if self.path == '/results' else OUT_LINES
            length = int(self.headers.get('Content-Length', 0))
            data = self.rfile.read(length)
            with open(out, 'wb') as f:
                f.write(data)
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b'ok')
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, *args):
        pass

socketserver.TCPServer.allow_reuse_address = True
with http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Handler) as httpd:
    print(f'serving {ROOT} on {PORT}')
    httpd.serve_forever()
