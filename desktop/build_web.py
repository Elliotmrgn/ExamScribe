"""Package only the browser distribution. No publishing or credential storage."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / 'web'


def settings():
    if sys.argv[1:] == ['--dev']:
        lines = (ROOT / '.env.phase0.local').read_text(encoding='utf-8-sig').splitlines()
        env = dict(line.split('=', 1) for line in lines if '=' in line and not line.startswith('#'))
        name = 'ExamScribe-web-dev'
    elif not sys.argv[1:]:
        env = os.environ
        name = 'ExamScribe-web'
    else:
        sys.exit('Usage: python desktop/build_web.py [--dev]')
    url = env.get('SUPABASE_URL', '')
    key = env.get('SUPABASE_PUBLISHABLE_KEY', '')
    if not re.fullmatch(r'https://[a-z0-9]+\.supabase\.co', url) or not re.fullmatch(r'sb_publishable_[\w-]+', key):
        sys.exit('Provide SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY. Only a public browser key is allowed.')
    return name, {'url': url, 'key': key}


def build():
    name, config = settings()
    subprocess.run([sys.executable, str(ROOT / 'desktop/build.py'), '--check'], check=True)
    assets = (WEB / 'assets.js').read_text(encoding='utf-8')
    files = json.loads(assets.split('self.assets = ', 1)[1].strip().removesuffix(';'))
    output = ROOT / 'bins' / (name + '.zip')
    output.parent.mkdir(exist_ok=True)
    with ZipFile(output, 'w', ZIP_DEFLATED) as package:
        for path in files + ['sw.js', 'assets.js']:
            src = (WEB / path).resolve()
            if not src.is_relative_to(WEB) or any(p.startswith('.') for p in Path(path).parts):
                sys.exit('Unsafe path in web inventory')
            package.write(src, path)
        package.write(ROOT / 'LICENSE', 'ExamScribe-LICENSE.txt')
        package.writestr('cloud-config.json', json.dumps(config))
    print(output)


if __name__ == '__main__':
    build()
