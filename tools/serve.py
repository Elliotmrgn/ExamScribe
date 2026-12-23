"""Static file server + POST /results endpoint so the browser harness can
hand full scraping diagnostics back as a file we can read."""
import http.server, socketserver, os, json, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tools', 'results.json')
OUT_LINES = os.path.join(ROOT, 'tools', 'results-lines.txt')
PORT = 8123

class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def do_POST(self):
        if self.path in ('/results', '/results-lines'):
            out = OUT if self.path == '/results' else OUT_LINES
            length = int(self.headers.get('Content-Length', 0))
            data = self.rfile.read(length)
            with open(out, 'wb') as f:
                f.write(data)
            self.send_response(200)
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(b'ok')
        else:
            self.send_response(404)
            self.end_headers()

    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        super().end_headers()

    def log_message(self, *args):
        pass

socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer(('127.0.0.1', PORT), Handler) as httpd:
    print(f'serving {ROOT} on {PORT}')
    httpd.serve_forever()