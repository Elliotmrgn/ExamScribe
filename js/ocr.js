const root = new URL('../vendor/ocr/',import.meta.url).href;
let library;
async function load() {
  if (!library) library = new Promise((resolve,reject)=>{
    const script = document.createElement('script');
    script.src = root + 'tesseract.min.js';
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => reject(new Error('Could not load the offline OCR engine.'));
    document.head.append(script);
  });
  return library;
}

export async function createReader() {
  const engine = await load();
  const worker = await engine.createWorker('eng',1,{
    workerPath:root+'worker.min.js', workerBlobURL:false,
    corePath:root+'tesseract-core-lstm.wasm.js', langPath:root.slice(0,-1),
    cacheMethod:'none', errorHandler:()=>{},
  });
  return {
    close:()=>worker.terminate(),
    async read(page) {
      const base = page.getViewport({scale:1});
      const scale = Math.min(3,3000/Math.max(base.width,base.height));
      const viewport = page.getViewport({scale});
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      try {
        await page.render({canvasContext:canvas.getContext('2d'),viewport,background:'#fff'}).promise;
        const {data} = await worker.recognize(canvas);
        return data.lines.map(line=>({
          text:line.text.trim().replace(/\s+/g,' '),
          y:base.height-line.bbox.y1/scale,
        })).filter(line=>line.text);
      } finally {
        canvas.width = canvas.height = 0;
      }
    },
  };
}
