const {chromium} = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const origin = 'http://127.0.0.1:8123';

async function main() {
  const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'msedge',timeout:15000});
  try {
    const page = await browser.newPage({serviceWorkers:'block'});
    // Serve only repository modules and fixtures, without opening a listening socket.
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      const file = decodeURIComponent(url.pathname.slice(1));
      if (url.origin !== origin) return route.abort();
      if (!file) return route.fulfill({contentType:'text/html',body:'<!doctype html>'});
      if (!/^(web\/(js|vendor\/pdfjs)\/[\w.-]+\.m?js|Example PDFs\/[^/\\]+\.pdf)$/.test(file)) return route.abort();
      return route.fulfill({path:path.join(root,file),contentType:file.endsWith('.pdf')?'application/pdf':'text/javascript'});
    });
    await page.goto(origin);
    for (const filename of fs.readdirSync(path.join(root,'Example PDFs')).filter(f=>f.endsWith('.pdf'))) {
      const result = await page.evaluate(async name=>{
        const {scrapePdf} = await import('/web/js/scraper.js');
        const {saveBank,getBank} = await import('/web/js/store.js');
        const {validateBook} = await import('/web/js/banks.js');
        const {quizItems,buildAttempts} = await import('/web/js/grading.js');
        const data = await (await fetch('/Example%20PDFs/'+encodeURIComponent(name))).arrayBuffer();
        const file = new File([data],name);
        const book = await getBank(await saveBank(await scrapePdf(data,()=>{}),file));
        validateBook(book);
        const size = value=>new TextEncoder().encode(JSON.stringify(value)).length;
        const items = quizItems(book);
        const attempts = buildAttempts(items,items.map(()=>new Set(['A'])),items.map(()=>true));
        const full = size(book);
        let images=0,bytes=0;
        for (const q of book.chapters.flatMap(c=>c.questions)) {
          if (q.image) {
            images++;
            bytes+=atob(q.image.split(',')[1]).length;
            delete q.image;
          }
        }
        return {playable:items.length,full,text:size(book),images,bytes,attempts:size(attempts)};
      },filename);
      assert(result.playable>0);
      console.log(filename.split(' - ')[0],result);
    }
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1});
