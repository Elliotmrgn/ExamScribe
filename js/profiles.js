import { changeProfile } from './store.js';
import { validProfile, weightedPool } from './adaptive.js';

const $ = id => document.getElementById(id);
const boxes = () => [...$('chapters').querySelectorAll('[type=checkbox]')];
const weight = box => box.closest('.chapterLine').querySelector('.weight');
let bankId, profiles, applyCount;

export function initProfiles(id,study,onCount) {
  bankId = id;
  profiles = study.profiles ?? [];
  applyCount = onCount;
  render('');
  $('target').value = '70';
  $('minutes').value = '0';
  $('weighted').checked = false;
}

function render(name) {
  $('profiles').replaceChildren(new Option('Custom test',''),
    ...profiles.map(p=>new Option(p.name,p.name)));
  $('profiles').value = name;
  $('profileName').value = name;
  $('deleteProfile').hidden = !name;
  $('profileStatus').textContent = '';
}

export function showWeights(on) {
  for (const box of boxes()) {
    weight(box).hidden = !on;
    weight(box).disabled = !on || !box.checked;
  }
  $('weightHint').hidden = !on;
}

export function previewWeights(items,count,weighted) {
  const available = new Map();
  for (const item of items) {
    const key = String(item.chKey);
    available.set(key,(available.get(key) ?? 0) + 1);
  }
  const planned = new Map();
  if (weighted) {
    for (const it of weightedPool(items,count,new Map(testChapters()))) {
      const key = String(it.chKey);
      planned.set(key,(planned.get(key) ?? 0)+1);
    }
  }
  for (const box of boxes()) {
    const label = box.parentElement.querySelector('small');
    const total = box.checked ? available.get(box.value) ?? 0 : label.dataset.total;
    label.textContent = weighted ? (planned.get(box.value) ?? 0) + ' / ' + total : total;
  }
}

export function testChapters() {
  return boxes().filter(b=>b.checked).map(b=>[b.value,$('weighted').checked ? Number(weight(b).value) : 1]);
}

export function testReady() {
  return [$('minutes'),$('target'),...boxes().map(weight)].every(el=>el.reportValidity());
}

$('profiles').onchange = () => {
  const p = profiles.find(p=>p.name === $('profiles').value);
  render(p?.name ?? '');
  const weights = new Map(p?.chapters);
  $('minutes').value = p?.minutes ?? 0;
  $('target').value = p?.target ?? 70;
  $('weighted').checked = p?.weighted ?? false;
  $('balanceToggle').checked = p?.balance ?? true;
  $('mixAnswers').checked = p?.mix ?? false;
  $('shuffleToggle').checked = p?.shuffle ?? true;
  $('onlyBookmarks').checked = false;
  $('collection').value = '';
  for (const box of boxes()) {
    box.checked = !p || weights.has(box.value);
    weight(box).value = weights.get(box.value) ?? 1;
  }
  applyCount(p?.count ?? 20);
  if (p && Number($('lengthBadge').textContent) < p.count) {
    $('profileStatus').textContent = 'This bank has fewer matching questions. The length has been reduced.';
  }
};

async function save(name,profile) {
  const id = bankId;
  try {
    const updated = await changeProfile(id,name,profile);
    if (id !== bankId) return;
    profiles = updated;
    render(profile ? name : '');
    $('profileStatus').textContent = profile ? 'Profile saved.' : 'Profile deleted. Current settings kept.';
  } catch (err) {
    $('profileStatus').textContent = 'Profile update failed. ' + err.message;
  }
}

$('saveProfile').onclick = () => {
  if (!testReady()) return;
  const p = {
    name:$('profileName').value.trim(), count:Number($('lengthBadge').textContent),
    minutes:Number($('minutes').value), target:Number($('target').value),
    chapters:testChapters(), weighted:$('weighted').checked, balance:$('balanceToggle').checked,
    mix:$('mixAnswers').checked, shuffle:$('shuffleToggle').checked,
  };
  if (!validProfile(p)) {
    $('profileStatus').textContent = 'Enter a name and select at least one playable question.';
    return;
  }
  if (profiles.some(x=>x.name === p.name) && !confirm('Replace the saved profile “' + p.name + '”?')) return;
  save(p.name,p);
};

$('deleteProfile').onclick = () => {
  const name = $('profiles').value;
  if (name && confirm('Delete the profile “' + name + '”?')) save(name,null);
};
