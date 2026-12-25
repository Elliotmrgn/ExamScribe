"""Test the packaged development web root, without publishing or uploading."""
import http.server
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
builder = [sys.executable, 'desktop/build_web.py']
invalid = dict(os.environ, SUPABASE_URL='https://mock.supabase.co', SUPABASE_PUBLISHABLE_KEY='sb_secret_invalid')
assert subprocess.run(builder, cwd=root, env=invalid, capture_output=True).returncode != 0
subprocess.run(builder + ['--dev'], cwd=root, check=True)


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=directory, **kwargs)

    def log_message(self, *args):
        pass


with tempfile.TemporaryDirectory(dir=root / 'bins') as directory:
    with ZipFile(root / 'bins/ExamScribe-web-dev.zip') as package:
        assert package.testzip() is None
        names = set(package.namelist())
        assert {'account.html', 'js/progress.js', 'index.html', 'sw.js', 'assets.js'} <= names
        assert not any(n.startswith(('tests/', 'tools/', 'supabase/', '.')) or
                       n.endswith(('.pdf', '.sql', 'test-book.html')) for n in names)
        config = json.loads(package.read('cloud-config.json'))
        assert set(config) == {'url', 'key'} and config['key'].startswith('sb_publishable_')
        package.extractall(directory)
    with http.server.ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            env = dict(os.environ, EXAMSCRIBE_URL=f'http://127.0.0.1:{server.server_port}/')
            env.pop('TEST_DESKTOP', None)
            for test in ['phase2', 'distribution']:
                subprocess.run(['node', f'tests/{test}.cjs'], env=env, cwd=root, check=True)
        finally:
            server.shutdown()
print('Static web package tests passed')
