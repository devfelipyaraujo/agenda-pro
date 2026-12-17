/**
 * Agenda Pro — Notificações do Navegador & Lembretes Diários
 */
(function (global) {
  'use strict';

  const NOTIFIED_STORAGE_KEY = 'agenda_pro_notified_v1';

  const Notifications = {
    _store: null,
    _timer: null,
    _notified: {},

    init(store) {
      this._store = store;
      try {
        this._notified = JSON.parse(global.localStorage.getItem(NOTIFIED_STORAGE_KEY) || '{}');
      } catch (e) {
        this._notified = {};
      }
      this.checkNow();
      this._timer = setInterval(() => this.checkNow(), 30000);
    },

    isSupported() {
      return 'Notification' in global;
    },

    getPermission() {
      if (!this.isSupported()) return 'unsupported';
      return global.Notification.permission;
    },

    async requestPermission() {
      if (!this.isSupported()) {
        throw new Error('Seu navegador não suporta notificações.');
      }
      const perm = await global.Notification.requestPermission();
      if (perm === 'granted') {
        this._store.updateSettings({ notificationsEnabled: true });
        this._send('Agenda Pro', 'Notificações ativadas! Você receberá alertas de prazos e check-in diário.');
      }
      return perm;
    },

    _markNotified(key) {
      const today = this._store.todayStr();
      this._notified[key] = today;
      // Limpa chaves antigas de outros dias
      Object.keys(this._notified).forEach((k) => {
        if (this._notified[k] !== today) delete this._notified[k];
      });
      try {
        global.localStorage.setItem(NOTIFIED_STORAGE_KEY, JSON.stringify(this._notified));
      } catch (e) {}
    },

    _wasNotifiedToday(key) {
      return this._notified[key] === this._store.todayStr();
    },

    _send(title, body) {
      if (!this.isSupported() || global.Notification.permission !== 'granted') return;
      try {
        if (navigator.serviceWorker && navigator.serviceWorker.controller) {
          navigator.serviceWorker.ready.then((reg) => {
            if (reg && typeof reg.showNotification === 'function') {
              reg.showNotification(title, {
                body,
                icon: 'icons/icon.svg',
                badge: 'icons/icon.svg'
              });
            } else {
              new global.Notification(title, { body, icon: 'icons/icon.svg' });
            }
          });
        } else {
          new global.Notification(title, { body, icon: 'icons/icon.svg' });
        }
      } catch (e) {
        console.warn('Falha ao exibir notificação:', e);
      }
    },

    getActiveAlerts() {
      if (!this._store || !this._store.state) return [];
      const today = this._store.todayStr();
      return this._store.state.tasks
        .filter((t) => t.status !== 'done' && t.dueDate && t.dueDate <= today)
        .sort((a, b) => {
          if (a.dueDate !== b.dueDate) return a.dueDate.localeCompare(b.dueDate);
          return (a.dueTime || '99:99').localeCompare(b.dueTime || '99:99');
        });
    },

    checkNow() {
      if (!this._store || !this._store.state) return;
      if (this.getPermission() !== 'granted' || !this._store.state.settings.notificationsEnabled) return;

      const now = new Date();
      const today = this._store.todayStr(now);
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const currentTime = `${hh}:${mm}`;

      // 1. Tarefas agendadas para hoje com horário atingido
      this._store.state.tasks.forEach((t) => {
        if (t.status === 'done' || t.dueDate !== today || !t.dueTime) return;
        const key = `task_${t.id}_${today}`;
        if (currentTime >= t.dueTime && !this._wasNotifiedToday(key)) {
          this._markNotified(key);
          this._send(`⏰ Tarefa: ${t.title}`, `Horário previsto: ${t.dueTime}. Clique para fazer o check-in.`);
        }
      });

      // 2. Lembrete de check-in diário
      const reminderTime = this._store.state.settings.dailyReminderTime || '20:00';
      const checkinKey = `daily_checkin_${today}`;
      const checkin = this._store.getCheckin(today);
      if (currentTime >= reminderTime && !checkin.savedAt && !this._wasNotifiedToday(checkinKey)) {
        const pendingCount = this._store.state.tasks.filter(
          (t) => t.status !== 'done' && t.dueDate && t.dueDate <= today
        ).length;
        this._markNotified(checkinKey);
        this._send(
          '📝 Hora do Check-in Diário!',
          pendingCount > 0
            ? `Você ainda tem ${pendingCount} tarefa(s) pendente(s). Registre seu fechamento do dia.`
            : 'Todas as tarefas de hoje foram concluídas! Registre seu check-in.'
        );
      }
    }
  };

  global.AgendaNotifications = Notifications;
})(window);
