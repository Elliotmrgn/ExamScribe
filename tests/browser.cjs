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
  assert.equal(await p.textContent('#completion'),'1 of 2 checked');
  assert.equal(await p.isDisabled('.option.correct'),true);
  assert.equal(await p.textContent('.option.correct .answerMark'),'Correct');
  assert.equal(await p.getAttribute('.dot.current','aria-current'),'step');
  assert.equal(await p.locator('.dot[tabindex="0"]').count(),1);
  await p.focus('.dot.current');
  await p.keyboard.press('End');
  assert.equal(await p.textContent('.dot:focus'),'2');
  assert.equal(await p.textContent('.dot.current'),'1');
  await p.keyboard.press('ArrowLeft');
  assert.equal(await p.textContent('.dot:focus'),'1');
  await p.keyboard.press('ArrowRight');
  await p.keyboard.press('Enter');
  assert.equal(await p.textContent('.dot.current'),'2');
  assert.equal(await p.locator('.dot[aria-current]').count(),1);
  await p.click('#nextBtn');
  await p.getByText('Results saved').waitFor();
  assert.equal(await p.textContent('#resPct'),'50%');
  assert.equal(await p.locator('#missList article:visible').count(),1);
  assert.match(await p.textContent('#missList .wrong strong'),/Skipped/);
  await p.click('#missList .reviewTools button');
  assert.equal(await p.locator('#missList article:visible').count(),2);
  assert.equal(await p.locator('#resTable tbody tr').count(),1);
  await p.goto(base);
  await p.click('#bankList .bank-item');
  assert.match(await p.textContent('#bankList .meta'), /^2 questions/);
  await p.click('#modeTest');
  await p.click('#startBtn');
  await p.waitForSelector('#dots .dot');
  assert.equal(await p.locator('#dots .dot').count(),2);
  await p.click('[data-key="B"]');
  assert.equal(await p.textContent('#completion'),'1 of 2 answered');
  assert.equal(await p.locator('.answerMark').count(),0);
  assert.equal(await p.isVisible('#feedback'),false);
  assert.equal(await p.getAttribute('.option.selected','aria-pressed'),'true');
  await p.click('#nextBtn');
  await p.click('#nextBtn');
  await p.keyboard.press('Escape');
  await p.waitForSelector('#confirmModal',{state:'hidden'});
  await p.click('#nextBtn');
  await p.click('#confirmOk');
  await p.getByText('Results saved').waitFor();
  await p.goto(base);
  await p.click('#backup summary');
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

async function quizExperience(browser) {
  const p = await pageFor(browser);
  await p.addInitScript(() => { Math.random = () => 0; });
  const q = {number:1, text:'Choose yes', answer:'A', explanation:'A is yes',
    choices:[{key:'A',text:'Yes'}, {key:'B',text:'No'}],
    image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='};
  const book = {source:{fileName:'phase2.pdf'}, stats:{questions:3,answered:3,chapters:2},
    chapters:[{number:1,title:'First',questions:[q]}, {number:2,title:'Second',questions:[
      q,{...q,number:2,choices:[q.choices[0],{key:'B',text:'All of the above'}]}
    ]}]};
  await p.goto(base);
  await p.setInputFiles('#importInput',{name:'bank.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(book))});
  await p.click('#bankList .bank-item');
  await p.uncheck('#allChapters');
  assert.equal(await p.isDisabled('#startBtn'),true);
  await p.check('#chapters input[value="2"]');
  assert.equal(await p.textContent('#lengthBadge'),'2');
  await p.click('#orderOptions summary');
  await p.check('#mixAnswers');
  await p.uncheck('#shuffleToggle');
  await p.click('#startBtn');
  await p.waitForSelector('#options .option');
  assert.match(await p.textContent('[data-key="B"]'),/Yes/);
  await p.keyboard.press('z');
  await p.click('#zoomIn');
  assert.equal(await p.locator('#largeImage').evaluate(el=>el.style.width),'150%');
  await p.keyboard.press('Escape');
  await p.keyboard.press('Shift+b');
  await p.keyboard.press('f');
  await p.keyboard.press('b');
  assert.match(await p.textContent('#feedback'),/Correct!/);
  if (process.env.CAPTURE_UI) await p.screenshot({path:'tools/quiz.png'});
  await p.keyboard.press('ArrowRight');
  assert.match(await p.textContent('[data-key="B"]'),/All of the above/);
  await p.click('#leave');
  await p.click('#bankList .bank-item');
  await p.click('#backup summary');
  const download = p.waitForEvent('download');
  await p.click('#backupAll');
  const file = await (await download).path();
  const restored = await pageFor(browser);
  await restored.goto(base);
  restored.once('dialog', d => d.accept());
  await restored.setInputFiles('#restoreFile',file);
  await restored.click('#bankList .bank-item');
  await restored.click('#resume');
  await restored.click('#nextFlag');
  assert.equal(await restored.getAttribute('#bookmark','aria-pressed'),'true');
  assert.match(await restored.textContent('[data-key="B"]'),/Yes/);
  assert.match(await restored.textContent('#feedback'),/Correct!/);
  await restored.close();
  await p.click('#resume');
  await p.waitForSelector('#nextFlag');
  await p.reload();
  await p.waitForSelector('#nextFlag');
  assert.equal(await p.textContent('#qCount'),'Question 2 of 2');
  await p.click('#nextFlag');
  assert.equal(await p.getAttribute('#bookmark','aria-pressed'),'true');
  assert.match(await p.textContent('#feedback'),/Correct!/);
  await p.click('#nextBtn');
  await p.click('#nextBtn');
  await p.getByText('Results saved').waitFor();
  await p.click('#retry');
  await p.waitForSelector('#options .option');
  assert.equal(await p.locator('#dots .dot').count(),1);
  assert.match(await p.textContent('[data-key="B"]'),/All of the above/);
  await p.click('[data-key="A"]');
  await p.click('#nextBtn');
  await p.getByText('Results saved').waitFor();
  await p.goto(base);
  await p.click('#bankList .bank-item');
  await p.check('#onlyBookmarks');
  assert.equal(await p.textContent('#lengthBadge'),'1');
  await p.click('#modeTest');
  await p.fill('#minutes','1');
  await p.click('#startBtn');
  await p.click('[data-key="A"]');
  await p.click('#leave');
  await p.click('#bankList .bank-item');
  await p.click('#resume');
  await p.waitForSelector('#options .selected');
  await p.evaluate(() => {
    const now = Date.now();
    Date.now = () => now + 65000;
  });
  await p.getByText('Results saved').waitFor();
  assert.match(await p.textContent('#resFrac'),/1 correct out of 1.*Time expired/);
  const results = await p.evaluate(async () => (await import('./js/store.js')).listResults());
  assert.equal(results.length,3);
  assert.deepEqual(results[0].attempts[0].selected,['A']);
  assert.equal(results[2].timedOut,true);
  console.log('Chapters, shuffle, flags, shortcuts, zoom, resume, retry, bookmarks and timed expiry passed');
}

async function dashboard(browser) {
  const p = await pageFor(browser);
  await p.setViewportSize({width:1280,height:900});
  await p.goto(base);
  await p.waitForSelector('#welcome');
  assert.equal(await p.locator('#welcome .importPdf').isVisible(),true);
  assert.equal(await p.locator('#spread').isVisible(),false);
  if (process.env.CAPTURE_UI) await p.screenshot({path:'tools/empty.png'});
  const chapters = ['Network fundamentals','Network access','IP connectivity','IP services','Security fundamentals','Automation and programmability'].map((title,i)=>({
    title,number:i+1,questions:Array.from({length:20},(_,j)=>({
      number:j+1,id:i+'-'+j,text:'Sample question '+j,answer:'A',choices:[{key:'A',text:'Yes'},{key:'B',text:'No'}],
    }))
  }));
  const book = {source:{fileName:'CCNA Certification Practice Tests.pdf'},stats:{chapters:6,questions:120,answered:120},chapters};
  const results = [9,12,10,14,16,13,15,17,14,18,16,19].map((correct,i)=>({
    id:i+1,date:Date.UTC(2026,10,i+1),mode:i%2?'test':'practice',bankId:'demo',bankName:book.source.fileName,
    total:20,correct,pct:5*correct,attempts:chapters[i%6].questions.map((q,j)=>({
      questionId:q.id,correct:j<correct,expected:['A'],selected:[j<correct?'A':'B'],status:'answered',
    }))
  }));
  p.on('dialog',d=>d.accept());
  await p.setInputFiles('#restoreFile',{name:'demo.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
    format:'ExamScribe',version:1,banks:[{id:'demo',book,savedAt:1}],results,
  }))});
  await p.waitForSelector('#overview');
  assert.equal(await p.locator('.point').count(),12);
  assert.equal(await p.textContent('#seen'),'120 / 120');
  await p.click('#quizLink');
  await p.click('[data-count="10"]');
  assert.match(await p.textContent('#sessionSummary'),/10 questions/);
  await p.click('[data-count="all"]');
  assert.equal(await p.textContent('#lengthBadge'),'120');
  await p.click('[data-count="20"]');
  assert.equal(await p.textContent('#chapterCount'),'6 of 6 selected');
  assert.equal(await p.textContent('#accuracy'),'72%');
  assert.equal(await p.locator('#resume').isVisible(),false);
  assert.equal(await p.locator('#quizLink').isVisible(),true);
  assert.equal(await p.locator('#mastery .chapterRow').count(),6);
  if (process.env.CAPTURE_UI) await p.screenshot({path:'tools/desktop.png',fullPage:true});
  await p.setViewportSize({width:390,height:844});
  if (process.env.CAPTURE_UI) await p.screenshot({path:'tools/mobile.png'});
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
  await p.getByText('Show more quizzes').click();
  assert.equal(await p.locator('.result').count(),12);
  await p.selectOption('#historyMode','test');
  assert.equal(await p.locator('.result').count(),6);
  await p.locator('.result summary').first().click();
  await p.getByText('Show misses only').click();
  assert.match(await p.textContent('.result[open] .answerKey'),/A. Yes/);
  assert.equal(await p.locator('article:visible').count(),1);
  await p.locator('#mastery button').first().click();
  assert.equal(await p.locator('#chapters :checked').count(),1);
  const second = {...book, source:{fileName:'Second book.pdf'}};
  await p.setInputFiles('#importInput',{name:'bank.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(second))});
  await p.getByRole('heading',{name:'Second book'}).waitFor();
  assert.equal(await p.textContent('#historyCount'),'0');
  await p.selectOption('#historyBank','all');
  assert.equal(await p.textContent('#historyCount'),'6');
  await p.locator('#bankList .body').filter({hasText:'CCNA'}).click();
  await p.waitForSelector('.point');
  await p.reload();
  await p.waitForSelector('.point');
  assert.match(await p.textContent('#bankTitle'),/CCNA/);
  await p.fill('#bookSearch','second');
  assert.equal(await p.locator('.bank-item:visible').count(),1);
  await p.fill('#bookSearch','missing title');
  assert.match(await p.textContent('#searchStatus'),/No matching/);
  await p.fill('#bookSearch','');
  const selected = p.locator('.bank-item.selected');
  await selected.locator('.customize').click();
  await p.check('#motifs input[value=moon]');
  await p.check('#papers input[value="#ffc29e"]');
  await p.click('#saveCover');
  await p.waitForSelector('#coverEditor',{state:'hidden'});
  await p.reload();
  await selected.locator('.customize').click();
  assert.equal(await p.isChecked('#motifs input[value=moon]'),true);
  assert.equal(await p.isChecked('#papers input[value="#ffc29e"]'),true);
  await p.click('#autoCover');
  await p.click('#cancelCover');
  await selected.locator('.customize').click();
  assert.equal(await p.isChecked('#motifs input[value=moon]'),true);
  await p.click('#autoCover');
  await p.click('#saveCover');
  await p.waitForSelector('#coverEditor',{state:'hidden'});
  console.log('Dashboard, history filters, review and chapter practice passed');
}

async function management(browser) {
  const p = await pageFor(browser);
  const q = {number:1,page:14,text:'Which control verifies identity?',answer:'B',
    choices:[{key:'A',text:'Authorization'},{key:'B',text:'Authentication'}],
    explanation:'Authentication verifies a claimed identity.'};
  const book = {source:{fileName:'Security practice tests.pdf'},stats:{questions:3,answered:2,chapters:2},
    chapters:[{number:1,title:'Access control',questions:[q,{...q,number:2,text:'Which control determines permissions?',answer:null,explanation:'Permissions apply after authentication.'}]},
      {number:2,title:'Incident response',questions:[{...q,text:'Which phase comes first?',choices:[{key:'A',text:'Recovery'},{key:'B',text:'Preparation'}],explanation:'Prepare for incidents in advance.'}]}]};
  const upload = {name:'study.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(book))};
  await p.goto(base);
  await p.setInputFiles('#importInput',upload);
  await p.click('.actions a:first-child');
  await p.waitForSelector('#prompt');
  assert.equal(await p.locator('#rows button').count(),2);
  if (process.env.CAPTURE_UI) await p.screenshot({path:'tools/manage.png'});
  await p.fill('#search','Recovery');
  assert.equal(await p.locator('#rows button').count(),1);
  await p.click('#clear');
  await p.selectOption('#filter','review');
  assert.equal(await p.locator('#rows button').count(),1);
  await p.click('#edit');
  await p.selectOption('#move','2');
  await p.setInputFiles('#image',{name:'figure.png',mimeType:'image/png',buffer:Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
  await p.fill('#text','Which process determines permissions?');
  await p.click('#save');
  await p.getByText('Select at least one correct answer.').waitFor();
  await p.locator('#choices input').first().check();
  await p.fill('#notes','Remember the order of operations.');
  await p.fill('#newGroup','Weekend review');
  if (process.env.CAPTURE_UI) {
    await p.setViewportSize({width:390,height:844});
    await p.screenshot({path:'tools/edit.png',fullPage:true});
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
    await p.setViewportSize({width:1280,height:800});
  }
  await p.click('#save');
  await p.getByText('Saved question 2.').waitFor();
  await p.click('#clear');
  await p.fill('#search','order of operations');
  assert.match(await p.textContent('#location'), /Incident response/);
  assert.equal(await p.isVisible('#exhibit'),true);
  assert.equal(await p.locator('#rows button').count(),1);
  await p.click('a[href="index.html"]');
  await p.selectOption('#collection','Weekend review');
  assert.equal(await p.textContent('#lengthBadge'),'1');
  await p.click('#startBtn');
  await p.click('[data-key="A"]');
  assert.match(await p.textContent('#feedback'),/order of operations/);
  await p.click('#leave');
  await p.click('.actions a:first-child');
  await p.selectOption('#filter','edited');
  p.once('dialog',d=>d.accept());
  await p.click('#reset');
  await p.getByText('Original question restored.').waitFor();
  await p.click('#clear');
  await p.check('#exclude');
  await p.click('#save');
  await p.getByText('Saved question 1.').waitFor();
  await p.click('a[href="index.html"]');
  await p.waitForSelector('#resume');
  await p.click('#backup summary');
  const download = p.waitForEvent('download');
  await p.click('#backupAll');
  const path = await (await download).path();
  const fresh = await pageFor(browser);
  fresh.once('dialog',d=>d.accept());
  await fresh.goto(base);
  await fresh.setInputFiles('#restoreFile',path);
  await fresh.click('#resume');
  await fresh.locator('#qText').waitFor({state:'visible'});
  assert.equal(await fresh.textContent('#qText'),'Which process determines permissions?');
  await fresh.click('#nextBtn');
  await fresh.getByText('Results saved').waitFor();
  await fresh.goto(base);
  await fresh.click('.result summary');
  await fresh.getByText('Which process determines permissions?').waitFor();
  assert.equal(await fresh.locator('.review .right').count(),1);
  await fresh.click('.reviewLink');
  await fresh.waitForSelector('#prompt');
  assert.equal(await fresh.textContent('#prompt'),'Which control determines permissions?');
  assert.equal(await fresh.inputValue('#notes'),'Remember the order of operations.');
  await fresh.selectOption('#filter','excluded');
  assert.equal(await fresh.locator('#rows button').count(),1);
  console.log('Management, correction, validation, search, collection, restore, exclusion and draft history passed');
}

async function adaptive(browser) {
  const p = await pageFor(browser);
  await p.goto(base);
  const chapters = ['Identity and access','Network security'].map((title,i)=>({
    title,number:i+1,questions:Array.from({length:5},(_,j)=>({
      number:j+1,id:i+'-'+j,text:title+' question '+j,answer:'A',
      choices:[{key:'A',text:'Yes'},{key:'B',text:'No'}],
    }))
  }));
  const book = {source:{fileName:'Security practice tests.pdf'},stats:{chapters:2,questions:10,answered:10},chapters};
  const result = {id:1,date:Date.now()-3600000,mode:'practice',bankId:'study',bankName:book.source.fileName,
    total:2,correct:1,pct:50,attempts:chapters.map((c,i)=>({
      questionId:c.questions[0].id,correct:!!i,expected:['A'],selected:[i?'A':'B'],status:'answered',
    }))};
  p.on('dialog',d=>d.accept());
  await p.setInputFiles('#restoreFile',{name:'demo.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({
    format:'ExamScribe',version:1,banks:[{id:'study',book,savedAt:1}],results:[result],
  }))});
  await p.click('#prepare');
  assert.equal(await p.inputValue('#focus'),'due');
  assert.equal(await p.textContent('#lengthBadge'),'1');
  await p.selectOption('#focus','unseen');
  assert.equal(await p.textContent('#lengthBadge'),'8');
  await p.selectOption('#focus','weak');
  assert.equal(await p.textContent('#lengthBadge'),'5');
  await p.selectOption('#focus','smart');
  await p.focus('#lengthSlider');
  await p.keyboard.press('Home');
  await p.click('#startBtn');
  await p.waitForSelector('#options .option');
  assert.equal(await p.textContent('#qText'),'Identity and access question 0');
  await p.click('[data-key="A"]');
  await p.click('#nextBtn');
  await p.getByText('Results saved').waitFor();
  await p.goto(base);
  await p.selectOption('#focus','due');
  assert.equal(await p.isDisabled('#startBtn'),true);
  await p.click('#modeTest');
  await p.fill('#target','80');
  await p.fill('#minutes','45');
  await p.check('#weighted');
  await p.locator('.weight').first().fill('3');
  await p.focus('#lengthSlider');
  await p.keyboard.press('Home');
  for(let i=0;i<3;i++) await p.keyboard.press('ArrowRight');
  assert.deepEqual(await p.locator('#chapters small').allTextContents(),['3 / 5','1 / 5']);
  await p.click('#saveOptions summary');
  await p.fill('#profileName','Domain review');
  await p.click('#saveProfile');
  await p.getByText('Profile saved.').waitFor();
  if (process.env.CAPTURE_UI) {
    await p.setViewportSize({width:390,height:844});
    await p.locator('#settings').screenshot({path:'tools/profile.png'});
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
  }
  await p.reload();
  await p.click('#modeTest');
  await p.selectOption('#profiles','Domain review');
  assert.equal(await p.textContent('#lengthBadge'),'4');
  await p.click('#startBtn');
  await p.click('#leave');
  await p.click('#resume');
  for (let i=0;i<4;i++) {
    await p.click(i===3?'[data-key="B"]':'[data-key="A"]');
    await p.click('#nextBtn');
  }
  await p.getByText('Results saved').waitFor();
  assert.match(await p.textContent('#targetResult'),/Below target.*80%/);
  const saved = await p.evaluate(async()=> (await import('./js/store.js')).listResults('study'));
  assert.equal(saved.at(-1).attempts.filter(a=>a.chapter===1).length,3);
  await p.goto(base);
  await p.click('#backup summary');
  const download = p.waitForEvent('download');
  await p.click('#backupAll');
  const path = await (await download).path();
  const fresh = await pageFor(browser);
  fresh.once('dialog',d=>d.accept());
  await fresh.goto(base);
  await fresh.setInputFiles('#restoreFile',path);
  await fresh.click('#modeTest');
  await fresh.selectOption('#profiles','Domain review');
  assert.equal(await fresh.inputValue('#minutes'),'45');
  fresh.once('dialog',d=>d.accept());
  await fresh.click('#saveOptions summary');
  await fresh.click('#deleteProfile');
  await fresh.getByText('Profile deleted. Current settings kept.').waitFor();
  console.log('Adaptive sets, recommendations, targets, weighted profiles, resume and restore passed');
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
    if (prefix === 'Jon') {
      await p.click('.reviewLink');
      await p.waitForSelector('#prompt');
      await p.selectOption('#filter','missing');
      assert.equal(await p.locator('#rows button').count(),10);
      await p.selectOption('#filter','playable');
      assert.equal(await p.locator('#rows button').count(),1172);
      await p.goto(base);
    }
    if (prefix === 'Mike' && process.env.CAPTURE_UI) await p.screenshot({path:'tools/long.png'});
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
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL||'msedge'});
  try {
    await adaptive(browser);
    await management(browser);
    await dashboard(browser);
    await history(browser);
    await quizExperience(browser);
    if (process.env.TEST_PDFS) await samples(browser);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
})();
