// Run with the local server up. Each test uses a fresh browser context.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const base = process.env.EXAMSCRIBE_URL || 'http://127.0.0.1:8123/web/';
const errors = [];

async function pageFor(browser) {
  const p = await browser.newPage();
  p.setDefaultTimeout(10000);
  p.on('pageerror', e => errors.push(e.message));
  p.on('request', r => {
    if (new URL(r.url()).origin !== new URL(base).origin) errors.push(r.url());
  });
  return p;
}

async function history(browser) {
  const p = await pageFor(browser);
  await p.goto(base + 'js/store.js');
  await p.evaluate(() => new Promise((resolve, reject) => {
    const request = indexedDB.open('examscribe', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      const banks = db.createObjectStore('banks', {keyPath:'id'});
      const results = db.createObjectStore('results', {keyPath:'id', autoIncrement:true});
      results.createIndex('bankId','bankId');
      const bankId = '100% sample';
      const q = {number:1, text:'Pick A', choices:[{key:'A',text:'Yes'}, {key:'B',text:'No'}], answer:'A'};
      banks.add({id:bankId, savedAt:1, book:{
        source:{fileName:'sample.pdf'}, version:1, stats:{chapters:1,questions:3,answered:2},
        chapters:[{number:1,title:'Example',questions:[q,{...q},{...q,number:2,answer:null,explanation:'Example'}]}]
      }});
      results.add({bankId,mode:'test',total:1,correct:1,date:1,pct:100});
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => { request.result.close(); resolve(); };
  }));
  await p.goto(base);
  await p.click('#bankList .bank-item');
  assert.match(await p.textContent('#bankList .meta'), /^2 questions/);
  await p.click('#startBtn');
  await p.waitForSelector('#dots .dot');
  assert.equal(await p.locator('#dots .dot').count(),2);
  await p.click('[data-key="A"]');
  await p.click('#nextBtn');
  await p.click('#nextBtn');
  await p.getByText('Results saved').waitFor();
  await p.goto(base);
  await p.click('#bankList .bank-item');
  assert.match(await p.textContent('#bankList .meta'), /^2 questions/);
  await p.click('#modeTest');
  await p.click('#startBtn');
  await p.waitForSelector('#dots .dot');
  assert.equal(await p.locator('#dots .dot').count(),2);
  await p.click('[data-key="B"]');
  await p.click('#nextBtn');
  await p.click('#nextBtn');
  await p.click('#confirmOk');
  await p.getByText('Results saved').waitFor();
  await p.goto(base);
  await p.click('summary');
  const downloading = p.waitForEvent('download');
  await p.click('#backupAll');
  const path = await (await downloading).path();
  const snapshot = JSON.parse(fs.readFileSync(path));
  const [old,practice,test] = snapshot.results;
  assert.equal(old.pct,100);
  assert.equal(practice.correct,1);
  assert.equal(test.correct,0);
  assert.equal(snapshot.banks[0].book.chapters[0].questions[2].explanation, 'Example');
  const ids = snapshot.banks[0].book.chapters[0].questions.map(q => q.id);
  assert.equal(new Set(ids).size,3);
  for (const r of [practice,test]) {
    assert.deepEqual(r.attempts.map(a => a.status),['answered','skipped']);
    assert.deepEqual(r.attempts.map(a => a.questionId).sort(),ids.slice(0,2).sort());
  }
  const fresh = await pageFor(browser);
  await fresh.goto(base);
  fresh.on('dialog', d => d.accept());
  await fresh.setInputFiles('#restoreFile',path);
  await fresh.waitForSelector('#bankList .bank-item');
  const read = () => fresh.evaluate(async () => (await import('./js/store.js')).listResults());
  assert.deepEqual(await read(), snapshot.results);
  await fresh.setInputFiles('#restoreFile',{name:'bad.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({...snapshot,banks:[],results:[{}]}))});
  await fresh.waitForSelector('#errorMsg:visible');
  assert.deepEqual(await read(),snapshot.results);
  assert.equal(await fresh.locator('#bankList .bank-item').count(),1);
  console.log('Migration, both modes, backup, restore and invalid input passed');
}

async function samples(browser) {
  for (const [prefix, expected] of [['David',[993,993,0,0]],['Jon',[1182,1172,9,1]],['Mike',[959,959,0,0]]]) {
    const file = fs.readdirSync('Example PDFs').find(f => f.startsWith(prefix));
    const p = await pageFor(browser);
    await p.goto(base);
    const chooser = p.waitForEvent('filechooser');
    await p.click('#browseBtn');
    await (await chooser).setFiles('Example PDFs/' + file);
    await p.waitForSelector('#bankList .bank-item,#errorMsg:visible',{timeout:240000});
    assert.equal(await p.textContent('#errorMsg'),'');
    const stats = await p.evaluate(async () => {
      const [{book}] = await (await import('./js/store.js')).listBanks();
      (await import('./js/banks.js')).validateBook(book);
      if (!book.chapters.some(c => c.questions.some(q => q.image))) throw Error('Missing exhibits');
      const ids = book.chapters.flatMap(c => c.questions.map(q => q.id));
      if (new Set(ids).size !== ids.length || ids.includes(undefined)) throw Error('Invalid IDs');
      return book.stats;
    });
    assert.deepEqual([stats.questions,stats.answered,stats.noLetter,stats.unmatched],expected);
    assert.ok((await p.textContent('#bankList .meta')).startsWith(expected[1] + ' questions'));
    await p.click('#startBtn');
    await p.waitForSelector('#options .option');
    assert.equal(await p.locator('#dots .dot').count(),20);
    console.log(prefix,expected);
    await p.close();
  }
  const p = await pageFor(browser);
  await p.goto(base + 'test-book.html?book=sy&import=1');
  await p.getByText('Open question banks').waitFor({ timeout:240000 });
  await p.click('a');
  await p.waitForSelector('#bankList .bank-item');
  const downloading = p.waitForEvent('download');
  await p.click('.export');
  const path = await (await downloading).path();
  const fresh = await pageFor(browser);
  await fresh.goto(base);
  await fresh.setInputFiles('#importInput',path);
  await fresh.waitForSelector('#bankList .bank-item');
  console.log('Harness and single-bank round trip passed');
}

(async () => {
  const browser = await chromium.launch({channel:'msedge'});
  try {
    await history(browser);
    if (process.env.TEST_PDFS) await samples(browser);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})();
