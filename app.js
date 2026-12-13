// Offline flashcard app. Decks are Anki-style tab-separated .txt files listed in decks/manifest.json.
// Review progress and cards added in the app are stored in this device's localStorage.

const LS_PROGRESS = 'fc_progress_v1';
const LS_LOCAL = 'fc_local_cards_v1';
const DAY = 86400000;
const LS_NEWTODAY = 'fc_new_today_v1';
// Study settings
const NEW_PER_DAY = 50;                          // max new cards per day, across all decks together
const EXAM = new Date(2027, 1, 8);               // exam day (8 Feb 2027, local time; months count from 0)
const LAST_REVIEW_WINDOW = [1, 6];               // capped cards come back 1–6 Feb (spread out, not all on one day)

let decks = {};            // name -> [card]
let progress = load(LS_PROGRESS, {});
let localCards = load(LS_LOCAL, []);
// Cards already scheduled after the last-review window (from before the exam cap existed) get pulled back.
(() => {
  const end = new Date(EXAM.getFullYear(), EXAM.getMonth(), LAST_REVIEW_WINDOW[1], 20).getTime();
  let changed = false;
  for (const p of Object.values(progress)) if (p.due > end && Date.now() < EXAM.getTime()) { p.due = capToExam(p.due); changed = true; }
  if (changed) save(LS_PROGRESS, progress);
})();
let queue = [], current = null, currentDeck = null, cram = false;

const $ = (id) => document.getElementById(id);
function load(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }
function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }

function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return 'c' + (h >>> 0).toString(36); }

// ---- Parse Anki "notes in plain text" format ----
function parseDeckFile(text, fileName) {
  let name = fileName.replace(/\.txt$/, ''), sep = '\t';
  let cols = ['Front', 'Back', 'Source', 'Tags'];
  const cards = [];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    if (raw.startsWith('#')) {
      const [k, ...rest] = raw.slice(1).split(':'); const v = rest.join(':');
      if (k === 'deck') name = v.trim();
      if (k === 'separator') sep = { tab: '\t', comma: ',', semicolon: ';', pipe: '|' }[v.trim()] ?? v;
      if (k === 'columns') cols = v.split(sep).map(s => s.trim());
      continue;
    }
    const parts = raw.split(sep), get = (c) => parts[cols.indexOf(c)] ?? '';
    const front = get('Front') || parts[0], back = get('Back') || parts[1] || '';
    if (!front) continue;
    cards.push({ id: hash(name + '|' + front), front, back, source: get('Source'), deck: name });
  }
  return { name, cards };
}

async function loadDecks() {
  decks = {};
  try {
    const files = await (await fetch('decks/manifest.json', { cache: 'no-cache' })).json();
    // Fetch all decks at once (not one after another) so a slow connection doesn't add up.
    const loaded = await Promise.all(files.map(async (f) => {
      try {
        const r = await fetch('decks/' + encodeURIComponent(f), { cache: 'no-cache' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return parseDeckFile(await r.text(), f);
      } catch (e) { console.warn('Could not load', f, e); return null; }
    }));
    for (const d of loaded) if (d) (decks[d.name] ||= []).push(...d.cards);
  } catch (e) { console.warn('No manifest', e); }
  for (const c of localCards) (decks[c.deck] ||= []).push(c);
  renderDecks();
}

// ---- Scheduling (simplified SM-2) ----
function isDue(c) { const p = progress[c.id]; return !!p && p.due <= Date.now(); }
function isNewCard(c) { return !progress[c.id]; }
function todayKey() { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; }
function newLeftToday() {
  const t = load(LS_NEWTODAY, {});
  return Math.max(0, NEW_PER_DAY - (t.day === todayKey() ? t.count : 0));
}
function countNewSeen() {
  const t = load(LS_NEWTODAY, {}), day = todayKey();
  save(LS_NEWTODAY, { day, count: (t.day === day ? t.count : 0) + 1 });
}
// Never schedule a card after the exam: anything that would land in the last week or later
// comes back at a random time between 1 and 6 Feb instead.
function capToExam(due) {
  const now = Date.now(), y = EXAM.getFullYear(), m = EXAM.getMonth();
  const start = new Date(y, m, LAST_REVIEW_WINDOW[0], 8).getTime();
  const end = new Date(y, m, LAST_REVIEW_WINDOW[1], 20).getTime();
  if (now >= EXAM.getTime() || due <= start) return due;
  if (now >= start) return Math.min(due, end > now ? now + Math.random() * (end - now) : EXAM.getTime() - DAY / 2);
  return start + Math.random() * (end - start);
}
function grade(c, g) {
  if (isNewCard(c)) countNewSeen();
  const p = progress[c.id] || { ivl: 0, ease: 2.5, reps: 0 };
  if (g === 0) { p.reps = 0; p.ivl = 0; p.ease = Math.max(1.3, p.ease - 0.2); p.due = Date.now() + 60000; }
  else {
    if (g === 1) p.ease = Math.max(1.3, p.ease - 0.15);
    if (g === 3) p.ease += 0.15;
    if (p.reps === 0) p.ivl = g === 1 ? 0.5 : g === 2 ? 1 : 4;
    else if (p.reps === 1 && p.ivl < 3) p.ivl = g === 1 ? 1 : g === 2 ? 3 : 6;
    else p.ivl = Math.round(p.ivl * (g === 1 ? 1.2 : g === 2 ? p.ease : p.ease * 1.3));
    p.reps++; p.due = capToExam(Date.now() + p.ivl * DAY);
  }
  progress[c.id] = p; save(LS_PROGRESS, progress);
  return g === 0; // requeue in this session
}

// ---- Views ----
function show(view) {
  for (const v of ['deckView', 'studyView', 'addView']) $(v).hidden = v !== view;
  $('homeBtn').hidden = view === 'deckView';
  if (view === 'deckView') $('title').textContent = 'Flashcards';
}

function renderDecks() {
  const list = $('deckList'); list.innerHTML = '';
  const names = Object.keys(decks).sort();
  if (!names.length) list.innerHTML = '<p class="hint">No decks found.</p>';
  for (const n of names) {
    const cs = decks[n], due = cs.filter(isDue).length, isNew = cs.filter(isNewCard).length;
    const newNow = Math.min(isNew, newLeftToday());
    const el = document.createElement('div'); el.className = 'deck';
    el.innerHTML = `<span class="name"></span><span class="counts"><b>${due}</b> due · ${newNow} new today (${isNew} unseen) · ${cs.length}</span>`;
    el.querySelector('.name').textContent = n.replace(/^Pharmacology /, '');
    el.onclick = () => startStudy(n, false);
    list.appendChild(el);
  }
  $('deckNames').innerHTML = names.map(n => `<option value="${n.replace(/"/g, '&quot;')}">`).join('');
  show('deckView');
}

function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }

function startStudy(name, all) {
  currentDeck = name; cram = all;
  if (all) queue = shuffle(decks[name].slice());
  else {
    const fresh = shuffle(decks[name].filter(isNewCard)).slice(0, newLeftToday());
    queue = shuffle([...decks[name].filter(isDue), ...fresh]);
  }
  $('title').textContent = name.replace(/^Pharmacology /, '');
  show('studyView'); next();
}

function next() {
  current = queue.shift();
  const empty = !current;
  $('card').hidden = empty; $('showBtn').hidden = empty; $('grades').hidden = true; $('done').hidden = !empty;
  $('progress').textContent = empty ? '' : `${queue.length + 1} left${cram ? ' (reviewing all)' : ''}`;
  if (empty) return;
  $('front').innerHTML = current.front;
  $('back').innerHTML = current.back; $('back').hidden = true;
  $('source').textContent = current.source || ''; $('source').hidden = true;
}

function reveal() { $('back').hidden = false; $('source').hidden = !current.source; $('showBtn').hidden = true; $('grades').hidden = false; }

$('showBtn').onclick = reveal;
$('grades').onclick = (e) => {
  const g = e.target.dataset.g; if (g === undefined || !current) return;
  if (grade(current, +g)) queue.splice(Math.min(queue.length, 3), 0, current);
  next();
};
$('cramBtn').onclick = () => startStudy(currentDeck, true);
$('homeBtn').onclick = () => renderDecks();
document.addEventListener('keydown', (e) => {
  if ($('studyView').hidden || !current) return;
  if (e.key === ' ' && $('grades').hidden) { e.preventDefault(); reveal(); }
  else if (!$('grades').hidden && '1234'.includes(e.key)) { $('grades').querySelector(`[data-g="${+e.key - 1}"]`).click(); }
});

// ---- Add cards ----
$('addBtn').onclick = () => { $('title').textContent = 'Add card'; show('addView'); $('addFront').focus(); };
$('cancelAdd').onclick = () => renderDecks();
$('saveCard').onclick = () => {
  const deck = $('addDeck').value.trim(), front = $('addFront').value.trim(), back = $('addBack').value.trim();
  if (!deck || !front || !back) { alert('Deck, front and back are required.'); return; }
  const clean = (s) => s.replace(/\t/g, ' ').replace(/\r?\n/g, '<br>');
  const c = { id: hash(deck + '|' + clean(front)), front: clean(front), back: clean(back), source: clean($('addSource').value.trim()), deck, local: true };
  localCards.push(c); save(LS_LOCAL, localCards);
  (decks[deck] ||= []).push(c);
  $('addFront').value = ''; $('addBack').value = ''; $('addSource').value = '';
  $('addFront').focus();
};

$('exportBtn').onclick = () => {
  if (!localCards.length) { alert('You have not added any cards in the app yet.'); return; }
  const byDeck = {};
  for (const c of localCards) (byDeck[c.deck] ||= []).push(c);
  for (const [deck, cs] of Object.entries(byDeck)) {
    const lines = ['#separator:tab', '#html:true', '#columns:Front\tBack\tSource\tTags', '#tags column:4', '#deck:' + deck,
      ...cs.map(c => [c.front, c.back, c.source || '', ''].join('\t'))];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\n') + '\n'], { type: 'text/plain' }));
    a.download = deck.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') + '_added.txt';
    a.click();
  }
  if (confirm('Files downloaded. Once you have added them to the decks/ folder on GitHub, remove the local copies from this device (to avoid duplicates)?')) {
    localCards = []; save(LS_LOCAL, localCards); loadDecks();
  }
};

// ---- Offline status + service worker ----
let offlineReady = false;
function net() { $('netStatus').textContent = !navigator.onLine ? 'offline' : offlineReady ? '✓ Offline ready' : ''; }
addEventListener('online', net); addEventListener('offline', net); net();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');

// Show "✓ Offline ready" once the app and every deck are saved on this device.
async function checkOfflineReady() {
  if (!('caches' in window) || !('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.ready;
    const files = await (await caches.match('decks/manifest.json', { ignoreSearch: true }))?.json();
    if (!files) return false;
    const urls = ['./', 'app.js', 'style.css', ...files.map(f => 'decks/' + encodeURIComponent(f))];
    const hits = await Promise.all(urls.map(u => caches.match(u, { ignoreSearch: true })));
    offlineReady = hits.every(Boolean); net();
    return offlineReady;
  } catch { return false; }
}
(async () => { for (let i = 0; i < 20 && !(await checkOfflineReady()); i++) await new Promise(r => setTimeout(r, 1500)); })();
// Ask the browser not to clear saved cards/progress when the device is low on space (iOS 17+, Chrome, etc.).
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

loadDecks();
