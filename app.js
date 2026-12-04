import {PLAN, STORAGE_KEY, initialState, current, loadState, saveState, advance, pause, tick,
  completeSet, finishPartial, exportHistory, importHistory} from './engine.js';

const exercises = [
  { id:'23', name:'上斜方肌拉伸', type:'拉伸', dose:'每侧 3 次 · 每次 30 秒',
    cue:side => side === 'left' ? '左手放到背后，右手轻扶头部，让右耳慢慢靠近右肩，感受左侧颈部轻柔的拉伸。' : '右手放到背后，左手轻扶头部，让左耳慢慢靠近左肩，感受右侧颈部轻柔的拉伸。' },
  { id:'27', name:'肩胛提肌拉伸', type:'拉伸', dose:'每侧 3 次 · 每次 30 秒',
    cue:side => side === 'left' ? '左手搭在左肩胛骨上，右手轻扶头部，脸朝右下方，轻轻低头拉伸左侧。' : '右手搭在右肩胛骨上，左手轻扶头部，脸朝左下方，轻轻低头拉伸右侧。' },
  { id:'24', name:'墙角扩胸拉伸', type:'拉伸', dose:'3 次 · 每次 30 秒',
    cue:() => '面向墙角站立，双手分别扶住两面墙，略高于肩。身体轻轻前倾，直到胸前有舒适的拉伸感。' },
  { id:'30', name:'颈背前伸拉伸', type:'拉伸', dose:'3 次 · 每次 30 秒',
    cue:() => '双手在身前交握，手臂向前伸直，轻轻分开肩胛骨，同时向前低头。' },
  { id:'25', name:'下巴回收', type:'活动', dose:'2 组 · 每组 10 次',
    cue:() => '眼睛平视，下巴保持水平，头部平直向后收，再放松回到起始位置。' },
  { id:'22A', name:'耸肩练习', type:'力量', dose:'2 组 · 每组 10 次',
    cue:() => '按动作单依次做肩膀向上、向下、向前和向后的动作。可自己数完一组，再点「整组已完成」。' }
];
const total = PLAN.reduce((sum,s) => sum + s.reps,0);
const $ = id => document.getElementById(id);
const icon = name => '<svg class="ico" aria-hidden="true"><use href="#i-'+name+'"/></svg>';
const artUrl = id => './art/' + id.toLowerCase() + '.svg';
const prettyDay = new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long'});
const prettyTime = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const fullDate = new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'numeric',day:'numeric'});
const weekdays = ['一','二','三','四','五','六','日'];
const soundKey = 'neck-practice.sound.v1';
let state = initialState(), persistence = true, soundEnabled = true, context, wakeLock;
let toastTimeout, lastDate = '', screen = '', clockValue = '', interval, wakeGeneration = 0;

function storageAlert(message) {
  $('storage-alert').textContent = message;
  $('storage-alert').hidden = false;
}
try {state = loadState(); soundEnabled = localStorage.getItem(soundKey) !== 'off';}
catch {persistence = false; storageAlert('无法读取浏览器记录。本页暂时只在内存中计时，请在离开前导出已结束的练习。');}

function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => $('toast').classList.remove('show'),4200);
}
function unlockAudio() {
  if (!soundEnabled) return;
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (Audio) {
      context ??= new Audio();
      if (context.state === 'suspended') context.resume().catch(()=>{});
    }
  } catch {}
}
function chime() {
  if (!soundEnabled || context?.state !== 'running') return;
  try {
    for (const [offset,hz] of [[0,560],[.18,760]]) {
      const osc = context.createOscillator(), amp = context.createGain(), start = context.currentTime + offset;
      osc.frequency.value = hz; amp.gain.setValueAtTime(0.001,start);
      amp.gain.exponentialRampToValueAtTime(.12,start+.025);
      amp.gain.exponentialRampToValueAtTime(.001,start+.28);
      osc.connect(amp); amp.connect(context.destination); osc.start(start); osc.stop(start+.3);
    }
  } catch {}
}
function renderSound() {
  $('sound').setAttribute('aria-pressed',String(soundEnabled));
  const label = soundEnabled ? '关闭提示音' : '开启提示音';
  $('sound').setAttribute('aria-label',label); $('sound').title=label;
  $('sound').querySelector('use').setAttribute('href','#i-'+(soundEnabled?'volume':'muted'));
}
async function updateWakeLock() {
  const generation = ++wakeGeneration;
  const needsLock = state.active?.deadline != null && document.visibilityState === 'visible';
  if (!needsLock) {if (wakeLock) {const lock=wakeLock; wakeLock=null; await lock.release().catch(()=>{});} return;}
  if (wakeLock && !wakeLock.released || !navigator.wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (generation !== wakeGeneration) {await lock.release();return;}
    wakeLock=lock;
    lock.addEventListener('release',()=>{if (wakeLock===lock) wakeLock=null;});
  } catch {}
}
function sameProgress(a,b) {
  return a.active?.id===b.active?.id && a.active?.completed===b.active?.completed &&
    a.active?.deadline===b.active?.deadline && a.active?.pausedMs===b.active?.pausedMs;
}
async function change(transition, options = {}) {
  const viewed = state;
  const apply = () => {
    let base = state;
    if (persistence) {
      try {base=loadState();}
      catch {persistence=false; storageAlert('无法读取本地记录。此次练习仍可继续，结束后请导出备份。');}
    }
    const now = Date.now();
    const next = options.guard && !sameProgress(viewed,base) ? base : transition(base,now);
    if (next !== base && persistence) {
      try {saveState(next);}
      catch {persistence=false; storageAlert('浏览器未能保存记录。请在离开前到「训练记录」导出备份。');}
    }
    const wasExpired = base.active?.deadline != null && base.active.deadline <= now;
    state=next;
    render();
    if (next!==base && wasExpired && options.signal) {
      chime();
      const c=current(next), side=sideName(c.segment.side);
      toast('这一次已完成。接下来：'+exercises.find(e=>e.id===c.segment.id).name+'，'+(side?side+'，':'')+'第 '+c.rep+' 次。');
    }
    if (next!==base && base.active && !next.active && next.history.some(x=>x.id===base.active.id && x.completedReps===total)) {
      chime(); toast('本次训练已完成，6 个动作已记入训练记录。');
    }
    return {before:base,after:next};
  };
  return navigator.locks?.request ? navigator.locks.request(STORAGE_KEY,{mode:'exclusive'},apply) : apply();
}
function sideName(side) {return side==='left'?'左侧':side==='right'?'右侧':'';}
function progressFor(id, completed) {
  let start=0, done=0, count=0;
  for (const seg of PLAN) {
    if (seg.id===id) {count+=seg.reps; done+=Math.max(0,Math.min(seg.reps,completed-start));}
    start+=seg.reps;
  }
  return {done,count};
}
function clock(c) {
  const seconds = Math.ceil(c.remainingMs/1000);
  const value = c.segment.seconds ? String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0') :
    (c.rep-1)+'<small> / '+c.segment.reps+'</small>';
  if (clockValue!==value) {$('clock').innerHTML=value; clockValue=value;}
}
function renderTrainer(c) {
  const index=exercises.findIndex(e=>e.id===c.segment.id), ex=exercises[index], side=sideName(c.segment.side);
  $('ordinal').textContent='动作 '+(index+1)+' / '+exercises.length;
  $('exercise-type').textContent='动作 '+ex.id+'  ·  '+ex.type;
  $('exercise-title').textContent=ex.name;
  $('hero-art').src=artUrl(ex.id); $('hero-art').classList.toggle('mirror',c.segment.side==='right');
  $('figure-label').textContent=side?'拉伸'+side:'动作示意';
  $('side-chip').textContent=side||('第 '+c.segment.set+' 组');
  $('rep-chip').textContent='第 '+c.rep+' / '+c.segment.reps+' 次';
  $('instruction').textContent=ex.cue(c.segment.side);
  $('clock-status').textContent={ready:'准备计时',paused:'已暂停',running:'剩余时间',counting:'本组已完成'}[c.phase];
  clock(c);
  const label = {ready:'开始计时',paused:'继续计时',running:'暂停计时',counting:'记 1 次'}[c.phase];
  const symbol = {ready:'play',paused:'play',running:'pause',counting:'plus'}[c.phase];
  $('action').innerHTML=icon(symbol)+label;
  $('end').hidden=!state.active; $('set-done').hidden=c.phase!=='counting';
  let completedEx=0;
  exercises.forEach((item,i)=>{
    const progress=progressFor(item.id,c.completed), full=progress.done===progress.count;
    if (full) completedEx++;
    const row=$('plan-list').children[i]; row.classList.toggle('current',index===i); row.classList.toggle('done',full);
    if(index===i) row.setAttribute('aria-current','step'); else row.removeAttribute('aria-current');
    $('session-bars').children[i].firstChild.style.width=(100*progress.done/progress.count)+'%';
  });
  $('session-progress').textContent=completedEx+' / 6 项';
}
function initList() {
  for (const item of exercises) {
    const row=document.createElement('button'); row.type='button'; row.className='plan-row';
    row.innerHTML='<span class="plan-code">'+item.id+'</span><span class="plan-data"><span class="plan-name">'+item.name+'</span><span class="plan-meta">'+item.dose+'</span></span>'+icon('chevron');
    row.setAttribute('aria-label',item.id+' '+item.name+'，'+item.dose+'，查看动作说明');
    row.addEventListener('click',()=>showExercise(item)); $('plan-list').appendChild(row);
    const bar=document.createElement('i'); bar.appendChild(document.createElement('b')); $('session-bars').appendChild(bar);
  }
}
function dateKey(t) {const d=new Date(t);return [d.getFullYear(),d.getMonth()+1,d.getDate()].join('-');}
function weekStart(now) {const d=new Date(now);d.setHours(0,0,0,0);d.setDate(d.getDate()-(d.getDay()+6)%7);return d;}
function dayAfter(d,offset) {const x=new Date(d);x.setDate(x.getDate()+offset);return x;}
function daysData(now) {
  const days=new Map();
  for (const r of state.history) {
    const key=dateKey(r.finishedAt), entry=days.get(key)??{full:0,partial:0};
    if(r.completedReps===total) entry.full++;else entry.partial++;
    days.set(key,entry);
  }
  return {days,start:weekStart(now)};
}
function renderDates(now) {
  const {days,start}=daysData(now), key=dateKey(now), count=days.get(key)?.full??0;
  document.querySelectorAll('.today-date').forEach(el=>el.textContent=prettyDay.format(now));
  $('today-count').textContent=count+' / 2';
  document.querySelectorAll('.daily-pips i').forEach((el,i)=>el.classList.toggle('done',i<count));
  const end=dayAfter(start,6), range=d=>(d.getMonth()+1)+'.'+String(d.getDate()).padStart(2,'0');
  $('week-range').textContent=range(start)+' — '+range(end);
  $('week').replaceChildren();
  for(let i=0;i<7;i++) {
    const date=dayAfter(start,i), k=dateKey(date), counts=days.get(k)??{full:0,partial:0};
    const el=document.createElement('div'); el.className='week-day'+(k===key?' today':'');
    const summary=prettyDay.format(date)+'，完整训练 '+counts.full+' 次，部分训练 '+counts.partial+' 次';
    el.setAttribute('aria-label',summary); el.title=summary;
    el.innerHTML='<span>'+(k===key?'今天':'周'+weekdays[i])+'</span><small>'+date.getDate()+'</small><div class="week-dots" aria-hidden="true"><i></i><i></i></div>';
    el.querySelectorAll('i').forEach((dot,n)=>{dot.className=n<counts.full?'filled':n<counts.full+counts.partial?'partial':'';});
    $('week').appendChild(el);
  }
  lastDate=key;
}
function detailLine(record) {
  let offset=0;
  return exercises.map(item=>{
    const pieces=PLAN.filter(s=>s.id===item.id).map(seg=>{
      const done=Math.max(0,Math.min(record.completedReps-offset,seg.reps)); offset+=seg.reps;
      const label=sideName(seg.side)||(seg.seconds?'':'第'+seg.set+'组');
      return label+' '+done+'/'+seg.reps;
    });
    return '<li>'+item.name+' · '+pieces.join('，')+'</li>';
  }).join('');
}
function renderHistory(now) {
  const history=state.history, full=history.filter(r=>r.completedReps===total), start=weekStart(now), end=dayAfter(start,7);
  const stats=[['累计练习天数',new Set(history.map(r=>dateKey(r.finishedAt))).size],['本周完整训练',full.filter(r=>r.finishedAt>=+start && r.finishedAt<+end).length],['累计完整训练',full.length]];
  $('stats').innerHTML=stats.map(([name,value])=>'<div class="stat"><span>'+name+'</span><b>'+value+'</b></div>').join('');
  $('history-count').textContent='共 '+history.length+' 条';
  if(!history.length) {
    $('records').innerHTML='<div class="empty">'+icon('history')+'<strong>还没有训练记录</strong><p>完成一套练习或提前结束后，进度会显示在这里。</p><p><a href="#training">回到训练台</a></p></div>';return;
  }
  const open=new Set([...$('records').querySelectorAll('details[open]')].map(el=>el.dataset.id));
  $('records').replaceChildren();
  for(const r of history) {
    const el=document.createElement('details');el.className='record';el.dataset.id=r.id;el.open=open.has(r.id);
    const complete=r.completedReps===total;
    el.innerHTML='<summary><strong>'+fullDate.format(r.finishedAt)+' '+prettyTime.format(r.finishedAt)+'</strong><span class="record-tag'+(complete?'':' partial')+'">'+(complete?'完整训练':'部分完成')+'</span><span class="record-meta">'+r.completedReps+' / '+total+' 次动作</span>'+icon('chevron')+'</summary><ul class="record-list">'+detailLine(r)+'</ul>';
    $('records').appendChild(el);
  }
}
function render() {
  const now=Date.now();renderTrainer(current(state,now));renderDates(now);
  if(screen==='history') renderHistory(now);
  void updateWakeLock(); schedule();
}
function route() {
  screen=location.hash==='#history'?'history':'training';
  for(const id of ['training','history']) {
    $(id).hidden=screen!==id;
    if(screen===id) $('tab-'+id).setAttribute('aria-current','page');else $('tab-'+id).removeAttribute('aria-current');
  }
  document.title=(screen==='history'?'训练记录':'颈部恢复训练')+' · 舒颈';
  render();window.scrollTo(0,0);
}
function schedule() {
  clearTimeout(interval);
  const now=Date.now(), deadline=state.active?.deadline;
  if(deadline!=null) {
    const c=current(state,now);
    if(c.remainingMs===0) {interval=setTimeout(()=>void change(tick,{signal:true}),0);return;}
    clock(c);
    interval=setTimeout(schedule,Math.min(c.remainingMs,(c.remainingMs-1)%1000+1)+8);
  } else {
    if(dateKey(now)!==lastDate) render();
    else interval=setTimeout(schedule,30000);
  }
}

function showDialog(kicker,html,buttons) {
  $('dialog-kicker').textContent=kicker; $('dialog-body').innerHTML=html; $('dialog-actions').replaceChildren();
  $('modal').setAttribute('aria-labelledby','dialog-title');
  for(const [label,style,callback] of buttons) {
    const btn=document.createElement('button'); btn.type='button';btn.className=style;btn.textContent=label;
    btn.addEventListener('click',()=>{$('modal').close();callback?.();});$('dialog-actions').appendChild(btn);
  }
  $('modal').showModal();
}
function showExercise(item) {
  const c=current(state), side=item.id===c.segment.id && c.segment.side==='right'?'right':'left';
  const bilateral=PLAN.some(s=>s.id===item.id && s.side);
  const picture='<img class="dialog-pic" '+(bilateral&&side==='right'?'style="transform:scaleX(-1)" ':'')+'src="'+artUrl(item.id)+'" alt="">';
  showDialog('动作 '+item.id+' · '+item.type,picture+'<h2 id="dialog-title">'+item.name+'</h2><p class="dialog-scheme">'+item.dose+(bilateral?' · 示范'+sideName(side):'')+'</p><p>'+item.cue(side)+'</p>',[['返回','primary']]);
}
$('close-dialog').onclick=()=>$('modal').close();
$('modal').addEventListener('click',e=>{if(e.target!==$('modal')) return;const r=$('modal').getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)$('modal').close();});
$('action').onclick=()=>{unlockAudio();void change(current(state).phase==='running'?pause:advance,{guard:true,signal:true});};
$('set-done').onclick=()=>{unlockAudio();void change(completeSet,{guard:true});};
$('end').onclick=async ()=>{
  if(current(state).phase==='running') await change(pause,{guard:true,signal:true});
  if(!state.active)return;
  const c=current(state);
  showDialog('结束本次练习','<h2 id="dialog-title">'+(c.completed?'保存本次进度？':'结束本次练习？')+'</h2><p>'+(c.completed?'已经完成 '+c.completed+' 次动作，将保存为一条部分完成的记录。':'当前还没有做完一次动作，结束后将回到第一项。')+'</p>',
    [['返回练习','secondary'],[c.completed?'保存并结束':'结束练习','primary',async()=>{const result=await change(finishPartial,{guard:true});if(result.before.active&&!result.after.active)toast(c.completed?'本次进度已保存。':'本次练习已结束。');}]]);
};
$('sound').onclick=()=>{soundEnabled=!soundEnabled;try{localStorage.setItem(soundKey,soundEnabled?'on':'off');}catch{}renderSound();if(soundEnabled){unlockAudio();context?.resume().then(chime).catch(()=>{});}};
$('export').onclick=()=>{
  const a=document.createElement('a'), url=URL.createObjectURL(new Blob([exportHistory(state)],{type:'application/json'}));
  a.href=url;a.download='舒颈-训练记录-'+dateKey(Date.now())+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
};
$('import').onclick=()=>$('file').click();
$('file').onchange=async e=>{
  const file=e.target.files[0];e.target.value='';if(!file)return;
  try {
    const data=await file.text(), result=await change(base=>importHistory(base,data));
    const count=result.after.history.length-result.before.history.length;
    toast(count?'已导入 '+count+' 条训练记录。':'文件中没有新的训练记录。');
  } catch(err) {toast('导入失败：'+err.message);}
};
window.addEventListener('storage',e=>{
  if(e.key===soundKey){soundEnabled=e.newValue!=='off';renderSound();}
  if(persistence&&(e.key===STORAGE_KEY||e.key===null)) void change(tick);
});
window.addEventListener('hashchange',route);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void change(tick,{signal:true});else void updateWakeLock();});
window.addEventListener('pageshow',event=>{if(event.persisted)void change(tick,{signal:true});});
initList();renderSound();route();
