// Run against tools/serve.py. No external requests or real credentials.
const {chromium}=require(process.env.PLAYWRIGHT_CORE||'playwright-core');
const assert=require('node:assert/strict');
const base=process.env.EXAMSCRIBE_URL||'http://127.0.0.1:8123/web/';
const url=base+'account.html';
(async()=>{
  const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
  try {
    const context=await browser.newContext({serviceWorkers:'block'});
    const page=await context.newPage();
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    let enrolled=false,name='',refresh=0,changed=false,provider=false;
    const host='https://mock.supabase.co';
    await context.route('**/*',async route=>{
      const req=route.request(), u=new URL(req.url());
      const reply=(json,status=200)=>route.fulfill({status,json,headers:{'Access-Control-Allow-Origin':'*'}});
      if(u.href===base+'cloud-config.json') return reply({url:host,key:'sb_publishable_fixture'});
      if(u.origin===new URL(base).origin) return route.continue();
      if(u.origin!==host) { errors.push(u.origin); return route.abort(); }
      const body=req.postDataJSON()||{};
      switch(u.pathname.split('/').pop()){
        case 'settings':return reply({external:{google:provider}});
        case 'signup':case 'recover':case 'authorize':
          assert.equal(u.searchParams.get('redirect_to'),url);
          assert.equal((body.code_challenge||u.searchParams.get('code_challenge')).length,43);
          if(u.pathname.endsWith('authorize')) return route.fulfill({status:302,headers:{location:url+'?code=oauth'}});
          return reply({});
        case 'token':
          if(body.password==='incorrect') return reply({msg:'Invalid login'},400);
          if(body.refresh_token) refresh++;
          if(body.auth_code) assert.equal(body.code_verifier.length,64);
          return reply({access_token:'fixture',refresh_token:'test',expires_in:3600,user:{id:'tester',email:'test@example.org'}});
        case 'study_accounts':
          assert.equal(req.headers().authorization,'Bearer fixture');
          if(req.method()==='PATCH') name=body.display_name;
          return reply(enrolled?[{owner_id:'tester',display_name:name}]:[]);
        case 'user': changed=!!body.password;return reply({});
        case 'logout':return reply({});
        default:errors.push(u.pathname);return route.abort();
      }
    });
    const click=id=>page.click('#'+id), wait=t=>page.getByText(t,{exact:true}).first().waitFor();
    const submit=async(password='testingABC')=>{
      await page.fill('#password',password);
      await click('submit');
    };
    for(const width of [320,375,768,1024]){
      await page.setViewportSize({width,height:800});
      for(const link of [base,url]){
        await page.goto(link);
        await page.locator(link===base?'#accountLink':'#email').waitFor();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),link+' overflow '+width);
      }
    }
    assert.ok(await page.isHidden('#google'));
    await page.fill('#email','test@example.org');
    await submit('incorrect');await wait('Invalid login');
    await click('toggle');await submit();await wait('Check your email and open the link in this browser.');
    await page.goto(url+'?code=signup');await wait('Approval pending');
    await click('logout');await wait('Signed out.');
    enrolled=true;provider=true;
    const study=await context.newPage();
    await study.goto(base);
    await study.locator('#accountLink').waitFor();
    const profiles=()=>study.evaluate(async()=>
      (await (await import('./js/store.js')).getStudy('sample')).profiles||[]);
    await study.evaluate(async()=>
      (await import('./js/store.js')).changeProfile('sample','Guest',{name:'Guest'}));
    const switched=study.waitForEvent('load');
    await page.fill('#email','test@example.org');await submit();await wait('Your account');
    await switched;
    await study.locator('#accountLink').getByText('Account',{exact:true}).waitFor();
    assert.deepEqual(await profiles(),[]);
    await study.evaluate(async()=>
      (await import('./js/store.js')).changeProfile('sample','Member',{name:'Member'}));
    await page.fill('#displayName','Reader');await click('submit');await wait('Changes saved.');
    await page.evaluate(()=>{
      const k='examscribe.auth.v1';
      localStorage[k]=JSON.stringify({...JSON.parse(localStorage[k]),expires:0});
    });
    await page.reload();await wait('Your account');
    assert.equal(refresh,1);assert.equal(await page.inputValue('#displayName'),'Reader');
    const returned=study.waitForEvent('load');
    await click('logout');await wait('Signed out.');
    await returned;
    await study.locator('#accountLink').getByText('Sign in',{exact:true}).waitFor();
    assert.deepEqual(await profiles(),[{name:'Guest'}]);
    await click('forgot');await page.fill('#email','test@example.org');await click('submit');
    await wait('Check your email and open the link in this browser.');
    await page.goto(url+'?code=recovery');await wait('Save password');await submit();
    await wait('Changes saved.');assert.ok(changed);
    await click('logout');await wait('Signed out.');
    await page.goto(url+'?error=access_denied');
    await wait('Sign-in link declined or expired. Please try again.');
    await click('google');await wait('Your account');
    assert.equal(page.url(),url);
    await click('logout');await click('back');await page.locator('#accountLink').waitFor();
    assert.deepEqual(errors,[]);
    console.log('Phase 2 simulated account flows passed');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
