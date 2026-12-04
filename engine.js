export const STORAGE_KEY = 'neck-practice.session.v2';
const LEGACY_STORAGE_KEY = 'neck-practice.session.v1';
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
  return { version: 2, routine: DEFAULT_ROUTINE, active: null, history: [] };
}

export function setRoutine(state, routine) {
  if (state.active) fail('session_active');
  return { ...state, routine: readRoutine(routine) };
}

function locate(routine, completed) {
  const segments = planFor(routine);
  let offset = completed;
  for (const [index, segment] of segments.entries()) {
    if (offset < segment.reps) return { index, segment, rep: offset + 1 };
    offset -= segment.reps;
  }
  fail('invalid_state');
}

export function current(state, now = Date.now()) {
  const active = state.active;
  const routine = routineFor(state);
  const completed = active?.completed ?? 0;
  const step = locate(routine, completed);
  let phase = step.segment.seconds ? 'ready' : 'counting';
  let remainingMs = step.segment.seconds * 1000;
  if (active?.deadline != null) {
    phase = 'running';
    remainingMs = Math.max(0, Math.min(remainingMs, active.deadline - now));
  } else if (active?.pausedMs != null) {
    phase = 'paused';
    remainingMs = active.pausedMs;
  }
  return { ...step, phase, remainingMs, completed, total: totalFor(routine) };
}

function startSession(state, now) {
  if (state.active) return state;
  const active = {
    id: crypto.randomUUID(), routine: routineFor(state), startedAt: now,
    completed: 0, deadline: null, pausedMs: null
  };
  return { ...state, active };
}

function finishSession(state, completedReps, now) {
  const active = state.active;
  const record = {
    id: active.id, routine: active.routine, startedAt: active.startedAt,
    finishedAt: Math.max(active.startedAt, now), completedReps
  };
  return { ...state, active: null, history: mergeRecords(state.history, [record], 2) };
}

function creditRepetitions(state, amount, now) {
  const active = state.active;
  const completed = active.completed + amount;
  if (completed === totalFor(active.routine)) return finishSession(state, completed, now);
  return { ...state, active: { ...active, completed, deadline: null, pausedMs: null } };
}

export function tick(state, now = Date.now()) {
  if (state.active?.deadline == null || now < state.active.deadline) return state;
  return creditRepetitions(state, 1, state.active.deadline);
}

export function advance(state, now = Date.now()) {
  // An expired hold only credits that rep. Each following hold requires a tap.
  const settled = tick(state, now);
  if (settled !== state) return settled;
  const { phase, remainingMs } = current(state, now);
  if (phase === 'running') return state;
  const session = startSession(state, now);
  if (phase === 'counting') return creditRepetitions(session, 1, now);
  return { ...session, active: { ...session.active, deadline: now + remainingMs, pausedMs: null } };
}

export function completeSet(state, now = Date.now()) {
  const { phase, segment, rep } = current(state, now);
  if (phase !== 'counting') return state;
  return creditRepetitions(startSession(state, now), segment.reps - rep + 1, now);
}

export function pause(state, now = Date.now()) {
  const settled = tick(state, now);
  if (settled !== state || state.active?.deadline == null) return settled;
  return { ...state, active: { ...state.active, deadline: null, pausedMs: current(state, now).remainingMs } };
}

export function reset(state) {
  return state.active ? { ...state, active: null } : state;
}

export function finishPartial(state, now = Date.now()) {
  const settled = tick(state, now);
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

function readRecord(value, version) {
  if (!isObject(value) || !isId(value.id) || !isTimestamp(value.startedAt) ||
      !isTimestamp(value.finishedAt) || value.finishedAt < value.startedAt) fail('invalid_record');
  const routine = version === 1 ? DEFAULT_ROUTINE : readRoutine(value.routine);
  const total = totalFor(routine);
  // The first v1 backups contained full sessions and omitted the repetition count.
  const completedReps = version === 1 && !Object.hasOwn(value, 'completedReps') ? total : value.completedReps;
  if (!integerIn(completedReps, 1, total)) fail('invalid_record');
  return {
    id: value.id.toLowerCase(), routine, startedAt: value.startedAt,
    finishedAt: value.finishedAt, completedReps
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
        previous.completedReps !== record.completedReps || !sameRoutine(previous.routine, record.routine))) {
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
  const duration = locate(routine, value.completed).segment.seconds * 1000;
  if ((deadline !== null && (!duration || !isTimestamp(deadline))) ||
      (pausedMs !== null && !integerIn(pausedMs, 1, duration)) ||
      (deadline !== null && pausedMs !== null)) fail('invalid_state');
  return {
    id: value.id.toLowerCase(), routine, startedAt: value.startedAt,
    completed: value.completed, deadline, pausedMs
  };
}

function readJSON(text) {
  try { return JSON.parse(text); }
  catch { fail('invalid_json'); }
}

export function loadState(storage = globalThis.localStorage) {
  // v1 pages keep writing their own key. Once v2 has saved, it always takes precedence.
  let raw = storage.getItem(STORAGE_KEY);
  let version = 2;
  if (raw === null) {
    raw = storage.getItem(LEGACY_STORAGE_KEY);
    version = 1;
  }
  if (raw === null) return initialState();
  const value = readJSON(raw);
  if (!isObject(value) || value.version !== version) fail('invalid_state');
  const routine = version === 1 ? DEFAULT_ROUTINE : readRoutine(value.routine);
  const history = mergeRecords([], value.history, version);
  const active = readActive(value.active, version);
  if (active && history.some(item => item.id === active.id)) fail('invalid_state');
  return { version: 2, routine, history, active };
}

export function saveState(state, storage = globalThis.localStorage) {
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function exportHistory(state) {
  return JSON.stringify({ format: BACKUP_FORMAT, version: 2, history: state.history }, null, 2);
}

export function importHistory(state, text) {
  const value = readJSON(text);
  if (!isObject(value) || value.format !== BACKUP_FORMAT || ![1, 2].includes(value.version)) {
    fail('invalid_backup');
  }
  const history = mergeRecords(state.history, value.history, value.version);
  const finished = state.active && history.find(record => record.id === state.active.id);
  if (finished && (finished.startedAt !== state.active.startedAt || finished.completedReps < state.active.completed ||
      !sameRoutine(finished.routine, state.active.routine))) fail('record_conflict');
  if (!finished && history.length === state.history.length) return state;
  return { ...state, active: finished ? null : state.active, history };
}
