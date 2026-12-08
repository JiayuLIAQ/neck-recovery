import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_ROUTINE, PREP_MS, advance, completeSet, current, exportHistory,
  finishPartial, importHistory, initialState, loadState, pause, progressBySegment,
  recover, saveState, setRoutine, suspend, tick
} from '../engine.js';

const start = 100000;
const storage = () => {
  const contents = new Map();
  return { getItem: key => contents.get(key) ?? null, setItem: (key, value) => contents.set(key, value) };
};

test('timed reps start after preparation and automatically alternate sides in both stretches', () => {
  let state = advance(initialState(), start), now = start;
  for (const exercise of ['23', '27']) {
    for (const rep of [1, 2, 3]) {
      for (const side of ['left', 'right']) {
        const step = current(state, now);
        assert.deepEqual([step.phase, step.segment.id, step.rep, step.segment.side], ['preparing', exercise, rep, side]);
        assert.equal(step.remainingMs, PREP_MS);
        state = tick(state, now += PREP_MS);
        assert.equal(current(state, now).phase, 'running');
        assert.equal(current(state, now).remainingMs, 30000);
        state = tick(state, now += 30000);
      }
    }
  }
  assert.equal(current(state, now).segment.id, '24');
  assert.equal(current(state, now).completed, 12);
});

test('every 30-second hold has a full 5-second lead-in, with no trailing wait after the last hold', () => {
  const exercises = [
    { id: '23', side: 'left', sets: 1, reps: 2, seconds: 30 },
    { id: '27', side: 'right', sets: 1, reps: 1, seconds: 30 }
  ];
  let state = advance(setRoutine(initialState(), { dailyGoal: 1, exercises }), start);
  let now = start;
  for (const [id, side, rep] of [['23', 'left', 1], ['23', 'left', 2], ['27', 'right', 1]]) {
    const prep = current(state, now);
    assert.deepEqual([prep.segment.id, prep.segment.side, prep.rep], [id, side, rep]);
    assert.equal(prep.phase, 'preparing');
    assert.equal(prep.remainingMs, 5000);
    assert.equal(tick(state, now + 4999), state);
    assert.equal(current(state, now + 4999).remainingMs, 1);

    now += 5000;
    state = tick(state, now);
    const hold = current(state, now);
    assert.equal(hold.phase, 'running');
    assert.equal(hold.remainingMs, 30000);
    assert.equal(tick(state, now + 29999), state);
    assert.equal(state.history.length, 0);
    now += 30000;
    state = tick(state, now);
  }
  assert.equal(state.active, null);
  assert.equal(state.history.length, 1);
  assert.equal(state.history[0].completedReps, 3);
  assert.equal(state.history[0].finishedAt, now);
  assert.equal(tick(state, now + 5000), state);
});

test('pause preserves either clock; a briefly delayed foreground tick presents one full next phase', () => {
  let state = pause(advance(initialState(), start), start + 2000);
  assert.equal(current(state).timerKind, 'prepare');
  assert.equal(current(state).remainingMs, 3000);
  state = advance(state, start + 4000);
  state = tick(state, start + 9000); // Prep expired 2 s ago, but the hold starts on this tick.
  assert.equal(state.active.deadline, start + 39000);
  state = pause(state, start + 10000);
  assert.equal(current(state).timerKind, 'hold');
  assert.equal(current(state).remainingMs, 29000);
  state = advance(state, start + 40000);
  state = tick(state, start + 72000);
  assert.equal(state.active.completed, 1);
  assert.equal(state.active.deadline, start + 72000 + PREP_MS);
});

test('interruption credits at most the observed hold and requires fresh preparation', () => {
  const prep = advance(initialState(), start);
  const hold = tick(prep, start + PREP_MS);
  assert.equal(suspend(prep, start + 200).active.pausedMs, PREP_MS);
  for (const transition of [recover, suspend, tick]) {
    const unseen = transition(prep, start + 2 * PREP_MS + 1);
    assert.equal(unseen.active.completed, 0);
    assert.equal(unseen.active.pausedMs, PREP_MS);
    const afterHold = transition(hold, hold.active.deadline + PREP_MS + 1);
    assert.equal(afterHold.active.completed, 1);
    assert.equal(afterHold.active.pausedMs, PREP_MS);
    assert.equal(tick(afterHold, start + 86400000), afterHold);
  }
  assert.equal(finishPartial(prep, start + 60000).history.length, 0);
});

test('counted exercises get one prep on entry, require manual credit, and can lead into a timed exercise', () => {
  const exercises = ['25', '22A', '24'].map(id => ({
    id, side: null, sets: id === '25' ? 2 : 1, reps: 1, seconds: id === '24' ? 2 : 0
  }));
  let state = setRoutine(initialState(), { dailyGoal: 1, exercises });
  assert.equal(current(state).phase, 'ready');
  state = advance(state, start);
  assert.equal(completeSet(state, start), state);
  state = tick(state, start + PREP_MS);
  assert.equal(current(state).phase, 'counting');
  assert.equal(tick(state, start + 60000), state);
  state = advance(state, start + 60000);
  assert.equal(current(state).phase, 'counting'); // Same exercise, second set.
  state = completeSet(state, start + 60001);
  assert.equal(current(state).phase, 'preparing'); // New counted exercise.
  state = tick(state, state.active.deadline);
  state = completeSet(state, start + 66000);
  assert.equal(current(state).phase, 'preparing'); // Timed exercise.
  state = tick(state, state.active.deadline);
  state = tick(state, state.active.deadline);
  assert.equal(state.active, null);
  assert.equal(state.history[0].completedReps, 4);
});

test('v1/v2 histories and in-flight holds keep grouped order; v3 partial records retain alternating order', () => {
  for (const version of [1, 2]) {
    const oldRecord = { id: crypto.randomUUID(), startedAt: start, finishedAt: start+90000, completedReps: 2 };
    const active = { id: crypto.randomUUID(), startedAt: start, completed: 2, deadline: null, pausedMs: 8000 };
    const persisted = storage();
    const old = { version, active, history: [oldRecord] };
    if (version === 2) active.routine = oldRecord.routine = old.routine = DEFAULT_ROUTINE;
    persisted.setItem('neck-practice.session.v'+version, JSON.stringify(old));
    let state = loadState(persisted);
    assert.deepEqual([current(state).segment.side, current(state).rep, current(state).remainingMs], ['left', 3, 8000]);
    assert.equal(state.active.id, active.id);
    assert.equal(state.history[0].order, 'grouped');
    const counts = order => progressBySegment(DEFAULT_ROUTINE, 2, order).slice(0, 2).map(part => part.done);
    assert.deepEqual(counts(state.history[0].order), [2, 0]);
    state = advance(finishPartial(state, start + 90000), start + 100000);
    for (let i = 0; i < 4; i++) state = tick(state, state.active.deadline);
    state = finishPartial(state, start + 200000);
    const saved = state.history[0];
    assert.equal(saved.completedReps, 2);
    assert.equal(saved.order, 'alternating');
    assert.deepEqual(counts(saved.order), [1, 1]);
    saveState(state, persisted);
    assert.deepEqual(loadState(persisted), state);
    assert.deepEqual(importHistory(initialState(), exportHistory(state)).history, state.history);
    const backup = JSON.stringify({ format: 'neck-practice.history', version, history: [oldRecord] });
    assert.equal(importHistory(state, backup), state);
  }
});
