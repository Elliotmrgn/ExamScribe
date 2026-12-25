const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const assert=require('node:assert/strict');
const base=process.env.EXAMSCRIBE_URL||'http://127.0.0.1:8123/web/';
(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
  try {
    const p=await browser.newPage({serviceWorkers:'block'});
    p.setDefaultTimeout(7000);
    await p.goto(base);
    const scope=async id=>{
      await p.evaluate(id=>{
        if (!id) localStorage.removeItem('examscribe.auth.v1');
        else localStorage.setItem('examscribe.auth.v1',JSON.stringify({
          user:{id,email:id+'@example.org'},project:'https://mock.supabase.co',enrolled:true}));
      },id);
      await p.reload();
    };
    const changes=(entity='banks')=>p.evaluate(async e=>(await import('./js/store.js')).pendingChanges(e),entity);
    const id=await p.evaluate(async()=>{
      const store=await import('./js/store.js');
      const book={version:1,source:{fileName:'demo.pdf'},stats:{chapters:1,questions:1,answered:1},
        chapters:[{number:1,title:'Demo',questions:[{number:1,text:'Two plus two?',choices:[{key:'A',text:'4'},{key:'B',text:'5'}],answer:'A'}]}]};
      const id=await store.importBankJson(new File([JSON.stringify(book)],'test.json'));
      await store.saveStudy({id,bookmarks:['1/1'],draft:null},undefined,
        {bankId:id,mode:'practice',date:1,total:1,correct:1,pct:100});
      return id;
    });
    assert.deepEqual(await changes(),[]);
    await scope('member');
    assert.equal(await p.evaluate(async()=>(await import('./js/store.js')).copyGuest(()=>false)),false);
    assert.deepEqual(await changes(),[]);
    p.once('dialog',d=>d.accept());
    await p.click('#copyGuest');
    await p.getByText('Guest library copied.',{exact:false}).waitFor();
    const [first]=await changes();
    assert.equal(first.id,id);
    assert.equal((await changes('results'))[0].value.correct,1);
    assert.deepEqual((await changes('study'))[0].value.bookmarks,['1/1']);
    await p.reload();
    assert.deepEqual((await changes())[0],first);
    await p.context().setOffline(true);
    await p.evaluate(async id=>{
      const s=await import('./js/store.js');
      const b=await s.getBank(id);
      b.source.title='Offline edit';
      await s.updateBank(id,b);
    },id);
    const ack=row=>p.evaluate(async r=>(await import('./js/store.js')).acknowledge(r),row);
    assert.equal(await ack(first),false);
    const [next]=await changes();
    assert.equal(next.uuid,first.uuid);
    assert.equal(next.value.book.source.title,'Offline edit');
    await assert.rejects(p.evaluate(async()=>(await import('./js/store.js')).copyGuest(()=>true)),/empty account/);
    assert.deepEqual(await changes(),[next]);
    assert.ok(await ack(next));
    assert.deepEqual(await changes(),[]);
    await p.evaluate(async id=>(await import('./js/store.js')).deleteBank(id),id);
    assert.equal((await changes())[0].removed,true);
    assert.equal((await changes('study'))[0].removed,true);
    assert.equal((await changes('results')).length,1);
    await p.context().setOffline(false);
    await p.evaluate(async()=>{
      const store=await import('./js/store.js');
      const result=(await store.listResults())[0];
      const old=indexedDB.open('examscribe:https://mock.supabase.co:legacy',3);
      await new Promise((resolve,reject)=>{
        old.onupgradeneeded=()=>{
          const db=old.result;
          db.createObjectStore('banks',{keyPath:'id'});
          db.createObjectStore('study',{keyPath:'id'});
          db.createObjectStore('results',{keyPath:'id',autoIncrement:true}).add(result);
        };
        old.onsuccess=()=>{old.result.close();resolve();};
        old.onerror=()=>reject(old.error);
      });
    });
    await scope('legacy');
    assert.equal((await changes('results'))[0].value.correct,1);
    await assert.rejects(p.evaluate(async()=>(await import('./js/store.js')).copyGuest(()=>true)),/empty account/);
    assert.deepEqual(await changes(),[]);
    assert.equal((await changes('results')).length,1);
    await scope('other');
    assert.deepEqual(await changes(),[]);
    assert.equal(await ack(first),false);
    await scope(null);
    assert.equal(await p.evaluate(async id=>(await (await import('./js/store.js')).getBank(id)).source.fileName,id),'demo.pdf');
    console.log('Guest copy, isolation, offline edits, replay, deletion and stale acknowledgement passed');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
