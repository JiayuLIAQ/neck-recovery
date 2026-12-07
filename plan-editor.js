import { DEFAULT_ROUTINE } from './engine.js?v=3';
import { exerciseText } from './locale.js?v=3';

const copy = {
  zh: {
    title: '编辑训练计划',
    intro: '照医生或物理治疗师给你的安排，选择动作，填写每次练习的组数和次数。',
    sets: '每次练习组数', reps: '每组次数', sideReps: '每组每侧次数',
    hold: '每次保持（秒）', side: '练习侧别', both: '双侧', left: '仅左侧', right: '仅右侧',
    goal: '每日目标（次练习）', restore: '恢复示例', cancel: '取消', save: '保存计划',
    restored: '已载入示例，保存后生效。', choose: '请至少选择一个动作。',
    invalid: (field, min, max) => `请在「${field}」填写 ${min} 到 ${max} 之间的整数。`,
    saveFailed: '计划未保存，你填写的内容仍在此处。'
  },
  en: {
    title: 'Edit routine',
    intro: 'Choose the exercises, sets and repetitions in the plan from your clinician or physiotherapist.',
    sets: 'Sets per session', reps: 'Reps per set', sideReps: 'Reps per side per set',
    hold: 'Hold per rep (sec)', side: 'Side to practise', both: 'Both sides', left: 'Left only', right: 'Right only',
    goal: 'Daily goal (sessions)', restore: 'Restore example', cancel: 'Cancel', save: 'Save routine',
    restored: 'Example loaded. Save to apply it.', choose: 'Choose at least one exercise.',
    invalid: (field, min, max) => `Enter a whole number from ${min} to ${max} for “${field}”.`,
    saveFailed: 'Your routine could not be saved. Your edits are still here.'
  }
};

function numberField(name, label, min, max) {
  return `<label class="editor-field"><span>${label}</span>
    <input type="number" name="${name}" min="${min}" max="${max}" step="1" inputmode="numeric" required></label>`;
}

function exerciseCard(template, selected, lang, words) {
  const exercise = selected ?? template;
  const bilateral = template.side !== null;
  const card = document.createElement('section');
  card.className = 'editor-card';
  card.dataset.id = template.id;
  card.innerHTML = `<label class="editor-toggle">
      <input type="checkbox" name="include" aria-controls="editor-fields-${template.id}">
      <span class="editor-id">${template.id}</span><span class="editor-name" id="editor-name-${template.id}"></span>
    </label>
    <fieldset class="editor-fields" id="editor-fields-${template.id}" aria-labelledby="editor-name-${template.id}">
      ${numberField('sets', words.sets, 1, 20)}
      ${numberField('reps', bilateral ? words.sideReps : words.reps, 1, 100)}
      ${template.seconds ? numberField('seconds', words.hold, 1, 300) : ''}
      ${bilateral ? `<label class="editor-field"><span>${words.side}</span><select name="side">
        <option value="both">${words.both}</option><option value="left">${words.left}</option>
        <option value="right">${words.right}</option></select></label>` : ''}
    </fieldset>`;
  card.querySelector('.editor-name').textContent = exerciseText(lang, template.id).name;
  const checkbox = card.querySelector('[name=include]');
  const fields = card.querySelector('fieldset');
  checkbox.checked = Boolean(selected);
  for (const input of fields.querySelectorAll('input, select')) input.value = exercise[input.name];
  function toggleFields() {
    fields.disabled = !checkbox.checked;
    fields.hidden = !checkbox.checked;
  }
  checkbox.addEventListener('change', toggleFields);
  toggleFields();
  return card;
}

function readCard(card) {
  const value = name => card.querySelector(`[name="${name}"]`)?.value;
  return {
    id: card.dataset.id, sets: Number(value('sets')), reps: Number(value('reps')),
    seconds: Number(value('seconds') ?? 0), side: value('side') ?? null
  };
}

export function openPlanEditor({ routine, lang, onSave }) {
  const dialog = document.getElementById('plan-editor');
  if (dialog.open) return;
  const words = copy[lang];
  dialog.innerHTML = `<form class="editor-form" novalidate>
    <header class="editor-head"><h2 id="editor-title" tabindex="-1" autofocus>${words.title}</h2>
      <p class="editor-intro">${words.intro}</p></header>
    <div class="editor-exercises"></div>
    <label class="editor-goal"><span>${words.goal}</span>
      <input type="number" name="dailyGoal" min="1" max="10" step="1" inputmode="numeric" required></label>
    <p class="editor-error" role="alert" hidden></p>
    <p class="editor-status" role="status" hidden></p>
    <footer class="editor-actions">
      <button type="button" class="secondary editor-restore">${words.restore}</button>
      <button type="button" class="secondary editor-cancel">${words.cancel}</button>
      <button type="submit" class="primary editor-save">${words.save}</button>
    </footer></form>`;
  const form = dialog.querySelector('form');
  const list = form.querySelector('.editor-exercises');
  const goal = form.elements.dailyGoal;
  const error = form.querySelector('.editor-error');
  const status = form.querySelector('.editor-status');
  const save = form.querySelector('.editor-save');
  const cancel = form.querySelector('.editor-cancel');
  const restore = form.querySelector('.editor-restore');

  function fill(draft) {
    goal.value = draft.dailyGoal;
    const templates = DEFAULT_ROUTINE.exercises;
    const selected = new Map(draft.exercises.map(item => [item.id, item]));
    const order = [...selected.keys(), ...templates.filter(item => !selected.has(item.id)).map(item => item.id)];
    list.replaceChildren(...order.map(id =>
      exerciseCard(templates.find(item => item.id === id), selected.get(id), lang, words)));
  }
  function clearMessages() {
    error.hidden = status.hidden = true;
    error.textContent = status.textContent = '';
    for (const input of form.querySelectorAll('[aria-invalid]')) input.removeAttribute('aria-invalid');
  }
  function reportError(message, field) {
    error.textContent = message;
    error.hidden = false;
    if (field) {
      field.setAttribute('aria-invalid', 'true');
      field.focus();
    }
  }
  fill(routine);
  form.addEventListener('input', clearMessages);
  restore.onclick = () => {
    clearMessages();
    fill(DEFAULT_ROUTINE);
    status.textContent = words.restored;
    status.hidden = false;
  };
  cancel.onclick = () => dialog.close();
  dialog.oncancel = event => { if (save.disabled) event.preventDefault(); };
  form.onsubmit = async event => {
    event.preventDefault();
    if (save.disabled) return;
    clearMessages();
    const checked = [...list.querySelectorAll('input[name=include]:checked')];
    if (!checked.length) {
      reportError(words.choose, list.querySelector('[name=include]'));
      return;
    }
    const invalid = form.querySelector('input[type=number]:enabled:invalid');
    if (invalid) {
      const label = invalid.labels[0].querySelector('span').textContent;
      const message = words.invalid(label, invalid.min, invalid.max);
      reportError(message, invalid);
      invalid.setCustomValidity(message);
      invalid.reportValidity();
      invalid.setCustomValidity('');
      return;
    }
    const draft = { dailyGoal: Number(goal.value), exercises: checked.map(input => readCard(input.closest('.editor-card'))) };
    save.disabled = cancel.disabled = restore.disabled = true;
    form.inert = true;
    try {
      if (await onSave(draft)) dialog.close();
      else reportError(words.saveFailed);
    } catch {
      reportError(words.saveFailed);
    } finally {
      save.disabled = cancel.disabled = restore.disabled = false;
      form.inert = false;
      if (dialog.open) save.focus();
    }
  };
  dialog.showModal();
  dialog.scrollTop = 0;
}
