export const STORAGE_KEY = 'neck-practice.session.v1';
const BACKUP_FORMAT = 'neck-practice.history';

function segment(id, side, set, reps, seconds) {
  return Object.freeze({ id, side, set, reps, seconds });
}

export const PLAN = Object.freeze([
  segment('23', 'left', 1, 3, 30),
  segment('23', 'right', 1, 3, 30),
  segment('27', 'left', 1, 3, 30),
  segment('27', 'right', 1, 3, 30),
  segment('24', null, 1, 3, 30),
  segment('30', null, 1, 3, 30),
  segment('25', null, 1, 10, 0),
  segment('25', null, 2, 10, 0),
  segment('22A', null, 1, 10, 0),
  segment('22A', null, 2, 10, 0)
]);

// Store a single completed-repetition count. The side, set and next rep always
// follow from that count, including after a refresh or an interrupted timer.
const repetitions = PLAN.flatMap((item, index) =>
  Array.from({ length: item.reps }, (_, offset) => ({
    index, segment: item, rep: offset + 1
  }))
);

export function initialState() {
  return { version: 1, active: null, history: [] };
}

export function current(state, now = Date.now()) {
  const active = state.active;
  const completed = active?.completed ?? 0;
  const step = repetitions[completed];
  let phase = step.segment.seconds ? 'ready' : 'counting';
  let remainingMs = step.segment.seconds * 1000;
  if (active?.deadline != null) {
    phase = 'running';
    remainingMs = Math.max(0, Math.min(remainingMs, active.deadline - now));
  } else if (active?.pausedMs != null) {
    phase = 'paused';
    remainingMs = active.pausedMs;
  }
  return { ...step, phase, remainingMs, completed, total: repetitions.length };
}

function finishSession(state, completedReps, now) {
  const active = state.active;
  const record = {
    id: active.id, startedAt: active.startedAt,
    finishedAt: Math.max(active.startedAt, now), completedReps
  };
  return { ...state, active: null, history: mergeRecords(state.history, [record]) };
}

function creditRepetitions(state, amount, now) {
  const active = state.active;
  const completed = active.completed + amount;
  if (completed === repetitions.length) return finishSession(state, completed, now);
  return { ...state, active: { ...active, completed, deadline: null, pausedMs: null } };
}

export function tick(state, now = Date.now()) {
  if (state.active?.deadline == null || now < state.active.deadline) return state;
  return creditRepetitions(state, 1, state.active.deadline);
}

export function advance(state, now = Date.now()) {
  // A press on an overdue timer acknowledges exactly one completed hold.
  // The following hold still needs a separate, intentional start.
  const settled = tick(state, now);
  if (settled !== state) return settled;
  const { phase, remainingMs } = current(state, now);
  if (phase === 'running') return state;
  if (phase === 'counting') return creditRepetitions(state, 1, now);
  const active = state.active ?? {
    id: crypto.randomUUID(), startedAt: now, completed: 0
  };
  return { ...state, active: { ...active, deadline: now + remainingMs, pausedMs: null } };
}

export function completeSet(state, now = Date.now()) {
  const { phase, segment, rep } = current(state, now);
  if (phase !== 'counting') return state;
  return creditRepetitions(state, segment.reps - rep + 1, now);
}

export function pause(state, now = Date.now()) {
  const settled = tick(state, now);
  if (settled !== state || state.active?.deadline == null) return settled;
  const { remainingMs } = current(state, now);
  return { ...state, active: { ...state.active, deadline: null, pausedMs: remainingMs } };
}

export function reset(state) {
  return state.active ? { ...state, active: null } : state;
}

export function finishPartial(state, now = Date.now()) {
  const settled = tick(state, now);
  if (!settled.active?.completed) return reset(settled);
  return finishSession(settled, settled.active.completed, now);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isTimestamp(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000;
}

function isId(value) {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function readRecord(value) {
  if (!isObject(value) || !isId(value.id) || !isTimestamp(value.startedAt) ||
      !isTimestamp(value.finishedAt) || value.finishedAt < value.startedAt) {
    throw new Error('记录中的日期或编号无效。');
  }
  // Backups without this field only contained fully completed sessions.
  const completedReps = Object.hasOwn(value, 'completedReps') ? value.completedReps : repetitions.length;
  if (!Number.isInteger(completedReps) || completedReps < 1 || completedReps > repetitions.length) {
    throw new Error('记录中的完成次数无效。');
  }
  return {
    id: value.id.toLowerCase(), startedAt: value.startedAt,
    finishedAt: value.finishedAt, completedReps
  };
}

function mergeRecords(existing, incoming) {
  if (!Array.isArray(incoming)) throw new Error('文件缺少练习记录列表。');
  const records = new Map(existing.map(item => [item.id, item]));
  for (const value of incoming) {
    const record = readRecord(value);
    const previous = records.get(record.id);
    if (previous && (previous.startedAt !== record.startedAt || previous.finishedAt !== record.finishedAt ||
        previous.completedReps !== record.completedReps)) {
      throw new Error('同一条练习记录的内容存在冲突。');
    }
    records.set(record.id, record);
  }
  return [...records.values()].sort((a, b) =>
    b.finishedAt - a.finishedAt || a.id.localeCompare(b.id)
  );
}

function readActive(value) {
  if (value === null) return null;
  if (!isObject(value) || !isId(value.id) || !isTimestamp(value.startedAt) ||
      !Number.isInteger(value.completed) || !repetitions[value.completed]) {
    throw new Error('当前进度无效。');
  }
  const { deadline, pausedMs } = value;
  const duration = repetitions[value.completed].segment.seconds * 1000;
  if ((deadline !== null && (!duration || !isTimestamp(deadline))) ||
      (pausedMs !== null && (!Number.isInteger(pausedMs) || pausedMs <= 0 || pausedMs > duration)) ||
      (deadline !== null && pausedMs !== null)) {
    throw new Error('保存的计时进度无效。');
  }
  return {
    id: value.id.toLowerCase(), startedAt: value.startedAt,
    completed: value.completed, deadline, pausedMs
  };
}

function readJSON(text) {
  try { return JSON.parse(text); }
  catch { throw new Error('文件内容不是有效的 JSON。'); }
}

export function loadState(storage = globalThis.localStorage) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return initialState();
  const value = readJSON(raw);
  if (!isObject(value) || value.version !== 1) throw new Error('本地记录格式无法识别。');
  const history = mergeRecords([], value.history);
  const active = readActive(value.active);
  if (active && history.some(item => item.id === active.id)) {
    throw new Error('当前进度已包含在完成记录中。');
  }
  return { version: 1, history, active };
}

export function saveState(state, storage = globalThis.localStorage) {
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function exportHistory(state) {
  return JSON.stringify({ format: BACKUP_FORMAT, version: 1, history: state.history }, null, 2);
}

export function importHistory(state, text) {
  const value = readJSON(text);
  if (!isObject(value) || value.format !== BACKUP_FORMAT || value.version !== 1) {
    throw new Error('请选择由此页面导出的练习记录文件。');
  }
  const history = mergeRecords(state.history, value.history);
  // If another device completed this very session, its finished record wins.
  const active = history.some(item => item.id === state.active?.id) ? null : state.active;
  if (active === state.active && history.length === state.history.length) return state;
  return { ...state, active, history };
}
