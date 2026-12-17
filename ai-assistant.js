/**
 * Agenda Pro — Assistente IA Gemini (via Supabase Edge Function)
 * - Opera diretamente sobre tarefas, metas, rotinas, Kanban e check-in diário
 * - Suporte a texto e voz (pt-BR) + execução em 1 clique ou automática
 */
(function (global) {
  'use strict';

  const EDGE_URL = 'https://kfcwhktaurtdqpsdsqhb.supabase.co/functions/v1/agenda-assistant';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_uTbNjAtv2F1Lr9Rm0SOmBw_7Vipj3Aa';
  const CHAT_STORAGE_KEY = 'agenda_pro_ai_chat_v1';
  const AUTO_APPLY_KEY = 'agenda_pro_ai_auto_apply_v1';

  const WEEKDAYS_PT = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

  const $ = (id) => document.getElementById(id);

  const Assistant = {
    _store: null,
    _toast: null,
    messages: [],
    isOpen: false,
    isSending: false,
    autoApply: false,
    recognition: null,
    isListening: false,

    init({ store, toast }) {
      this._store = store;
      this._toast = toast || (() => {});
      this.messages = this._loadHistory();
      this.autoApply = global.localStorage.getItem(AUTO_APPLY_KEY) === 'true';

      const autoCb = $('aiAutoApplyToggle');
      if (autoCb) {
        autoCb.checked = this.autoApply;
        autoCb.addEventListener('change', (e) => {
          this.autoApply = Boolean(e.target.checked);
          global.localStorage.setItem(AUTO_APPLY_KEY, String(this.autoApply));
        });
      }

      this._bindEvents();
      this._initSpeech();
      this.render();
    },

    _esc(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    },

    _formatMessageHtml(text) {
      return this._esc(text)
        .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
        .replace(/\n/g, '<br />');
    },

    _loadHistory() {
      try {
        const raw = global.sessionStorage.getItem(CHAT_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.slice(-20) : [];
      } catch {
        return [];
      }
    },

    _saveHistory() {
      try {
        global.sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(this.messages.slice(-20)));
      } catch {}
    },

    open() {
      this.isOpen = true;
      const backdrop = $('aiDrawerBackdrop');
      if (backdrop) backdrop.hidden = false;
      this.render();
      setTimeout(() => $('aiInput')?.focus(), 60);
    },

    close() {
      this.isOpen = false;
      const backdrop = $('aiDrawerBackdrop');
      if (backdrop) backdrop.hidden = true;
      if (this.isListening && this.recognition) {
        try { this.recognition.stop(); } catch {}
      }
    },

    clearChat() {
      this.messages = [];
      this._saveHistory();
      this.render();
    },

    _buildContext() {
      const s = this._store.state;
      const now = new Date();
      const today = this._store.todayStr(now);
      return {
        today,
        weekday: WEEKDAYS_PT[now.getDay()],
        tasks: (s.tasks || []).slice(0, 60).map((t) => ({
          id: t.id,
          title: t.title,
          status: t.status,
          priority: t.priority,
          dueDate: t.dueDate,
          dueTime: t.dueTime,
          category: t.category,
          goalId: t.goalId
        })),
        goals: (s.goals || []).slice(0, 25).map((g) => ({
          id: g.id,
          title: g.title,
          category: g.category,
          targetDate: g.targetDate,
          progress: this._store.computeGoalProgress(g)
        })),
        habits: (s.habits || []).slice(0, 25).map((h) => ({
          id: h.id,
          title: h.title,
          streak: this._store.computeHabitStreak(h.id)
        })),
        todayCheckin: this._store.getCheckin(today)
      };
    },

    async send(rawText) {
      const text = String(rawText || '').trim();
      if (!text || this.isSending) return;

      this.messages.push({
        id: this._store.uid('msg'),
        role: 'user',
        text,
        ts: new Date().toISOString()
      });
      this._saveHistory();

      const input = $('aiInput');
      if (input) input.value = '';

      this.isSending = true;
      this.render();

      try {
        const historyPayload = this.messages
          .slice(0, -1)
          .slice(-8)
          .map((m) => ({ role: m.role, text: m.text }));

        const res = await fetch(EDGE_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': SUPABASE_PUBLISHABLE_KEY,
            'Authorization': `Bearer ${SUPABASE_PUBLISHABLE_KEY}`
          },
          body: JSON.stringify({
            message: text,
            history: historyPayload,
            context: this._buildContext()
          })
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (data?.error === 'GEMINI_API_KEY_MISSING') {
            throw new Error('A chave GEMINI_API_KEY ainda não foi adicionada ao projeto no Supabase. Configure o segredo para ativar o Gemini.');
          }
          throw new Error(data?.message || data?.error || `Erro HTTP ${res.status}`);
        }

        const actions = Array.isArray(data.actions) ? data.actions : [];
        const msgObj = {
          id: this._store.uid('msg'),
          role: 'assistant',
          text: String(data.reply || 'Pronto!'),
          actions,
          applied: false,
          ts: new Date().toISOString()
        };

        if (actions.length > 0 && this.autoApply) {
          const count = this.executeActions(actions);
          msgObj.applied = true;
          if (count > 0) this._toast(`${count} ação(ões) aplicada(s) pelo Gemini.`, 'success');
        }

        this.messages.push(msgObj);
        this._saveHistory();
      } catch (err) {
        this.messages.push({
          id: this._store.uid('msg'),
          role: 'assistant',
          text: err?.message || 'Não foi possível conectar ao Gemini agora. Verifique sua internet e tente novamente.',
          isError: true,
          actions: [],
          ts: new Date().toISOString()
        });
        this._saveHistory();
      } finally {
        this.isSending = false;
        this.render();
      }
    },

    _findTask(action) {
      if (action.taskId) {
        const exact = this._store.state.tasks.find((t) => t.id === action.taskId);
        if (exact) return exact;
      }
      if (action.title) {
        const needle = String(action.title).toLowerCase().trim();
        return this._store.state.tasks.find((t) => t.title.toLowerCase().includes(needle)) || null;
      }
      return null;
    },

    executeActions(actions) {
      if (!Array.isArray(actions) || !actions.length) return 0;
      let applied = 0;

      for (const act of actions) {
        if (!act || !act.type) continue;

        if (act.type === 'create_task' && act.title) {
          const subtasks = Array.isArray(act.subtasks)
            ? act.subtasks.filter(Boolean).map((st) => ({ id: this._store.uid('sub'), title: String(st), done: false }))
            : [];
          this._store.addTask({
            title: act.title,
            description: act.description || '',
            dueDate: act.dueDate || this._store.todayStr(),
            dueTime: act.dueTime || '',
            priority: ['alta', 'media', 'baixa'].includes(act.priority) ? act.priority : 'media',
            status: ['todo', 'doing', 'done'].includes(act.status) ? act.status : 'todo',
            category: act.category || '',
            goalId: act.goalId || '',
            subtasks
          });
          applied++;
        } else if (act.type === 'complete_task') {
          const t = this._findTask(act);
          if (t) {
            this._store.updateTask(t.id, { status: 'done' });
            applied++;
          }
        } else if (act.type === 'move_task') {
          const t = this._findTask(act);
          if (t && ['todo', 'doing', 'done'].includes(act.status)) {
            this._store.updateTask(t.id, { status: act.status });
            applied++;
          }
        } else if (act.type === 'reschedule_task') {
          const t = this._findTask(act);
          if (t && (act.dueDate || act.dueTime !== undefined)) {
            const patch = {};
            if (act.dueDate) patch.dueDate = act.dueDate;
            if (act.dueTime !== undefined) patch.dueTime = act.dueTime;
            this._store.updateTask(t.id, patch);
            applied++;
          }
        } else if (act.type === 'create_goal' && act.title) {
          this._store.addGoal({
            title: act.title,
            description: act.description || '',
            category: act.category || '',
            targetDate: act.targetDate || act.dueDate || this._store.addDaysStr(30),
            progressMode: 'auto'
          });
          applied++;
        } else if (act.type === 'create_habit' && act.title) {
          this._store.addHabit({
            title: act.title,
            icon: 'check_circle'
          });
          applied++;
        } else if (act.type === 'save_checkin') {
          this._store.saveDailyCheckin(
            act.dueDate || this._store.todayStr(),
            act.mood || 'bom',
            act.note || ''
          );
          applied++;
        }
      }

      return applied;
    },

    render() {
      const body = $('aiMessages');
      if (!body) return;

      if (!this.messages.length && !this.isSending) {
        body.innerHTML = `
          <div class="ai-welcome">
            <span class="eyebrow-mono">GEMINI 4 HYDROGEN</span>
            <h3>Como posso operar sua agenda hoje?</h3>
            <p class="muted small">Posso criar tarefas, reagendar atrasadas, montar seu plano da semana, organizar metas e registrar seu check-in diário.</p>
            <div class="ai-quick-chips">
              <button type="button" class="ai-chip" data-ai-prompt="Analise minhas tarefas de hoje e monte um plano de foco por ordem de prioridade.">Planejar meu dia</button>
              <button type="button" class="ai-chip" data-ai-prompt="Reagende todas as minhas tarefas atrasadas para hoje e organize os horários.">Reagendar atrasadas</button>
              <button type="button" class="ai-chip" data-ai-prompt="Faça um resumo do progresso das minhas metas e sugira o próximo passo.">Resumo das metas</button>
              <button type="button" class="ai-chip" data-ai-prompt="Crie 3 tarefas para planejar minha semana com prazos a partir de amanhã.">Criar plano semanal</button>
            </div>
          </div>
        `;
        return;
      }

      const itemsHtml = this.messages.map((m) => {
        const hasActions = Array.isArray(m.actions) && m.actions.length > 0;
        const actionsHtml = hasActions
          ? `
            <div class="ai-actions-box">
              <div class="ai-actions-header">
                <span class="eyebrow-mono">AÇÕES NA AGENDA (${m.actions.length})</span>
                ${m.applied ? '<span class="mono-meta ai-applied-tag">Aplicadas</span>' : ''}
              </div>
              <ul class="ai-actions-list">
                ${m.actions.map((a) => `<li>${this._esc(a.summary || a.title || a.type)}</li>`).join('')}
              </ul>
              ${!m.applied ? `<button type="button" class="btn btn-primary btn-sm btn-full" data-apply-msg="${this._esc(m.id)}">Aplicar na agenda</button>` : ''}
            </div>
          `
          : '';

        return `
          <div class="ai-msg ${m.role} ${m.isError ? 'error' : ''}">
            <div class="ai-msg-bubble">
              <div class="ai-msg-text">${this._formatMessageHtml(m.text)}</div>
              ${actionsHtml}
            </div>
          </div>
        `;
      }).join('');

      const loadingHtml = this.isSending
        ? `<div class="ai-msg assistant"><div class="ai-msg-bubble ai-typing">Consultando Gemini...</div></div>`
        : '';

      body.innerHTML = itemsHtml + loadingHtml;
      body.scrollTop = body.scrollHeight;
    },

    _initSpeech() {
      const SpeechRec = global.SpeechRecognition || global.webkitSpeechRecognition;
      const micBtn = $('aiMicBtn');
      if (!SpeechRec || !micBtn) {
        if (micBtn) micBtn.hidden = true;
        return;
      }
      const rec = new SpeechRec();
      rec.lang = 'pt-BR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        this.isListening = true;
        micBtn.classList.add('listening');
      };
      rec.onend = () => {
        this.isListening = false;
        micBtn.classList.remove('listening');
      };
      rec.onerror = () => {
        this.isListening = false;
        micBtn.classList.remove('listening');
      };
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        const input = $('aiInput');
        if (input && transcript) {
          input.value = transcript;
          input.focus();
        }
      };

      this.recognition = rec;
      micBtn.addEventListener('click', () => {
        if (this.isListening) {
          rec.stop();
        } else {
          try { rec.start(); } catch {}
        }
      });
    },

    _bindEvents() {
      $('openAiBtn')?.addEventListener('click', () => this.open());
      $('closeAiDrawerBtn')?.addEventListener('click', () => this.close());
      $('clearAiChatBtn')?.addEventListener('click', () => this.clearChat());

      $('aiDrawerBackdrop')?.addEventListener('click', (e) => {
        if (e.target === $('aiDrawerBackdrop')) this.close();
      });

      $('aiForm')?.addEventListener('submit', (e) => {
        e.preventDefault();
        this.send($('aiInput')?.value);
      });

      $('aiMessages')?.addEventListener('click', (e) => {
        const chip = e.target.closest('[data-ai-prompt]');
        if (chip) {
          this.send(chip.dataset.aiPrompt);
          return;
        }
        const applyBtn = e.target.closest('[data-apply-msg]');
        if (applyBtn) {
          const msg = this.messages.find((m) => m.id === applyBtn.dataset.applyMsg);
          if (msg && !msg.applied && Array.isArray(msg.actions)) {
            const count = this.executeActions(msg.actions);
            msg.applied = true;
            this._saveHistory();
            this.render();
            this._toast(`${count} ação(ões) aplicada(s) na agenda.`, 'success');
          }
        }
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && this.isOpen) this.close();
      });
    }
  };

  global.AgendaAssistant = Assistant;
})(window);
