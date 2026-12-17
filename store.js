/**
 * Agenda Pro — Local Store (Offline-First + Tombstones para Sync Multi-Dispositivo)
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'agenda_pro_state_v1';

  function todayStr(dateObj = new Date()) {
    const y = dateObj.getFullYear();
    const m = String(dateObj.getMonth() + 1).padStart(2, '0');
    const d = String(dateObj.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function addDaysStr(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return todayStr(d);
  }

  function uid(prefix = 'id') {
    if (global.crypto && typeof global.crypto.randomUUID === 'function') {
      return `${prefix}_${global.crypto.randomUUID()}`;
    }
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function createEmptyState() {
    return {
      schemaVersion: 1,
      updatedAt: new Date(0).toISOString(),
      tasks: [],
      goals: [],
      habits: [],
      checkins: {},
      settings: {
        theme: 'dark',
        dailyReminderTime: '20:00',
        notificationsEnabled: false,
        _deletedIds: []
      }
    };
  }

  function createStarterState() {
    const nowIso = new Date().toISOString();
    const today = todayStr();
    const goalId = uid('goal');
    return {
      schemaVersion: 1,
      updatedAt: nowIso,
      tasks: [
        {
          id: uid('task'),
          title: 'Fazer login com meu e-mail para ativar a nuvem',
          description: 'Clique em "Entrar / Nuvem" no topo para vincular sua agenda ao seu e-mail e sincronizar entre PC e celular.',
          status: 'todo',
          priority: 'alta',
          dueDate: today,
          dueTime: '',
          category: 'Projetos',
          goalId,
          subtasks: [
            { id: uid('sub'), title: 'Criar conta ou entrar com e-mail', done: false },
            { id: uid('sub'), title: 'Ativar notificações no sino 🔔', done: false }
          ],
          createdAt: nowIso,
          updatedAt: nowIso,
          completedAt: null
        },
        {
          id: uid('task'),
          title: 'Explorar o Quadro Kanban e arrastar cartões',
          description: 'Alterne para a aba Kanban para organizar suas demandas em A Fazer, Em Andamento e Concluído.',
          status: 'doing',
          priority: 'media',
          dueDate: today,
          dueTime: '',
          category: 'Pessoal',
          goalId,
          subtasks: [],
          createdAt: nowIso,
          updatedAt: nowIso,
          completedAt: null
        },
        {
          id: uid('task'),
          title: 'Planejar metas da próxima semana',
          description: 'Cadastre objetivos principais na aba Metas e vincule suas tarefas.',
          status: 'todo',
          priority: 'baixa',
          dueDate: addDaysStr(2),
          dueTime: '',
          category: 'Pessoal',
          goalId: '',
          subtasks: [],
          createdAt: nowIso,
          updatedAt: nowIso,
          completedAt: null
        }
      ],
      goals: [
        {
          id: goalId,
          title: 'Organizar rotina semanal na Agenda Pro',
          description: 'Centralizar tarefas, prazos, metas e check-ins diários em um único lugar.',
          category: 'Projetos',
          targetDate: addDaysStr(14),
          progressMode: 'auto',
          manualProgress: 0,
          createdAt: nowIso,
          updatedAt: nowIso
        }
      ],
      habits: [
        {
          id: uid('habit'),
          title: 'Revisar tarefas do dia pela manhã',
          icon: '☀️',
          createdAt: nowIso,
          updatedAt: nowIso
        },
        {
          id: uid('habit'),
          title: 'Fazer check-in de fechamento à noite',
          icon: '📝',
          createdAt: nowIso,
          updatedAt: nowIso
        }
      ],
      checkins: {},
      settings: {
        theme: 'dark',
        dailyReminderTime: '20:00',
        notificationsEnabled: false,
        _isStarter: true,
        _deletedIds: []
      }
    };
  }

  const Store = {
    state: null,
    _listeners: new Set(),

    todayStr,
    addDaysStr,
    uid,

    init() {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        try {
          this.state = this.normalize(JSON.parse(raw));
        } catch (e) {
          console.warn('Falha ao ler estado local, recriando:', e);
          this.state = createStarterState();
          this._write(this.state, true);
        }
      } else {
        this.state = createStarterState();
        this._write(this.state, true);
      }
      return this.state;
    },

    normalize(input) {
      const base = createEmptyState();
      const s = input && typeof input === 'object' ? input : {};
      return {
        schemaVersion: Number(s.schemaVersion) || 1,
        updatedAt: s.updatedAt || base.updatedAt,
        tasks: Array.isArray(s.tasks) ? s.tasks : [],
        goals: Array.isArray(s.goals) ? s.goals : [],
        habits: Array.isArray(s.habits) ? s.habits : [],
        checkins: s.checkins && typeof s.checkins === 'object' ? s.checkins : {},
        settings: {
          ...base.settings,
          ...(s.settings && typeof s.settings === 'object' ? s.settings : {}),
          _deletedIds: Array.isArray(s.settings?._deletedIds) ? s.settings._deletedIds : []
        }
      };
    },

    subscribe(fn) {
      this._listeners.add(fn);
      return () => this._listeners.delete(fn);
    },

    notify() {
      this._listeners.forEach((fn) => {
        try { fn(this.state); } catch (e) { console.error('Store listener error:', e); }
      });
    },

    _write(nextState, silent = false) {
      this.state = nextState;
      try {
        global.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (e) {
        console.error('Erro ao salvar no localStorage:', e);
      }
      if (!silent) this.notify();
    },

    _touch() {
      this.state.updatedAt = new Date().toISOString();
      if (this.state.settings._isStarter) {
        delete this.state.settings._isStarter;
      }
      this._write(this.state);
    },

    _recordDelete(id) {
      if (!id) return;
      const list = Array.isArray(this.state.settings._deletedIds) ? this.state.settings._deletedIds : [];
      if (!list.includes(id)) {
        list.push(id);
        this.state.settings._deletedIds = list.slice(-500);
      }
    },

    hasMeaningfulData(state = this.state) {
      if (!state) return false;
      if (state.settings?._isStarter) return false;
      return (
        (state.tasks && state.tasks.length > 0) ||
        (state.goals && state.goals.length > 0) ||
        (state.habits && state.habits.length > 0) ||
        (state.checkins && Object.keys(state.checkins).length > 0)
      );
    },

    // ---- TASKS ----
    addTask(data) {
      const nowIso = new Date().toISOString();
      const status = data.status || 'todo';
      const task = {
        id: uid('task'),
        title: String(data.title || '').trim(),
        description: String(data.description || '').trim(),
        status,
        priority: data.priority || 'media',
        dueDate: data.dueDate || '',
        dueTime: data.dueTime || '',
        category: String(data.category || '').trim(),
        goalId: data.goalId || '',
        subtasks: Array.isArray(data.subtasks) ? data.subtasks : [],
        createdAt: nowIso,
        updatedAt: nowIso,
        completedAt: status === 'done' ? nowIso : null
      };
      this.state.tasks.unshift(task);
      this._touch();
      return task;
    },

    updateTask(id, patch) {
      const idx = this.state.tasks.findIndex((t) => t.id === id);
      if (idx === -1) return null;
      const prev = this.state.tasks[idx];
      const nextStatus = patch.status !== undefined ? patch.status : prev.status;
      const nowIso = new Date().toISOString();
      const updated = {
        ...prev,
        ...patch,
        updatedAt: nowIso,
        completedAt: nextStatus === 'done' ? (prev.completedAt || nowIso) : null
      };
      this.state.tasks[idx] = updated;
      this._touch();
      return updated;
    },

    toggleTaskDone(id) {
      const t = this.state.tasks.find((item) => item.id === id);
      if (!t) return null;
      return this.updateTask(id, { status: t.status === 'done' ? 'todo' : 'done' });
    },

    deleteTask(id) {
      this.state.tasks = this.state.tasks.filter((t) => t.id !== id);
      this._recordDelete(id);
      this._touch();
    },

    rescheduleOverdueToToday() {
      const today = todayStr();
      const nowIso = new Date().toISOString();
      let changed = 0;
      this.state.tasks.forEach((t) => {
        if (t.status !== 'done' && t.dueDate && t.dueDate < today) {
          t.dueDate = today;
          t.updatedAt = nowIso;
          changed++;
        }
      });
      if (changed > 0) this._touch();
      return changed;
    },

    // ---- GOALS ----
    addGoal(data) {
      const nowIso = new Date().toISOString();
      const goal = {
        id: uid('goal'),
        title: String(data.title || '').trim(),
        description: String(data.description || '').trim(),
        category: String(data.category || '').trim(),
        targetDate: data.targetDate || '',
        progressMode: data.progressMode === 'manual' ? 'manual' : 'auto',
        manualProgress: Math.max(0, Math.min(100, Number(data.manualProgress) || 0)),
        createdAt: nowIso,
        updatedAt: nowIso
      };
      this.state.goals.unshift(goal);
      this._touch();
      return goal;
    },

    updateGoal(id, patch) {
      const idx = this.state.goals.findIndex((g) => g.id === id);
      if (idx === -1) return null;
      this.state.goals[idx] = {
        ...this.state.goals[idx],
        ...patch,
        updatedAt: new Date().toISOString()
      };
      this._touch();
      return this.state.goals[idx];
    },

    deleteGoal(id) {
      this.state.goals = this.state.goals.filter((g) => g.id !== id);
      this.state.tasks.forEach((t) => {
        if (t.goalId === id) {
          t.goalId = '';
          t.updatedAt = new Date().toISOString();
        }
      });
      this._recordDelete(id);
      this._touch();
    },

    computeGoalProgress(goal) {
      const linked = this.state.tasks.filter((t) => t.goalId === goal.id);
      const doneCount = linked.filter((t) => t.status === 'done').length;
      if (goal.progressMode === 'manual') {
        return { pct: Number(goal.manualProgress) || 0, done: doneCount, total: linked.length };
      }
      const pct = linked.length > 0 ? Math.round((doneCount / linked.length) * 100) : 0;
      return { pct, done: doneCount, total: linked.length };
    },

    // ---- HABITS ----
    addHabit(data) {
      const nowIso = new Date().toISOString();
      const habit = {
        id: uid('habit'),
        title: String(data.title || '').trim(),
        icon: String(data.icon || '✅').trim() || '✅',
        createdAt: nowIso,
        updatedAt: nowIso
      };
      this.state.habits.push(habit);
      this._touch();
      return habit;
    },

    updateHabit(id, patch) {
      const idx = this.state.habits.findIndex((h) => h.id === id);
      if (idx === -1) return null;
      this.state.habits[idx] = {
        ...this.state.habits[idx],
        ...patch,
        updatedAt: new Date().toISOString()
      };
      this._touch();
      return this.state.habits[idx];
    },

    deleteHabit(id) {
      this.state.habits = this.state.habits.filter((h) => h.id !== id);
      this._recordDelete(id);
      this._touch();
    },

    // ---- DAILY CHECK-INS ----
    getCheckin(dateStr = todayStr()) {
      return this.state.checkins[dateStr] || { mood: '', note: '', habitsDone: [], updatedAt: null };
    },

    toggleHabitCheckin(habitId, dateStr = todayStr()) {
      const cur = this.getCheckin(dateStr);
      const set = new Set(Array.isArray(cur.habitsDone) ? cur.habitsDone : []);
      if (set.has(habitId)) set.delete(habitId);
      else set.add(habitId);
      this.state.checkins[dateStr] = {
        ...cur,
        habitsDone: Array.from(set),
        updatedAt: new Date().toISOString()
      };
      this._touch();
    },

    saveDailyCheckin(dateStr, mood, note) {
      const cur = this.getCheckin(dateStr);
      this.state.checkins[dateStr] = {
        ...cur,
        mood: mood || cur.mood || '',
        note: String(note || '').trim(),
        savedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      this._touch();
    },

    computeHabitStreak(habitId) {
      let streak = 0;
      const d = new Date();
      for (let i = 0; i < 365; i++) {
        const key = todayStr(d);
        const ci = this.state.checkins[key];
        const done = Array.isArray(ci?.habitsDone) && ci.habitsDone.includes(habitId);
        if (done) {
          streak++;
        } else if (i > 0) {
          break;
        }
        d.setDate(d.getDate() - 1);
      }
      return streak;
    },

    // ---- SETTINGS & BACKUP ----
    updateSettings(patch) {
      this.state.settings = { ...this.state.settings, ...patch };
      this._touch();
    },

    exportJson() {
      return JSON.stringify(this.state, null, 2);
    },

    importJson(rawText) {
      const parsed = JSON.parse(rawText);
      const normalized = this.normalize(parsed);
      normalized.updatedAt = new Date().toISOString();
      delete normalized.settings._isStarter;
      this._write(normalized);
      return normalized;
    }
  };

  global.AgendaStore = Store;
})(window);
