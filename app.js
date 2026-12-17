/**
 * Agenda Pro — Controlador Principal (Hoje, Kanban, Metas, Calendário, Nuvem & Notificações)
 */
(function (global) {
  'use strict';

  const Store = global.AgendaStore;
  const Cloud = global.AgendaCloud;
  const Notif = global.AgendaNotifications;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const PRIORITY_LABELS = { alta: 'Alta', media: 'Média', baixa: 'Baixa' };
  const MOOD_LABELS = { otimo: '🚀 Ótimo', bom: '😊 Bom', regular: '😐 Regular', dificil: '😓 Difícil' };
  const MONTHS_PT = [
    'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
    'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'
  ];

  let currentView = 'today';
  let authMode = 'signin'; // signin | signup | otp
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
    const parts = dateStr.split('-');
    if (parts.length !== 3) return dateStr;
    return `${parts[2]}/${parts[1]}`;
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
      el.style.transition = 'opacity 0.25s ease';
      setTimeout(() => el.remove(), 260);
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

  // ---- THEME ----
  function applyTheme(theme) {
    const t = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', t);
    const icon = $('#themeIcon');
    if (icon) icon.textContent = t === 'light' ? '☀️' : '🌙';
  }

  // ---- NAVIGATION ----
  function switchView(view) {
    currentView = view;
    $$('.view').forEach((v) => v.classList.toggle('active', v.dataset.viewPanel === view));
    $$('.nav-tab').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    $$('.mobile-nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    render();
  }

  // ---- RENDER ALL ----
  function render() {
    renderHeaderDates();
    renderBadges();
    if (currentView === 'today') renderTodayView();
    if (currentView === 'kanban') renderKanbanView();
    if (currentView === 'goals') renderGoalsView();
    if (currentView === 'calendar') renderCalendarView();
  }

  function renderHeaderDates() {
    const now = new Date();
    const formatted = now.toLocaleDateString('pt-BR', {
      weekday: 'long', day: 'numeric', month: 'long'
    });
    $('#topbarDate').textContent = formatted;

    const hour = now.getHours();
    const greeting = hour < 12 ? 'Bom dia!' : hour < 18 ? 'Boa tarde!' : 'Boa noite!';
    $('#todayGreeting').textContent = greeting;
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
    const notifBadge = $('#notifBadge');
    if (notifBadge) {
      notifBadge.textContent = alerts.length;
      notifBadge.hidden = alerts.length === 0;
    }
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

    // Progresso do dia (tarefas de hoje + hábitos de hoje)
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
      : 'Check-in diário pendente';

    // Atrasadas
    const overduePanel = $('#overduePanel');
    overduePanel.hidden = overdue.length === 0;
    $('#overdueCount').textContent = overdue.length;
    $('#overdueList').innerHTML = overdue.map((t) => renderTaskRow(t, true)).join('');

    // Hoje
    $('#todayTasksCount').textContent = todayTasks.length;
    $('#todayTasksList').innerHTML = todayTasks.length
      ? todayTasks.sort((a, b) => (a.status === 'done') - (b.status === 'done')).map((t) => renderTaskRow(t)).join('')
      : '<div class="empty-state">Nenhuma tarefa agendada para hoje. Use a barra acima para adicionar!</div>';

    // Próximos 7 dias
    $('#upcomingCount').textContent = upcoming.length;
    $('#upcomingList').innerHTML = upcoming.length
      ? upcoming.map((t) => renderTaskRow(t)).join('')
      : '<div class="empty-state">Sem entregas previstas para os próximos 7 dias.</div>';

    // Rotinas / Hábitos
    renderHabitsList(today);

    // Diário de Check-in
    selectedMood = checkin.mood || '';
    $$('#moodSelector .mood-btn').forEach((btn) => {
      btn.classList.toggle('selected', btn.dataset.mood === selectedMood);
    });
    const noteEl = $('#checkinNote');
    if (document.activeElement !== noteEl) {
      noteEl.value = checkin.note || '';
    }
    const badge = $('#checkinStatusBadge');
    if (checkin.savedAt) {
      badge.textContent = 'Check-in Feito ✓';
      badge.classList.add('done');
    } else {
      badge.textContent = 'Pendente';
      badge.classList.remove('done');
    }
  }

  function renderTaskRow(t, isOverdue = false) {
    const done = t.status === 'done';
    const goal = t.goalId ? Store.state.goals.find((g) => g.id === t.goalId) : null;
    const subTotal = Array.isArray(t.subtasks) ? t.subtasks.length : 0;
    const subDone = subTotal ? t.subtasks.filter((s) => s.done).length : 0;

    return `
      <div class="task-item ${done ? 'done' : ''}" data-task-id="${esc(t.id)}">
        <button type="button" class="check-btn ${done ? 'checked' : ''}" data-toggle-task="${esc(t.id)}" title="${done ? 'Marcar como pendente' : 'Fazer check-in (concluir)'}">
          ${done ? '✓' : ''}
        </button>
        <div class="task-body" data-edit-task="${esc(t.id)}">
          <div class="task-title">${esc(t.title)}</div>
          <div class="task-meta">
            <span class="tag tag-${esc(t.priority)}">${PRIORITY_LABELS[t.priority] || 'Média'}</span>
            ${t.dueDate ? `<span class="tag ${isOverdue ? 'tag-overdue' : ''}">📅 ${formatShortBR(t.dueDate)}${t.dueTime ? ` · ${esc(t.dueTime)}` : ''}</span>` : ''}
            ${t.category ? `<span class="tag">#${esc(t.category)}</span>` : ''}
            ${goal ? `<span class="tag tag-goal">🎯 ${esc(goal.title)}</span>` : ''}
            ${subTotal > 0 ? `<span class="tag">☑ ${subDone}/${subTotal}</span>` : ''}
          </div>
        </div>
        <div class="task-actions">
          <button type="button" class="icon-btn-sm" data-edit-task="${esc(t.id)}" title="Editar">✎</button>
        </div>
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
            <button type="button" class="check-btn ${done ? 'checked' : ''}">${done ? '✓' : ''}</button>
            <span class="habit-icon">${esc(h.icon || '✅')}</span>
            <div class="habit-info">
              <span class="habit-name">${esc(h.title)}</span>
              <span class="habit-streak">🔥 ${streak} ${streak === 1 ? 'dia seguido' : 'dias seguidos'}</span>
            </div>
          </div>
          <button type="button" class="icon-btn-sm" data-edit-habit="${esc(h.id)}" title="Editar rotina">✎</button>
        </div>
      `;
    }).join('');
  }

  // ---- RENDER: KANBAN ----
  function renderKanbanView() {
    const search = ($('#kanbanSearch')?.value || '').trim().toLowerCase();
    const prio = $('#kanbanFilterPriority')?.value || 'all';
    const goalFilter = $('#kanbanFilterGoal')?.value || 'all';

    // Atualiza dropdown de metas no filtro
    const goalSelect = $('#kanbanFilterGoal');
    if (goalSelect) {
      const curVal = goalSelect.value;
      goalSelect.innerHTML = '<option value="all">Todas as metas</option>' +
        Store.state.goals.map((g) => `<option value="${esc(g.id)}">🎯 ${esc(g.title)}</option>`).join('');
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
      return '<div class="empty-state">Sem cartões aqui</div>';
    }
    const today = Store.todayStr();
    return tasks.map((t) => {
      const goal = t.goalId ? Store.state.goals.find((g) => g.id === t.goalId) : null;
      const isOverdue = t.status !== 'done' && t.dueDate && t.dueDate < today;
      const subTotal = Array.isArray(t.subtasks) ? t.subtasks.length : 0;
      const subDone = subTotal ? t.subtasks.filter((s) => s.done).length : 0;

      const moveButtons = [
        status !== 'todo' ? `<button type="button" class="kanban-move-btn" data-move-task="${esc(t.id)}" data-move-to="todo" title="Mover para A Fazer">← A Fazer</button>` : '',
        status !== 'doing' ? `<button type="button" class="kanban-move-btn" data-move-task="${esc(t.id)}" data-move-to="doing" title="Mover para Em Andamento">▶ Fazendo</button>` : '',
        status !== 'done' ? `<button type="button" class="kanban-move-btn" data-move-task="${esc(t.id)}" data-move-to="done" title="Concluir">✓ Concluir</button>` : ''
      ].filter(Boolean).join('');

      return `
        <article class="kanban-card prio-${esc(t.priority)}" draggable="true" data-card-id="${esc(t.id)}">
          <div class="kanban-card-title" data-edit-task="${esc(t.id)}">${esc(t.title)}</div>
          ${t.description ? `<div class="kanban-card-desc">${esc(t.description)}</div>` : ''}
          <div class="task-meta">
            <span class="tag tag-${esc(t.priority)}">${PRIORITY_LABELS[t.priority] || 'Média'}</span>
            ${t.dueDate ? `<span class="tag ${isOverdue ? 'tag-overdue' : ''}">📅 ${formatShortBR(t.dueDate)}</span>` : ''}
            ${t.category ? `<span class="tag">#${esc(t.category)}</span>` : ''}
            ${goal ? `<span class="tag tag-goal">🎯 ${esc(goal.title)}</span>` : ''}
            ${subTotal > 0 ? `<span class="tag">☑ ${subDone}/${subTotal}</span>` : ''}
          </div>
          <div class="kanban-card-footer">
            <div class="kanban-move-btns">${moveButtons}</div>
            <button type="button" class="icon-btn-sm" data-edit-task="${esc(t.id)}" title="Editar">✎</button>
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
      grid.innerHTML = '<div class="panel empty-state">Nenhuma meta cadastrada ainda. Clique em "+ Nova Meta" para definir seus objetivos!</div>';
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
                ${g.category ? `<span class="tag">#${esc(g.category)}</span>` : ''}
                ${g.targetDate ? `<span class="tag">📅 Prazo: ${formatDateBR(g.targetDate)}</span>` : ''}
                <span class="tag">${g.progressMode === 'manual' ? 'Manual' : `${prog.done}/${prog.total} tarefas`}</span>
              </div>
            </div>
            <strong style="color:var(--primary);font-size:1.05rem;">${prog.pct}%</strong>
          </div>
          ${g.description ? `<p class="muted small" style="margin:0;">${esc(g.description)}</p>` : ''}
          <div class="progress-bar-track">
            <div class="progress-bar-fill" style="width:${prog.pct}%"></div>
          </div>
          <div class="goal-card-footer">
            <button type="button" class="btn btn-ghost btn-sm" data-add-task-goal="${esc(g.id)}">+ Tarefa na Meta</button>
            <button type="button" class="btn btn-ghost btn-sm" data-edit-goal="${esc(g.id)}">✎ Editar</button>
          </div>
        </article>
      `;
    }).join('');
  }

  // ---- RENDER: CALENDÁRIO ----
  function renderCalendarView() {
    $('#calendarMonthLabel').textContent = `📅 ${MONTHS_PT[calMonth]} de ${calYear}`;
    const firstDay = new Date(calYear, calMonth, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const prevMonthDays = new Date(calYear, calMonth, 0).getDate();
    const today = Store.todayStr();

    const tasksByDate = {};
    Store.state.tasks.forEach((t) => {
      if (!t.dueDate) return;
      if (!tasksByDate[t.dueDate]) tasksByDate[t.dueDate] = [];
      tasksByDate[t.dueDate].push(t);
    });

    const cells = [];
    for (let i = startWeekday - 1; i >= 0; i--) {
      const d = new Date(calYear, calMonth - 1, prevMonthDays - i);
      cells.push({ dateStr: Store.todayStr(d), day: d.getDate(), other: true });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(calYear, calMonth, day);
      cells.push({ dateStr: Store.todayStr(d), day, other: false });
    }
    while (cells.length % 7 !== 0) {
      const nextDay = cells.length - (startWeekday + daysInMonth) + 1;
      const d = new Date(calYear, calMonth + 1, nextDay);
      cells.push({ dateStr: Store.todayStr(d), day: d.getDate(), other: true });
    }

    $('#calendarGrid').innerHTML = cells.map((c) => {
      const dayTasks = tasksByDate[c.dateStr] || [];
      const hasCheckin = Boolean(Store.state.checkins[c.dateStr]?.savedAt);
      const dots = dayTasks.slice(0, 5).map((t) =>
        `<span class="cal-dot ${t.status === 'done' ? 'done' : esc(t.priority)}"></span>`
      ).join('');
      return `
        <div class="cal-cell ${c.other ? 'other-month' : ''} ${c.dateStr === today ? 'today' : ''} ${c.dateStr === calSelectedDate ? 'selected' : ''}" data-cal-date="${c.dateStr}">
          <div class="cal-day-num">
            <span>${c.day}</span>
            ${hasCheckin ? '<span title="Check-in registrado">✓</span>' : ''}
          </div>
          <div class="cal-dots">${dots}</div>
        </div>
      `;
    }).join('');

    // Painel lateral do dia selecionado
    $('#calSelectedDateLabel').textContent = formatDateBR(calSelectedDate);
    const ci = Store.getCheckin(calSelectedDate);
    const checkinEl = $('#calSelectedCheckinInfo');
    if (ci.savedAt || (ci.habitsDone && ci.habitsDone.length)) {
      checkinEl.innerHTML = `
        <strong>Check-in do dia:</strong> ${MOOD_LABELS[ci.mood] || 'Registrado'}
        ${ci.note ? `<div class="muted small" style="margin-top:4px;">"${esc(ci.note)}"</div>` : ''}
      `;
    } else {
      checkinEl.innerHTML = '<span class="muted">Nenhum check-in registrado nesta data.</span>';
    }

    const dayTasks = tasksByDate[calSelectedDate] || [];
    $('#calSelectedTasksList').innerHTML = dayTasks.length
      ? dayTasks.map((t) => renderTaskRow(t)).join('')
      : '<div class="empty-state">Nenhuma tarefa para esta data.</div>';
  }

  // ---- TASK MODAL ----
  function populateGoalSelect(selectedGoalId = '') {
    const sel = $('#taskGoalId');
    sel.innerHTML = '<option value="">Nenhuma meta</option>' +
      Store.state.goals.map((g) => `<option value="${esc(g.id)}">🎯 ${esc(g.title)}</option>`).join('');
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
          <input type="checkbox" data-sub-toggle="${idx}" ${s.done ? 'checked' : ''} />
          <span style="${s.done ? 'text-decoration:line-through;opacity:0.65;' : ''}">${esc(s.title)}</span>
        </label>
        <button type="button" class="icon-btn-sm" data-sub-remove="${idx}" aria-label="Remover">✕</button>
      </div>
    `).join('');
  }

  function openTaskModal(taskId = null, defaults = {}) {
    const task = taskId ? Store.state.tasks.find((t) => t.id === taskId) : null;
    $('#taskModalTitle').textContent = task ? 'Editar Tarefa' : 'Nova Tarefa';
    $('#taskId').value = task ? task.id : '';
    $('#taskTitle').value = task ? task.title : '';
    $('#taskDesc').value = task ? (task.description || '') : '';
    $('#taskDueDate').value = task ? (task.dueDate || '') : (defaults.dueDate ?? Store.todayStr());
    $('#taskDueTime').value = task ? (task.dueTime || '') : '';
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
    $('#goalModalTitle').textContent = goal ? 'Editar Meta' : 'Nova Meta';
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
    $('#habitModalTitle').textContent = h ? 'Editar Rotina' : 'Nova Rotina Diária';
    $('#habitId').value = h ? h.id : '';
    $('#habitIcon').value = h ? (h.icon || '✅') : '✅';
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
      label.textContent = snapshot.status === 'syncing' ? 'Sincronizando...' : email;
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
            : snapshot.lastError || 'Conectado na nuvem';
    } else {
      label.textContent = 'Entrar / Nuvem';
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
      mode === 'signin' ? 'Entrar com E-mail' :
      mode === 'signup' ? 'Criar Conta na Nuvem' :
      'Enviar Código para o E-mail';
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
      statusEl.textContent = 'Seu navegador não suporta notificações push locais.';
      btn.hidden = true;
    } else if (perm === 'granted') {
      statusEl.textContent = 'Ativadas! Alertas de horário e check-in funcionando.';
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
      : '<div class="empty-state">Tudo em dia! Nenhum alerta pendente no momento.</div>';

    openModal('notifModal');
  }

  // ---- EVENT LISTENERS ----
  function bindEvents() {
    // Navegação
    $$('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });
    $('#brandBtn').addEventListener('click', () => switchView('today'));

    // Tema
    $('#themeToggleBtn').addEventListener('click', () => {
      const next = Store.state.settings.theme === 'light' ? 'dark' : 'light';
      Store.updateSettings({ theme: next });
      applyTheme(next);
    });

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
      toast('Tarefa adicionada para hoje!', 'success');
    });

    // Reagendar atrasadas
    $('#rescheduleOverdueBtn').addEventListener('click', () => {
      const n = Store.rescheduleOverdueToToday();
      if (n > 0) toast(`${n} tarefa(s) reagendada(s) para hoje.`, 'success');
    });

    // Humor & Check-in diário
    $('#moodSelector').addEventListener('click', (e) => {
      const btn = e.target.closest('.mood-btn');
      if (!btn) return;
      selectedMood = btn.dataset.mood;
      $$('#moodSelector .mood-btn').forEach((b) => b.classList.toggle('selected', b === btn));
    });
    $('#saveCheckinBtn').addEventListener('click', () => {
      Store.saveDailyCheckin(Store.todayStr(), selectedMood || 'bom', $('#checkinNote').value);
      toast('Check-in diário salvo!', 'success');
    });

    // Delegação global de cliques dinâmicos
    document.addEventListener('click', (e) => {
      const toggleTaskBtn = e.target.closest('[data-toggle-task]');
      if (toggleTaskBtn) {
        const updated = Store.toggleTaskDone(toggleTaskBtn.dataset.toggleTask);
        if (updated) {
          toast(updated.status === 'done' ? 'Check-in feito! Tarefa concluída.' : 'Tarefa reaberta.', 'success');
        }
        return;
      }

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
        renderCalendarView();
        return;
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

    // Calendário navegação
    $('#calPrevBtn').addEventListener('click', () => {
      calMonth--;
      if (calMonth < 0) { calMonth = 11; calYear--; }
      renderCalendarView();
    });
    $('#calNextBtn').addEventListener('click', () => {
      calMonth++;
      if (calMonth > 11) { calMonth = 0; calYear++; }
      renderCalendarView();
    });
    $('#calTodayBtn').addEventListener('click', () => {
      const now = new Date();
      calYear = now.getFullYear();
      calMonth = now.getMonth();
      calSelectedDate = Store.todayStr(now);
      renderCalendarView();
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
        toast('Tarefa atualizada!', 'success');
      } else {
        Store.addTask(payload);
        toast('Tarefa criada!', 'success');
      }
      closeModal('taskModal');
    });
    $('#deleteTaskBtn').addEventListener('click', () => {
      const id = $('#taskId').value;
      if (id && confirm('Excluir esta tarefa?')) {
        Store.deleteTask(id);
        closeModal('taskModal');
        toast('Tarefa excluída.');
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
        toast('Meta atualizada!', 'success');
      } else {
        Store.addGoal(payload);
        toast('Meta criada!', 'success');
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

    // Modal Hábito
    $('#habitForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const id = $('#habitId').value;
      const payload = {
        icon: $('#habitIcon').value.trim() || '✅',
        title: $('#habitTitle').value.trim()
      };
      if (!payload.title) return;
      if (id) Store.updateHabit(id, payload);
      else Store.addHabit(payload);
      closeModal('habitModal');
      toast('Rotina salva!', 'success');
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
          toast('Login realizado! Dados sincronizados.', 'success');
          closeModal('cloudModal');
        } else if (authMode === 'signup') {
          const res = await Cloud.signUpWithPassword(email, pwd);
          if (res.needsConfirmation) {
            showAuthFeedback('Conta criada! Verifique sua caixa de entrada para confirmar o e-mail.', false);
          } else {
            toast('Conta criada e sincronizada na nuvem!', 'success');
            closeModal('cloudModal');
          }
        } else if (authMode === 'otp') {
          if (!otpSentEmail) {
            await Cloud.sendEmailOtp(email);
            otpSentEmail = email;
            $('#authOtpCodeWrap').hidden = false;
            $('#authSubmitBtn').textContent = 'Validar Código';
            showAuthFeedback('Enviamos um código e link de acesso para o seu e-mail.', false);
          } else {
            const code = $('#authOtpCode').value.trim();
            await Cloud.verifyEmailOtp(otpSentEmail, code);
            toast('Acesso confirmado! Dados sincronizados.', 'success');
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
      toast('Sincronização concluída!', 'success');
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
      toast('Backup exportado!', 'success');
    });

    $('#importBackupInput').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          Store.importJson(String(reader.result || ''));
          toast('Backup importado com sucesso!', 'success');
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
          toast('Notificações ativadas!', 'success');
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

    // Atalhos de teclado
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAllModals();
    });
  }

  // ---- BOOTSTRAP ----
  function boot() {
    Store.init();
    applyTheme(Store.state.settings.theme);
    bindEvents();

    Store.subscribe(() => render());
    Cloud.subscribe((snap) => updateCloudUI(snap));

    Notif.init(Store);
    Cloud.init(Store);
    render();

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('SW registration skipped:', err);
      });
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})(window);
