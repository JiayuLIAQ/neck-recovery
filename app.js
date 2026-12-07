import {DEFAULT_ROUTINE, STORAGE_KEY, initialState, current, loadState, saveState,
  advance, pause, tick, suspend, recover, completeSet, finishPartial, exportHistory, importHistory,
  routineFor, stepAt, progressBySegment, totalFor, setRoutine} from './engine.js?v=3';
import {cuePlayer} from './audio.js';
import {messages, exerciseText, doseText} from './locale.js?v=3';
import {openPlanEditor} from './plan-editor.js?v=3';

const lang = document.documentElement.lang.toLowerCase().startsWith('en') ? 'en' : 'zh';
const t = messages[lang];
const $ = id => document.getElementById(id);
const icon = name => '<svg class="ico" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
const artUrl = id => new URL('./art/' + id.toLowerCase() + '.svg?v=3', import.meta.url).href;
const sheetBase = 'https://iris.hattiesburgclinic.com/patadv/exkit/Orthopedic/English/';
const sheetFiles = {
  '23': '0290000340cs023m', '27': '0290000348cs027m', '24': '0290000342cs024m',
  '30': '0290000354cs030m', '25': '0290000344cs025m', '22A': '0290000336cs022am'
};
const dateFormat = options => new Intl.DateTimeFormat(t.locale, options);
const prettyDay = dateFormat({month: 'long', day: 'numeric', weekday: 'long'});
const prettyTime = dateFormat({hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
const fullDate = dateFormat({year: 'numeric', month: 'short', day: 'numeric'});
const shortDate = dateFormat({month: 'short', day: 'numeric'});
const weekday = dateFormat({weekday: 'short'});
const sideName = side => side ? t[side] : '';
const recordRoutine = record => record.routine ?? DEFAULT_ROUTINE;
const isComplete = record => record.completedReps === totalFor(recordRoutine(record));
const routineKey = routine => JSON.stringify(routine);
let listKey = '';
const soundKey = 'neck-practice.sound.v1';
let state = initialState(), persistence = true, soundEnabled = true, wakeLock;
let timerInView = false, changingLanguage = false, audioRequest = 0;
let toastTimeout, lastDate = '', screen = '', clockValue = '', interval, wakeGeneration = 0;

function storageAlert(message) {
  $('storage-alert').textContent = message;
  $('storage-alert').hidden = false;
}
try {state = loadState(); soundEnabled = localStorage.getItem(soundKey) !== 'off';}
catch {persistence = false; storageAlert(t.unavailable);}

function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => $('toast').classList.remove('show'),4200);
}
function soundFeedback(message) {
  const feedback = $('sound-feedback');
  if (feedback.textContent !== message) feedback.textContent = message;
  feedback.hidden = !message;
}
function stopCues() {
  if ($('sound-feedback').textContent === t.soundWaiting) soundFeedback('');
  audioRequest++;
  cuePlayer.stop();
}
function playCue(kind, options = {}) {
  if (!options.test && (!soundEnabled || !timerInView)) return;
  const request = ++audioRequest;
  if (options.test) soundFeedback(t.soundWaiting);
  else if ($('sound-feedback').textContent === t.soundWaiting) soundFeedback('');
  // Invoke playback in the click handler for a user-initiated sound test.
  void cuePlayer.play(kind, {gesture: Boolean(options.gesture)}).then(played => {
    if (request !== audioRequest) return;
    if (!played || options.test) soundFeedback(played ? t.soundTested : t.soundFailed);
  }).catch(() => {if (request === audioRequest) soundFeedback(t.soundFailed);});
}
function renderSound() {
  $('sound').setAttribute('aria-pressed',String(soundEnabled));
  const label = soundEnabled ? t.soundOff : t.soundOn;
  $('sound').setAttribute('aria-label',label); $('sound').title=label;
  $('sound').querySelector('use').setAttribute('href','#i-'+(soundEnabled?'volume':'muted'));
}
async function updateWakeLock() {
  const generation = ++wakeGeneration;
  const needsLock = timerInView && state.active?.deadline != null && document.visibilityState === 'visible';
  if (!needsLock) {if (wakeLock) {const lock=wakeLock; wakeLock=null; await lock.release().catch(()=>{});} return;}
  if (wakeLock && !wakeLock.released || !navigator.wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (generation !== wakeGeneration) {await lock.release();return;}
    wakeLock=lock;
    lock.addEventListener('release',()=>{if (wakeLock===lock) wakeLock=null;});
  } catch {}
}
function sameProgress(a, b) {
  return a.active?.id === b.active?.id && a.active?.completed === b.active?.completed &&
    a.active?.timerKind === b.active?.timerKind && a.active?.deadline === b.active?.deadline &&
    a.active?.pausedMs === b.active?.pausedMs &&
    (a.active || a.history[0]?.id === b.history[0]?.id) &&
    routineKey(routineFor(a)) === routineKey(routineFor(b));
}

async function change(transition, options = {}) {
  const viewed = options.expected ?? state;
  const apply = () => {
    let base = state;
    if (persistence) {
      try {base = loadState();}
      catch {persistence = false; storageAlert(t.readError);}
    }
    const now = Date.now();
    const next = options.guard && !sameProgress(viewed, base) ? base : transition(base, now);
    if (next !== base && persistence) {
      try {saveState(next);}
      catch {persistence = false; storageAlert(t.saveError);}
    }
    state = next;
    render();
    if (options.training && next !== base) announceTransition(base, next, now);
    return {before: base, after: next};
  };
  return navigator.locks?.request ? navigator.locks.request(STORAGE_KEY, {mode: 'exclusive'}, apply) : apply();
}

function announceTransition(before, after, now) {
  if (!after.active) {
    if (!before.active || after.history.length <= before.history.length) return;
    const record = after.history.find(item => item.id === before.active.id);
    if (record && isComplete(record)) {
      playCue('complete');
      toast(t.finished(recordRoutine(record).exercises.length));
    }
    return;
  }
  const previous = current(before, now), next = current(after, now);
  if (previous.phase === next.phase) {
    if (next.phase === 'counting' && previous.segment.set !== next.segment.set) playCue('complete');
    return;
  }
  if (next.phase === 'preparing') playCue('prepare');
  else if (next.phase === 'running' || next.phase === 'counting') playCue('hold');
  else if (next.phase === 'paused') stopCues();
}

function clock(c) {
  const seconds = Math.ceil(c.remainingMs / 1000);
  const value = c.phase !== 'counting'
    ? String(Math.floor(seconds / 60)).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0')
    : (c.rep - 1) + '<small> / ' + c.segment.reps + '</small>';
  if (clockValue !== value) {
    $('clock').innerHTML = value;
    clockValue = value;
  }
}

function ensureList(routine) {
  const key = routineKey(routine);
  if (key === listKey) return;
  listKey = key;
  $('routine-description').textContent = key === routineKey(DEFAULT_ROUTINE) ? t.example : t.custom;
  $('plan-list').replaceChildren();
  $('session-bars').replaceChildren();
  $('plan-count').textContent = t.planCount(routine.exercises.length);
  for (const item of routine.exercises) {
    const copy = exerciseText(lang, item.id), dose = doseText(lang, item);
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'plan-row';
    row.innerHTML = '<span class="plan-code">' + item.id + '</span><span class="plan-data"><span class="plan-name">' +
      copy.name + '</span><span class="plan-meta">' + dose + '</span></span>' + icon('chevron');
    row.setAttribute('aria-label', t.exerciseLink(item.id, copy.name, dose));
    row.addEventListener('click', () => showExercise(item));
    $('plan-list').appendChild(row);
    const bar = document.createElement('i');
    bar.appendChild(document.createElement('b'));
    $('session-bars').appendChild(bar);
  }
}

function phaseCue(c, routine, copy, side) {
  if (c.phase === 'ready') return t.readyHint;
  const previous = stepAt(routine, c.completed - 1, state.active?.order);
  const switched = side && previous?.segment.id === c.segment.id && previous.segment.side !== c.segment.side;
  let prompt;
  if (c.phase === 'preparing') prompt = switched ? t.switchCue : t.prepareCue;
  else if (c.phase === 'paused') prompt = c.timerKind === 'prepare' ? t.pausedPrep : t.pausedHold;
  else prompt = c.phase === 'running' ? t.holdCue : t.countCue;
  const item = routine.exercises.find(exercise => exercise.id === c.segment.id);
  const set = item.sets > 1 ? t.set(c.segment.set) : '';
  return [prompt, copy.name, side, set, t.rep(c.rep, c.segment.reps)].filter(Boolean).join(t.phraseJoin);
}

function renderTrainer(c, routine) {
  ensureList(routine);
  const index = routine.exercises.findIndex(item => item.id === c.segment.id);
  const item = routine.exercises[index], copy = exerciseText(lang, item.id);
  const side = sideName(c.segment.side), count = routine.exercises.length;
  $('ordinal').textContent = t.ordinal(index + 1, count);
  $('exercise-type').textContent = t.type(item.id, copy.type);
  $('exercise-title').textContent = copy.name;
  $('hero-art').src = artUrl(item.id);
  $('hero-art').classList.toggle('mirror', c.segment.side === 'right');
  $('figure-label').textContent = side ? t.sideCaption(c.segment.side) : t.illustration;
  const set = item.sets > 1 ? t.sets(c.segment.set, item.sets) : t.set(c.segment.set);
  $('side-chip').textContent = side ? side + (item.sets > 1 ? t.phraseJoin + set : '') : set;
  $('rep-chip').textContent = t.rep(c.rep, c.segment.reps);
  $('instruction').textContent = copy.cue(c.segment.side);
  const cue = phaseCue(c, routine, copy, side);
  if ($('phase-cue').textContent !== cue) $('phase-cue').textContent = cue;
  $('phase-cue').hidden = false;
  $('phase-cue').closest('.trainer').dataset.phase = c.phase;
  $('clock-status').textContent = c.phase === 'paused'
    ? (c.timerKind === 'prepare' ? t.pausedPrep : t.pausedHold) : t.clockStatus[c.phase];
  clock(c);
  const symbol = {ready: 'play', paused: 'play', preparing: 'pause', running: 'pause', counting: 'plus'}[c.phase];
  $('action').innerHTML = icon(symbol) + (c.phase === 'ready' && state.active ? t.startPrep : t.action[c.phase]);
  $('end').hidden = !state.active;
  $('set-done').hidden = c.phase !== 'counting';
  $('edit-plan').disabled = Boolean(state.active);
  $('edit-hint').hidden = !state.active;

  let offset = 0, completedExercises = 0;
  routine.exercises.forEach((exercise, i) => {
    const reps = exercise.reps * exercise.sets * (exercise.side === 'both' ? 2 : 1);
    const done = Math.max(0, Math.min(reps, c.completed - offset));
    offset += reps;
    if (done === reps) completedExercises++;
    const row = $('plan-list').children[i];
    row.classList.toggle('current', i === index);
    row.classList.toggle('done', done === reps);
    if (i === index) row.setAttribute('aria-current', 'step');
    else row.removeAttribute('aria-current');
    $('session-bars').children[i].firstChild.style.width = (100 * done / reps) + '%';
  });
  $('session-progress').textContent = t.sessionProgress(completedExercises, count);
}

function dateKey(t) {
  const d = new Date(t);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-');
}
function weekStart(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (d.getDay() + 6) % 7);
  return d;
}
function dayAfter(day, offset) {
  const next = new Date(day);
  next.setDate(next.getDate() + offset);
  return next;
}

function renderDates(now, dailyGoal) {
  const days = new Map(), start = weekStart(now), key = dateKey(now);
  for (const record of state.history) {
    const day = dateKey(record.finishedAt);
    const entry = days.get(day) ?? {full: 0, partial: 0, goal: recordRoutine(record).dailyGoal};
    if (isComplete(record)) entry.full++;
    else entry.partial++;
    days.set(day, entry);
  }
  const count = days.get(key)?.full ?? 0;
  document.querySelectorAll('.today-date').forEach(el => {el.textContent = prettyDay.format(now);});
  $('today-count').textContent = count + ' / ' + dailyGoal;
  const pips = document.querySelector('.daily-pips');
  pips.replaceChildren();
  // Large goals already have a numeric label. Keep the mobile header compact.
  for (let i = 0; dailyGoal <= 3 && i < dailyGoal; i++) {
    const pip = document.createElement('i');
    pip.classList.toggle('done', i < count);
    pips.appendChild(pip);
  }
  const end = dayAfter(start, 6);
  $('week-range').textContent = shortDate.formatRange?.(start, end) ?? (shortDate.format(start) + ' – ' + shortDate.format(end));
  $('week').replaceChildren();
  for (let i = 0; i < 7; i++) {
    const date = dayAfter(start, i), day = dateKey(date);
    const data = days.get(day) ?? {full: 0, partial: 0, goal: dailyGoal};
    const goal = day === key ? dailyGoal : data.goal;
    const el = document.createElement('div');
    el.className = 'week-day' + (day === key ? ' today' : '');
    const summary = t.weekSummary(prettyDay.format(date), data.full, data.partial);
    el.setAttribute('aria-label', summary);
    el.title = summary;
    el.innerHTML = '<span>' + (day === key ? t.today : weekday.format(date)) +
      '</span><small>' + date.getDate() + '</small><div class="week-dots" aria-hidden="true"></div>';
    const dots = el.lastChild;
    if (goal > 3 || data.full + data.partial > goal) {
      dots.classList.add('compact');
      const full = document.createElement('span');
      full.textContent = data.full + '/' + goal;
      dots.appendChild(full);
      if (data.partial) {
        const partial = document.createElement('span');
        partial.className = 'week-partial';
        partial.textContent = '◐' + data.partial;
        dots.appendChild(partial);
      }
    } else {
      for (let n = 0; n < goal; n++) {
        const dot = document.createElement('i');
        dot.className = n < data.full ? 'filled' : n < data.full + data.partial ? 'partial' : '';
        dots.appendChild(dot);
      }
    }
    $('week').appendChild(el);
  }
  lastDate = key;
}

function detailLine(record) {
  const routine = recordRoutine(record);
  const progress = progressBySegment(routine, record.completedReps, record.order);
  return routine.exercises.map(item => {
    const pieces = progress.filter(segment => segment.id === item.id).map(segment => {
      const label = [sideName(segment.side), item.sets > 1 ? t.set(segment.set) : ''].filter(Boolean).join(' ');
      return (label ? label + ' ' : '') + segment.done + '/' + segment.reps;
    });
    return '<li>' + exerciseText(lang, item.id).name + ' · ' + pieces.join(t.divider) + '</li>';
  }).join('');
}

function renderHistory(now) {
  const history = state.history, full = history.filter(isComplete);
  const start = weekStart(now), end = dayAfter(start, 7);
  const stats = [new Set(history.map(r => dateKey(r.finishedAt))).size,
    full.filter(r => r.finishedAt >= +start && r.finishedAt < +end).length, full.length];
  $('stats').innerHTML = t.historyStats.map((label, i) =>
    '<div class="stat"><span>' + label + '</span><b>' + stats[i] + '</b></div>').join('');
  $('history-count').textContent = t.recordCount(history.length);
  if (!history.length) {
    $('records').innerHTML = '<div class="empty">' + icon('history') + '<strong>' + t.historyEmpty + '</strong><p>' +
      t.historyHint + '</p><p><a href="#training">' + t.backToTraining + '</a></p></div>';
    return;
  }
  const open = new Set([...$('records').querySelectorAll('details[open]')].map(el => el.dataset.id));
  $('records').replaceChildren();
  for (const record of history) {
    const el = document.createElement('details'), complete = isComplete(record);
    el.className = 'record';
    el.dataset.id = record.id;
    el.open = open.has(record.id);
    el.innerHTML = '<summary><strong>' + fullDate.format(record.finishedAt) + ' ' + prettyTime.format(record.finishedAt) +
      '</strong><span class="record-tag' + (complete ? '' : ' partial') + '">' + (complete ? t.historyFull : t.historyPartial) +
      '</span><span class="record-meta">' + t.recordReps(record.completedReps, totalFor(recordRoutine(record))) +
      '</span>' + icon('chevron') + '</summary><ul class="record-list">' + detailLine(record) + '</ul>';
    $('records').appendChild(el);
  }
}

function render() {
  const now = Date.now(), routine = routineFor(state);
  renderTrainer(current(state, now), routine);
  renderDates(now, routine.dailyGoal);
  if (screen === 'history') renderHistory(now);
  void updateWakeLock();
  schedule();
}

function updateLanguageLink() {
  const otherLanguage = new URL(lang === 'en' ? './' : './en/', import.meta.url);
  otherLanguage.hash = location.hash;
  $('language').href = otherLanguage.href;
}

function route() {
  screen = location.hash === '#history' ? 'history' : 'training';
  for (const id of ['training', 'history']) {
    $(id).hidden = screen !== id;
    if (screen === id) $('tab-' + id).setAttribute('aria-current', 'page');
    else $('tab-' + id).removeAttribute('aria-current');
  }
  syncTimerView();
  updateLanguageLink();
  document.title = (screen === 'history' ? t.historyTitle : t.trainingTitle) + ' · ' + t.brand;
  render();
  window.scrollTo(0, 0);
}

// Only the visible trainer advances the sequence. In the background an already
// displayed hold can finish once, but the next hold always needs visible prep.
function syncTimerView(forceHidden = false) {
  const visible = !forceHidden && screen === 'training' && document.visibilityState === 'visible';
  if (timerInView === visible) return;
  timerInView = visible;
  if (visible) {
    changingLanguage = false;
    cuePlayer.foreground();
    void change(recover, {training: true});
    return;
  }
  clearTimeout(interval);
  stopCues();
  void updateWakeLock();
  if (!changingLanguage && state.active?.deadline != null) {
    const leftAt = Date.now();
    void change(base => suspend(base, leftAt), {guard: true, training: true});
  }
}

function schedule() {
  clearTimeout(interval);
  if (document.visibilityState !== 'visible') return;
  const now = Date.now(), deadline = state.active?.deadline;
  if (timerInView && deadline != null) {
    const c = current(state, now);
    if (c.remainingMs === 0) {
      interval = setTimeout(() => void change((base, at) => timerInView && document.visibilityState === 'visible' ? tick(base, at) : base, {training: true}), 0);
      return;
    }
    clock(c);
    interval = setTimeout(schedule, Math.min(c.remainingMs, (c.remainingMs - 1) % 1000 + 1) + 8);
  } else if (dateKey(now) !== lastDate) {
    render();
  } else {
    interval = setTimeout(schedule, 30000);
  }
}

function showDialog(kicker, html, buttons) {
  $('dialog-kicker').textContent = kicker;
  $('dialog-body').innerHTML = html;
  $('dialog-actions').replaceChildren();
  $('modal').setAttribute('aria-labelledby', 'dialog-title');
  for (const [label, style, callback] of buttons) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = style; btn.textContent = label;
    btn.addEventListener('click', () => {$('modal').close(); callback?.();});
    $('dialog-actions').appendChild(btn);
  }
  $('modal').showModal();
}

async function showExercise(item) {
  if (state.active?.deadline != null) await change(pause, {guard: true, training: true});
  if ($('modal').open) return;
  const c = current(state), copy = exerciseText(lang, item.id);
  const side = item.side === 'both' ? (item.id === c.segment.id ? c.segment.side : 'left') : item.side;
  const picture = '<img class="dialog-pic" ' + (side === 'right' ? 'style="transform:scaleX(-1)" ' : '') +
    'src="' + artUrl(item.id) + '" alt="">';
  const order = item.side === 'both' ? (state.active?.order === 'grouped' ? t.groupedOrder : t.altOrder) : '';
  const dose = doseText(lang, item) + (side ? ' · ' + t.demo(side) : '');
  const source = '<p><a class="source-link" href="' + sheetBase + sheetFiles[item.id] +
    '_English.html" target="_blank" rel="noopener noreferrer">' + t.sourceLabel + '</a></p>';
  showDialog(t.type(item.id, copy.type), picture + '<h2 id="dialog-title">' + copy.name +
    '</h2><p class="dialog-scheme">' + dose + '</p><p>' + copy.cue(side) + '</p>' + (order ? '<p>' + order + '</p>' : '') + source, [[t.back, 'primary']]);
}

$('close-dialog').onclick = () => $('modal').close();
$('modal').addEventListener('click', e => {
  if (e.target !== $('modal')) return;
  const r = $('modal').getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) $('modal').close();
});

$('edit-plan').onclick = () => {
  if (state.active) {toast(t.sessionActive); return;}
  const initial = routineFor(state);
  openPlanEditor({routine: initial, lang, onSave: async routine => {
    let saved = false;
    await change(base => {
      if (base.active) return base;
      if (routineKey(routineFor(base)) !== routineKey(initial)) return base;
      const next = setRoutine(base, routine);
      saved = true;
      return next;
    });
    toast(saved ? t.saved : state.active ? t.sessionActive : t.changed);
    return saved;
  }});
};

$('action').onclick = () => {
  if (soundEnabled) cuePlayer.unlock();
  void change(state.active?.deadline != null ? pause : advance, {guard: true, training: true});
};
$('set-done').onclick = () => {
  if (soundEnabled) cuePlayer.unlock();
  void change(completeSet, {guard: true, training: true});
};
$('end').onclick = async () => {
  if (state.active?.deadline != null) await change(pause, {guard: true, training: true});
  if (!state.active) return;
  const viewed = state, done = current(state).completed;
  showDialog(t.endKicker, '<h2 id="dialog-title">' + (done ? t.saveTitle : t.endTitle) +
    '</h2><p>' + (done ? t.partialHint(done) : t.endHint) + '</p>',
    [[t.returnPractice, 'secondary'], [done ? t.saveEnd : t.end, 'primary', async () => {
      const result = await change(finishPartial, {expected: viewed, guard: true, training: true});
      if (result.before.active && !result.after.active) toast(done ? t.partialSaved : t.ended);
    }]]);
};

$('sound').onclick = () => {
  soundEnabled = !soundEnabled;
  try {localStorage.setItem(soundKey, soundEnabled ? 'on' : 'off');} catch {}
  renderSound();
  if (soundEnabled) cuePlayer.unlock();
  else stopCues();
  soundFeedback('');
};
$('test-sound').onclick = () => playCue('complete', {gesture: true, test: true});
$('export').onclick = () => {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([exportHistory(state)], {type: 'application/json'}));
  a.href = url;
  a.download = t.download + dateKey(Date.now()) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
};
$('import').onclick = () => $('file').click();
$('file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = await file.text(), result = await change(base => importHistory(base, data));
    const count = result.after.history.length - result.before.history.length;
    toast(count ? t.imported(count) : t.nothingImported);
  } catch (err) {toast(t.errors[err.code] ?? t.errors.generic);}
};

window.addEventListener('storage', e => {
  if (e.key === soundKey || e.key === null) {
    soundEnabled = e.key === null || e.newValue !== 'off';
    if (!soundEnabled) stopCues();
    renderSound();
  }
  // Storage events only synchronize the display. A hidden tab must never
  // drive another tab's timer forward.
  if (persistence && (e.key === STORAGE_KEY || e.key === null)) void change(base => base);
});
$('language').addEventListener('click', event => {
  updateLanguageLink();
  changingLanguage = !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
});
window.addEventListener('hashchange', route);
document.addEventListener('visibilitychange', () => syncTimerView());
window.addEventListener('pagehide', () => syncTimerView(true));
window.addEventListener('pageshow', event => {
  if (event.persisted) {changingLanguage = false; syncTimerView();}
});
// Browsers that restrict autoplay can unlock audio on the first interaction
// after the user changes language or restores the trainer.
document.addEventListener('click', event => {
  const audioControl = event.target.closest('#action, #set-done, #test-sound, #sound');
  if (!audioControl && state.active?.deadline != null && soundEnabled) cuePlayer.unlock();
}, {once: true});
renderSound();
route();
