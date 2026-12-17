/**
 * Agenda Pro — Controlador Principal (Minimalist Editorial Edition)
 * Calendário Mês/Semana + Folio do Dia + Hoje + Kanban + Metas + Supabase Cloud
 */
(function (global) {
  'use strict';

  const Store = global.AgendaStore;
  const Cloud = global.AgendaCloud;
  const Notif = global.AgendaNotifications;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const PRIORITY_LABELS = { alta: 'Alta', media: 'Média', baixa: 'Baixa' };
  const MOOD_LABELS = { otimo: 'Focado', bom: 'Constante', regular: 'Regular', dificil: 'Difícil' };
  const MONTHS_PT = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];
  const MONTHS_SHORT_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const WEEKDAYS_FULL_PT = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  const WEEKDAYS_MON_SHORT = ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB', 'DOM'];
  const WEEK_HOURS = ['08:00', '09:00', '10:00', '11:00', '12:00', '14:00', '15:00', '16:00', '17:00', '18:00', '20:00'];

  let currentView = 'calendar'; // calendar | today | kanban | goals
  let calendarMode = 'month';   // month | week
  let authMode = 'signin';      // signin | signup | otp
  let otpSentEmail = '';
  let selectedMood = '';
  let editingSubtasks = [];
  let calYear = new Date().getFullYear();
  let calMonth = new Date().getMonth();
  let calSelectedDate = Store.todayStr();
  let draggedTaskId = null;

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function parseDateLocal(dateStr) {
    if (!dateStr) return new Date();
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  function formatDateBR(dateStr) {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function formatShortBR(dateStr) {
    if (!dateStr) return '';
    const today = Store.todayStr();
    const tomorrow = Store.addDaysStr(1);
    if (dateStr === today) return 'Hoje';
    if (dateStr === tomorrow) return 'Amanhã';
    const d = parseDateLocal(dateStr);
    return `${d.getDate()} ${MONTHS_SHORT_PT[d.getMonth()]}`;
  }

  function formatEditorialDayHeading(dateStr) {
    const d = parseDateLocal(dateStr);
    return `${WEEKDAYS_FULL_PT[d.getDay()]}, ${d.getDate()} ${MONTHS_SHORT_PT[d.getMonth()]}`;
  }

  function getISOWeekNumber(dateObj) {
    const d = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  }

  function getQuarterLabel(monthIdx) {
    const q = Math.floor(monthIdx / 3) + 1;
    return `${q}º Trimestre`;
  }

  function getEventPillTone(task) {
    const cat = (task.category || '').toLowerCase();
    if (task.priority === 'alta' && task.status !== 'done') return 'error';
    if (cat.includes('rotin') || cat.includes('saúd') || cat.includes('saud') || task.priority === 'baixa') return 'tertiary';
    if (cat.includes('pessoal') || cat.includes('estud')) return 'secondary';
    return 'primary';
  }

  function toast(msg, type = 'info') {
    const container = $('#toastContainer');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 220ms ease';
      setTimeout(() => el.remove(), 240);
    }, 3200);
  }

  // ---- MODALS ----
  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = false;
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.hidden = true;
  }

  function closeAllModals() {
    $$('.modal-backdrop').forEach((m) => { m.hidden = true; });
  }

  // ---- NAVIGATION ----
  function switchView(view) {
    currentView = view;
    $$('.view').forEach((v) => v.classList.toggle('active', v.dataset.viewPanel === view));
    $$('.nav-tab').forEach((b) => {
      const isAct = b.dataset.view === view;
      b.classList.toggle('active', isAct);
      b.setAttribute('aria-selected', String(isAct));
    });
    $$('.mobile-nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    render();
  }

  function setCalendarMode(mode) {
    calendarMode = mode === 'week' ? 'week' : 'month';
    const isMonth = calendarMode === 'month';
    $('#calModeMonthBtn').classList.toggle('active', isMonth);
    $('#calModeMonthBtn').setAttribute('aria-selected', String(isMonth));
    $('#calModeWeekBtn').classList.toggle('active', !isMonth);
    $('#calModeWeekBtn').setAttribute('aria-selected', String(!isMonth));
    $('#calMonthPanel').hidden = !isMonth;
    $('#calWeekPanel').hidden = isMonth;
    renderCalendarView();
  }

  // ---- RENDER ALL ----
  function render() {
    renderHeaderMeta();
    renderBadges();
    if (currentView === 'calendar') renderCalendarView();
    if (currentView === 'today') renderTodayView();
    if (currentView === 'kanban') renderKanbanView();
    if (currentView === 'goals') renderGoalsView();
  }

  function renderHeaderMeta() {
    const now = new Date();
    $('#brandEdition').textContent = `Ed. ${now.getFullYear()}`;

    const hour = now.getHours();
    const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
    const todayGreet = $('#todayGreeting');
    if (todayGreet) todayGreet.textContent = greeting;

    const todayEyebrow = $('#todayEyebrow');
    if (todayEyebrow) {
      const formatted = now.toLocaleDateString('pt-BR', {
        weekday: 'long', day: 'numeric', month: 'long'
      });
      todayEyebrow.textContent = formatted.toUpperCase();
    }
  }

  function renderBadges() {
    const today = Store.todayStr();
    const pendingToday = Store.state.tasks.filter(
      (t) => t.status !== 'done' && t.dueDate && t.dueDate <= today
    ).length;

    const badgeToday = $('#badgeToday');
    if (badgeToday) {
      badgeToday.textContent = pendingToday;
      badgeToday.hidden = pendingToday === 0;
    }

    const alerts = Notif.getActiveAlerts();
    const notifDot = $('#notifDot');
    if (notifDot) {
      notifDot.hidden = alerts.length === 0;
    }
  }

  // ---- RENDER: CALENDÁRIO EDITORIAL ----
  function renderCalendarView() {
    const refDate = parseDateLocal(calSelectedDate);
    const weekNum = getISOWeekNumber(refDate);
    $('#calendarEyebrow').textContent = `SEMANA ${weekNum} · ${getQuarterLabel(calMonth).toUpperCase()}`;
    $('#calendarMonthLabel').textContent = `${MONTHS_PT[calMonth]} ${calYear}`;

    const tasksByDate = {};
    Store.state.tasks.forEach((t) => {
      if (!t.dueDate) return;
      if (!tasksByDate[t.dueDate]) tasksByDate[t.dueDate] = [];
      tasksByDate[t.dueDate].push(t);
    });
    Object.values(tasksByDate).forEach((arr) => {
      arr.sort((a, b) => (a.dueTime || '99:99').localeCompare(b.dueTime || '99:99'));
    });

    if (calendarMode === 'month') {
      renderCalendarMonthGrid(tasksByDate);
    } else {
      renderCalendarWeekGrid(tasksByDate);
    }

    renderCalendarFolio(tasksByDate);
  }

  function renderCalendarMonthGrid(tasksByDate) {
    const today = Store.todayStr();
    const todayDowMon = (new Date().getDay() + 6) % 7; // 0=Mon..6=Sun
    $$('#calWeekdays span').forEach((el, idx) => {
      el.classList.toggle('today-col', idx === todayDowMon);
    });

    const firstDay = new Date(calYear, calMonth, 1);
    const startOffsetMon = (firstDay.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const prevMonthDays = new Date(calYear, calMonth, 0).getDate();

    const cells = [];
    for (let i = startOffsetMon - 1; i >= 0; i--) {
      const d = new Date(calYear, calMonth - 1, prevMonthDays - i);
      cells.push({ dateStr: Store.todayStr(d), day: d.getDate(), other: true, dow: (d.getDay() + 6) % 7 });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(calYear, calMonth, day);
      cells.push({ dateStr: Store.todayStr(d), day, other: false, dow: (d.getDay() + 6) % 7 });
    }
    while (cells.length % 7 !== 0) {
      const nextDay = cells.length - (startOffsetMon + daysInMonth) + 1;
      const d = new Date(calYear, calMonth + 1, nextDay);
      cells.push({ dateStr: Store.todayStr(d), day: d.getDate(), other: true, dow: (d.getDay() + 6) % 7 });
    }

    $('#calendarGrid').innerHTML = cells.map((c) => {
      const isToday = c.dateStr === today;
      const isSelected = c.dateStr === calSelectedDate;
      const isWeekend = c.dow >= 5;
      const dayTasks = tasksByDate[c.dateStr] || [];

      const topHtml = isToday
        ? `<div class="cal-cell-top">
             <span class="cal-day-badge-today">${c.day}</span>
             <span class="cal-today-tag">HOJE</span>
           </div>`
        : `<div class="cal-cell-top">
             <span class="cal-day-num">${c.day}</span>
           </div>`;

      const pills = dayTasks.slice(0, 2).map((t) => {
        const tone = getEventPillTone(t);
        const label = t.dueTime ? `${t.dueTime} ${t.title}` : t.title;
        return `<span class="cal-event-pill ${tone} ${t.status === 'done' ? 'done' : ''}" title="${esc(label)}">${esc(label)}</span>`;
      }).join('');

      const more = dayTasks.length > 2
        ? `<span class="cal-more-label">+${dayTasks.length - 2} mais</span>`
        : '';

      return `
        <button type="button" class="cal-cell ${c.other ? 'other-month' : ''} ${isWeekend ? 'weekend' : ''} ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''}" data-cal-date="${c.dateStr}">
          ${topHtml}
          ${pills}
          ${more}
        </button>
      `;
    }).join('');
  }

  function renderCalendarWeekGrid(tasksByDate) {
    const today = Store.todayStr();
    const sel = parseDateLocal(calSelectedDate);
    const dowMon = (sel.getDay() + 6) % 7;
    const monday = new Date(sel);
    monday.setDate(sel.getDate() - dowMon);

    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      days.push({
        dateStr: Store.todayStr(d),
        label: `${WEEKDAYS_MON_SHORT[i]} ${d.getDate()}`,
        isToday: Store.todayStr(d) === today
      });
    }

    $('#weekHeaderRow').innerHTML =
      `<div class="week-header-cell">HORA</div>` +
      days.map((d) => `<div class="week-header-cell ${d.isToday ? 'today' : ''}">${d.label}</div>`).join('');

    $('#weekGridBody').innerHTML = WEEK_HOURS.map((hour) => {
      const hourPrefix = hour.slice(0, 2);
      const cols = days.map((d) => {
        const slotTasks = (tasksByDate[d.dateStr] || []).filter((t) => {
          if (!t.dueTime) return hour === '09:00';
          return t.dueTime.slice(0, 2) === hourPrefix;
        });
        const items = slotTasks.map((t) => {
          const tone = getEventPillTone(t);
          return `<span class="cal-event-pill ${tone} ${t.status === 'done' ? 'done' : ''}" data-edit-task="${esc(t.id)}" title="${esc(t.title)}">${esc(t.title)}</span>`;
        }).join('');
        return `<div class="week-slot-cell ${d.isToday ? 'today' : ''}" data-week-slot-date="${d.dateStr}" data-week-slot-time="${hour}">${items}</div>`;
      }).join('');

      return `
        <div class="week-time-row">
          <div class="week-time-label">${hour}</div>
          ${cols}
        </div>
      `;
    }).join('');
  }

  function renderCalendarFolio(tasksByDate) {
    const today = Store.todayStr();

    // 1. Agenda do dia selecionado
    const selectedTasks = tasksByDate[calSelectedDate] || [];
    $('#calSelectedDateLabel').textContent = formatEditorialDayHeading(calSelectedDate);
    $('#calSelectedCount').textContent = `${selectedTasks.length} ${selectedTasks.length === 1 ? 'evento' : 'eventos'}`;

    const agendaList = $('#calSelectedAgendaList');
    if (!selectedTasks.length) {
      agendaList.innerHTML = `<li class="empty-state">Nenhum evento agendado para esta data.</li>`;
    } else {
      agendaList.innerHTML = selectedTasks.map((t) => {
        const subParts = [t.category || PRIORITY_LABELS[t.priority], t.description].filter(Boolean).join(' · ');
        return `
          <li class="folio-timeline-item" data-edit-task="${esc(t.id)}">
            <span class="folio-time">${esc(t.dueTime || 'Dia')}</span>
            <div class="folio-event-body">
              <span class="folio-event-title ${t.status === 'done' ? 'done' : ''}">${esc(t.title)}</span>
              <span class="folio-event-sub">${esc(subParts || 'Agendado')}</span>
            </div>
          </li>
        `;
      }).join('');
    }

    // 2. Tarefas de hoje (ou próximas se hoje estiver vazio)
    const todayTasks = Store.state.tasks.filter((t) => t.dueDate === today);
    const displayTasks = todayTasks.length
      ? todayTasks
      : Store.state.tasks.filter((t) => t.status !== 'done').slice(0, 5);
    const doneCount = displayTasks.filter((t) => t.status === 'done').length;
    $('#folioTaskCount').textContent = `${doneCount} de ${displayTasks.length}`;

    const folioTasksEl = $('#folioTasksList');
    if (!displayTasks.length) {
      folioTasksEl.innerHTML = `<li class="empty-state">Nenhuma tarefa pendente.</li>`;
    } else {
      folioTasksEl.innerHTML = displayTasks.map((t) => {
        const done = t.status === 'done';
        const showDateTag = t.dueDate && t.dueDate !== today;
        return `
          <li class="folio-task-item ${done ? 'done' : ''}">
            <input type="checkbox" class="editorial-checkbox" data-toggle-task="${esc(t.id)}" ${done ? 'checked' : ''} aria-label="${esc(t.title)}" />
            <div class="folio-task-content" data-edit-task="${esc(t.id)}">
              <span class="folio-task-title">${esc(t.title)}</span>
              <div class="folio-task-meta">
                ${showDateTag
                  ? `<span class="tag tag-baixa">${formatShortBR(t.dueDate)}</span>`
                  : `<span class="tag tag-${esc(t.priority)}">${PRIORITY_LABELS[t.priority] || 'Média'}</span>`
                }
                ${t.category ? `<span class="tag tag-cat">#${esc(t.category)}</span>` : ''}
              </div>
            </div>
          </li>
        `;
      }).join('');
    }

    // 3. Check-in do dia (sincronizado com Store)
    const checkin = Store.getCheckin(today);
    selectedMood = checkin.mood || '';
    $$('#folioMoodSelector .mood-pill').forEach((btn) => {
      btn.classList.toggle('selected', btn.dataset.mood === selectedMood);
    });
    const folioNote = $('#folioCheckinNote');
    if (document.activeElement !== folioNote) {
      folioNote.value = checkin.note || '';
    }
    $('#folioCheckinStatus').textContent = checkin.savedAt
      ? `Salvo · ${MOOD_LABELS[checkin.mood] || 'Feito'}`
      : 'Pendente';
  }

  // ---- RENDER: HOJE ----
  function renderTodayView() {
    const today = Store.todayStr();
    const next7 = Store.addDaysStr(7);
    const tasks = Store.state.tasks;

    const overdue = tasks.filter((t) => t.status !== 'done' && t.dueDate && t.dueDate < today);
    const todayTasks = tasks.filter((t) => t.dueDate === today);
    const upcoming = tasks.filter((t) => t.status !== 'done' && t.dueDate && t.dueDate > today && t.dueDate <= next7)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    const todayDoneTasks = todayTasks.filter((t) => t.status === 'done').length;
    const checkin = Store.getCheckin(today);
    const habitsTotal = Store.state.habits.length;
    const habitsDone = Array.isArray(checkin.habitsDone)
      ? checkin.habitsDone.filter((id) => Store.state.habits.some((h) => h.id === id)).length
      : 0;

    const totalItems = todayTasks.length + habitsTotal;
    const doneItems = todayDoneTasks + habitsDone;
    const pct = totalItems > 0 ? Math.round((doneItems / totalItems) * 100) : 0;

    const circ = 163.36;
    const offset = circ - (circ * pct) / 100;
    $('#todayRingFill').style.strokeDashoffset = String(offset);
    $('#todayProgressPct').textContent = `${pct}%`;
    $('#todayProgressCount').textContent = `${doneItems} de ${totalItems} concluídas`;
    $('#todayStreakText').textContent = checkin.savedAt
      ? `Check-in salvo (${MOOD_LABELS[checkin.mood] || 'Registrado'})`
      : 'Check-in pendente';

    const overduePanel = $('#overduePanel');
    overduePanel.hidden = overdue.length === 0;
    $('#overdueCount').textContent = overdue.length;
    $('#overdueList').innerHTML = overdue.map((t) => renderTaskRow(t, true)).join('');

    $('#todayTasksCount').textContent = todayTasks.length;
    $('#todayTasksList').innerHTML = todayTasks.length
      ? todayTasks.sort((a, b) => (a.status === 'done') - (b.status === 'done')).map((t) => renderTaskRow(t)).join('')
      : '<div class="empty-state">Nenhuma tarefa agendada para hoje. Use a barra acima para adicionar.</div>';

    $('#upcomingCount').textContent = upcoming.length;
    $('#upcomingList').innerHTML = upcoming.length
      ? upcoming.map((t) => renderTaskRow(t)).join('')
      : '<div class="empty-state">Sem entregas previstas para os próximos 7 dias.</div>';

    renderHabitsList(today);

    selectedMood = checkin.mood || '';
    $$('#moodSelector .mood-pill').forEach((btn) => {
      btn.classList.toggle('selected', btn.dataset.mood === selectedMood);
    });
    const noteEl = $('#checkinNote');
    if (document.activeElement !== noteEl) {
      noteEl.value = checkin.note || '';
    }
    $('#checkinStatusBadge').textContent = checkin.savedAt ? 'Salvo' : 'Pendente';
  }

  function renderTaskRow(t, isOverdue = false) {
    const done = t.status === 'done';
    const goal = t.goalId ? Store.state.goals.find((g) => g.id === t.goalId) : null;
    const subTotal = Array.isArray(t.subtasks) ? t.subtasks.length : 0;
    const subDone = subTotal ? t.subtasks.filter((s) => s.done).length : 0;

    return `
      <div class="task-item ${done ? 'done' : ''}" data-task-id="${esc(t.id)}">
        <input type="checkbox" class="editorial-checkbox" data-toggle-task="${esc(t.id)}" ${done ? 'checked' : ''} aria-label="${esc(t.title)}" />
        <div class="task-body" data-edit-task="${esc(t.id)}">
          <div class="task-title">${esc(t.title)}</div>
          <div class="task-meta">
            <span class="tag tag-${esc(t.priority)}">${PRIORITY_LABELS[t.priority] || 'Média'}</span>
            ${t.dueDate ? `<span class="tag ${isOverdue ? 'tag-overdue' : ''}">${formatShortBR(t.dueDate)}${t.dueTime ? ` · ${esc(t.dueTime)}` : ''}</span>` : ''}
            ${t.category ? `<span class="tag tag-cat">#${esc(t.category)}</span>` : ''}
            ${goal ? `<span class="tag tag-goal">${esc(goal.title)}</span>` : ''}
            ${subTotal > 0 ? `<span class="mono-meta">${subDone}/${subTotal}</span>` : ''}
          </div>
        </div>
        <button type="button" class="icon-btn-sm" data-edit-task="${esc(t.id)}" title="Editar" aria-label="Editar">
          <span class="material-symbols-outlined" aria-hidden="true">edit</span>
        </button>
      </div>
    `;
  }

  function renderHabitsList(dateStr) {
    const checkin = Store.getCheckin(dateStr);
    const doneSet = new Set(Array.isArray(checkin.habitsDone) ? checkin.habitsDone : []);
    const list = $('#habitList');

    if (!Store.state.habits.length) {
      list.innerHTML = '<div class="empty-state">Adicione rotinas diárias para acompanhar sua constância.</div>';
      return;
    }

    list.innerHTML = Store.state.habits.map((h) => {
      const done = doneSet.has(h.id);
      const streak = Store.computeHabitStreak(h.id);
      return `
        <div class="habit-item">
          <div class="habit-left" data-toggle-habit="${esc(h.id)}">
            <input type="checkbox" class="editorial-checkbox" ${done ? 'checked' : ''} tabindex="-1" />
            <div class="habit-info">
              <span class="habit-name">${esc(h.title)}</span>
              <span class="habit-streak">${streak} ${streak === 1 ? 'dia seguido' : 'dias seguidos'}</span>
            </div>
          </div>
          <button type="button" class="icon-btn-sm" data-edit-habit="${esc(h.id)}" title="Editar rotina" aria-label="Editar rotina">
            <span class="material-symbols-outlined" aria-hidden="true">edit</span>
          </button>
        </div>
      `;
    }).join('');
  }

  // ---- RENDER: KANBAN ----
  function renderKanbanView() {
    const search = ($('#kanbanSearch')?.value || '').trim().toLowerCase();
    const prio = $('#kanbanFilterPriority')?.value || 'all';
    const goalFilter = $('#kanbanFilterGoal')?.value || 'all';

    const goalSelect = $('#kanbanFilterGoal');
    if (goalSelect) {
      const curVal = goalSelect.value;
      goalSelect.innerHTML = '<option value="all">Todas as metas</option>' +
        Store.state.goals.map((g) => `<option value="${esc(g.id)}">${esc(g.title)}</option>`).join('');
      goalSelect.value = Store.state.goals.some((g) => g.id === curVal) ? curVal : 'all';
    }

    const filtered = Store.state.tasks.filter((t) => {
      if (search && !t.title.toLowerCase().includes(search) && !(t.description || '').toLowerCase().includes(search)) {
        return false;
      }
      if (prio !== 'all' && t.priority !== prio) return false;
      if (goalFilter !== 'all' && t.goalId !== goalFilter) return false;
      return true;
    });

    const cols = {
      todo: filtered.filter((t) => t.status === 'todo'),
      doing: filtered.filter((t) => t.status === 'doing'),
      done: filtered.filter((t) => t.status === 'done')
    };

    $('#kanbanCountTodo').textContent = cols.todo.length;
    $('#kanbanCountDoing').textContent = cols.doing.length;
    $('#kanbanCountDone').textContent = cols.done.length;

    $('#kanbanListTodo').innerHTML = renderKanbanCards(cols.todo, 'todo');
    $('#kanbanListDoing').innerHTML = renderKanbanCards(cols.doing, 'doing');
    $('#kanbanListDone').innerHTML = renderKanbanCards(cols.done, 'done');
  }

  function renderKanbanCards(tasks, status) {
    if (!tasks.length) {
      return '<div class="empty-state">Sem cartões nesta coluna</div>';
    }
    const today = Store.todayStr();
    return tasks.map((t) => {
      const goal = t.goalId ? Store.state.goals.find((g) => g.id === t.goalId) : null;
      const isOverdue = t.status !== 'done' && t.dueDate && t.dueDate < today;
      const subTotal = Array.isArray(t.subtasks) ? t.subtasks.length : 0;
      const subDone = subTotal ? t.subtasks.filter((s) => s.done).length : 0;

      const moveButtons = [
        status !== 'todo' ? `<button type="button" class="kanban-move-btn" data-move-task="${esc(t.id)}" data-move-to="todo">← A Fazer</button>` : '',
        status !== 'doing' ? `<button type="button" class="kanban-move-btn" data-move-task="${esc(t.id)}" data-move-to="doing">Em Andamento</button>` : '',
        status !== 'done' ? `<button type="button" class="kanban-move-btn" data-move-task="${esc(t.id)}" data-move-to="done">✓ Concluir</button>` : ''
      ].filter(Boolean).join('');

      return `
        <article class="kanban-card prio-${esc(t.priority)}" draggable="true" data-card-id="${esc(t.id)}">
          <div class="kanban-card-title" data-edit-task="${esc(t.id)}">${esc(t.title)}</div>
          ${t.description ? `<div class="kanban-card-desc">${esc(t.description)}</div>` : ''}
          <div class="task-meta">
            <span class="tag tag-${esc(t.priority)}">${PRIORITY_LABELS[t.priority] || 'Média'}</span>
            ${t.dueDate ? `<span class="tag ${isOverdue ? 'tag-overdue' : ''}">${formatShortBR(t.dueDate)}</span>` : ''}
            ${t.category ? `<span class="tag tag-cat">#${esc(t.category)}</span>` : ''}
            ${goal ? `<span class="tag tag-goal">${esc(goal.title)}</span>` : ''}
            ${subTotal > 0 ? `<span class="mono-meta">${subDone}/${subTotal}</span>` : ''}
          </div>
          <div class="kanban-card-footer">
            <div class="kanban-move-btns">${moveButtons}</div>
            <button type="button" class="icon-btn-sm" data-edit-task="${esc(t.id)}" title="Editar" aria-label="Editar">
              <span class="material-symbols-outlined" aria-hidden="true">edit</span>
            </button>
          </div>
        </article>
      `;
    }).join('');
  }

  // ---- RENDER: METAS ----
  function renderGoalsView() {
    const goals = Store.state.goals;
    const completed = goals.filter((g) => Store.computeGoalProgress(g).pct >= 100).length;
    const avgPct = goals.length
      ? Math.round(goals.reduce((acc, g) => acc + Store.computeGoalProgress(g).pct, 0) / goals.length)
      : 0;

    $('#goalsStatsRow').innerHTML = `
      <div class="stat-card"><small>Total de Metas</small><strong>${goals.length}</strong></div>
      <div class="stat-card"><small>Concluídas (100%)</small><strong>${completed}</strong></div>
      <div class="stat-card"><small>Progresso Médio</small><strong>${avgPct}%</strong></div>
    `;

    const grid = $('#goalsGrid');
    if (!goals.length) {
      grid.innerHTML = '<div class="editorial-card empty-state">Nenhuma meta cadastrada ainda. Clique em "Nova meta" para definir seus objetivos.</div>';
      return;
    }

    grid.innerHTML = goals.map((g) => {
      const prog = Store.computeGoalProgress(g);
      return `
        <article class="goal-card">
          <div class="goal-card-top">
            <div>
              <h3>${esc(g.title)}</h3>
              <div class="task-meta" style="margin-top:6px;">
                ${g.category ? `<span class="tag tag-cat">#${esc(g.category)}</span>` : ''}
                ${g.targetDate ? `<span class="tag">Prazo: ${formatDateBR(g.targetDate)}</span>` : ''}
                <span class="mono-meta">${g.progressMode === 'manual' ? 'Manual' : `${prog.done}/${prog.total} tarefas`}</span>
              </div>
            </div>
            <span class="goal-pct">${prog.pct}%</span>
          </div>
          ${g.description ? `<p class="muted small" style="margin:0;">${esc(g.description)}</p>` : ''}
          <div class="progress-bar-track">
            <div class="progress-bar-fill" style="width:${prog.pct}%"></div>
          </div>
          <div class="goal-card-footer">
            <button type="button" class="btn btn-secondary btn-sm" data-add-task-goal="${esc(g.id)}">+ Tarefa na meta</button>
            <button type="button" class="btn btn-secondary btn-sm" data-edit-goal="${esc(g.id)}">Editar</button>
          </div>
        </article>
      `;
    }).join('');
  }

  // ---- TASK MODAL ----
  function populateGoalSelect(selectedGoalId = '') {
    const sel = $('#taskGoalId');
    sel.innerHTML = '<option value="">Nenhuma meta</option>' +
      Store.state.goals.map((g) => `<option value="${esc(g.id)}">${esc(g.title)}</option>`).join('');
    sel.value = selectedGoalId || '';
  }

  function renderSubtaskEditor() {
    const list = $('#subtaskEditorList');
    if (!editingSubtasks.length) {
      list.innerHTML = '';
      return;
    }
    list.innerHTML = editingSubtasks.map((s, idx) => `
      <div class="subtask-row">
        <label>
          <input type="checkbox" class="editorial-checkbox" style="margin:0;" data-sub-toggle="${idx}" ${s.done ? 'checked' : ''} />
          <span style="${s.done ? 'text-decoration:line-through;opacity:0.6;' : ''}">${esc(s.title)}</span>
        </label>
        <button type="button" class="icon-btn-sm" data-sub-remove="${idx}" aria-label="Remover">
          <span class="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>
    `).join('');
  }

  function openTaskModal(taskId = null, defaults = {}) {
    const task = taskId ? Store.state.tasks.find((t) => t.id === taskId) : null;
    $('#taskModalTitle').textContent = task ? 'Editar evento' : 'Novo evento';
    $('#taskId').value = task ? task.id : '';
    $('#taskTitle').value = task ? task.title : '';
    $('#taskDesc').value = task ? (task.description || '') : '';
    $('#taskDueDate').value = task ? (task.dueDate || '') : (defaults.dueDate ?? calSelectedDate ?? Store.todayStr());
    $('#taskDueTime').value = task ? (task.dueTime || '') : (defaults.dueTime || '');
    $('#taskStatus').value = task ? task.status : (defaults.status || 'todo');
    $('#taskPriority').value = task ? task.priority : 'media';
    $('#taskCategory').value = task ? (task.category || '') : '';
    populateGoalSelect(task ? task.goalId : (defaults.goalId || ''));
    editingSubtasks = task && Array.isArray(task.subtasks)
      ? task.subtasks.map((s) => ({ ...s }))
      : [];
    renderSubtaskEditor();
    $('#deleteTaskBtn').hidden = !task;
    openModal('taskModal');
    setTimeout(() => $('#taskTitle').focus(), 40);
  }

  // ---- GOAL MODAL ----
  function openGoalModal(goalId = null) {
    const goal = goalId ? Store.state.goals.find((g) => g.id === goalId) : null;
    $('#goalModalTitle').textContent = goal ? 'Editar meta' : 'Nova meta';
    $('#goalId').value = goal ? goal.id : '';
    $('#goalTitle').value = goal ? goal.title : '';
    $('#goalDesc').value = goal ? (goal.description || '') : '';
    $('#goalCategory').value = goal ? (goal.category || '') : '';
    $('#goalTargetDate').value = goal ? (goal.targetDate || '') : Store.addDaysStr(30);
    $('#goalProgressMode').value = goal ? goal.progressMode : 'auto';
    $('#goalManualProgress').value = goal ? (goal.manualProgress || 0) : 0;
    $('#goalManualVal').textContent = `${$('#goalManualProgress').value}%`;
    $('#goalManualWrap').hidden = $('#goalProgressMode').value !== 'manual';
    $('#deleteGoalBtn').hidden = !goal;
    openModal('goalModal');
    setTimeout(() => $('#goalTitle').focus(), 40);
  }

  // ---- HABIT MODAL ----
  function openHabitModal(habitId = null) {
    const h = habitId ? Store.state.habits.find((item) => item.id === habitId) : null;
    $('#habitModalTitle').textContent = h ? 'Editar rotina' : 'Nova rotina diária';
    $('#habitId').value = h ? h.id : '';
    $('#habitTitle').value = h ? h.title : '';
    $('#deleteHabitBtn').hidden = !h;
    openModal('habitModal');
    setTimeout(() => $('#habitTitle').focus(), 40);
  }

  // ---- CLOUD UI ----
  function updateCloudUI(snapshot) {
    const pill = $('#openCloudBtn');
    const label = $('#cloudBtnLabel');
    pill.className = `cloud-pill ${snapshot.status || 'disconnected'}`;

    if (snapshot.user) {
      const email = snapshot.user.email || 'Conectado';
      label.textContent = snapshot.status === 'syncing' ? 'Sincronizando...' : 'Nuvem sincronizada';
      pill.title = `Conectado como ${email}`;
      $('#cloudAuthGuest').hidden = true;
      $('#cloudAuthUser').hidden = false;
      $('#cloudUserEmail').textContent = email;
      $('#cloudAvatar').textContent = email.charAt(0).toUpperCase();
      $('#cloudSyncMeta').textContent = snapshot.status === 'synced' && snapshot.lastSyncedAt
        ? `Sincronizado às ${new Date(snapshot.lastSyncedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
        : snapshot.status === 'syncing'
          ? 'Sincronizando dados...'
          : snapshot.status === 'offline'
            ? 'Modo offline (salva ao reconectar)'
            : snapshot.lastError || 'Nuvem conectada';
    } else {
      label.textContent = 'Entrar / Nuvem';
      pill.title = 'Entrar com e-mail para sincronizar';
      $('#cloudAuthGuest').hidden = false;
      $('#cloudAuthUser').hidden = true;
    }
  }

  function setAuthMode(mode) {
    authMode = mode;
    otpSentEmail = '';
    $$('.auth-tab').forEach((b) => b.classList.toggle('active', b.dataset.authMode === mode));
    $('#authPasswordWrap').hidden = mode === 'otp';
    $('#authPassword').required = mode !== 'otp';
    $('#authOtpCodeWrap').hidden = true;
    $('#authFeedback').hidden = true;
    $('#authSubmitBtn').textContent =
      mode === 'signin' ? 'Entrar com e-mail' :
      mode === 'signup' ? 'Criar conta na nuvem' :
      'Enviar código para o e-mail';
  }

  function showAuthFeedback(msg, isError = false) {
    const box = $('#authFeedback');
    box.textContent = msg;
    box.className = `auth-feedback ${isError ? 'error' : 'success'}`;
    box.hidden = false;
  }

  // ---- NOTIFICATIONS MODAL ----
  function openNotifModal() {
    const perm = Notif.getPermission();
    const statusEl = $('#notifPermStatus');
    const btn = $('#enableNotifBtn');

    if (perm === 'unsupported') {
      statusEl.textContent = 'Seu navegador não suporta notificações locais.';
      btn.hidden = true;
    } else if (perm === 'granted') {
      statusEl.textContent = 'Ativadas. Alertas de horário e check-in funcionando.';
      btn.hidden = true;
    } else if (perm === 'denied') {
      statusEl.textContent = 'Bloqueadas no navegador. Libere nas configurações do site.';
      btn.hidden = true;
    } else {
      statusEl.textContent = 'Ative para receber lembretes de prazos e check-in.';
      btn.hidden = false;
    }

    $('#dailyReminderTime').value = Store.state.settings.dailyReminderTime || '20:00';
    const alerts = Notif.getActiveAlerts();
    const today = Store.todayStr();
    $('#notifAlertsList').innerHTML = alerts.length
      ? alerts.map((t) => renderTaskRow(t, t.dueDate < today)).join('')
      : '<div class="empty-state">Tudo em dia. Nenhum alerta pendente no momento.</div>';

    openModal('notifModal');
  }

  // ---- EVENT LISTENERS ----
  function bindEvents() {
    $$('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    $('#brandBtn').addEventListener('click', () => switchView('calendar'));

    // Abrir modais
    $('#newTaskTopBtn').addEventListener('click', () => openTaskModal());
    $('#addTodayTaskBtn').addEventListener('click', () => openTaskModal(null, { dueDate: Store.todayStr() }));
    $('#calAddTaskBtn').addEventListener('click', () => openTaskModal(null, { dueDate: calSelectedDate }));
    $('#newGoalBtn').addEventListener('click', () => openGoalModal());
    $('#addHabitBtn').addEventListener('click', () => openHabitModal());
    $('#openCloudBtn').addEventListener('click', () => openModal('cloudModal'));
    $('#openNotifBtn').addEventListener('click', openNotifModal);

    // Fechar modais
    $$('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    $$('.modal-backdrop').forEach((bd) => {
      bd.addEventListener('click', (e) => {
        if (e.target === bd) bd.hidden = true;
      });
    });

    // Calendário Mês / Semana + Navegação
    $('#calModeMonthBtn').addEventListener('click', () => setCalendarMode('month'));
    $('#calModeWeekBtn').addEventListener('click', () => setCalendarMode('week'));

    $('#calPrevBtn').addEventListener('click', () => {
      if (calendarMode === 'week') {
        const d = parseDateLocal(calSelectedDate);
        d.setDate(d.getDate() - 7);
        calSelectedDate = Store.todayStr(d);
        calYear = d.getFullYear();
        calMonth = d.getMonth();
      } else {
        calMonth--;
        if (calMonth < 0) { calMonth = 11; calYear--; }
      }
      renderCalendarView();
    });

    $('#calNextBtn').addEventListener('click', () => {
      if (calendarMode === 'week') {
        const d = parseDateLocal(calSelectedDate);
        d.setDate(d.getDate() + 7);
        calSelectedDate = Store.todayStr(d);
        calYear = d.getFullYear();
        calMonth = d.getMonth();
      } else {
        calMonth++;
        if (calMonth > 11) { calMonth = 0; calYear++; }
      }
      renderCalendarView();
    });

    $('#calTodayBtn').addEventListener('click', () => {
      const now = new Date();
      calYear = now.getFullYear();
      calMonth = now.getMonth();
      calSelectedDate = Store.todayStr(now);
      renderCalendarView();
    });

    // Quick add Hoje
    $('#quickAddForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const title = $('#quickAddTitle').value.trim();
      if (!title) return;
      Store.addTask({
        title,
        priority: $('#quickAddPriority').value,
        dueDate: Store.todayStr(),
        dueTime: $('#quickAddTime').value,
        status: 'todo'
      });
      $('#quickAddTitle').value = '';
      $('#quickAddTime').value = '';
      toast('Tarefa adicionada para hoje.', 'success');
    });

    $('#rescheduleOverdueBtn').addEventListener('click', () => {
      const n = Store.rescheduleOverdueToToday();
      if (n > 0) toast(`${n} tarefa(s) reagendada(s) para hoje.`, 'success');
    });

    // Humor & Check-in (ambos: Folio do Calendário e aba Hoje)
    const handleMoodClick = (containerId) => {
      const el = document.getElementById(containerId);
      if (!el) return;
      el.addEventListener('click', (e) => {
        const btn = e.target.closest('.mood-pill');
        if (!btn) return;
        selectedMood = btn.dataset.mood;
        $$('.mood-pill').forEach((b) => b.classList.toggle('selected', b.dataset.mood === selectedMood));
      });
    };
    handleMoodClick('folioMoodSelector');
    handleMoodClick('moodSelector');

    $('#folioSaveCheckinBtn').addEventListener('click', () => {
      Store.saveDailyCheckin(Store.todayStr(), selectedMood || 'bom', $('#folioCheckinNote').value);
      toast('Check-in diário salvo.', 'success');
    });
    $('#saveCheckinBtn').addEventListener('click', () => {
      Store.saveDailyCheckin(Store.todayStr(), selectedMood || 'bom', $('#checkinNote').value);
      toast('Check-in diário salvo.', 'success');
    });

    // Delegação global de cliques e toggles
    document.addEventListener('change', (e) => {
      const toggleCb = e.target.closest('input[data-toggle-task]');
      if (toggleCb) {
        const updated = Store.toggleTaskDone(toggleCb.dataset.toggleTask);
        if (updated) {
          toast(updated.status === 'done' ? 'Check-in registrado. Tarefa concluída.' : 'Tarefa reaberta.', 'success');
        }
      }
    });

    document.addEventListener('click', (e) => {
      if (e.target.closest('input[type="checkbox"]')) return;

      const editTaskEl = e.target.closest('[data-edit-task]');
      if (editTaskEl) {
        openTaskModal(editTaskEl.dataset.editTask);
        return;
      }

      const addStatusBtn = e.target.closest('[data-add-status]');
      if (addStatusBtn) {
        openTaskModal(null, { status: addStatusBtn.dataset.addStatus });
        return;
      }

      const moveBtn = e.target.closest('[data-move-task]');
      if (moveBtn) {
        Store.updateTask(moveBtn.dataset.moveTask, { status: moveBtn.dataset.moveTo });
        return;
      }

      const toggleHabitEl = e.target.closest('[data-toggle-habit]');
      if (toggleHabitEl) {
        Store.toggleHabitCheckin(toggleHabitEl.dataset.toggleHabit, Store.todayStr());
        return;
      }

      const editHabitBtn = e.target.closest('[data-edit-habit]');
      if (editHabitBtn) {
        openHabitModal(editHabitBtn.dataset.editHabit);
        return;
      }

      const editGoalBtn = e.target.closest('[data-edit-goal]');
      if (editGoalBtn) {
        openGoalModal(editGoalBtn.dataset.editGoal);
        return;
      }

      const addTaskGoalBtn = e.target.closest('[data-add-task-goal]');
      if (addTaskGoalBtn) {
        openTaskModal(null, { goalId: addTaskGoalBtn.dataset.addTaskGoal });
        return;
      }

      const calCell = e.target.closest('[data-cal-date]');
      if (calCell) {
        calSelectedDate = calCell.dataset.calDate;
        const d = parseDateLocal(calSelectedDate);
        calYear = d.getFullYear();
        calMonth = d.getMonth();
        renderCalendarView();
        return;
      }

      const weekSlot = e.target.closest('[data-week-slot-date]');
      if (weekSlot) {
        openTaskModal(null, {
          dueDate: weekSlot.dataset.weekSlotDate,
          dueTime: weekSlot.dataset.weekSlotTime
        });
      }
    });

    // Filtros Kanban
    $('#kanbanSearch').addEventListener('input', renderKanbanView);
    $('#kanbanFilterPriority').addEventListener('change', renderKanbanView);
    $('#kanbanFilterGoal').addEventListener('change', renderKanbanView);

    // Drag & Drop Kanban
    const board = $('#kanbanBoard');
    board.addEventListener('dragstart', (e) => {
      const card = e.target.closest('.kanban-card');
      if (!card) return;
      draggedTaskId = card.dataset.cardId;
      card.classList.add('dragging');
      if (e.dataTransfer) e.dataTransfer.setData('text/plain', draggedTaskId);
    });
    board.addEventListener('dragend', (e) => {
      const card = e.target.closest('.kanban-card');
      if (card) card.classList.remove('dragging');
      $$('.kanban-cards').forEach((c) => c.classList.remove('drag-over'));
      draggedTaskId = null;
    });
    $$('.kanban-cards').forEach((zone) => {
      zone.addEventListener('dragover', (e) => {
        e.preventDefault();
        zone.classList.add('drag-over');
      });
      zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
      zone.addEventListener('drop', (e) => {
        e.preventDefault();
        zone.classList.remove('drag-over');
        const id = draggedTaskId || e.dataTransfer?.getData('text/plain');
        const targetStatus = zone.dataset.dropStatus;
        if (id && targetStatus) {
          Store.updateTask(id, { status: targetStatus });
        }
      });
    });

    // Subtarefas no Modal de Tarefa
    const addSubtask = () => {
      const inp = $('#subtaskInput');
      const title = inp.value.trim();
      if (!title) return;
      editingSubtasks.push({ id: Store.uid('sub'), title, done: false });
      inp.value = '';
      renderSubtaskEditor();
    };
    $('#addSubtaskBtn').addEventListener('click', addSubtask);
    $('#subtaskInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); addSubtask(); }
    });
    $('#subtaskEditorList').addEventListener('change', (e) => {
      const idx = e.target.dataset.subToggle;
      if (idx !== undefined && editingSubtasks[idx]) {
        editingSubtasks[idx].done = e.target.checked;
        renderSubtaskEditor();
      }
    });
    $('#subtaskEditorList').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sub-remove]');
      if (!btn) return;
      editingSubtasks.splice(Number(btn.dataset.subRemove), 1);
      renderSubtaskEditor();
    });

    // Salvar / Excluir Tarefa
    $('#taskForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = $('#taskId').value;
      const payload = {
        title: $('#taskTitle').value.trim(),
        description: $('#taskDesc').value.trim(),
        dueDate: $('#taskDueDate').value,
        dueTime: $('#taskDueTime').value,
        status: $('#taskStatus').value,
        priority: $('#taskPriority').value,
        category: $('#taskCategory').value.trim(),
        goalId: $('#taskGoalId').value,
        subtasks: editingSubtasks
      };
      if (!payload.title) return;
      if (id) {
        Store.updateTask(id, payload);
        toast('Evento atualizado.', 'success');
      } else {
        Store.addTask(payload);
        toast('Adicionado à agenda.', 'success');
      }
      closeModal('taskModal');
    });
    $('#deleteTaskBtn').addEventListener('click', () => {
      const id = $('#taskId').value;
      if (id && confirm('Excluir este evento/tarefa?')) {
        Store.deleteTask(id);
        closeModal('taskModal');
        toast('Removido da agenda.');
      }
    });

    // Modal Meta
    $('#goalProgressMode').addEventListener('change', (e) => {
      $('#goalManualWrap').hidden = e.target.value !== 'manual';
    });
    $('#goalManualProgress').addEventListener('input', (e) => {
      $('#goalManualVal').textContent = `${e.target.value}%`;
    });
    $('#goalForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = $('#goalId').value;
      const payload = {
        title: $('#goalTitle').value.trim(),
        description: $('#goalDesc').value.trim(),
        category: $('#goalCategory').value.trim(),
        targetDate: $('#goalTargetDate').value,
        progressMode: $('#goalProgressMode').value,
        manualProgress: Number($('#goalManualProgress').value) || 0
      };
      if (!payload.title) return;
      if (id) {
        Store.updateGoal(id, payload);
        toast('Meta atualizada.', 'success');
      } else {
        Store.addGoal(payload);
        toast('Meta criada.', 'success');
      }
      closeModal('goalModal');
    });
    $('#deleteGoalBtn').addEventListener('click', () => {
      const id = $('#goalId').value;
      if (id && confirm('Excluir esta meta?')) {
        Store.deleteGoal(id);
        closeModal('goalModal');
        toast('Meta excluída.');
      }
    });

    // Modal Rotina
    $('#habitForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = $('#habitId').value;
      const payload = {
        icon: 'check_circle',
        title: $('#habitTitle').value.trim()
      };
      if (!payload.title) return;
      if (id) Store.updateHabit(id, payload);
      else Store.addHabit(payload);
      closeModal('habitModal');
      toast('Rotina salva.', 'success');
    });
    $('#deleteHabitBtn').addEventListener('click', () => {
      const id = $('#habitId').value;
      if (id && confirm('Excluir esta rotina?')) {
        Store.deleteHabit(id);
        closeModal('habitModal');
        toast('Rotina excluída.');
      }
    });

    // Auth / Nuvem
    $$('.auth-tab').forEach((btn) => {
      btn.addEventListener('click', () => setAuthMode(btn.dataset.authMode));
    });

    $('#cloudAuthForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = $('#authEmail').value.trim();
      const pwd = $('#authPassword').value;
      const submitBtn = $('#authSubmitBtn');
      submitBtn.disabled = true;

      try {
        if (authMode === 'signin') {
          await Cloud.signInWithPassword(email, pwd);
          toast('Login realizado. Dados sincronizados.', 'success');
          closeModal('cloudModal');
        } else if (authMode === 'signup') {
          const res = await Cloud.signUpWithPassword(email, pwd);
          if (res.needsConfirmation) {
            showAuthFeedback('Conta criada. Verifique sua caixa de entrada para confirmar o e-mail.', false);
          } else {
            toast('Conta criada e sincronizada na nuvem.', 'success');
            closeModal('cloudModal');
          }
        } else if (authMode === 'otp') {
          if (!otpSentEmail) {
            await Cloud.sendEmailOtp(email);
            otpSentEmail = email;
            $('#authOtpCodeWrap').hidden = false;
            $('#authSubmitBtn').textContent = 'Validar código';
            showAuthFeedback('Enviamos um código e link de acesso para o seu e-mail.', false);
          } else {
            const code = $('#authOtpCode').value.trim();
            await Cloud.verifyEmailOtp(otpSentEmail, code);
            toast('Acesso confirmado. Dados sincronizados.', 'success');
            closeModal('cloudModal');
          }
        }
      } catch (err) {
        showAuthFeedback(err.message || 'Erro ao autenticar.', true);
      } finally {
        submitBtn.disabled = false;
      }
    });

    $('#syncNowBtn').addEventListener('click', async () => {
      await Cloud.syncWithCloud({ silent: false });
      toast('Sincronização concluída.', 'success');
    });

    $('#signOutBtn').addEventListener('click', async () => {
      await Cloud.signOut();
      toast('Você saiu da conta.');
    });

    $('#exportBackupBtn').addEventListener('click', () => {
      const blob = new Blob([Store.exportJson()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `agenda-pro-backup-${Store.todayStr()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast('Backup exportado.', 'success');
    });

    $('#importBackupInput').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          Store.importJson(String(reader.result || ''));
          toast('Backup importado com sucesso.', 'success');
        } catch (err) {
          toast('Arquivo de backup inválido.', 'error');
        }
      };
      reader.readAsText(file);
      e.target.value = '';
    });

    // Notificações
    $('#enableNotifBtn').addEventListener('click', async () => {
      try {
        const perm = await Notif.requestPermission();
        if (perm === 'granted') {
          toast('Notificações ativadas.', 'success');
          openNotifModal();
        } else {
          toast('Permissão de notificação não concedida.', 'error');
        }
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    $('#dailyReminderTime').addEventListener('change', (e) => {
      Store.updateSettings({ dailyReminderTime: e.target.value || '20:00' });
      toast('Horário do lembrete diário atualizado.', 'success');
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAllModals();
    });
  }

  // ---- BOOTSTRAP ----
  function boot() {
    Store.init();
    bindEvents();

    Store.subscribe(() => render());
    Cloud.subscribe((snap) => updateCloudUI(snap));

    Notif.init(Store);
    Cloud.init(Store);
    if (global.AgendaAssistant) {
      global.AgendaAssistant.init({ store: Store, toast });
    }
    render();

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('SW registration skipped:', err);
      });
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})(window);
