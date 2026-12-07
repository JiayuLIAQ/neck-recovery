export const STORAGE_KEY = 'neck-practice.session.v3';
export const PREP_MS = 5000;
const BACKUP_FORMAT = 'neck-practice.history';
const bilateral = new Set(['23', '27']);
const counted = new Set(['25', '22A']);
const ids = ['23', '27', '24', '30', '25', '22A'];

const messages = {
  invalid_json: '文件内容不是有效的 JSON。',
  invalid_backup: '请选择由此页面导出的练习记录文件。',
  invalid_state: '保存的训练进度无效。',
  invalid_routine: '请选择至少一个动作，并检查每项的次数、组数和时长。',
  session_active: '请先结束本次练习，再修改训练计划。',
  invalid_record: '训练记录中的编号、时间或次数无效。',
  record_conflict: '同一条练习记录的内容存在冲突。'
};

function fail(code) {
  throw Object.assign(new Error(messages[code]), { code });
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function integerIn(value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}

function readRoutine(value) {
  if (!isObject(value) || !integerIn(value.dailyGoal, 1, 10) ||
      !Array.isArray(value.exercises) || !integerIn(value.exercises.length, 1, ids.length)) {
    fail('invalid_routine');
  }
  const seen = new Set();
  const exercises = Array.from(value.exercises, exercise => {
    if (!isObject(exercise)) fail('invalid_routine');
    const { id, reps, sets, seconds, side } = exercise;
    if (!ids.includes(id) || seen.has(id) || !integerIn(reps, 1, 100) || !integerIn(sets, 1, 20) ||
        (counted.has(id) ? seconds !== 0 : !integerIn(seconds, 1, 300)) ||
        (bilateral.has(id) ? !['both', 'left', 'right'].includes(side) : side !== null)) {
      fail('invalid_routine');
    }
    seen.add(id);
    return Object.freeze({ id, reps, sets, seconds, side });
  });
  return Object.freeze({ dailyGoal: value.dailyGoal, exercises: Object.freeze(exercises) });
}

export const DEFAULT_ROUTINE = readRoutine({
  dailyGoal: 2,
  exercises: ids.map(id => ({
    id, reps: counted.has(id) ? 10 : 3, sets: counted.has(id) ? 2 : 1,
    seconds: counted.has(id) ? 0 : 30, side: bilateral.has(id) ? 'both' : null
  }))
});

export function routineFor(state) {
  return state.active?.routine ?? state.routine ?? DEFAULT_ROUTINE;
}

export function planFor(routine = DEFAULT_ROUTINE) {
  const segments = [];
  for (const { id, reps, sets, seconds, side } of routine.exercises) {
    const sides = side === 'both' ? ['left', 'right'] : [side];
    for (let set = 1; set <= sets; set++) {
      for (const selectedSide of sides) segments.push({ id, side: selectedSide, set, reps, seconds });
    }
  }
  return segments;
}

export function totalFor(routine = DEFAULT_ROUTINE) {
  return routine.exercises.reduce((sum, exercise) =>
    sum + exercise.reps * exercise.sets * (exercise.side === 'both' ? 2 : 1), 0);
}

// The original printed plan is also available to older callers.
export const PLAN = Object.freeze(planFor(DEFAULT_ROUTINE).map(Object.freeze));

export function initialState() {
  return { version: 3, routine: DEFAULT_ROUTINE, active: null, history: [] };
}

export function setRoutine(state, routine) {
  if (state.active) fail('session_active');
  return { ...state, routine: readRoutine(routine) };
}

// Segment indices always identify one side of one set. New sessions alternate
// repetitions within each bilateral set; legacy sessions keep the original order.
export function stepAt(routine, completed, order = 'alternating') {
  if (!Number.isSafeInteger(completed) || completed < 0) return null;
  let offset = completed, firstIndex = 0;
  for (const { id, side, sets, reps, seconds } of routine.exercises) {
    const sides = side === 'both' ? 2 : 1;
    const perSet = sides * reps;
    if (offset < perSet * sets) {
      const setIndex = Math.floor(offset / perSet);
      const inSet = offset % perSet;
      const grouped = order === 'grouped';
      const sideIndex = grouped ? Math.floor(inSet / reps) : inSet % sides;
      const rep = 1 + (grouped ? inSet % reps : Math.floor(inSet / sides));
      const selectedSide = sides === 2 ? ['left', 'right'][sideIndex] : side;
      return {
        index: firstIndex + setIndex * sides + sideIndex, rep,
        segment: { id, side: selectedSide, set: setIndex + 1, reps, seconds }
      };
    }
    offset -= perSet * sets;
    firstIndex += sides * sets;
  }
  return null;
}

export function progressBySegment(routine, completed, order = 'alternating') {
  const result = [];
  let remaining = completed;
  for (const { id, side, sets, reps, seconds } of routine.exercises) {
    const sides = side === 'both' ? ['left', 'right'] : [side];
    for (let set = 1; set <= sets; set++) {
      const doneInSet = Math.min(remaining, reps * sides.length);
      for (const [index, selectedSide] of sides.entries()) {
        const done = order === 'grouped'
          ? Math.max(0, Math.min(reps, doneInSet - index * reps))
          : Math.floor((doneInSet + sides.length - 1 - index) / sides.length);
        result.push({ id, side: selectedSide, set, reps, seconds, done });
      }
      remaining -= doneInSet;
    }
  }
  return result;
}

export function current(state, now = Date.now()) {
  const active = state.active;
  const routine = routineFor(state);
  const completed = active?.completed ?? 0;
  const step = stepAt(routine, completed, active?.order);
  const timerKind = active?.timerKind ?? null;
  let phase = active && !step.segment.seconds ? 'counting' : 'ready';
  let remainingMs = phase === 'ready' ? PREP_MS : 0;
  if (active?.deadline != null) {
    phase = timerKind === 'prepare' ? 'preparing' : 'running';
    const duration = timerKind === 'prepare' ? PREP_MS : step.segment.seconds * 1000;
    remainingMs = Math.max(0, Math.min(duration, active.deadline - now));
  } else if (active?.pausedMs != null) {
    phase = 'paused';
    remainingMs = active.pausedMs;
  }
  return { ...step, phase, timerKind, remainingMs, completed, total: totalFor(routine) };
}

function startSession(state, now) {
  if (state.active) return state;
  const active = {
    id: crypto.randomUUID(), routine: routineFor(state), order: 'alternating',
    startedAt: now, completed: 0, timerKind: null, deadline: null, pausedMs: null
  };
  return { ...state, active };
}

function finishSession(state, completedReps, now) {
  const active = state.active;
  const record = {
    id: active.id, routine: active.routine, order: active.order, startedAt: active.startedAt,
    finishedAt: Math.max(active.startedAt, now), completedReps
  };
  return { ...state, active: null, history: mergeRecords(state.history, [record], 3) };
}

function setClock(state, timerKind, deadline, pausedMs = null) {
  return { ...state, active: { ...state.active, timerKind, deadline, pausedMs } };
}

// now is when the next phase can actually be presented, not an earlier scheduled
// boundary. Delayed callbacks can never shorten the next preparation or hold.
function credit(state, amount, now, allowAutoStart = true) {
  const active = state.active, completed = active.completed + amount;
  const next = stepAt(active.routine, completed, active.order);
  if (!next) {
    const finishedAt = active.timerKind === 'hold' ? active.deadline : now;
    return finishSession(state, completed, finishedAt);
  }
  const previous = stepAt(active.routine, active.completed, active.order);
  const advanced = { ...state, active: { ...active, completed } };
  if (next.segment.seconds || previous.segment.id !== next.segment.id) {
    return allowAutoStart ? setClock(advanced, 'prepare', now + PREP_MS)
      : setClock(advanced, 'prepare', null, PREP_MS);
  }
  return setClock(advanced, null, null);
}

export function recover(state, now = Date.now()) {
  const active = state.active;
  if (active?.deadline == null || active.deadline > now) return state;
  // Only a hold that had started can receive credit after an interruption.
  if (active.timerKind === 'hold') return credit(state, 1, now, false);
  return setClock(state, 'prepare', null, PREP_MS);
}

export function suspend(state, now = Date.now()) {
  const settled = recover(state, now);
  if (settled !== state || state.active?.deadline == null) return settled;
  // A hold may finish once while away. A preparation must never start a hold
  // while hidden or let an unobserved hold accumulate credit.
  return state.active.timerKind === 'prepare' ? setClock(state, 'prepare', null, PREP_MS) : state;
}

export function tick(state, now = Date.now()) {
  const active = state.active;
  if (active?.deadline == null || now < active.deadline) return state;
  if (now - active.deadline > PREP_MS) return recover(state, now);
  if (active.timerKind === 'hold') return credit(state, 1, now);
  const { segment } = current(state, now);
  return segment.seconds ? setClock(state, 'hold', now + segment.seconds * 1000)
    : setClock(state, null, null);
}

export function advance(state, now = Date.now()) {
  const { phase, timerKind, remainingMs } = current(state, now);
  if (phase === 'preparing' || phase === 'running') return recover(state, now);
  if (phase === 'paused') return setClock(state, timerKind, now + remainingMs);
  if (phase === 'counting') return credit(state, 1, now);
  return setClock(startSession(state, now), 'prepare', now + PREP_MS);
}

export function completeSet(state, now = Date.now()) {
  const { phase, segment, rep } = current(state, now);
  if (phase !== 'counting') return state;
  return credit(state, segment.reps - rep + 1, now);
}

export function pause(state, now = Date.now()) {
  const settled = recover(state, now);
  if (settled !== state || state.active?.deadline == null) return settled;
  return setClock(state, state.active.timerKind, null, current(state, now).remainingMs);
}

export function reset(state) {
  return state.active ? { ...state, active: null } : state;
}

export function finishPartial(state, now = Date.now()) {
  const settled = recover(state, now);
  if (!settled.active?.completed) return reset(settled);
  return finishSession(settled, settled.active.completed, now);
}

function isTimestamp(value) {
  return integerIn(value, 0, 8640000000000000);
}

function isId(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function readOrder(value, version, errorCode) {
  if (version < 3) return 'grouped';
  if (value !== 'grouped' && value !== 'alternating') fail(errorCode);
  return value;
}

function readRecord(value, version) {
  if (!isObject(value) || !isId(value.id) || !isTimestamp(value.startedAt) ||
      !isTimestamp(value.finishedAt) || value.finishedAt < value.startedAt) fail('invalid_record');
  const routine = version === 1 ? DEFAULT_ROUTINE : readRoutine(value.routine);
  const total = totalFor(routine);
  // The first v1 backups contained full sessions and omitted the repetition count.
  const completedReps = version === 1 && !Object.hasOwn(value, 'completedReps') ? total : value.completedReps;
  if (!integerIn(completedReps, 1, total)) fail('invalid_record');
  return {
    id: value.id.toLowerCase(), routine, order: readOrder(value.order, version, 'invalid_record'),
    startedAt: value.startedAt, finishedAt: value.finishedAt, completedReps
  };
}

function sameRoutine(a, b) {
  // readRoutine constructs these snapshots in a fixed property order.
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function mergeRecords(existing, incoming, version) {
  if (!Array.isArray(incoming)) fail('invalid_record');
  const records = new Map(existing.map(item => [item.id, item]));
  for (const value of incoming) {
    const record = readRecord(value, version);
    const previous = records.get(record.id);
    if (previous && (previous.startedAt !== record.startedAt || previous.finishedAt !== record.finishedAt ||
        previous.completedReps !== record.completedReps || previous.order !== record.order || !sameRoutine(previous.routine, record.routine))) {
      fail('record_conflict');
    }
    records.set(record.id, record);
  }
  return [...records.values()].sort((a, b) =>
    b.finishedAt - a.finishedAt || a.id.localeCompare(b.id)
  );
}

function readActive(value, version) {
  if (value === null) return null;
  if (!isObject(value) || !isId(value.id) || !isTimestamp(value.startedAt)) fail('invalid_state');
  const routine = version === 1 ? DEFAULT_ROUTINE : readRoutine(value.routine);
  if (!integerIn(value.completed, 0, totalFor(routine) - 1)) fail('invalid_state');
  const { deadline, pausedMs } = value;
  const order = readOrder(value.order, version, 'invalid_state');
  const hasClock = deadline !== null || pausedMs !== null;
  const timerKind = version < 3 ? (hasClock ? 'hold' : null) : value.timerKind;
  if (![null, 'hold', 'prepare'].includes(timerKind) || hasClock !== (timerKind !== null)) fail('invalid_state');
  const step = stepAt(routine, value.completed, order);
  const duration = timerKind === 'prepare' ? PREP_MS : step.segment.seconds * 1000;
  if ((deadline !== null && (!duration || !isTimestamp(deadline))) ||
      (pausedMs !== null && !integerIn(pausedMs, 1, duration)) ||
      (deadline !== null && pausedMs !== null)) fail('invalid_state');
  return {
    id: value.id.toLowerCase(), routine, order, startedAt: value.startedAt,
    completed: value.completed, deadline, pausedMs, timerKind
  };
}

function readJSON(text) {
  try { return JSON.parse(text); }
  catch { fail('invalid_json'); }
}

export function loadState(storage = globalThis.localStorage) {
  // Older tabs keep writing their own key. Once v3 has saved, it takes precedence.
  let version = 3, raw = null;
  while (version > 0) {
    raw = storage.getItem('neck-practice.session.v' + version);
    if (raw !== null) break;
    version--;
  }
  if (raw === null) return initialState();
  const value = readJSON(raw);
  if (!isObject(value) || value.version !== version) fail('invalid_state');
  const routine = version === 1 ? DEFAULT_ROUTINE : readRoutine(value.routine);
  const history = mergeRecords([], value.history, version);
  const active = readActive(value.active, version);
  if (active && history.some(item => item.id === active.id)) fail('invalid_state');
  return { version: 3, routine, history, active };
}

export function saveState(state, storage = globalThis.localStorage) {
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function exportHistory(state) {
  return JSON.stringify({ format: BACKUP_FORMAT, version: 3, history: state.history }, null, 2);
}

export function importHistory(state, text) {
  const value = readJSON(text);
  if (!isObject(value) || value.format !== BACKUP_FORMAT || ![1, 2, 3].includes(value.version)) {
    fail('invalid_backup');
  }
  const history = mergeRecords(state.history, value.history, value.version);
  const finished = state.active && history.find(record => record.id === state.active.id);
  if (finished && (finished.startedAt !== state.active.startedAt || finished.completedReps < state.active.completed ||
      finished.order !== state.active.order || !sameRoutine(finished.routine, state.active.routine))) fail('record_conflict');
  if (!finished && history.length === state.history.length) return state;
  return { ...state, active: finished ? null : state.active, history };
}
