// Build a two-page scan without a PDF text layer or third-party sample materials.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const base = process.env.EXAMSCRIBE_URL || 'http://127.0.0.1:8123/web/';

async function scan(page) {
  const images = await page.evaluate(() => {
    const questions = [
      '1. Which animal has a trunk?', 'A. Elephant','B. Rabbit','C. Tiger','D. Horse','',
      '2. Which animal has stripes?', 'A. Rabbit','B. Zebra','C. Horse','D. Mouse','',
      '3. Which animal has wings?', 'A. Rabbit','B. Horse','C. Eagle','D. Zebra',
    ];
    const answers = [
      '1. A. An elephant uses its long trunk to drink water.',
      '2. B. The zebra has black and white stripes.',
      '3. C. An eagle uses its wings to fly.',
    ];
    return [questions,answers].map(lines=>{
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 1500;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'white';
      ctx.fillRect(0,0,1200,1500);
      ctx.fillStyle = 'black';
      ctx.font = '36px Arial';
      lines.forEach((line,i)=>ctx.fillText(line,80,120+i*62));
      return canvas.toDataURL('image/jpeg',0.97).split(',')[1];
    });
  });
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>'];
  for (const src of images) {
    const n = objs.length+1;
    const pixels = Buffer.from(src,'base64').toString('latin1');
    const stream = 'q 400 0 0 500 0 0 cm /Scan Do Q';
    objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 500] /Resources << /XObject << /Scan '+(n+2)+' 0 R >> >> /Contents '+(n+1)+' 0 R >>',
      '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream',
      '<< /Type /XObject /Subtype /Image /Width 1200 /Height 1500 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+pixels.length+' >>\nstream\n'+pixels+'\nendstream');
  }
  let pdf = '%PDF-1.4\n';
  let table = 'xref\n0 9\n0000000000 65535 f \n';
  objs.forEach((obj,i)=>{
    table += String(pdf.length).padStart(10,'0')+' 00000 n \n';
    pdf += (i+1)+' 0 obj\n'+obj+'\nendobj\n';
  });
  pdf += table+'trailer\n<< /Size 9 /Root 1 0 R >>\nstartxref\n'+pdf.length+'\n%%EOF';
  return {name:'Scanned practice.pdf',mimeType:'application/pdf',buffer:Buffer.from(pdf,'latin1')};
}

(async()=>{
  const browser = await chromium.launchPersistentContext('',{channel:process.env.BROWSER_CHANNEL||'msedge',headless:true});
  let server;
  try {
    if (process.env.TEST_DESKTOP) {
      server = spawn('bins/ExamScribe.exe',['--serve-only',new URL(base).port],{windowsHide:true});
      await new Promise(resolve=>setTimeout(resolve,1100));
      assert.equal(server.exitCode,null,'Could not start desktop host');
    }
    const p = await browser.newPage();
    const errors = [];
    const requests = [];
    p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
    p.on('console',m=>{if (m.type()==='error') console.log(m.text().slice(0,200))});
    await p.route('http://127.0.0.1:11434/**',async route=>{
      const req = route.request();
      requests.push(req);
      await route.fulfill({headers:{'access-control-allow-origin':'*'},json:req.url().endsWith('/tags')
        ? {models:[{name:'test-model'},{name:'remote:cloud'}]} : {response:'Synthetic explanation <b>no HTML</b>'}});
    });
    await p.goto(base+'index.html');
    await p.waitForFunction(()=>document.querySelector('#offlineStatus').textContent.startsWith('Ready'),null,{timeout:15000});
    await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
    const manifest = await p.evaluate(async()=> (await fetch('app.webmanifest')).json());
    const devtools = await p.context().newCDPSession(p);
    const {installabilityErrors} = await devtools.send('Page.getInstallabilityErrors');
    assert.deepEqual(installabilityErrors,[]);
    assert.equal(manifest.display,'standalone');
    assert.equal(manifest.start_url,'./index.html');
    const cached = await p.evaluate(async()=> {
      const key = (await caches.keys()).find(k=>k.startsWith('examscribe-static-'));
      return (await (await caches.open(key)).keys()).map(r=>r.url);
    });
    assert.ok(cached.some(url=>url.endsWith('/eng.traineddata.gz')));
    assert.ok(cached.every(url=>!url.includes('?') && url.startsWith(base)));
    assert.equal(requests.length,0);
    await p.click('#connect');
    await p.selectOption('#model','test-model');
    assert.equal(await p.locator('#model option').count(),2);
    if (process.env.CAPTURE_UI) await p.screenshot({path:'tools/install.png',fullPage:true});
    const sample = await scan(p);
    if (server) server.kill();
    await p.context().setOffline(true);
    await p.reload();
    await p.setInputFiles('#fileInput',sample);
    await p.waitForSelector('#errorMsg:visible');
    assert.match(await p.textContent('#errorMsg'),/Try OCR/);
    await p.selectOption('#ocr','auto');
    await p.setInputFiles('#fileInput',sample);
    await p.click('#stopScan');
    await p.getByText('Import canceled.').waitFor();
    assert.equal(await p.locator('#bankList .bank-item').count(),0);
    await p.setInputFiles('#fileInput',sample);
    await p.waitForSelector('#bankList .bank-item,#errorMsg:visible',{timeout:60000});
    assert.equal(await p.textContent('#errorMsg'),'');
    const rows = await p.evaluate(async()=> {
      const [{book}] = await (await import('./js/store.js')).listBanks();
      return {stats:book.stats,pages:book.source.ocrPages,keys:book.chapters.flatMap(c=>c.questions.map(q=>q.answer))};
    });
    console.log(rows);
    assert.equal(rows.pages,2);
    assert.deepEqual(rows.keys,['A','B','C']);
    await p.click('#startBtn');
    await p.click('[data-key="A"]');
    assert.equal(requests.length,1);
    await p.click('.tutor button');
    await p.getByText(/Synthetic explanation/).waitFor();
    assert.equal(await p.locator('.tutor b').count(),0);
    if (process.env.CAPTURE_UI) {
      await p.setViewportSize({width:390,height:844});
      await p.screenshot({path:'tools/tutor.png',fullPage:true});
      assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
    }
    assert.equal(requests.length,2);
    const sent = JSON.parse(requests[1].postDataJSON().prompt);
    assert.deepEqual(Object.keys(sent).sort(),['choices','explanation','key','question','selected']);
    await p.click('#leave');
    await p.click('.actions a:first-child');
    await p.waitForSelector('#prompt');
    assert.deepEqual(errors,[]);
    console.log('Offline launch, scanned PDF, quiz, opt-in mock AI and manager passed');
  } finally {
    if (server && !server.killed) server.kill();
    await browser.close();
  }
})();
