// Standalone development probe. Serve only the test UI on the configured loopback origin.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
if (url !== 'https://epnjwcwlfgaztgnludci.supabase.co' || !/^sb_publishable_[\w-]+$/.test(key))
  throw Error('Use the examscribe-dev URL and publishable key');
const script = 'const base='+JSON.stringify(url)+',apikey='+JSON.stringify(key)+';\n'+
  readFileSync(new URL('phase0-client.js',import.meta.url),'utf8');
const html = readFileSync(new URL('phase0.html',import.meta.url),'utf8');
export const server=createServer((req,res)=>{
  if (req.headers.host!=='localhost:3000'||req.method!=='GET'||!['/','/client.js'].includes(req.url.split('?')[0])) {
    res.writeHead(404).end();return;
  }
  const js=req.url.startsWith('/client.js');
  res.writeHead(200,{'Content-Type':js?'text/javascript':'text/html; charset=utf-8','Cache-Control':'no-store',
    'Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; form-action 'none'; connect-src "+url});
  res.end(js?script:html);
});
if (import.meta.main) server.listen(3000,'127.0.0.1',()=>console.log('Open http://localhost:3000/'));
