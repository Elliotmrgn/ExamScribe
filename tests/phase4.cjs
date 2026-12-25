const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const assert=require('node:assert/strict');
const base=process.env.EXAMSCRIBE_URL||'http://127.0.0.1:8123/web/';
const project='https://epnjwcwlfgaztgnludci.supabase.co';
const owner_id='11111111-1111-4111-8111-111111111111';
const tables={study_banks:[],study_annotations:[],study_revisions:[]};
const images=new Map();
let lost=true;
async function device(browser){
  const p=await browser.newPage({serviceWorkers:'block'});
  await p.addInitScript(({project,owner_id})=>localStorage.setItem('examscribe.auth.v1',JSON.stringify({
    user:{id:owner_id,email:'sample@example.org'},project,token:'fake',enrolled:true,expires:Date.now()+600000
  })),{project,owner_id});
  await p.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    const headers={'Access-Control-Allow-Origin':'*'};
    const reply=json=>route.fulfill({json,headers});
    if(u.href===base+'cloud-config.json')return reply({url:project,key:'sb_publishable_demo'});
    if(u.origin===new URL(base).origin)return route.continue();
    if(u.origin!==project)return route.abort();
    assert.equal(req.headers().authorization,'Bearer fake');
    const name=u.pathname.split('/').pop();
    if(u.pathname.startsWith('/storage/')){
      if(req.method()==='POST'){
        images.set(name,req.postDataBuffer());
        return reply({});
      }
      return route.fulfill({body:images.get(name),contentType:'image/png',headers});
    }
    if(name==='study_accounts')return reply([{owner_id}]);
    if(req.method()==='GET')return reply(tables[name].slice(Number(u.searchParams.get('offset')||0)));
    const body=req.postDataJSON();
    if(name==='study_banks'){
      tables.study_banks.push({...body,owner_id,version:1,archived:false});
      return reply([]);
    }
    assert.equal(name,'save_study_library');
    const bank=tables.study_banks[0];
    assert.equal(bank.version,body.p_version);
    Object.assign(bank,{version:bank.version+1,metadata:body.p_metadata,archived:body.p_archived});
    tables.study_annotations=body.p_questions.map(q=>({...q,owner_id,question_id:q.id,active_revision:q.active}));
    tables.study_revisions=body.p_questions.flatMap(q=>q.versions.map((content,revision)=>({owner_id,question_id:q.id,revision,content})));
    if(lost){lost=false;return route.abort();}
    return reply(bank.version);
  });
  await p.goto(base);
  return p;
}
const sync=p=>p.evaluate(async()=>(await import('./js/library.js')).sync());
(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
  try{
    const a=await device(browser),b=await device(browser);
    const id=await a.evaluate(async()=>{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=3;
      const book={version:1,source:{fileName:'demo.pdf'},stats:{chapters:1,questions:1,answered:1},
        chapters:[{number:1,title:'Demo',questions:[{number:1,text:'Two plus two?',choices:[{key:'A',text:'4'},{key:'B',text:'5'}],answer:'A',image:canvas.toDataURL()}]}]};
      return (await import('./js/store.js')).importBankJson(new File([JSON.stringify(book)],'book.json'));
    });
    await assert.rejects(sync(a),/fetch/);
    assert.equal((await sync(a)).sent,1);
    assert.equal(tables.study_banks.length,1);
    assert.equal(images.size,1);
    assert.equal((await sync(b)).received,1);
    const get=p=>p.evaluate(async id=>(await import('./js/store.js')).getBank(id),id);
    assert.equal((await get(b)).chapters[0].questions[0].image,(await get(a)).chapters[0].questions[0].image);
    const edit=(p,notes)=>p.evaluate(async({id,notes})=>{
      const s=await import('./js/store.js');
      const book=await s.getBank(id);
      book.chapters[0].questions[0].notes=notes;
      await s.updateBank(id,book);
    },{id,notes});
    await edit(b,'B');await sync(b);await sync(a);
    assert.equal((await get(a)).chapters[0].questions[0].notes,'B');
    await edit(a,'A');await edit(b,'other');await sync(a);
    await assert.rejects(sync(b),/another device/);
    assert.equal((await get(b)).chapters[0].questions[0].notes,'other');
    for (const name of Object.keys(tables)) tables[name]=[];
    const probe=await device(browser);
    await probe.goto(new URL('../tests/phase4.html',base).href);
    await probe.click('button',{timeout:5000});
    await probe.getByText('Passed.',{exact:false}).waitFor({timeout:5000});
    assert.ok(tables.study_banks[0].archived);
    console.log('Two libraries, verified PNG, lost reply, annotation and version conflict passed');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
