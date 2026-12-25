const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert = require('node:assert/strict');
const path = require('node:path');
const origin = 'http://127.0.0.1:8123';
const rows = new Map();
let loseAck = false;

// A separate route per authenticated principal models server-side identity.
// Never send fixture content to an actual HTTP server.
async function device(browser, owner) {
  const page = await browser.newPage({serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  await page.route('**/*', async route=>{
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin!==origin) return route.abort();
    if (url.pathname.startsWith('/mock/')) {
      const key = owner + url.pathname;
      const current = rows.get(key);
      if (req.method()==='GET') return route.fulfill({json:current??null});
      const {id,base,value} = req.postDataJSON();
      if (current?.id!==id) {
        if ((current?.version??0)!==base) return route.fulfill({status:409,json:current});
        rows.set(key,{id,version:base+1,value});
      }
      if (loseAck) { loseAck=false; return route.abort(); }
      return route.fulfill({json:rows.get(key)});
    }
    if (url.pathname==='/') return route.fulfill({contentType:'text/html',body:'<!doctype html>'});
    if (!/^\/web\/[\w./-]+$/.test(url.pathname)) return route.abort();
    return route.fulfill({path:path.join(__dirname,'..',url.pathname)});
  });
  await page.goto(origin);
  return page;
}
const read = (page,key)=>page.evaluate(key=>fetch('/mock/'+key).then(r=>r.json()),key);
async function push(page,key,value,base=0) {
  return page.evaluate(async ({key,value,base})=>{
    const pending='pending/'+key;
    if (value!==undefined) {
      if (localStorage.getItem(pending)) throw Error('Unresolved write');
      localStorage.setItem(pending,JSON.stringify({id:crypto.randomUUID(),base,value}));
    }
    const body=localStorage.getItem(pending);
    if (!body) throw Error('Missing queued write');
    const res=await fetch('/mock/'+key,{method:'POST',body}).catch(()=>null);
    if (res?.ok) localStorage.removeItem(pending);
    return res?.status??0;
  },{key,value,base});
}
async function main(){
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge'});
  try {
    const a=await device(browser,'first'), b=await device(browser,'first'), other=await device(browser,'second');
    const bank=await a.evaluate(async ()=>{
      const store=await import('/web/js/store.js');
      const book={version:1,source:{fileName:'demo.pdf'},stats:{chapters:1,questions:1,answered:1},
        chapters:[{number:1,title:'Demo',questions:[{number:1,text:'Two plus two?',choices:[{key:'A',text:'4'},{key:'B',text:'5'}],answer:'A'}]}]};
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=4;
      canvas.getContext('2d').fillRect(0,0,2,2);
      book.chapters[0].questions[0].image=canvas.toDataURL('image/png');
      const id=await store.importBankJson(new File([JSON.stringify(book)],'demo.json'));
      return {id,book:await store.getBank(id),savedAt:1};
    });
    assert.equal(await push(a,'bank',bank),200);
    assert.equal(await read(other,'bank'),null);
    const remote=(await read(b,'bank')).value;
    assert.deepEqual(remote,bank);
    const restore=(p,snapshot)=>p.evaluate(async snapshot=>{
      const store=await import('/web/js/store.js');
      await store.restoreAll(new File([JSON.stringify(snapshot)],'demo.json'),()=>true);
      return [await store.getBank(snapshot.banks[0].id),await store.listResults()];
    },snapshot);
    const snapshot={format:'ExamScribe',version:2,banks:[remote],results:[],study:[]};
    assert.deepEqual(await restore(b,snapshot),[bank.book,[]]);
    await b.goto(origin+'/web/quiz.html?count=1&bank='+encodeURIComponent(bank.id));
    await b.waitForSelector('[data-key="A"]');
    await b.context().setOffline(true);
    await b.click('[data-key="A"]');
    await b.click('#nextBtn');
    await b.getByText('Results saved').waitFor();
    const [result]=await b.evaluate(async()=> (await import('/web/js/store.js')).listResults());
    assert.equal(result.correct,1);
    const key='results/'+crypto.randomUUID();
    await b.route('**/mock/**',route=>route.abort());
    assert.equal(await push(b,key,result),0);
    await b.unroute('**/mock/**');
    await b.context().setOffline(false);
    await b.goto(origin);
    loseAck=true;
    assert.equal(await push(b,key),0);
    assert.equal(await push(b,key),200);
    const saved=await read(a,key);
    assert.equal(saved.version,1);
    assert.deepEqual(saved.value,result);
    const fresh=await device(browser,'first');
    assert.deepEqual(await restore(fresh,{...snapshot,results:[saved.value]}),[bank.book,[result]]);
    const downloaded=fresh.waitForEvent('download');
    await fresh.evaluate(async()=> (await import('/web/js/store.js')).exportAll());
    const backup=JSON.parse(require('node:fs').readFileSync(await (await downloaded).path(),'utf8'));
    const recovered=await device(browser,'first');
    assert.deepEqual(await restore(recovered,backup),[bank.book,[result]]);
    assert.match(backup.banks[0].book.chapters[0].questions[0].image,/^data:image\/png/);
    await assert.rejects(restore(recovered,{...backup,results:[result,result]}),/Invalid or unsupported/);
    assert.deepEqual(await recovered.evaluate(async id=>{
      const store=await import('/web/js/store.js');
      return [await store.getBank(id),await store.listResults()];
    },bank.id),[bank.book,[result]]);
    console.log('PASS full backup with PNG and history, rejected duplicate result without overwriting');
    assert.equal(await push(a,'note','first edit'),200);
    assert.equal(await push(b,'note','other edit'),409);
    assert.equal((await read(b,'note')).value,'first edit');
    assert.equal(await b.evaluate(()=>JSON.parse(localStorage.getItem('pending/note')).value),'other edit');
    console.log('PASS mock isolation, bank transfer, offline quiz, retry after navigation and lost ACK, restore, stale edit');
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1});
