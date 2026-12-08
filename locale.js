const exerciseCopy = {
  en: {
    '23': {
      name: 'Upper trapezius stretch', type: 'Stretch',
      left: 'Reach your left hand behind your back. Rest your right hand on your head and gently bring your right ear toward your right shoulder to stretch the left side of your neck.',
      right: 'Reach your right hand behind your back. Rest your left hand on your head and gently bring your left ear toward your left shoulder to stretch the right side of your neck.'
    },
    '27': {
      name: 'Levator scapulae stretch', type: 'Stretch',
      left: 'Place your left hand on your left shoulder blade. Rest your right hand on your head and gently look down toward your right armpit to stretch the left side.',
      right: 'Place your right hand on your right shoulder blade. Rest your left hand on your head and gently look down toward your left armpit to stretch the right side.'
    },
    '24': {
      name: 'Corner stretch', type: 'Stretch',
      cue: 'Face a corner and place one hand on each wall, just above shoulder height. Lean forward gently until you feel a comfortable stretch across your chest.'
    },
    '30': {
      name: 'Upper back stretch', type: 'Stretch',
      cue: 'Clasp your hands in front of you and straighten your arms. Gently spread your shoulder blades apart and bend your head forward.'
    },
    '25': {
      name: 'Chin tuck', type: 'Mobility',
      cue: 'Look straight ahead and keep your chin level. Draw your head straight back, then return to the starting position.'
    },
    '22A': {
      name: 'Shoulder shrugs', type: 'Strength',
      cue: 'Move your shoulders up and down, and forward and back, as shown on your exercise sheet.'
    }
  },
  zh: {
    '23': {
      name: '上斜方肌拉伸', type: '拉伸',
      left: '左手放到背后，右手轻扶头部，让右耳慢慢靠近右肩，感受左侧颈部轻柔的拉伸。',
      right: '右手放到背后，左手轻扶头部，让左耳慢慢靠近左肩，感受右侧颈部轻柔的拉伸。'
    },
    '27': {
      name: '肩胛提肌拉伸', type: '拉伸',
      left: '左手搭在左肩胛骨上，右手轻扶头部，脸朝右下方，轻轻低头拉伸左侧。',
      right: '右手搭在右肩胛骨上，左手轻扶头部，脸朝左下方，轻轻低头拉伸右侧。'
    },
    '24': {
      name: '墙角扩胸拉伸', type: '拉伸',
      cue: '面向墙角站立，双手分别扶住两面墙，略高于肩。身体轻轻前倾，直到胸前有舒适的拉伸感。'
    },
    '30': {
      name: '颈背前伸拉伸', type: '拉伸',
      cue: '双手在身前交握，手臂向前伸直，轻轻分开肩胛骨，同时向前低头。'
    },
    '25': {
      name: '下巴回收', type: '活动',
      cue: '眼睛平视，下巴保持水平，头部平直向后收，再放松回到起始位置。'
    },
    '22A': {
      name: '耸肩练习', type: '力量',
      cue: '按动作单做肩膀向上、向下、向前和向后的动作。'
    }
  }
};

export function exerciseText(lang, id) {
  const copy = exerciseCopy[lang][id];
  return {name: copy.name, type: copy.type, cue: side => copy.cue ?? copy[side]};
}

const plural = (n, singular, multiple = singular + 's') => n + ' ' + (n === 1 ? singular : multiple);

export const messages = {
  en: {
    locale: 'en-GB',
    brand: 'Neck Practice', historyTitle: 'Practice history', trainingTitle: 'Neck exercise timer',
    example: 'This is a six-exercise example. Match the exercises and timing to your clinician’s plan.',
    custom: 'Your saved routine. Use the exercises and timing your clinician gave you.',
    left: 'Left side', right: 'Right side', illustration: 'Exercise guide', today: 'Today',
    sideCaption: side => side === 'right' ? 'Right-side stretch' : 'Left-side stretch',
    demo: side => side === 'right' ? 'Right side shown' : 'Left side shown',
    soundOn: 'Turn sound on', soundOff: 'Turn sound off',
    unavailable: 'Browser records could not be opened. You can still use the timer. Export your finished sessions before leaving.',
    readError: 'Your records could not be read. You can continue this session and export a backup when you finish.',
    saveError: 'This browser could not save your records. Export a backup from Practice history before leaving.',
    currentExercise: 'Current exercise', upNext: 'Up next',
    readyHint: 'Take 5 seconds to get ready. Between holds, rest for 5 seconds before the next one starts automatically.',
    prepareCue: 'Get ready', holdCue: 'Hold the stretch', countCue: 'Count at your own pace',
    restCue: step => 'Relax until the timer ends. Up next is ' + step + '.',
    pausedPrep: 'Preparation paused', pausedRest: 'Rest paused', pausedHold: 'Hold paused',
    altOrder: 'Alternate left and right after each hold.', groupedOrder: 'Finish the left side before starting the right.',
    soundTested: 'Two short notes signal preparation or rest. One longer note means start. If the three test notes were silent, check media volume and Bluetooth output.',
    soundFailed: 'Sound could not play. Allow audio in this browser, check your media volume and try the sound test again.',
    soundWaiting: 'Playing the sound test…',
    finished: n => 'Session complete. ' + plural(n, 'exercise') + ' saved to your history.',
    ordinal: (i, n) => 'Exercise ' + i + ' of ' + n,
    type: (id, category) => 'Sheet code ' + id + ' · ' + category,
    sourceLabel: 'Original exercise card (VHI)',
    rep: (i, n) => 'Rep ' + i + ' of ' + n,
    set: i => 'Set ' + i,
    sets: (i, n) => 'Set ' + i + ' of ' + n,
    planCount: n => plural(n, 'exercise'),
    sessionProgress: (i, n) => i + ' / ' + plural(n, 'exercise'),
    exerciseLink: (id, name, dose) => 'View instructions for ' + id + ', ' + name + ', ' + dose,
    historyStats: ['Practice days', 'Full sessions this week', 'Full sessions overall'],
    recordCount: n => plural(n, 'record'),
    recordReps: (done, total) => done + ' / ' + plural(total, 'rep'),
    historyFull: 'Full session', historyPartial: 'Partial session', historyEmpty: 'No sessions yet',
    historyHint: 'Finish a session or end it early to save your progress here.', backToTraining: 'Back to training',
    weekSummary: (date, full, partial) => date + ': ' + plural(full, 'full session') + ', ' + plural(partial, 'partial session'),
    divider: ', ', phraseJoin: ' · ', download: 'neck-practice-history-',
    clockStatus: {ready: 'Preparation time', preparing: 'Get ready', resting: 'Rest remaining', running: 'Hold remaining', counting: 'Reps completed'},
    action: {ready: 'Start session', paused: 'Resume', preparing: 'Pause', running: 'Pause', counting: 'Log 1 rep'},
    startPrep: 'Start preparation',
    back: 'Back', returnPractice: 'Return to session', end: 'End session', saveEnd: 'Save and end',
    endKicker: 'End this session', saveTitle: 'Save your progress?', endTitle: 'End this session?',
    partialHint: n => 'You’ve completed ' + plural(n, 'rep') + '. Your progress will be saved as a partial session.',
    endHint: 'You have not completed a rep yet. Ending this session will take you back to the first exercise.',
    partialSaved: 'Session progress saved.', ended: 'Session ended.',
    saved: 'Your routine has been saved.', sessionActive: 'Finish or end the current session before editing your routine.',
    changed: 'Your routine changed in another tab. Reopen the editor to see the latest version.',
    imported: n => 'Imported ' + plural(n, 'new session') + '.', nothingImported: 'No new sessions were found in the backup.',
    errors: {
      invalid_json: 'Import failed. The file is not valid JSON.',
      invalid_backup: 'Choose a history backup exported from Neck Practice.',
      invalid_record: 'Import failed. The file contains an invalid session record.',
      invalid_routine: 'Import failed. A session contains an invalid routine.',
      invalid_state: 'Import failed. The stored session data is invalid.',
      record_conflict: 'Import failed. Two records with the same ID contain different information.',
      session_active: 'Finish or end the current session first.',
      generic: 'This backup could not be imported. Check the file and try again.'
    }
  },
  zh: {
    locale: 'zh-CN',
    brand: '舒颈', historyTitle: '训练记录', trainingTitle: '颈部恢复训练',
    example: '这是六个动作的示例计划。请按医生或物理治疗师的要求调整动作和次数。',
    custom: '正在使用你保存的计划，请按医生或物理治疗师的要求练习。',
    left: '左侧', right: '右侧', illustration: '动作示意', today: '今天',
    sideCaption: side => side === 'right' ? '拉伸右侧' : '拉伸左侧',
    demo: side => side === 'right' ? '示范右侧' : '示范左侧',
    soundOn: '开启提示音', soundOff: '关闭提示音',
    unavailable: '无法读取浏览器记录。本页暂时只在内存中计时，请在离开前导出已结束的练习。',
    readError: '无法读取本地记录。此次练习仍可继续，结束后请导出备份。',
    saveError: '浏览器未能保存记录。请在离开前到「训练记录」导出备份。',
    currentExercise: '当前动作', upNext: '接下来',
    readyHint: '开始前先准备 5 秒。每次拉伸结束后休息 5 秒，再自动开始下一次。',
    prepareCue: '准备动作', holdCue: '保持拉伸', countCue: '按自己的节奏计数',
    restCue: step => '放松休息，倒计时结束后开始' + step + '。',
    pausedPrep: '准备已暂停', pausedRest: '休息已暂停', pausedHold: '拉伸已暂停',
    altOrder: '每做完一次就换边，左右交替。', groupedOrder: '做完左侧的次数后再换到右侧。',
    soundTested: '两声短音提示准备或休息，一声长音提示开始。如果没听到刚才的三声试听音，请检查媒体音量和蓝牙输出设备。',
    soundFailed: '未能播放声音。请允许浏览器播放音频，检查媒体音量后再点试听。',
    soundWaiting: '正在播放试听音…',
    finished: n => '本次训练已完成，' + n + ' 个动作已记入训练记录。',
    ordinal: (i, n) => '动作 ' + i + ' / ' + n,
    type: (id, category) => '动作单编号 ' + id + ' · ' + category,
    sourceLabel: '查看 VHI 原版动作图（英文）',
    rep: (i, n) => '第 ' + i + ' / ' + n + ' 次',
    set: i => '第 ' + i + ' 组',
    sets: (i, n) => '第 ' + i + ' / ' + n + ' 组',
    planCount: n => '共 ' + n + ' 项', sessionProgress: (i, n) => i + ' / ' + n + ' 项',
    exerciseLink: (id, name, dose) => id + ' ' + name + '，' + dose + '，查看动作说明',
    historyStats: ['累计练习天数', '本周完整训练', '累计完整训练'],
    recordCount: n => '共 ' + n + ' 条',
    recordReps: (done, total) => done + ' / ' + total + ' 次动作',
    historyFull: '完整训练', historyPartial: '部分完成', historyEmpty: '还没有训练记录',
    historyHint: '完成一套练习或提前结束后，进度会显示在这里。', backToTraining: '回到训练台',
    weekSummary: (date, full, partial) => date + '，完整训练 ' + full + ' 次，部分训练 ' + partial + ' 次',
    divider: '，', phraseJoin: ' · ', download: '舒颈-训练记录-',
    clockStatus: {ready: '准备时长', preparing: '准备倒计时', resting: '休息倒计时', running: '保持倒计时', counting: '本组已完成'},
    action: {ready: '开始本次训练', paused: '继续训练', preparing: '暂停', running: '暂停', counting: '记 1 次'},
    startPrep: '开始准备',
    back: '返回', returnPractice: '返回练习', end: '结束练习', saveEnd: '保存并结束',
    endKicker: '结束本次练习', saveTitle: '保存本次进度？', endTitle: '结束本次练习？',
    partialHint: n => '已经完成 ' + n + ' 次动作，将保存为一条部分完成的记录。',
    endHint: '当前还没有做完一次动作，结束后将回到第一项。',
    partialSaved: '本次进度已保存。', ended: '本次练习已结束。',
    saved: '已保存你的训练安排。', sessionActive: '请先完成或结束本次训练，再编辑训练安排。',
    changed: '训练安排已在另一个标签页中更改。请重新打开编辑器查看最新安排。',
    imported: n => '已导入 ' + n + ' 条训练记录。', nothingImported: '文件中没有新的训练记录。',
    errors: {
      invalid_json: '导入失败，文件内容不是有效的 JSON。',
      invalid_backup: '请选择由舒颈导出的训练记录备份。',
      invalid_record: '导入失败，文件中有无效的训练记录。',
      invalid_routine: '导入失败，记录中的训练安排无效。',
      invalid_state: '导入失败，保存的训练数据无效。',
      record_conflict: '导入失败，相同编号的训练记录内容不一致。',
      session_active: '请先完成或结束本次训练。',
      generic: '无法导入这份备份，请检查文件后重试。'
    }
  }
};

export function doseText(lang, {side, sets, reps, seconds}) {
  if (lang === 'zh') {
    const which = {both: '每侧 ', left: '左侧 ', right: '右侧 '}[side] ?? '';
    const count = sets > 1 ? which + sets + ' 组 × ' + reps + ' 次' : which + reps + ' 次';
    return count + (seconds ? ' · 每次 ' + seconds + ' 秒' : '');
  }
  const perSide = {both: ' per side', left: ' on the left', right: ' on the right'}[side] ?? '';
  const count = (sets > 1 ? sets + ' × ' : '') + plural(reps, 'rep') + perSide;
  return count + (seconds ? ' · ' + seconds + ' s hold' : '');
}
