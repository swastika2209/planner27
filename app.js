import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  setPersistence,
  browserLocalPersistence,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signInAnonymously,
  signInWithCustomToken,
  signOut
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

//Constants
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const AREAS = ['Health💪', 'Study and career📚', 'Money💰', 'Travel✈️ ', 'People💕', 'Hobbies and self-care🎨'];
const HABIT_SUGGESTIONS = ['Wake up early', 'Eat Heakthy', 'Yoga', '2L water consumption', 'Meditation', '10k steps Walk', 'Study', 'Journaling', 'Skincare', 'Following Routine strictly', 'Sleep by 12', 'Less screen time'];
const MOODS = ['Great😄', 'Good🙂', 'Okay okay😐', 'Low😔'];
const MONTH_MOODS = ['Amazing🤩', 'Happy😊', 'Memorable😌', 'Stressful😵', 'Sad😢'];

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

// helper
const getDate = (wIdx, dIdx) => new Date(Date.UTC(2026, 11, 28 + wIdx * 7 + dIdx));
const fmtDate = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const weekKey = (wIdx) => 'week-' + getDate(wIdx, 0).toISOString().slice(0, 10);
const getCurrentWeekIndex = () => Math.max(0, Math.min(52, Math.floor((Date.now() - getDate(0, 0).getTime()) / 604800000)));
const blankWeek = () => ({ focus: '', reward: '', affirm: '', tasks: DAYS.map(() => []), checks: {}, days: {} });
const calcPct = (arr) => arr.length ? Math.round((arr.filter(Boolean).length / arr.length) * 100) : 0;

// App state
let auth = null;
let db = null;
let appId = typeof __app_id !== 'undefined' ? __app_id : 'my-2027-planner';
let currentUser = null;
let currentWeekIdx = getCurrentWeekIndex();
let weekData = blankWeek();
let habitsList = [];
let goalsList = [];
let visionNote = '';
let visionPhoto = '';
let monthsData = {};
let saveChain = Promise.resolve();
let loadToken = 0;

//Helper toat
let toastTimer = null;
function showToast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('opacity-0', 'pointer-events-none');
  t.classList.add('opacity-100');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.classList.remove('opacity-100');
    t.classList.add('opacity-0', 'pointer-events-none');
  }, 2600);
}

function setSyncStatus(msg) {
  $('#sync-badge').textContent = msg;
  $('#status-mobile').textContent = msg;
}

// Theme toggle
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const icon = theme === 'dark' ? '☀️' : '🌙';
  $('#theme-btn').textContent = icon;
  $('#auth-theme-btn').textContent = icon;
}
function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') || 'light';
  applyTheme(cur === 'dark' ? 'light' : 'dark');
}
//sys pref inialize
const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
applyTheme(prefersDark ? 'dark' : 'light');
$('#theme-btn').addEventListener('click', toggleTheme);
$('#auth-theme-btn').addEventListener('click', toggleTheme);

//nav
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b === btn));
    ['week', 'habits', 'vision', 'year'].forEach(t => {
      $('#tab-' + t).classList.toggle('hidden', t !== target);
    });
  });
});


// login guest
function localKey(docId) {
  const uid = currentUser?.uid || 'guest';
  return `p27-${uid}-${docId}`;
}

async function readDoc(docId) {
  if (!currentUser) return null;
  if (db) {
    const ref = doc(db, 'artifacts', appId, 'users', currentUser.uid, 'planner', docId);
    const snap = await getDoc(ref);
    return snap.exists() ? snap.data() : null;
  }
  try {
    return JSON.parse(localStorage.getItem(localKey(docId)));
  } catch {
    return null;
  }
}

function writeDoc(docId, data) {
  if (!currentUser) return;
  const copy = JSON.parse(JSON.stringify(data));
  setSyncStatus('Saving…');
  saveChain = saveChain.then(async () => {
    if (db) {
      const ref = doc(db, 'artifacts', appId, 'users', currentUser.uid, 'planner', docId);
      await setDoc(ref, copy);
      setSyncStatus('Saved ✓');
    } else {
      localStorage.setItem(localKey(docId), JSON.stringify(copy));
      setSyncStatus('Saved on device ✓');
    }
  }).catch((err) => {
    console.error('Save error:', err);
    setSyncStatus('Save failed');
    showToast('Couldn’t save. Check your connection.');
  });
}

const saveWeek = () => writeDoc(weekKey(currentWeekIdx), weekData);
const saveHabits = () => writeDoc('habits', { list: habitsList });
const saveVision = () => writeDoc('vision', { list: goalsList, note: visionNote });
const saveMonths = () => writeDoc('months', { m: monthsData });

//day complition
const dayItems = (dIdx) => [
  ...(weekData.tasks[dIdx] || []).map(t => !!t.done),
  ...habitsList.map(h => !!weekData.checks?.[h.id]?.[dIdx])
];

//week summart
function renderWeekHeader() {
  $('#w-focus').value = weekData.focus || '';
  $('#w-reward').value = weekData.reward || '';
  $('#w-affirm').value = weekData.affirm || '';

  const all = DAYS.flatMap((_, d) => dayItems(d));
  const p = calcPct(all);
  $('#week-ring').style.setProperty('--p', p);
  $('#week-ring-text').textContent = p + '%';
  $('#week-ring-sub').textContent = `${all.filter(Boolean).length} of ${all.length} tasks & habits done`;

  $('#week-bars').replaceChildren(...DAYS.map((name, d) => {
    const dp = calcPct(dayItems(d));
    const bar = el('div', { className: 'bar w-full', title: `${name}: ${dp}%` });
    bar.style.height = Math.max(4, Math.round(dp * 0.92)) + '%';
    return el('div', { className: 'flex-1 flex flex-col items-center justify-end h-full gap-1' },
      el('span', { className: 'text-[10px] font-bold opacity-70', textContent: dp + '%' }),
      el('div', { className: 'w-full flex-1 flex items-end' }, bar),
      el('span', { className: 'text-xs font-bold', textContent: name.slice(0, 3) })
    );
  }));
}

// days card div
function renderDays() {
  $('#days-grid').replaceChildren(...DAYS.map((dayName, dIdx) => {
    const list = weekData.tasks[dIdx] || (weekData.tasks[dIdx] = []);
    const dp = calcPct(dayItems(dIdx));
    const ring = el('div', { className: 'ring ring-sm shrink-0' }, el('b', { textContent: dp + '%' }));
    ring.style.setProperty('--p', dp);

    //tsk box row
    const taskRows = list.map((t, tIdx) => {
      const cb = el('input', { type: 'checkbox', className: 'chk', checked: !!t.done, ariaLabel: t.text });
      cb.onchange = () => { t.done = cb.checked; saveWeek(); renderWeekHeader(); renderDays(); };
      const del = el('button', { className: 'text-lg px-2 py-1 opacity-60 hover:opacity-100 cursor-pointer', textContent: '×', ariaLabel: 'Delete ' + t.text });
      del.onclick = () => { list.splice(tIdx, 1); saveWeek(); renderWeekHeader(); renderDays(); };
      return el('div', { className: 'flex items-center gap-2.5 py-1.5' },
        cb,
        el('span', { className: `flex-1 text-sm break-words ${t.done ? 'line-through opacity-60' : ''}`, textContent: t.text }),
        del
      );
    });

    // Add task
    const addInput = el('input', { type: 'text', className: 'line flex-1 text-sm', placeholder: 'Add a task…', ariaLabel: 'Add a task for ' + dayName, maxLength: 100 });
    addInput.setAttribute('list', 'task-ideas');
    const doAdd = () => {
      const val = addInput.value.trim();
      if (!val) return;
      addInput.value = '';
      list.push({ text: val, done: false });
      saveWeek();
      renderWeekHeader();
      renderDays();
    };
    addInput.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); doAdd(); } };
    const addBtn = el('button', { className: 'button !min-h-[38px] !px-3 text-xs shrink-0', textContent: 'Add', onclick: doAdd });

   //mood
    const c = weekData.days[dIdx] || (weekData.days[dIdx] = {});
    const setCheck = (k, v) => { c[k] = v; weekData.days[dIdx] = c; saveWeek(); };

    const moodSel = el('select', { className: 'sel !min-h-[38px] text-xs flex-1', ariaLabel: dayName + ' mood' },
      new Option('Mood', ''), ...MOODS.map(m => new Option(m, m)));
    moodSel.value = c.mood || '';
    moodSel.onchange = () => setCheck('mood', moodSel.value);

    const waterSel = el('select', { className: 'sel !min-h-[38px] text-xs flex-1', ariaLabel: dayName + ' water' },
      new Option('Water', ''), ...[1,2,3,4,5,6,7,8].map(n => new Option(`💧 ${n} (${n/4}L)`, '💧 ' + n)));
    waterSel.value = c.water || '';
    waterSel.onchange = () => setCheck('water', waterSel.value);

    const goodInp = el('input', { type: 'text', className: 'line text-xs', value: c.good || '', placeholder: 'One good thing today ✨', ariaLabel: 'One good thing on ' + dayName });
    goodInp.onchange = () => setCheck('good', goodInp.value);

    const sadInp = el('input', { type: 'text', className: 'line text-xs', value: c.sad || '', placeholder: 'Something sad or hard today 🌧️', ariaLabel: 'Something hard on ' + dayName });
    sadInp.onchange = () => setCheck('sad', sadInp.value);

    return el('article', { className: 'card p-4 flex flex-col gap-3' },
      el('div', { className: 'flex items-center justify-between gap-2' },
        el('div', {},
          el('h3', { className: 'font-display text-lg font-bold leading-tight', style: 'color: var(--hot);', textContent: dayName }),
          el('small', { className: 'text-xs font-semibold', style: 'color: var(--ink-muted);', textContent: fmtDate(getDate(currentWeekIdx, dIdx)) })
        ),
        ring
      ),
      el('div', { className: 'divide-y', style: 'border-color: var(--mid);' }, ...taskRows),
      el('div', { className: 'flex items-center gap-2' }, addInput, addBtn),
      el('div', { className: 'pt-2 border-t space-y-2', style: 'border-color: var(--mid);' },
        el('div', { className: 'flex gap-2' }, moodSel, waterSel),
        goodInp,
        sadInp
      )
    );
  }));
}

// habit trackr
function renderHabits() {
  const thead = el('thead', {},
    el('tr', { style: 'background: var(--bg-soft);' },
      el('th', { className: 'text-left p-3 font-bold', textContent: 'Habit' }),
      ...DAYS.map(d => el('th', { className: 'p-2 text-center font-bold', textContent: d.slice(0, 2) })),
      el('th', { className: 'p-2 w-20', textContent: '' })
    )
  );

  const tbody = el('tbody', {},
    ...habitsList.map((h) => {
      const marks = weekData.checks[h.id] || Array(7).fill(false);
      let armed = false;
      const delBtn = el('button', { className: 'text-xs font-bold px-2.5 py-1.5 rounded-full cursor-pointer transition-colors', style: 'color: var(--ink-muted);', textContent: '×' });
      delBtn.onclick = () => {
        if (!armed) {
          armed = true;
          delBtn.textContent = 'Delete?';
          delBtn.style.background = 'var(--hot)';
          delBtn.style.color = '#fff';
          setTimeout(() => { if (armed) { armed = false; delBtn.textContent = '×'; delBtn.style.background = ''; delBtn.style.color = 'var(--ink-muted)'; } }, 3500);
          return;
        }
        habitsList = habitsList.filter(item => item.id !== h.id);
        saveHabits();
        renderAllWeekAndHabits();
      };

      return el('tr', { className: 'border-t', style: 'border-color: var(--mid);' },
        el('td', { className: 'p-3 font-semibold min-w-[140px]', textContent: h.name }),
        ...DAYS.map((dName, dIdx) => {
          const cb = el('input', { type: 'checkbox', className: 'chk', checked: !!marks[dIdx], ariaLabel: `${h.name} ${dName}` });
          cb.onchange = () => {
            marks[dIdx] = cb.checked;
            weekData.checks[h.id] = marks;
            saveWeek();
            renderWeekHeader();
            renderDays();
          };
          return el('td', { className: 'p-2 text-center' }, cb);
        }),
        el('td', { className: 'p-2 text-center' }, delBtn)
      );
    })
  );

  $('#habit-table').replaceChildren(thead, tbody);

  const remaining = HABIT_SUGGESTIONS.filter(s => !habitsList.some(h => h.name.toLowerCase() === s.toLowerCase()));
  $('#habit-chips').replaceChildren(...remaining.map(name => {
    const b = el('button', { className: 'button !min-h-[38px] text-xs', textContent: '+ ' + name });
    b.onclick = () => {
      habitsList.push({ id: 'h' + Date.now(), name });
      saveHabits();
      renderAllWeekAndHabits();
    };
    return b;
  }));
}

function renderAllWeekAndHabits() {
  renderWeekHeader();
  renderDays();
  renderHabits();
}

// vsn brd
function renderVision() {
  const doneCount = goalsList.filter(g => g.done).length;
  $('#vision-count').textContent = `${doneCount} of ${goalsList.length} dreams completed`;
  $('#vision-note').value = visionNote;
  const preview = $('#vision-preview');
  const placeholder = $('#vision-placeholder');
  const clearBtn = $('#vision-photo-clear');
  if (visionPhoto) {
    preview.src = visionPhoto;
    preview.classList.remove('hidden');
    placeholder.classList.add('hidden');
    clearBtn.classList.remove('hidden');
  } else {
    preview.src = '';
    preview.classList.add('hidden');
    placeholder.classList.remove('hidden');
    clearBtn.classList.add('hidden');
  }

  $('#vision-grid').replaceChildren(...AREAS.map(area => {
    const areaGoals = goalsList.filter(g => g.area === area);
    const rows = areaGoals.map(g => {
      const cb = el('input', { type: 'checkbox', className: 'chk', checked: !!g.done, ariaLabel: g.text });
      cb.onchange = () => { g.done = cb.checked; saveVision(); renderVision(); };
      const del = el('button', { className: 'text-lg px-2 opacity-60 hover:opacity-100 cursor-pointer', textContent: '×', ariaLabel: 'Delete ' + g.text });
      del.onclick = () => { goalsList = goalsList.filter(x => x.id !== g.id); saveVision(); renderVision(); };
      return el('div', { className: 'flex items-center gap-2 py-1' },
        cb,
        el('span', { className: `flex-1 text-sm break-words ${g.done ? 'line-through opacity-60' : ''}`, textContent: g.text }),
        del
      );
    });

    const inp = el('input', { type: 'text', className: 'line text-sm flex-1', placeholder: 'Add a goal…', maxLength: 100 });
    const doAdd = () => {
      const val = inp.value.trim();
      if (!val) return;
      inp.value = '';
      goalsList.push({ id: 'g' + Date.now() + Math.random().toString(36).slice(2, 5), area, text: val, done: false });
      saveVision();
      renderVision();
    };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); doAdd(); } };

    return el('div', { className: 'rounded-2xl p-4 border space-y-2', style: 'border-color: var(--mid); background: var(--bg-soft);' },
      el('h3', { className: 'font-bold text-sm', style: 'color: var(--hot);', textContent: area }),
      ...rows,
      el('div', { className: 'flex items-center gap-2 pt-1' },
        inp,
        el('button', { className: 'button !min-h-[36px] !px-3 text-xs shrink-0', textContent: 'Add', onclick: doAdd })
      )
    );
  }));
}

// 12 Months 
function renderGardenRow() {
  $('#garden-row').textContent = MONTHS
    .map((_, i) => Object.values(monthsData[i] || {}).some(Boolean) ? '🌸' : '🌱')
    .join(' ');
}

function renderMonths() {
  renderGardenRow();
  $('#months-grid').replaceChildren(...MONTHS.map((name, i) => {
    const cur = monthsData[i] || {};
    const setField = (k, v) => {
      monthsData[i] = { ...monthsData[i], [k]: v };
      saveMonths();
      renderGardenRow();
    };

    const mood = el('select', { className: 'sel !min-h-[38px] text-xs w-full', ariaLabel: name + ' feeling' },
      new Option('How did it feel?', ''), ...MONTH_MOODS.map(m => new Option(m, m)));
    mood.value = cur.mood || '';
    mood.onchange = () => setField('mood', mood.value);

    const box = (k, label) => {
      const inp = el('input', { type: 'text', className: 'line text-xs w-full', value: cur[k] || '', placeholder: label, ariaLabel: `${name}: ${label}` });
      inp.onchange = () => setField(k, inp.value);
      return inp;
    };

    return el('div', { className: 'rounded-2xl p-4 border space-y-2', style: 'border-color: var(--mid); background: var(--bg-soft);' },
      el('h3', { className: 'font-display font-bold text-base', style: 'color: var(--hot);', textContent: name }),
      mood,
      box('happy', 'Most memorable moment'),
      box('sad', 'Hardest moment'),
      box('learned', 'What I learned')
    );
  }));
}

//year review letter
$('#review-btn').addEventListener('click', async () => {
  const out = $('#review-output');
  const btn = $('#review-btn');
  btn.disabled = true;
  out.textContent = 'Gathering your 2027 story…';

  try {
    await saveChain;
    let tasksDone = 0, habitTicks = 0;
    const moodCounts = {}, goodMoments = [], hardMoments = [];

    for (let wIdx = 0; wIdx < 53; wIdx++) {
      const wDoc = await readDoc(weekKey(wIdx));
      if (!wDoc) continue;
      for (let d = 0; d < 7; d++) {
        const dt = getDate(wIdx, d);
        if (dt.getUTCFullYear() !== 2027) continue;
        tasksDone += (wDoc.tasks?.[d] || []).filter(t => t.done).length;
        habitTicks += Object.values(wDoc.checks || {}).filter(arr => arr?.[d]).length;
        const day = wDoc.days?.[d] || {};
        const label = fmtDate(dt) + ': ';
        if (day.mood) moodCounts[day.mood] = (moodCounts[day.mood] || 0) + 1;
        if (day.good) goodMoments.push(label + day.good);
        if (day.sad) hardMoments.push(label + day.sad);
      }
    }

    const doneGoals = goalsList.filter(g => g.done).map(g => g.text);
    const paras = [
      `So far in 2027, I finished ${tasksDone} tasks, ticked habits ${habitTicks} times, and completed ${doneGoals.length} of ${goalsList.length} dreams${doneGoals.length ? ': ' + doneGoals.join(', ') : ''}.`
    ];
    const felt = Object.entries(moodCounts).map(([m, n]) => `${m} (${n} ${n === 1 ? 'day' : 'days'})`);
    if (felt.length) paras.push('Daily moods: ' + felt.join(', ') + '.');

    MONTHS.forEach((mName, i) => {
      const m = monthsData[i] || {};
      const bits = [
        m.mood && `${mName} felt ${m.mood}.`,
        m.happy && `Most memorable moment: ${m.happy}.`,
        m.sad && `Hardest moment: ${m.sad}.`,
        m.learned && `Learned: ${m.learned}.`
      ].filter(Boolean);
      if (bits.length) paras.push(bits.join(' '));
    });

    if (goodMoments.length) paras.push('Good things along the way: ' + goodMoments.join(' · '));
    if (hardMoments.length) paras.push('Hard days I got through: ' + hardMoments.join(' · '));

    const letter = el('article', { className: 'letter' },
      el('p', { className: 'font-display text-xl mb-3', textContent: 'Dear me,' }),
      ...paras.map(p => el('p', { className: 'mb-3 leading-relaxed', textContent: p })),
      el('p', { className: 'font-display text-right mt-4', textContent: 'With love, me 💕' })
    );
    out.replaceChildren(letter);
  } catch (err) {
    console.error(err);
    out.textContent = 'Couldn’t compile your review right now.';
  } finally {
    btn.disabled = false;
  }
});

// Weekly Input Listeners
['focus', 'reward', 'affirm'].forEach(field => {
  $('#w-' + field).addEventListener('change', (e) => {
    weekData[field] = e.target.value;
    saveWeek();
  });
});

// Vision Controls
$('#vision-note').addEventListener('change', (e) => { visionNote = e.target.value; saveVision(); });
$('#vision-area-select').replaceChildren(...AREAS.map(a => new Option(a, a)));
$('#vision-batch-btn').addEventListener('click', () => {
  const lines = $('#vision-note').value.split(/[\n.;]+/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) { $('#vision-msg').textContent = 'Write at least one dream first.'; return; }
  visionNote = $('#vision-note').value;
  const area = $('#vision-area-select').value;
  let added = 0;
  for (const text of lines) {
    if (goalsList.some(g => g.text.toLowerCase() === text.toLowerCase())) continue;
    goalsList.push({ id: 'g' + Date.now() + (added++), area, text, done: false });
  }
  saveVision();
  renderVision();
  $('#vision-msg').textContent = `Added ${added} ${added === 1 ? 'goal' : 'goals'}.`;
});

$('#vision-photo-input').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const bm = await createImageBitmap(file);
    const scale = Math.min(1, 800 / Math.max(bm.width, bm.height));
    const canvas = el('canvas', { width: Math.round(bm.width * scale), height: Math.round(bm.height * scale) });
    canvas.getContext('2d').drawImage(bm, 0, 0, canvas.width, canvas.height);
    visionPhoto = canvas.toDataURL('image/jpeg', 0.72);
    renderVision();
    await writeDoc('photo', { img: visionPhoto });
  } catch {
    showToast('Couldn’t process that image.');
  }
});

$('#vision-photo-clear').addEventListener('click', async () => {
  visionPhoto = '';
  $('#vision-photo-input').value = '';
  renderVision();
  await writeDoc('photo', { img: '' });
});

// Habit Controls
const addHabit = () => {
  const val = $('#habit-new-input').value.trim();
  if (!val) return;
  $('#habit-new-input').value = '';
  habitsList.push({ id: 'h' + Date.now(), name: val });
  saveHabits();
  renderAllWeekAndHabits();
};
$('#habit-add-btn').addEventListener('click', addHabit);
$('#habit-new-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addHabit(); } });

//week nav
const weekSel = $('#week-select');
for (let i = 0; i < 53; i++) {
  weekSel.add(new Option(`W${i + 1}: ${fmtDate(getDate(i, 0))} – ${fmtDate(getDate(i, 6))}`, String(i)));
}
async function loadPlannerData() {
  const token = ++loadToken;
  weekSel.value = String(currentWeekIdx);
  setSyncStatus('Loading…');
  try {
    await saveChain;
    const [wDoc, hDoc, vDoc, pDoc, mDoc] = await Promise.all([
      readDoc(weekKey(currentWeekIdx)),
      readDoc('habits'),
      readDoc('vision'),
      readDoc('photo'),
      readDoc('months')
    ]);
    if (token !== loadToken) return;
    weekData = Object.assign(blankWeek(), wDoc || {});
    weekData.tasks = DAYS.map((_, d) => Array.isArray(wDoc?.tasks?.[d]) ? wDoc.tasks[d] : []);
    weekData.checks = wDoc?.checks || {};
    weekData.days = wDoc?.days || {};

    habitsList = hDoc?.list || ['Drink water', 'Move my body', 'Read 10 pages'].map((name, i) => ({ id: 'd' + i, name }));
    goalsList = vDoc?.list || [];
    visionNote = vDoc?.note || '';
    visionPhoto = pDoc?.img || '';
    monthsData = mDoc?.m || {};

    renderAllWeekAndHabits();
    renderVision();
    renderMonths();
    setSyncStatus(db ? 'Synced ✓' : 'logged in ✓');
  } catch (err) {
    console.error(err);
    setSyncStatus('Load error');
  }
}

const jumpWeek = (idx) => { currentWeekIdx = Math.max(0, Math.min(52, idx)); loadPlannerData(); };
weekSel.addEventListener('change', (e) => jumpWeek(Number(e.target.value)));
$('#prev-week').addEventListener('click', () => jumpWeek(currentWeekIdx - 1));
$('#next-week').addEventListener('click', () => jumpWeek(currentWeekIdx + 1));
$('#today-btn').addEventListener('click', () => jumpWeek(getCurrentWeekIndex()));

//local ui
const LOCAL_USERS_KEY = 'p27-users';
const LOCAL_SESSION_KEY = 'p27-session';
let authMode = 'in';

const readUsers = () => { try { return JSON.parse(localStorage.getItem(LOCAL_USERS_KEY) || '{}'); } catch { return {}; } };
const writeUsers = (u) => localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(u));

function paintAuthMode() {
  const isUp = authMode === 'up';
  $('#auth-name-wrap').classList.toggle('hidden', !isUp);
  $('#auth-pass2-wrap').classList.toggle('hidden', !isUp);
  $('#auth-submit').textContent = isUp ? 'Create account' : 'Log in';
  $('#auth-swap').textContent = isUp ? 'Already have an account? Log in' : 'New here? Create an account';
  $('#auth-pass').autocomplete = isUp ? 'new-password' : 'current-password';
  $('#auth-msg').textContent = '';
}
$('#auth-swap').addEventListener('click', () => { authMode = authMode === 'in' ? 'up' : 'in'; paintAuthMode(); });
paintAuthMode();

function showShell(user) {
  currentUser = user;
  $('#boot-screen').classList.add('hidden');
  $('#auth-screen').classList.add('hidden');
  $('#planner-shell').classList.remove('hidden');
  $('#user-label').textContent = user.isGuest ? 'Guest (this device)' : (user.displayName || user.email || 'Member');
  loadPlannerData();
}

function showAuth() {
  currentUser = null;
  $('#boot-screen').classList.add('hidden');
  $('#planner-shell').classList.add('hidden');
  $('#auth-screen').classList.remove('hidden');
}

$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('#auth-email').value.trim().toLowerCase();
  const pass = $('#auth-pass').value;
  const name = $('#auth-name').value.trim();
  const msg = $('#auth-msg');
  if (!email || !pass) { msg.textContent = 'Please enter email and password.'; return; }
  if (pass.length < 6) { msg.textContent = 'Password must be at least 6 characters.'; return; }

  if (auth) {
    try {
      if (authMode === 'up') {
        if (pass !== $('#auth-pass2').value) { msg.textContent = 'Passwords do not match.'; return; }
        const cred = await createUserWithEmailAndPassword(auth, email, pass);
        if (name) await updateProfile(cred.user, { displayName: name });
      } else {
        await signInWithEmailAndPassword(auth, email, pass);
      }
    } catch (err) {
      if (err.code === 'auth/email-already-in-use') {
        authMode = 'in';
        paintAuthMode();
        $('#auth-email').value = email;
        msg.textContent = 'An account with this email already exists. Please log in.';
      } else {
        msg.textContent = err.message || 'Authentication failed.';
      }
    }
    return;
  }

//duplicate emaill lock
  const users = readUsers();
  if (authMode === 'up') {
    if (pass !== $('#auth-pass2').value) { msg.textContent = 'Passwords do not match.'; return; }
    if (users[email]) {
      authMode = 'in';
      paintAuthMode();
      $('#auth-email').value = email;
      msg.textContent = 'An account with this email already exists. Please log in.';
      return;
    }
    users[email] = { email, pass, displayName: name || email.split('@')[0] };
    writeUsers(users);
    const session = { uid: 'local-' + btoa(email).replace(/[^a-zA-Z0-9]/g, ''), email, displayName: users[email].displayName, isGuest: false };
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(session));
    showShell(session);
  } else {
    const acct = users[email];
    if (!acct || acct.pass !== pass) { msg.textContent = 'Invalid email or password.'; return; }
    const session = { uid: 'local-' + btoa(email).replace(/[^a-zA-Z0-9]/g, ''), email, displayName: acct.displayName, isGuest: false };
    localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(session));
    showShell(session);
  }
});

$('#auth-guest').addEventListener('click', async () => {
  if (auth) {
    try { await signInAnonymously(auth); return; } catch {}
  }
  const session = { uid: 'guest', displayName: 'Guest', isGuest: true };
  localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(session));
  showShell(session);
});

$('#logout-btn').addEventListener('click', async () => {
  await saveChain;
  localStorage.removeItem(LOCAL_SESSION_KEY);
  if (auth) await signOut(auth);
  showAuth();
});

//or persistent local session
(async () => {
  if (typeof __firebase_config !== 'undefined' && __firebase_config) {
    try {
      const cfg = typeof __firebase_config === 'string' ? JSON.parse(__firebase_config) : __firebase_config;
      const fbApp = initializeApp(cfg);
      auth = getAuth(fbApp);
      db = getFirestore(fbApp);
      await setPersistence(auth, browserLocalPersistence);

      if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
        await signInWithCustomToken(auth, __initial_auth_token);
      }

      onAuthStateChanged(auth, (user) => {
        if (user) showShell(user);
        else showAuth();
      });
      return;
    } catch (err) {
      console.warn('Firebase init fallback:', err);
      auth = null;
      db = null;
    }
  }

  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_SESSION_KEY) || 'null');
    if (saved) showShell(saved);
    else showAuth();
  } catch {
    showAuth();
  }
})();
