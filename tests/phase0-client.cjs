const {chromium}=require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const p=await browser.newPage();
    p.setDefaultTimeout(5000);
    const results=[];
    let mismatch=false, offline=false, loseAck=false, image, duplicates=0, denied=false;
    await p.route('https://epnjwcwlfgaztgnludci.supabase.co/**',async route=>{
      const req=route.request(), url=new URL(req.url()), path=url.pathname;
      if(offline) return route.abort();
      if(path.endsWith('/settings')) return route.fulfill({json:{external:{email:true}}});
      if(path.endsWith('/token')) return route.fulfill({json:{access_token:req.postDataJSON().email.split('@')[0]}});
      const owner=req.headers().authorization?.split(' ')[1];
      if(path.startsWith('/storage/')){
        if(!owner){denied=true;return route.fulfill({status:403,json:{}});}
        if(req.method()==='DELETE'){
          assert.deepEqual(req.postDataJSON().prefixes,[image.name]);
          image=null;
          return route.fulfill({json:[{name:req.postDataJSON().prefixes[0]}]});
        }
        const name=path.split('/').slice(-2).join('/');
        assert(name.startsWith(owner+'/'));
        if(req.method()==='POST'){
          image={name,bytes:req.postDataBuffer()};
          return route.fulfill({json:{Key:name}});
        }
        assert.equal(image.name,name);
        return route.fulfill({body:image.bytes,contentType:'image/png'});
      }
      assert(owner);
      if(path.endsWith('/phase0_testers')) return route.fulfill({json:[{user_id:owner}]});
      assert(path.endsWith('/phase0_records'));
      if(req.method()==='POST'){
        const row=req.postDataJSON();
        assert.equal(row.owner_id,owner);
        assert(row.payload.synthetic);
        if(results.some(r=>r.operation_id===row.operation_id)){
          duplicates++;
          return route.fulfill({status:409,json:{code:'23505'}});
        }
        results.push(row);
        if(loseAck){loseAck=false;return route.abort();}
        return route.fulfill({status:201,body:''});
      }
      const op=url.searchParams.get('operation_id');
      if (mismatch && op) return route.fulfill({json:[{...results.at(-1),payload:{}}]});
      return route.fulfill({json:results.filter(r=>r.owner_id===owner&&(!op||op==='eq.'+r.operation_id))});
    });
    const {server}=await import('./phase0-server.mjs');
    await p.route('http://localhost:3000/**', async route=>{
      const handler=server.listeners('request')[0];
      const req={method:'GET',headers:{host:'localhost:3000'},url:new URL(route.request().url()).pathname};
      const res={writeHead(status,headers){this.end=body=>route.fulfill({status,headers,body});return this}};
      handler(req,res);
    });
    const login=async(owner,count)=>{
      await p.goto('http://localhost:3000/');
      await p.getByText('Email sign-in available.').waitFor();
      await p.fill('#email',owner+'@example.invalid');
      await p.fill('#password','mock');
      await p.click('button[value=login]');
      await p.getByText('Signed in. Saved results visible to this account: '+count,{exact:true}).waitFor();
    };
    await login('first',0);
    offline=true;
    await p.context().setOffline(true);
    await p.click('#probe');
    await p.getByText(/Pending sync: 1/).waitFor();
    assert.equal(results.length,0);
    offline=false;
    await p.context().setOffline(false);
    await p.getByText(/account: 1/).waitFor();
    loseAck=true;
    await p.click('#probe');
    await p.getByText(/Pending sync: 1/).waitFor();
    await login('second',0);
    await login('first',2);
    assert.equal(duplicates,1);
    await p.click('#checks');
    await p.getByText(/private image checks passed/).waitFor();
    assert.equal(duplicates,2);
    assert.equal(results.length,3);
    assert(denied && image===null);
    await login('first',3);
    assert.equal(duplicates,2);
    mismatch=true;
    await p.click('#probe');
    await p.getByText(/Readback mismatch/).waitFor();
    mismatch=false;
    await login('first',4);
    assert.equal(duplicates,3);
    assert.equal(results.length,4);
    console.log('PASS retained unverified write until matching readback');
    console.log('PASS simulated outage, reconnect, lost response, account isolation, reload, duplicate reconciliation and private media');
  } finally {await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
