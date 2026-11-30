/* Bite by Bite — app logic.
   Everything lives in localStorage on this device. No network calls anywhere
   in this file; search it for "fetch" and you'll find none. */

'use strict';

const KEY = 'bitebybite.v1';
const $  = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => [...r.querySelectorAll(s)];

/* ---------------- the ladder ----------------
   Graded exposure. The jump from one rung to the next is meant to be small
   enough to be boring. Rung 9 is not "like it" — liking is never a rung. */
const LADDER = [
  { n:1, t:'In the room with me',        s:'On the table, not on my plate.' },
  { n:2, t:'On my plate',                s:'Near my food. It can be touching nothing.' },
  { n:3, t:'Smell it up close',          s:'Pick it up to my nose. Put it back down.' },
  { n:4, t:'Touch it with a finger',     s:'Just a finger. Notice the texture.' },
  { n:5, t:'Touch it to my lips',        s:'Lips only. Nothing goes in.' },
  { n:6, t:'Lick it',                    s:'A taste on the tongue. Spit, rinse, done.' },
  { n:7, t:'Bite and spit it out',       s:'A real bite, chewed, then out. No swallowing.' },
  { n:8, t:'Swallow one bite',           s:'One. With a safe food or a drink right after.' },
  { n:9, t:'Eat a few bites',            s:'Three-ish. Stop whenever.' }
];
const STEP_COUNT = LADDER.length;

const REACTIONS = ['texture','smell','taste','look','temperature','aftertaste',
                   'too mixed','sound of it','fine, actually'];

/* ---------------- state ---------------- */
const blank = () => ({
  v:1, onboarded:false,
  profile:{ safe:[], barrier:'t', pace:3, noMixed:false, noSaucy:false, nudges:true },
  foods:{}, logs:[], rest:[], customFoods:[], target:null, parked:[],
  lastBackup:null
});

let S = load();

function load(){
  try{
    const raw = localStorage.getItem(KEY);
    if(!raw) return blank();
    return Object.assign(blank(), JSON.parse(raw));
  }catch(e){ console.warn('could not read save', e); return blank(); }
}
let mirrorT;
function save(){
  try{ localStorage.setItem(KEY, JSON.stringify(S)); }
  catch(e){ toast('Could not save — phone storage may be full'); }
  // Mirror to IndexedDB shortly after. iOS can evict one store and not the
  // other, so two copies on the same device is real protection against the
  // most likely way this data disappears.
  clearTimeout(mirrorT);
  mirrorT = setTimeout(() => idbPut(S), 400);
}

/* ---------------- second copy, in IndexedDB ---------------- */
const DB_NAME = 'plate', DB_STORE = 'state';
function idb(){
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(DB_STORE);
    r.onsuccess = () => res(r.result);
    r.onerror   = () => rej(r.error);
  });
}
async function idbPut(v){
  try{
    const db = await idb();
    await new Promise((res, rej) => {
      const t = db.transaction(DB_STORE, 'readwrite');
      t.objectStore(DB_STORE).put(JSON.parse(JSON.stringify(v)), 'S');
      t.oncomplete = res; t.onerror = () => rej(t.error);
    });
  }catch(e){ /* mirror is best-effort; localStorage is still primary */ }
}
async function idbGet(){
  try{
    const db = await idb();
    return await new Promise((res, rej) => {
      const t = db.transaction(DB_STORE, 'readonly');
      const q = t.objectStore(DB_STORE).get('S');
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
    });
  }catch(e){ return null; }
}

/* Ask the browser not to evict us. Supported on Chrome/Android and, partially,
   on iOS for home-screen apps. Harmless where it isn't. */
async function requestPersistence(){
  try{
    if(navigator.storage && navigator.storage.persist){
      if(!(await navigator.storage.persisted())) await navigator.storage.persist();
    }
  }catch(e){}
}

const daysSinceBackup = () =>
  S.lastBackup ? Math.floor((Date.now() - new Date(S.lastBackup)) / 864e5) : null;
const backupOverdue = () =>
  S.logs.length >= 5 && (daysSinceBackup() === null || daysSinceBackup() >= 14);

/* ---------------- food helpers ---------------- */
const allFoods = () => SEED_FOODS.concat(S.customFoods);
const byName   = n => allFoods().find(f => f.n === n);
const rec      = n => S.foods[n] || (S.foods[n] = { step:0, tries:0, last:null, status:'none' });
const isSafe   = n => rec(n).status === 'safe';
const isParked = n => rec(n).status === 'parked';
const working  = () => Object.keys(S.foods)
  .filter(n => S.foods[n].status === 'working' && byName(n))
  .sort((a,b) => S.foods[b].step - S.foods[a].step);

const todayKey = (d=new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const isRestDay = () => S.rest.includes(todayKey());
const daysAgo = iso => Math.floor((Date.now() - new Date(iso)) / 864e5);

/* ---------------- the chaining engine ----------------
   Score how close a new food is to one you already eat. Texture is weighted
   hardest by default because texture is usually the real gate —
   onboarding lets you move that weight somewhere else. */
const BASE_W = { t:3, f:2, p:1.5, k:1, w:1.5, m:1 };
const WETNESS_ORDER = ['dry','moist','wet','saucy'];

function weights(){
  const w = { ...BASE_W };
  const b = S.profile.barrier;
  if(b === 't') w.t *= 2.2;
  else if(b === 'f') w.f *= 2.4;
  else if(b === 'k') w.k *= 3.2;
  else if(b === 'smell'){ w.f *= 2; w.p *= 1.8; }
  else if(b === 'm'){ w.m *= 3; w.w *= 2.4; }
  return w;
}

/* Jaccard, not hit/min-length. Dividing by the shorter list let a food with one
   tag score a perfect match against anything sharing that tag — which is how
   "Water, like Milk — both smooth" ended up as a top suggestion. Dividing by the
   combined set makes extra unshared qualities count against closeness, so
   mozzarella sticks read as a bigger step from string cheese than they did. */
const overlap = (a,b) => {
  const hit = a.filter(x => b.includes(x));
  const union = new Set([...a, ...b]).size;
  return { score: hit.length / Math.max(1, union), hit };
};

function similarity(a, b){
  const w = weights(), r = {};
  r.t = overlap(a.t, b.t);
  r.f = overlap(a.f, b.f);
  r.p = overlap(a.p, b.p);
  r.k = overlap(a.k, b.k);
  const wi = Math.abs(WETNESS_ORDER.indexOf(a.w) - WETNESS_ORDER.indexOf(b.w));
  r.w = { score: wi === 0 ? 1 : wi === 1 ? 0.45 : 0, hit:[] };
  r.m = { score: a.m === b.m ? 1 : 0, hit:[] };

  let num = 0, den = 0;
  for(const k in w){ num += w[k] * r[k].score; den += w[k]; }
  let score = num / den;
  if(a.c === b.c) score += 0.07;

  // Build the human explanation — this is the part that makes it feel safe.
  const why = [];
  if(r.t.hit.length) why.push(`both ${r.t.hit.join(' and ')}`);
  if(r.f.hit.length) why.push(`both ${r.f.hit.join(' and ')}`);
  if(r.k.hit.length) why.push(`same ${r.k.hit[0]} colour`);
  if(r.p.hit.length && TAG_LABEL.p[r.p.hit[0]]) why.push(`both eaten ${TAG_LABEL.p[r.p.hit[0]]}`);
  if(r.w.score === 1 && TAG_LABEL.w[a.w]) why.push(`both ${TAG_LABEL.w[a.w]}`);
  if(r.m.score === 1 && TAG_LABEL.m[a.m]) why.push(`both ${TAG_LABEL.m[a.m]}`);

  return { score: Math.min(1, score), why };
}

function suggestions(limit = 12){
  const safeFoods = S.profile.safe.map(byName).filter(Boolean);
  if(!safeFoods.length) return [];
  const p = S.profile;
  const out = [];

  for(const f of allFoods()){
    if(isSafe(f.n) || isParked(f.n) || p.safe.includes(f.n)) continue;
    if(p.noMixed && f.m === 'mixed') continue;
    if(p.noSaucy && f.w === 'saucy') continue;

    let best = null;
    for(const s of safeFoods){
      const r = similarity(s, f);
      if(!best || r.score > best.score) best = { ...r, from:s.n };
    }
    if(best && best.score > 0.3) out.push({ food:f, ...best });
  }
  out.sort((a,b) => b.score - a.score);

  // Spread categories so the top of the list isn't eight kinds of cracker.
  const seen = {}, spread = [], rest = [];
  for(const o of out){
    seen[o.food.c] = (seen[o.food.c] || 0) + 1;
    (seen[o.food.c] <= 2 ? spread : rest).push(o);
  }
  return spread.concat(rest).slice(0, limit);
}

/* ---------------- toast & sheet ---------------- */
let toastT;
function toast(msg){
  const el = $('#toast');
  el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.add('hidden'), 2600);
}
function openSheet(html){
  $('#sheetBody').innerHTML = html;
  $('#sheet').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}
function closeSheet(){
  $('#sheet').classList.add('hidden');
  document.body.style.overflow = '';
}
$('#sheet').addEventListener('click', e => { if(e.target.dataset.close !== undefined) closeSheet(); });

const esc = s => String(s).replace(/[&<>"']/g, c =>
  ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));

/* ---------------- onboarding ---------------- */
let obStep = 0, obPicked = new Set();

function renderObFoods(filter=''){
  const q = filter.trim().toLowerCase();
  const list = SEED_FOODS.filter(f => !q || f.n.toLowerCase().includes(q));
  const groups = {};
  list.forEach(f => (groups[f.c] = groups[f.c] || []).push(f));
  $('#obFoodGrid').innerHTML = Object.keys(groups).map(c => `
    <div style="width:100%;margin:8px 0 -2px"><span class="eyebrow">${CATEGORY_LABEL[c]}</span></div>
    ${groups[c].map(f => `<button class="chip${obPicked.has(f.n)?' on':''}" data-food="${esc(f.n)}">${esc(f.n)}</button>`).join('')}
  `).join('');
  $('#obCount').textContent = obPicked.size;
}

function initOnboarding(){
  $('#onboarding').classList.remove('hidden');
  $('#app').classList.add('hidden');
  renderObFoods();

  $('#obSearch').addEventListener('input', e => renderObFoods(e.target.value));

  $('#obFoodGrid').addEventListener('click', e => {
    const b = e.target.closest('[data-food]'); if(!b) return;
    const n = b.dataset.food;
    obPicked.has(n) ? obPicked.delete(n) : obPicked.add(n);
    b.classList.toggle('on');
    $('#obCount').textContent = obPicked.size;
  });

  $('#obBarrier').addEventListener('click', e => {
    const b = e.target.closest('[data-barrier]'); if(!b) return;
    $$('#obBarrier .opt').forEach(o => o.classList.remove('on'));
    b.classList.add('on');
    S.profile.barrier = b.dataset.barrier;
    if(b.dataset.barrier === 'm') S.profile.noMixed = true;
  });

  $('#obPace').addEventListener('click', e => {
    const b = e.target.closest('[data-pace]'); if(!b) return;
    $$('#obPace .opt').forEach(o => o.classList.remove('on'));
    b.classList.add('on');
    S.profile.pace = +b.dataset.pace;
  });

  $$('#obBarrier .opt')[0].classList.add('on');
  $$('#obPace .opt')[1].classList.add('on');

  $$('[data-next]').forEach(btn => btn.addEventListener('click', () => {
    if(obStep === 1 && obPicked.size === 0){
      toast('Pick at least one food you eat comfortably'); return;
    }
    obStep++;
    if(obStep > 3){ finishOnboarding(); return; }
    $$('.ob-step').forEach(s => s.classList.toggle('hidden', +s.dataset.step !== obStep));
    window.scrollTo(0, 0);
  }));
}

function finishOnboarding(){
  S.profile.safe = [...obPicked];
  S.profile.safe.forEach(n => { rec(n).status = 'safe'; rec(n).step = STEP_COUNT; });
  S.onboarded = true;
  save();
  $('#onboarding').classList.add('hidden');
  $('#app').classList.remove('hidden');
  go('today');
  toast(`${S.profile.safe.length} safe foods saved. These stay yours.`);
}

/* ---------------- navigation ---------------- */
const TITLES = { today:'Today', explore:'Explore', foods:'My Foods', progress:'Progress' };
let current = 'today';

function go(screen){
  current = screen;
  $$('.screen').forEach(s => s.classList.toggle('hidden', s.id !== 'screen-' + screen));
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.screen === screen));
  $('#screenTitle').textContent = TITLES[screen];
  ({ today:renderToday, explore:renderExplore, foods:renderFoods, progress:renderProgress })[screen]();
  window.scrollTo(0, 0);
}
$$('.tab').forEach(t => t.addEventListener('click', () => go(t.dataset.screen)));
$('#settingsBtn').addEventListener('click', openSettings);
$('#fab').addEventListener('click', () => openLog(S.target || working()[0] || null));
window.addEventListener('scroll', () =>
  $('.topbar').classList.toggle('scrolled', window.scrollY > 4));

function renderAll(){ go(current); }

/* ---------------- TODAY ---------------- */
function pickTarget(){
  if(S.target && byName(S.target) && !isSafe(S.target) && !isParked(S.target)) return S.target;
  const w = working();
  if(w.length) return (S.target = w[0]);
  const s = suggestions(1);
  return (S.target = s.length ? s[0].food.n : null);
}

function greeting(){
  const h = new Date().getHours();
  return h < 11 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

function renderToday(){
  const el = $('#screen-today');
  const triedToday = S.logs.filter(l => l.date.slice(0,10) === todayKey()).length;

  if(isRestDay()){
    el.innerHTML = `
      <div class="greet"><h2>${greeting()}.</h2></div>
      <div class="card restday">
        <span class="eyebrow">Safe foods only</span>
        <h3>Today is a safe-foods day.</h3>
        <p class="lede">You marked today as a hard one, so there's no target and
        nothing to push at. Eating only what you already eat <i>is</i> eating.
        The ladder keeps every rung you've climbed — it'll be there tomorrow.</p>
        <button class="btn ghost" onclick="undoRest()">Actually, I'd like a target</button>
      </div>
      ${backupCard()}
      ${safeFoodsCard()}`;
    wireMenuRows();
    return;
  }

  const t = pickTarget();
  if(!t){
    el.innerHTML = `
      <div class="greet"><h2>${greeting()}.</h2></div>
      <div class="card"><div class="empty">
        <b>Nothing queued up</b>
        <p class="lede">Head to Explore and pick a food that looks survivable.</p>
        <button class="btn primary" onclick="go('explore')">Find one</button>
      </div></div>`;
    return;
  }

  const f = byName(t), r = rec(t);
  const next = Math.min(r.step + 1, STEP_COUNT);
  const rung = LADDER[next - 1];
  const sim = S.profile.safe.length
    ? S.profile.safe.map(byName).filter(Boolean)
        .map(s => ({ ...similarity(s, f), from:s.n }))
        .sort((a,b) => b.score - a.score)[0]
    : null;

  el.innerHTML = `
    <div class="greet">
      <h2>${greeting()}.</h2>
      <p>${triedToday
          ? `You already tried something today. That was the whole job.`
          : `No pressure on when — or whether — today is the day.`}</p>
    </div>

    <div class="card target">
      <span class="eyebrow">Working on</span>
      <div class="food-name">${esc(f.n)}</div>
      ${sim && sim.why.length ? `<p class="why">Picked because you're okay with
        <b>${esc(sim.from)}</b> — ${esc(sim.why.slice(0,3).join(', '))}.</p>` : ''}
      <div class="step-now">
        <div class="num">${next}</div>
        <div class="txt">${rung.t}<small>${rung.s}</small></div>
      </div>
      <div class="row-btns">
        <button class="btn primary" onclick="openLog('${esc(t)}')">I tried it</button>
        <button class="btn ghost" onclick="openFood('${esc(t)}')">See the ladder</button>
      </div>
      <button class="btn sm ghost" onclick="swapTarget()">Work on something else</button>
    </div>

    ${menuCard()}
    ${backupCard()}

    <div class="card flat">
      <h3>Not today?</h3>
      <p class="lede">Skipping is a normal part of this, not a failure. Days you
      eat only safe foods still keep you fed.</p>
      <button class="btn ghost full" onclick="markRest()">Make today a safe-foods day</button>
    </div>

    ${safeFoodsCard()}`;

  wireMenuRows();
}

/* ---------------- dining hall ---------------- */
let menuShown = [];

function menuCard(){
  if(typeof MENU === 'undefined' || !MENU) return '';
  const meal = currentMeal();
  menuShown = menuSuggestions(3);

  if(!menuShown.length){
    return `<div class="card flat">
      <span class="eyebrow">On the menu · ${meal.toLowerCase()}</span>
      <h3>Nothing out today is a near match</h3>
      <p class="lede">That happens. Eat what works and look again at the next meal.</p>
      <button class="btn ghost full" onclick="openMenuSheet()">See the whole menu anyway</button>
    </div>`;
  }

  return `<div class="card">
    <span class="eyebrow">Being served now · ${meal.toLowerCase()}</span>
    <h3>You could actually get these today</h3>
    <p class="hint">From today's dining menu, ranked by how small a step each one is.</p>
    <div class="food-list" style="margin-top:2px">
      ${menuShown.map((o, i) => {
        const sz = stepSize(o.score);
        return `<button class="food-row" data-menu="${i}">
          <div class="nm"><b>${esc(o.food.n)}</b>
            <small>${esc(o.food.venue)}${o.food.section && o.food.section !== 'Menu'
              ? ' · ' + esc(o.food.section) : ''} — like ${esc(o.from)}</small></div>
          <span class="badge ${sz.c}">${sz.l}</span>
        </button>`;
      }).join('')}
    </div>
    <button class="btn ghost full" onclick="openMenuSheet()">See the whole menu</button>
    ${menuAge()}
  </div>`;
}

/* The feed is a whole week keyed by weekday, so a stale file keeps "working"
   while quietly showing last week's food. Say so rather than lying. */
function menuAge(){
  if(!MENU || !MENU.updated) return '';
  const days = Math.floor((Date.now() - new Date(MENU.updated)) / 864e5);
  if(days <= 8) return `<p class="hint" style="text-align:center">Menu updated
    ${new Date(MENU.updated).toLocaleDateString(undefined,{month:'short',day:'numeric'})}</p>`;
  return `<p class="hint" style="text-align:center;color:var(--warm)">
    This menu is ${days} days old, so it may not match what's actually out.
    The daily refresh may have stopped.</p>`;
}

function wireMenuRows(){
  $$('#screen-today [data-menu]').forEach(b => b.addEventListener('click',
    () => startMenuFood(menuShown[+b.dataset.menu])));
}

/* A menu line becomes a real food in the ladder so it tracks like anything else. */
function startMenuFood(o){
  if(!o) return;
  const f = o.food;
  let name = f.libraryName;
  if(!name){
    name = f.n;
    if(!byName(name)){
      S.customFoods.push({ n:name, c:'menu', t:f.t, p:f.p, f:f.f, k:f.k,
                           w:f.w, m:f.m, seed:false, venue:f.venue, section:f.section });
    }
  }
  const r = rec(name);
  if(r.status === 'none') r.status = 'working';
  S.target = name;
  save(); renderAll(); openFood(name);
}

function openMenuSheet(){
  const day = DAY_NAMES[new Date().getDay()];
  const foods = todaysMenuFoods(day);
  const safe = S.profile.safe.map(byName).filter(Boolean);

  const byVenue = {};
  for(const f of foods){
    let best = null;
    for(const sv of safe){
      const r = similarity(sv, f);
      if(!best || r.score > best.score) best = { ...r, from:sv.n };
    }
    (byVenue[f.venue] = byVenue[f.venue] || []).push({ food:f, ...(best || { score:0, why:[] }) });
  }

  menuShown = [];
  const body = Object.keys(byVenue).map(v => {
    const rows = byVenue[v].map(o => {
      const i = menuShown.push(o) - 1;
      const sz = stepSize(o.score);
      const lib = o.food.libraryName || o.food.n;
      const known = isSafe(lib);
      return `<button class="food-row" data-msheet="${i}">
        <div class="nm"><b>${esc(o.food.n)}</b>
          <small>${[o.food.section && o.food.section !== 'Menu' ? esc(o.food.section) : '',
                      o.from ? 'like ' + esc(o.from) : ''].filter(Boolean).join(' · ')}</small></div>
        ${known ? '<span class="badge">safe</span>'
                : `<span class="badge ${sz.c}">${sz.l}</span>`}
      </button>`;
    }).join('');
    return `<div class="sheet-sec"><span class="eyebrow">${esc(v)}</span>
      <div class="food-list">${rows}</div></div>`;
  }).join('');

  openSheet(`<h2>Today's menu</h2>
    <p class="hint">${day} · pulled from W&amp;L dining. Tap anything to put it on your ladder.</p>
    ${body || '<div class="empty"><b>No menu posted for today</b><p class="lede">Weekends and breaks are often blank.</p></div>'}
    <button class="btn ghost full" style="margin-top:14px" data-close>Close</button>`);

  $$('#sheetBody [data-msheet]').forEach(b => b.addEventListener('click', () => {
    closeSheet(); startMenuFood(menuShown[+b.dataset.msheet]);
  }));
}

function backupCard(){
  if(!backupOverdue()) return '';
  const d = daysSinceBackup();
  return `<div class="card flat" style="border-left:4px solid var(--calm)">
    <span class="eyebrow">Backup</span>
    <h3>${d === null ? 'You have never backed this up' : `Last backup was ${d} days ago`}</h3>
    <p class="lede">Everything lives on this phone only. If Safari clears its data
    for this site, ${S.logs.length} logged tries go with it. One tap saves a copy
    to Files or iCloud.</p>
    <button class="btn primary full" onclick="exportData()">Back up now</button>
  </div>`;
}

function safeFoodsCard(){
  const safe = S.profile.safe.slice(0, 14);
  if(!safe.length) return '';
  return `<div class="card flat">
    <div class="card-head"><h3>Your safe foods</h3>
      <button class="btn sm ghost" onclick="go('foods')">Edit</button></div>
    <p class="hint">These are the floor. Nothing in this app will ever ask you to drop one.</p>
    <div class="chip-grid">${safe.map(n => `<span class="chip on">${esc(n)}</span>`).join('')}
      ${S.profile.safe.length > 14 ? `<span class="chip">+${S.profile.safe.length-14} more</span>` : ''}</div>
  </div>`;
}

function markRest(){ if(!isRestDay()) S.rest.push(todayKey()); save(); renderToday(); }
function undoRest(){ S.rest = S.rest.filter(d => d !== todayKey()); save(); renderToday(); }
function swapTarget(){ S.target = null; go('explore'); toast('Pick whichever one looks least bad'); }

/* ---------------- EXPLORE ---------------- */
let exploreCat = 'all', exploreLimit = 15;

/* A percentage would be false precision — the tags are approximate and a
   "93% match" invites arguing with the number. Say how big the step is. */
function stepSize(score){
  if(score >= 0.88) return { l:'tiny step',  c:'' };
  if(score >= 0.72) return { l:'small step', c:'' };
  if(score >= 0.55) return { l:'a stretch',  c:'calm' };
  return { l:'a leap', c:'calm' };
}

function renderExplore(){
  const el = $('#screen-explore');
  if(!S.profile.safe.length){
    el.innerHTML = `<div class="card"><div class="empty">
      <b>Add your safe foods first</b>
      <p class="lede">Suggestions are built outward from what you already eat.</p>
      <button class="btn primary" onclick="go('foods')">Add them</button></div></div>`;
    return;
  }

  const pool = suggestions(80);
  const cats = [...new Set(pool.map(o => o.food.c))];
  const filtered = exploreCat === 'all' ? pool : pool.filter(o => o.food.c === exploreCat);
  const list = filtered.slice(0, exploreLimit);
  const more = filtered.length - list.length;

  el.innerHTML = `
    <div class="card flat">
      <h3>Built out from what you already eat</h3>
      <p class="lede">Each of these shares something real with a safe food. The
      closest matches are first — they're the smallest steps, not the healthiest picks.</p>
    </div>

    <div class="chip-grid">
      <button class="chip cat${exploreCat==='all'?' on':''}" onclick="setCat('all')">Everything</button>
      ${cats.map(c => `<button class="chip cat${exploreCat===c?' on':''}" onclick="setCat('${c}')">${CATEGORY_LABEL[c]}</button>`).join('')}
    </div>

    <div class="food-list">
      ${list.length ? list.map(o => {
        const st = rec(o.food.n).status, sz = stepSize(o.score);
        return `<button class="food-row" onclick="openFood('${esc(o.food.n)}')">
          <div class="nm"><b>${esc(o.food.n)}</b>
            <small>like ${esc(o.from)} — ${esc(o.why.slice(0,2).join(', ') || 'a close match')}</small></div>
          ${st === 'working' ? '<span class="badge warm">in progress</span>'
            : `<span class="badge ${sz.c}">${sz.l}</span>`}
        </button>`;
      }).join('')
      : `<div class="empty"><b>Nothing left in this group</b>
         <p class="lede">Try another category, or add more safe foods so the engine has more to work from.</p></div>`}
    </div>

    ${more > 0 ? `<button class="btn ghost full" onclick="showMore()">
      Show ${Math.min(more, 15)} more</button>
      <p class="hint" style="text-align:center">Steps get bigger further down the list.</p>` : ''}`;
}
function setCat(c){ exploreCat = c; exploreLimit = 15; renderExplore(); }
function showMore(){ exploreLimit += 15; renderExplore(); }

/* ---------------- MY FOODS ---------------- */
function renderFoods(){
  const el = $('#screen-foods');
  const wk = working(), pk = S.profile.safe, pr = Object.keys(S.foods).filter(isParked);

  const rows = names => names.map(n => {
    const r = rec(n);
    return `<button class="food-row" onclick="openFood('${esc(n)}')">
      <div class="nm"><b>${esc(n)}</b>
        <small>${r.tries ? `${r.tries} ${r.tries===1?'try':'tries'}${r.last ? ` · last ${daysAgo(r.last)===0?'today':daysAgo(r.last)+'d ago'}`:''}` : 'not started'}</small></div>
      <div class="pips">${LADDER.map((_,i) => `<i class="pip${i < r.step ? ' on':''}"></i>`).join('')}</div>
    </button>`;
  }).join('');

  el.innerHTML = `
    <div class="section-head"><h2>In progress</h2>
      <span class="hint">${wk.length}</span></div>
    <div class="food-list">${wk.length ? rows(wk)
      : `<div class="empty"><b>Nothing in progress</b>
         <p class="lede">Pick something from Explore when you're ready.</p>
         <button class="btn primary" onclick="go('explore')">Explore</button></div>`}</div>

    <div class="section-head"><h2>Safe foods</h2><span class="hint">${pk.length}</span></div>
    <p class="hint" style="padding:0 2px">The foundation. Add freely — a bigger
    base means better suggestions.</p>
    <div class="food-list">
      ${pk.map(n => `<button class="food-row" onclick="openFood('${esc(n)}')">
        <div class="nm"><b>${esc(n)}</b><small>safe</small></div>
        <span class="badge">in my circle</span></button>`).join('')}
    </div>
    <div class="row-btns">
      <button class="btn ghost" onclick="openAddSafe()">Add safe foods</button>
      <button class="btn ghost" onclick="openAddCustom()">Create a food</button>
    </div>

    ${pr.length ? `<div class="section-head"><h2>Set aside</h2><span class="hint">${pr.length}</span></div>
      <p class="hint" style="padding:0 2px">Hidden from suggestions. Nothing wrong with leaving them here.</p>
      <div class="food-list">${pr.map(n => `<button class="food-row" onclick="openFood('${esc(n)}')">
        <div class="nm"><b>${esc(n)}</b><small>set aside</small></div>
        <span class="badge calm">paused</span></button>`).join('')}</div>` : ''}`;
}

/* ---------------- food detail sheet ---------------- */
function openFood(n){
  const f = byName(n); if(!f) return;
  const r = rec(n);
  const safe = isSafe(n);
  const sim = S.profile.safe.length && !safe
    ? S.profile.safe.map(byName).filter(Boolean)
        .map(s => ({ ...similarity(s, f), from:s.n })).sort((a,b) => b.score - a.score)[0]
    : null;
  const hist = S.logs.filter(l => l.food === n)
    .sort((a,b) => new Date(b.date) - new Date(a.date)).slice(0,5);

  openSheet(`
    <h2>${esc(f.n)}</h2>
    <p class="hint">${[f.t.join(' · '), TAG_LABEL.w[f.w], f.p[0]].filter(Boolean).join(' · ')}</p>

    ${sim && sim.why.length ? `<div class="sheet-sec">
      <p class="why">Closest to <b>${esc(sim.from)}</b> — ${esc(sim.why.join(', '))}.</p>
    </div>` : ''}

    ${safe ? `<div class="sheet-sec">
        <span class="badge">in my circle</span>
        <p class="lede">This is one of your safe foods. It anchors suggestions for
        everything else.</p>
        <button class="btn ghost full" onclick="unsafe('${esc(n)}')">Remove from safe foods</button>
      </div>`
    : `<div class="sheet-sec">
        <span class="eyebrow">The ladder — tap any rung you've reached</span>
        <div class="ladder">
          ${LADDER.map(l => `<button class="rung${l.n <= r.step ? ' done':''}${l.n === r.step+1 ? ' current':''}"
            onclick="setStep('${esc(n)}',${l.n})">
            <span class="dot"></span><span>${l.t}</span></button>`).join('')}
        </div>
        <p class="hint">${r.tries < 8
          ? `${r.tries} ${r.tries===1?'try':'tries'} so far. Most foods need 10 or more
             repeats before they stop feeling new — repeating a rung is progress, not a stall.`
          : `${r.tries} tries. You've put in real reps on this one.`}</p>
      </div>

      <div class="sheet-sec">
        <button class="btn primary full" onclick="closeSheet();openLog('${esc(n)}')">Log a try</button>
        <div class="row-btns">
          <button class="btn ghost" onclick="setTarget('${esc(n)}')">Make this my focus</button>
          ${isParked(n)
            ? `<button class="btn ghost" onclick="unpark('${esc(n)}')">Put back in rotation</button>`
            : `<button class="btn ghost" onclick="park('${esc(n)}')">Set aside</button>`}
        </div>
        ${r.step >= STEP_COUNT ? `<button class="btn warm full" onclick="graduate('${esc(n)}')">
          Add to my safe foods</button>` : ''}
      </div>`}

    ${hist.length ? `<div class="sheet-sec">
      <span class="eyebrow">Last few tries</span>
      <div class="hist">${hist.map(l => `<div class="hist-row">
        <span class="d">${new Date(l.date).toLocaleDateString(undefined,{month:'short',day:'numeric'})}</span>
        <span class="b"><b>Rung ${l.step} — ${LADDER[l.step-1].t}</b>
        <span>${l.before!=null&&l.after!=null ? `nerves ${l.before} → ${l.after}` : ''}${
          l.reaction&&l.reaction.length ? ` · ${esc(l.reaction.join(', '))}` : ''}${
          l.note ? ` · "${esc(l.note)}"` : ''}</span></span>
      </div>`).join('')}</div></div>` : ''}

    <button class="btn ghost full" style="margin-top:14px" data-close>Close</button>`);
}

function setStep(n, step){
  const r = rec(n);
  r.step = r.step === step ? step - 1 : step;
  if(r.status === 'none') r.status = 'working';
  save(); openFood(n);
}
function setTarget(n){ S.target = n; rec(n).status = 'working'; save(); closeSheet(); go('today'); toast('Focus set'); }
function park(n){ rec(n).status = 'parked'; if(S.target===n) S.target=null; save(); closeSheet(); renderAll(); toast('Set aside — no pressure'); }
function unpark(n){ rec(n).status = 'working'; save(); closeSheet(); renderAll(); }
function graduate(n){
  if(!S.profile.safe.includes(n)) S.profile.safe.push(n);
  rec(n).status = 'safe'; rec(n).step = STEP_COUNT;
  if(S.target === n) S.target = null;
  save(); closeSheet(); renderAll();
  toast(`${n} is in your circle. That's one more thing you can eat.`);
}
function unsafe(n){
  S.profile.safe = S.profile.safe.filter(x => x !== n);
  rec(n).status = 'working';
  save(); closeSheet(); renderAll();
}

/* ---------------- log a try ---------------- */
let logDraft = null;

function openLog(n){
  if(!n){
    const opts = working().concat(suggestions(10).map(o => o.food.n));
    if(!opts.length){ go('explore'); return toast('Pick a food to work on first'); }
    return openSheet(`<h2>What did you try?</h2>
      <div class="food-list" style="margin-top:14px">
        ${[...new Set(opts)].map(x => `<button class="food-row" onclick="closeSheet();openLog('${esc(x)}')">
          <div class="nm"><b>${esc(x)}</b></div></button>`).join('')}
      </div>
      <button class="btn ghost full" style="margin-top:14px" data-close>Cancel</button>`);
  }

  const r = rec(n);
  logDraft = { food:n, step:Math.min(r.step+1, STEP_COUNT), before:null, after:null,
               reaction:[], again:null, note:'' };

  openSheet(`
    <h2>${esc(n)}</h2>
    <p class="hint">Whatever happened here counts. Stopping early counts.</p>

    <div class="sheet-sec">
      <span class="eyebrow">How far did you get?</span>
      <div class="ladder" id="logLadder">
        ${LADDER.map(l => `<button class="rung${l.n === logDraft.step ? ' current':''}" data-step="${l.n}">
          <span class="dot"></span><span>${l.t}</span></button>`).join('')}
      </div>
    </div>

    <div class="sheet-sec">
      <span class="eyebrow">Nerves before</span>
      <div class="scale" data-scale="before">
        ${[1,2,3,4,5].map(v => `<button data-v="${v}">${['🙂','😐','😟','😰','😱'][v-1]}</button>`).join('')}
      </div>
      <div class="scale-ends"><span>fine</span><span>awful</span></div>
    </div>

    <div class="sheet-sec">
      <span class="eyebrow">Nerves after</span>
      <div class="scale" data-scale="after">
        ${[1,2,3,4,5].map(v => `<button data-v="${v}">${['🙂','😐','😟','😰','😱'][v-1]}</button>`).join('')}
      </div>
      <div class="scale-ends"><span>fine</span><span>awful</span></div>
    </div>

    <div class="sheet-sec">
      <span class="eyebrow">What stood out? (optional)</span>
      <div class="chip-grid" id="logReact">
        ${REACTIONS.map(x => `<button class="chip" data-r="${x}">${x}</button>`).join('')}
      </div>
    </div>

    <div class="sheet-sec">
      <span class="eyebrow">Would you try it again?</span>
      <div class="opt-list" id="logAgain">
        <button class="opt" data-a="yes"><b>Yeah, I could do that again</b></button>
        <button class="opt" data-a="maybe"><b>Maybe, not soon</b></button>
        <button class="opt" data-a="no"><b>No. Hated it.</b><span>Still counts. Still logged.</span></button>
      </div>
    </div>

    <div class="sheet-sec">
      <label class="fld">Anything else? (optional)
        <textarea id="logNote" placeholder="e.g. the smell was the hard part, not the taste"></textarea></label>
    </div>

    <button class="btn primary full" onclick="saveLog()">Save this try</button>
    <button class="btn ghost full" style="margin-top:9px" data-close>Cancel</button>`);

  $('#logLadder').addEventListener('click', e => {
    const b = e.target.closest('[data-step]'); if(!b) return;
    logDraft.step = +b.dataset.step;
    $$('#logLadder .rung').forEach(x => x.classList.toggle('current', x === b));
  });
  $$('[data-scale]').forEach(sc => sc.addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if(!b) return;
    logDraft[sc.dataset.scale] = +b.dataset.v;
    $$('button', sc).forEach(x => x.classList.toggle('on', x === b));
  }));
  $('#logReact').addEventListener('click', e => {
    const b = e.target.closest('[data-r]'); if(!b) return;
    const v = b.dataset.r, i = logDraft.reaction.indexOf(v);
    i < 0 ? logDraft.reaction.push(v) : logDraft.reaction.splice(i, 1);
    b.classList.toggle('on');
  });
  $('#logAgain').addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if(!b) return;
    logDraft.again = b.dataset.a;
    $$('#logAgain .opt').forEach(x => x.classList.toggle('on', x === b));
  });
}

function saveLog(){
  if(!logDraft) return;
  logDraft.note = ($('#logNote') && $('#logNote').value.trim()) || '';
  const n = logDraft.food, r = rec(n);
  const climbed = logDraft.step > r.step;

  S.logs.push({ ...logDraft, id:Date.now(), date:new Date().toISOString() });
  r.tries++;
  r.last = new Date().toISOString();
  r.step = Math.max(r.step, logDraft.step);
  if(r.status === 'none' || !r.status) r.status = 'working';
  if(logDraft.again === 'no' && logDraft.step <= 2) r.tough = (r.tough || 0) + 1;
  save();
  closeSheet();

  const calmer = logDraft.before != null && logDraft.after != null && logDraft.after < logDraft.before;
  let msg;
  if(r.step >= STEP_COUNT && logDraft.again === 'yes') msg = `You ate it. Want it in your circle? Open ${n}.`;
  else if(climbed) msg = `Rung ${r.step}. You moved up.`;
  else if(calmer)  msg = `Less nerves after than before. That's the whole mechanism working.`;
  else             msg = `Logged. You did the hard part by trying.`;

  renderAll();
  toast(msg);
  logDraft = null;
}

/* ---------------- PROGRESS ---------------- */
function renderProgress(){
  const el = $('#screen-progress');
  const logs = S.logs;
  const grown = Object.keys(S.foods).filter(n => S.foods[n].status === 'safe'
    && !isSeedSafeOnly(n)).length;
  const distinct = new Set(logs.map(l => l.food)).size;
  const swallowed = new Set(logs.filter(l => l.step >= 8).map(l => l.food)).size;

  // anxiety: does it drop within a session?
  const pairs = logs.filter(l => l.before != null && l.after != null);
  const dropped = pairs.filter(l => l.after < l.before).length;
  const dropPct = pairs.length ? Math.round(dropped / pairs.length * 100) : null;

  el.innerHTML = `
    <div class="card">
      <span class="eyebrow">Foods you can eat now that you couldn't before</span>
      <div class="hero-num">${grown}</div>
      <p class="lede">Counted only when you moved a food into your circle yourself.</p>
    </div>

    <div class="stat-row">
      <div class="stat"><div class="v">${logs.length}</div><div class="l">tries logged</div></div>
      <div class="stat"><div class="v">${distinct}</div><div class="l">foods approached</div></div>
      <div class="stat"><div class="v">${swallowed}</div><div class="l">foods tasted</div></div>
    </div>

    ${dropPct != null && pairs.length >= 3 ? `<div class="card flat">
      <h3>Nerves dropped in ${dropPct}% of tries</h3>
      <p class="lede">Across ${pairs.length} logged tries, the feeling after was
      lower than the feeling before. That drop is the thing exposure actually
      trains — more than whether you liked the food.</p>
    </div>` : ''}

    ${heatmapCard()}
    ${repeatCard()}

    <div class="section-head"><h2>Everything you've tried</h2></div>
    <div class="card">
      ${logs.length ? `<div class="hist">${
        logs.slice().sort((a,b) => new Date(b.date) - new Date(a.date)).slice(0,25).map(l => `
        <div class="hist-row">
          <span class="d">${new Date(l.date).toLocaleDateString(undefined,{month:'short',day:'numeric'})}</span>
          <span class="b"><b>${esc(l.food)}</b>
          <span>rung ${l.step} — ${LADDER[l.step-1].t}${
            l.again === 'no' ? ' · didn’t like it, still counted' : ''}</span></span>
        </div>`).join('')}</div>`
      : `<div class="empty"><b>Nothing logged yet</b>
         <p class="lede">The first entry is the hardest one.</p></div>`}
    </div>`;

  $$('.heat i').forEach(c => c.addEventListener('click', () =>
    toast(`${c.dataset.d}: ${c.dataset.c} ${c.dataset.c === '1' ? 'try' : 'tries'}`)));
}

function isSeedSafeOnly(n){
  // safe foods chosen during onboarding don't count as "grown"
  return !S.logs.some(l => l.food === n);
}

/* 12-week calendar heatmap. Sequential, single hue, light -> dark.
   Legend below; every cell is tappable for its exact count. */
function heatmapCard(){
  const DAYS = 84, counts = {};
  S.logs.forEach(l => { const k = l.date.slice(0,10); counts[k] = (counts[k]||0)+1; });

  const cells = [];
  const end = new Date(); end.setHours(0,0,0,0);
  const start = new Date(end); start.setDate(end.getDate() - (DAYS - 1));
  start.setDate(start.getDate() - start.getDay()); // align to week rows

  for(let d = new Date(start); d <= end; d.setDate(d.getDate()+1)){
    const k = todayKey(d), c = counts[k] || 0;
    const v = c === 0 ? 0 : c === 1 ? 1 : c === 2 ? 2 : c <= 4 ? 3 : 4;
    cells.push(`<i data-v="${v}" data-d="${d.toLocaleDateString(undefined,{month:'short',day:'numeric'})}" data-c="${c}"></i>`);
  }

  const active = Object.keys(counts).length;
  return `<div class="card">
    <div class="card-head"><h3>Last 12 weeks</h3>
      <span class="hint">${active} ${active===1?'day':'days'} with a try</span></div>
    <div class="heat">${cells.join('')}</div>
    <div class="heat-key"><span>none</span>
      ${[0,1,2,3,4].map(v => `<i style="background:var(--ramp-${v})"></i>`).join('')}
      <span>more</span></div>
    <p class="hint">Gaps are expected. This is not a streak — nothing breaks.</p>
  </div>`;
}

function repeatCard(){
  const w = working().filter(n => rec(n).tries > 0)
    .sort((a,b) => rec(b).tries - rec(a).tries).slice(0, 5);
  if(!w.length) return '';
  return `<div class="card">
    <div class="card-head"><h3>Reps per food</h3></div>
    <p class="lede">Familiarity comes from repetition, not from one brave day.
    Ten-plus exposures is normal before a food stops feeling foreign.</p>
    <div class="food-list" style="margin-top:2px">
      ${w.map(n => `<button class="food-row" onclick="openFood('${esc(n)}')">
        <div class="nm"><b>${esc(n)}</b><small>rung ${rec(n).step} of ${STEP_COUNT}</small></div>
        <span class="badge">${rec(n).tries}×</span></button>`).join('')}
    </div>
  </div>`;
}

/* ---------------- add foods ---------------- */
function openAddSafe(){
  const pick = new Set(S.profile.safe);
  const draw = (q='') => {
    const list = allFoods().filter(f => !q || f.n.toLowerCase().includes(q.toLowerCase()));
    const g = {}; list.forEach(f => (g[f.c] = g[f.c]||[]).push(f));
    $('#asGrid').innerHTML = Object.keys(g).map(c => `
      <div style="width:100%;margin:8px 0 -2px"><span class="eyebrow">${CATEGORY_LABEL[c]}</span></div>
      ${g[c].map(f => `<button class="chip${pick.has(f.n)?' on':''}" data-food="${esc(f.n)}">${esc(f.n)}</button>`).join('')}`).join('');
  };

  openSheet(`<h2>Safe foods</h2>
    <p class="hint">Tap anything you eat comfortably. More here = better suggestions.</p>
    <input type="search" id="asSearch" class="search" style="margin:14px 0" placeholder="Search…" autocomplete="off">
    <div class="chip-grid" id="asGrid"></div>
    <div style="position:sticky;bottom:0;padding:14px 0;background:linear-gradient(transparent,var(--bg) 30%)">
      <button class="btn primary full" id="asSave">Save</button></div>`);

  draw();
  $('#asSearch').addEventListener('input', e => draw(e.target.value));
  $('#asGrid').addEventListener('click', e => {
    const b = e.target.closest('[data-food]'); if(!b) return;
    const n = b.dataset.food;
    pick.has(n) ? pick.delete(n) : pick.add(n);
    b.classList.toggle('on');
  });
  $('#asSave').addEventListener('click', () => {
    S.profile.safe = [...pick];
    S.profile.safe.forEach(n => { rec(n).status = 'safe'; rec(n).step = STEP_COUNT; });
    Object.keys(S.foods).forEach(n => {
      if(S.foods[n].status === 'safe' && !pick.has(n)) S.foods[n].status = 'working';
    });
    save(); closeSheet(); renderAll(); toast('Saved');
  });
}

function openAddCustom(){
  const sel = { t:[], p:[], f:[], k:[], w:'moist', m:'pieces' };
  const grp = (key, multi) => TAGS[key].map(v =>
    `<button class="chip" data-k="${key}" data-v="${v}">${v}</button>`).join('');

  openSheet(`<h2>Create a food</h2>
    <p class="hint">For something the dining hall makes, or a brand that matters.
    Tag how it feels — that's what the matching runs on.</p>

    <div class="sheet-sec"><label class="fld">Name
      <input class="search" id="cfName" placeholder="e.g. Marketplace chicken bowl" autocomplete="off"></label></div>

    <div class="sheet-sec"><span class="eyebrow">Texture (pick any)</span>
      <div class="chip-grid" data-grp>${grp('t')}</div></div>
    <div class="sheet-sec"><span class="eyebrow">Temperature</span>
      <div class="chip-grid" data-grp>${grp('p')}</div></div>
    <div class="sheet-sec"><span class="eyebrow">Flavour</span>
      <div class="chip-grid" data-grp>${grp('f')}</div></div>
    <div class="sheet-sec"><span class="eyebrow">Colour</span>
      <div class="chip-grid" data-grp>${grp('k')}</div></div>
    <div class="sheet-sec"><span class="eyebrow">How wet is it?</span>
      <div class="chip-grid" data-single="w">${TAGS.w.map(v =>
        `<button class="chip${v==='moist'?' on':''}" data-v="${v}">${TAG_LABEL.w[v]}</button>`).join('')}</div></div>
    <div class="sheet-sec"><span class="eyebrow">What form?</span>
      <div class="chip-grid" data-single="m">${TAGS.m.map(v =>
        `<button class="chip${v==='pieces'?' on':''}" data-v="${v}">${TAG_LABEL.m[v]}</button>`).join('')}</div></div>

    <div class="sheet-sec">
      <div class="toggle"><span class="tl">I already eat this comfortably
        <small>Adds it straight to your safe foods</small></span>
        <span class="sw" id="cfSafe"></span></div>
    </div>

    <button class="btn primary full" id="cfSave">Add food</button>
    <button class="btn ghost full" style="margin-top:9px" data-close>Cancel</button>`);

  $$('[data-grp]').forEach(g => g.addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if(!b) return;
    const k = b.dataset.k, v = b.dataset.v, i = sel[k].indexOf(v);
    i < 0 ? sel[k].push(v) : sel[k].splice(i, 1);
    b.classList.toggle('on');
  }));
  $$('[data-single]').forEach(g => g.addEventListener('click', e => {
    const b = e.target.closest('[data-v]'); if(!b) return;
    sel[g.dataset.single] = b.dataset.v;
    $$('.chip', g).forEach(x => x.classList.toggle('on', x === b));
  }));
  let cfSafe = false;
  $('#cfSafe').addEventListener('click', e => {
    cfSafe = !cfSafe; e.currentTarget.classList.toggle('on', cfSafe);
  });

  $('#cfSave').addEventListener('click', () => {
    const name = $('#cfName').value.trim();
    if(!name) return toast('Give it a name');
    if(byName(name)) return toast('You already have a food with that name');
    if(!sel.t.length) return toast('Pick at least one texture — that drives the matching');
    if(!sel.p.length) sel.p = ['room'];
    if(!sel.f.length) sel.f = ['bland'];
    if(!sel.k.length) sel.k = ['beige'];

    S.customFoods.push({ n:name, c:'custom', ...sel, seed:false });
    if(cfSafe){ S.profile.safe.push(name); rec(name).status = 'safe'; rec(name).step = STEP_COUNT; }
    save(); closeSheet(); renderAll(); toast(`${name} added`);
  });
}

/* ---------------- settings ---------------- */
function openSettings(){
  const p = S.profile;
  const B = { t:'Texture', smell:'Smell', k:'How it looks', f:'Taste',
              m:'Mixing', new:"That it's new" };

  openSheet(`<h2>Settings</h2>

    <div class="sheet-sec">
      <span class="eyebrow">Matching</span>
      <div class="opt-list">
        ${Object.keys(B).map(k => `<button class="opt${p.barrier===k?' on':''}" data-set-barrier="${k}">
          <b>${B[k]}</b><span>${k===p.barrier?'Weighted hardest in suggestions right now':'Switch to this'}</span></button>`).join('')}
      </div>
    </div>

    <div class="sheet-sec">
      <span class="eyebrow">Filters</span>
      <div class="toggle"><span class="tl">Hide mixed foods
        <small>Anything where things are stirred together</small></span>
        <span class="sw${p.noMixed?' on':''}" data-tog="noMixed"></span></div>
      <div class="toggle"><span class="tl">Hide saucy foods
        <small>Keeps wet, coated things out of suggestions</small></span>
        <span class="sw${p.noSaucy?' on':''}" data-tog="noSaucy"></span></div>
    </div>

    <div class="sheet-sec">
      <span class="eyebrow">Your data</span>
      <p class="hint">Everything is stored on this phone only — there's no account
      and no server. Clearing your browser data for this site erases it, so export
      a backup now and then.</p>
      <button class="btn ghost full" onclick="exportData()">Export a backup file</button>
      <label class="btn ghost full" style="margin-top:9px">Restore from backup
        <input type="file" accept="application/json" id="impFile" hidden></label>
      <button class="btn ghost full" style="margin-top:9px;color:var(--warm)" onclick="resetAll()">Erase everything</button>
    </div>

    <div class="sheet-sec">
      <span class="eyebrow">Worth saying</span>
      <p class="hint">This is a self-tracking tool, not treatment. ARFID can quietly
      cause nutritional gaps even when you feel fine. If you can, a dietitian who
      knows ARFID specifically — through your student health centre — makes this
      kind of exposure work go considerably faster, and they can check the things
      an app can't see. Bring these logs; they're exactly what a clinician wants.</p>
    </div>

    <button class="btn ghost full" data-close>Close</button>`);

  $$('[data-set-barrier]').forEach(b => b.addEventListener('click', () => {
    S.profile.barrier = b.dataset.setBarrier; save(); openSettings(); toast('Suggestions re-ranked');
  }));
  $$('[data-tog]').forEach(sw => sw.addEventListener('click', () => {
    const k = sw.dataset.tog;
    S.profile[k] = !S.profile[k]; sw.classList.toggle('on', S.profile[k]); save();
  }));
  $('#impFile').addEventListener('change', e => {
    const file = e.target.files[0]; if(!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      try{
        const d = JSON.parse(fr.result);
        if(!d.profile) throw new Error('not a Bite by Bite backup');
        S = Object.assign(blank(), d); save(); closeSheet(); renderAll(); toast('Backup restored');
      }catch(err){ toast('That file did not look like a backup'); }
    };
    fr.readAsText(file);
  });
}

async function exportData(){
  const json = JSON.stringify(S, null, 2);
  const name = `plate-backup-${todayKey()}.json`;

  // On iOS this opens the share sheet, so the file can go straight into Files /
  // iCloud Drive. A plain download on a phone is easy to lose.
  try{
    const file = new File([json], name, { type:'application/json' });
    if(navigator.canShare && navigator.canShare({ files:[file] })){
      await navigator.share({ files:[file], title:'Plate backup' });
      S.lastBackup = new Date().toISOString(); save();
      closeSheet(); renderAll();
      toast('Backed up. Save it in Files or iCloud Drive.');
      return;
    }
  }catch(e){
    if(e && e.name === 'AbortError') return;   // she tapped cancel
  }

  const blob = new Blob([json], { type:'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  S.lastBackup = new Date().toISOString(); save();
  renderAll();
  toast('Backup saved — keep it somewhere you will find it');
}

function resetAll(){
  if(!confirm('Erase all your foods, logs and progress? This cannot be undone.')) return;
  localStorage.removeItem(KEY);
  S = blank(); obStep = 0; obPicked = new Set();
  closeSheet(); location.reload();
}

/* ---------------- boot ---------------- */
async function boot(){
  requestPersistence();

  // localStorage came back empty — check the mirror before assuming this is a
  // first run, otherwise an eviction silently looks like a fresh install.
  if(!S.onboarded && !S.logs.length){
    const mirror = await idbGet();
    if(mirror && (mirror.onboarded || (mirror.logs || []).length)){
      S = Object.assign(blank(), mirror);
      save();
      recovered = true;
    }
  }

  if(S.onboarded){
    $('#app').classList.remove('hidden');
    go('today');
    if(recovered) toast('Your data was restored from this phone\u2019s backup copy');
  }else{
    initOnboarding();
  }

  // Menu loads after the UI is up; the screen re-renders when it arrives.
  loadMenu().then(m => { if(m && S.onboarded && current === 'today') renderToday(); });
}
let recovered = false;
boot();

if('serviceWorker' in navigator){
  window.addEventListener('load', () =>
    navigator.serviceWorker.register('sw.js').catch(() => {}));
}
