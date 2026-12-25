// An isolated, disposable Chrome profile. Never serve the repo root or user PDFs.
const {chromium}=require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {once}=require('node:events');
const root=path.resolve(__dirname,'../web');
const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript',
  '.css':'text/css','.webmanifest':'application/manifest+json','.png':'image/png','.ttf':'font/ttf'};
const server=require('node:http').createServer((req,res)=>{
  const file=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const full=path.resolve(root,file.slice(5));
  if(!file.startsWith('/web/')||!full.startsWith(root+path.sep)||!fs.statSync(full,{throwIfNoEntry:false})?.isFile()){
    res.writeHead(404).end();return;
  }
  res.writeHead(200,{'Content-Type':mime[path.extname(full)]||'application/octet-stream'});
  res.end(fs.readFileSync(full));
});
(async()=>{
  const folder=fs.mkdtempSync(path.join(__dirname,'cold-'));
  const launch=()=>chromium.launchPersistentContext(folder,{channel:process.env.BROWSER_CHANNEL||'chrome',headless:true});
  let browser;
  try{
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const base='http://127.0.0.1:'+server.address().port+'/web/';
    browser=await launch();
    const p=await browser.newPage();
    p.on('pageerror',e=>console.error(e.message));
    await p.goto(base+'index.html');
    await p.waitForFunction(()=>/Ready|failed|unavailable/i.test(document.querySelector('#offlineStatus').textContent),null,{timeout:30000});
    assert.match(await p.locator('#offlineStatus').textContent(),/^Ready/);
    await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
    const id=await p.evaluate(async()=>{
      const store=await import('./js/store.js');
      const book={version:1,source:{fileName:'offline.pdf'},stats:{chapters:1,questions:1,answered:1},
        chapters:[{number:1,title:'Demo',questions:[{number:1,text:'Two plus two?',choices:[{key:'A',text:'4'},{key:'B',text:'5'}],answer:'A'}]}]};
      return store.importBankJson(new File([JSON.stringify(book)],'demo.json'));
    });
    await browser.close();
    server.close();
    await once(server,'close');
    browser=await launch();
    await browser.setOffline(true);
    const q=await browser.newPage();
    q.setDefaultTimeout(8000);
    await q.goto(base+'index.html');
    await q.waitForSelector('#bankList .bank-item');
    await q.goto(base+'quiz.html?count=1&bank='+encodeURIComponent(id));
    await q.click('[data-key="A"]');
    await q.click('#nextBtn');
    await q.getByText('Results saved').waitFor();
    await q.goto(base+'index.html');
    const [result]=await q.evaluate(async()=> (await import('./js/store.js')).listResults());
    assert.equal(result.correct,1);
    assert.equal(result.bankId,id);
    console.log('PASS Chrome restart, server stopped, offline shelf, quiz and persisted score');
  }finally{
    server.close();
    await browser?.close();
    fs.rmSync(folder,{recursive:true,force:true,maxRetries:3});
  }
})().catch(e=>{console.error(e.message);process.exitCode=1});
