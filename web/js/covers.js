// Original Cozy Ink motifs. Only static paths enter the SVG markup.
const art = {
  network: '<path d="M50 18 17 48H83L50 18V48"/><circle cx="50" cy="17" r="11" fill="#ffc878"/><circle cx="17" cy="48" r="10" fill="#ffb68e"/><circle cx="83" cy="48" r="10" fill="#a9c68d"/>',
  key: '<path fill="#ffd17a" d="M42 19a18 18 0 1 0 0 16h19v10h9V35h7v6h10V25H44Z"/><circle cx="23" cy="28" r="5" fill="#fff7df"/><path d="m63 12 4-7m7 12 10-5M14 51l-5 5"/>',
  cloud: '<circle cx="68" cy="22" r="16" fill="#ffc16b"/><path fill="#fffdf4" d="M24 49a13 13 0 0 1-1-26 21 21 0 0 1 40 4 12 12 0 1 1 6 22Z"/><path d="M37 56h39m5-6h8"/>',
  sprout: '<path fill="#a5c083" d="M50 38Q19 39 19 12Q50 12 50 38Q49 7 82 6Q81 33 50 38Z"/><path fill="#ffa47b" d="M31 36h38l-5 22H36Z"/><path d="M30 42h40M51 35l14-15M47 34 33 22"/>',
  mug: '<path fill="#ffd88e" d="M18 24h52v15Q69 56 45 56T18 39Z"/><path d="M70 29q24-6 14 10-4 6-15 5M12 56h73M39 16q5-5 0-12M50 16q-4-5 1-12"/><path fill="#e78559" d="M44 46q-15-10-7-13 4-2 7 3 4-6 8-2 5 4-8 12Z"/>',
  hills: '<circle cx="61" cy="22" r="15" fill="#ffbd71"/><path fill="#a7bf87" d="M6 54Q25 4 60 54Z"/><path fill="#82ada1" d="M34 54Q76 0 94 54Z"/><path d="M10 17q6-4 11 1 4-6 10-4"/>',
  moon: '<path fill="#ffd57b" d="M54 5a26 26 0 1 0 24 36Q45 45 54 5Z"/><path fill="#fff5d2" d="m72 5 3 9 8 3-8 3-3 9-3-9-8-3 8-3Z"/><path d="M14 16h10m-5-5v10"/>',
  book: '<path fill="#fff8e3" d="M50 20Q32 7 11 12v36q22-5 39 7 17-12 39-7V12Q68 7 50 20Z"/><path d="M50 20v35M23 24l15 4m-15 5 15 4"/><path fill="#ffae77" d="M66 13v23l6-5 6 3V11Z"/>'
};
const topics = [
  [/\b(ccna|ccnp|networks?|networking)\b/i, 'network'],
  [/\b(cybersecurity|security|cyber|cissp)\b/i, 'key'],
  [/\b(aws|azure|cloud)\b/i, 'cloud']
];
const general = ['sprout','mug','hills','moon','book'];
const paper = ['#c4d5ad','#ffc29e','#bcd8dc','#f7dc99','#e2c9cd','#d5d0ec'];

// Keep each design independent of shelf order.
function seedFor(value) {
  let seed = 2166136261;
  for (const ch of value) seed = Math.imul(seed ^ ch.codePointAt(0), 16777619) >>> 0;
  return seed;
}

export function bookCover(title, id, choice) {
  const label = title.replace(/_+/g,' ').trim();
  const seed = seedFor(String(id));
  const illustration = seedFor(label.toLowerCase());
  const motif = (typeof choice?.motif === "string" && Object.hasOwn(art,choice.motif) && choice.motif) ||
    topics.find(([pattern]) => pattern.test(label))?.[1] ||
    general[illustration % general.length];
  return {
    label, motif, color:paper.includes(choice?.color) ? choice.color : paper[seed % paper.length],
    svg:'<svg viewBox="0 0 100 64" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" fill="none">' + art[motif] + '</svg>'
  };
}

export function paintCover(node, cover) {
  node.style.setProperty('--cloth',cover.color);
  node.innerHTML = '<span class="coverTitle"></span>' + cover.svg;
  node.firstChild.textContent = cover.label;
}

export function initCoverEditor(save) {
  const $ = id => document.getElementById(id);
  const dialog = $('coverEditor');
  const form = $('coverForm');
  const names = ['Sage','Peach','Sky','Honey','Rose','Lilac'];
  function option(group,name,value,label,svg) {
    const wrapper = document.createElement('label');
    const radio = document.createElement('input');
    Object.assign(radio,{type:'radio',name,value});
    radio.setAttribute('aria-label',label);
    wrapper.title = label;
    const tile = document.createElement('span');
    if (svg) tile.innerHTML = svg;
    else tile.style.backgroundColor = value;
    wrapper.append(radio,tile);
    $(group).append(wrapper);
  }
  paper.forEach((value,i)=>option('papers','color',value,names[i]));
  for (const motif of Object.keys(art)) {
    option('motifs','motif',motif,motif,bookCover('',0,{motif}).svg);
  }
  return (bank,title,node) => {
    let choice = bank.book.cover;
    function preview() {
      const cover = bookCover(title,bank.id,choice);
      form.elements.color.value = cover.color;
      form.elements.motif.value = cover.motif;
      paintCover($('coverPreview'),cover);
    }
    $('coverName').textContent = title;
    $('coverError').textContent = '';
    preview();
    form.onchange = () => {
      choice = {color:form.elements.color.value,motif:form.elements.motif.value};
      preview();
    };
    $('autoCover').onclick = () => { choice = null; preview(); };
    $('cancelCover').onclick = () => dialog.close();
    form.onsubmit = async event => {
      event.preventDefault();
      const selected = choice;
      $('saveCover').disabled = true;
      try {
        await save(bank.id,selected);
        if (selected) bank.book.cover = selected;
        else delete bank.book.cover;
        paintCover(node,bookCover(title,bank.id,selected));
        dialog.close();
      } catch (error) {
        $('coverError').textContent = error.message;
      } finally {
        $('saveCover').disabled = false;
      }
    };
    dialog.showModal();
  };
}
