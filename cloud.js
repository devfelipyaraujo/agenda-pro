/**
 * Agenda Pro — Autenticação por E-mail e Sincronização em Nuvem (Supabase)
 * Backend: Postgres + Auth + RLS estrita por auth.uid()
 */
(function (global) {
  'use strict';

  const SUPABASE_URL = 'https://kfcwhktaurtdqpsdsqhb.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_uTbNjAtv2F1Lr9Rm0SOmBw_7Vipj3Aa';
  const TABLE_NAME = 'user_agenda_state';

  const Cloud = {
    client: null,
    user: null,
    status: 'disconnected', // disconnected | syncing | synced | offline | error
    lastSyncedAt: null,
    lastError: null,
    pendingPush: false,
    _store: null,
    _pushTimer: null,
    _isApplyingRemote: false,
    _isSyncing: false,
    _listeners: new Set(),

    isConfigured() {
      return Boolean(
        SUPABASE_URL &&
        SUPABASE_PUBLISHABLE_KEY &&
        global.supabase &&
        typeof global.supabase.createClient === 'function'
      );
    },

    subscribe(fn) {
      this._listeners.add(fn);
      return () => this._listeners.delete(fn);
    },

    _emit(eventType = 'status') {
      const snapshot = {
        eventType,
        user: this.user,
        status: this.status,
        lastSyncedAt: this.lastSyncedAt,
        lastError: this.lastError
      };
      this._listeners.forEach((fn) => {
        try { fn(snapshot); } catch (e) { console.error('Cloud listener error:', e); }
      });
    },

    setStatus(status, errMsg = null) {
      this.status = status;
      this.lastError = errMsg;
      this._emit('status');
    },

    async init(store) {
      this._store = store;
      if (!this.isConfigured()) {
        this.setStatus(navigator.onLine ? 'disconnected' : 'offline');
        return;
      }

      this.client = global.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });

      store.subscribe(() => {
        if (this._isApplyingRemote) return;
        if (!this.user) return;
        this.schedulePush();
      });

      global.addEventListener('online', () => {
        if (this.user) {
          if (this.pendingPush) this.pushToCloud();
          else this.syncWithCloud({ silent: true });
        } else {
          this.setStatus('disconnected');
        }
      });

      global.addEventListener('offline', () => {
        if (this.user) this.setStatus('offline');
      });

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden' && this.user && navigator.onLine && this.pendingPush) {
          this._flushPush();
        } else if (document.visibilityState === 'visible' && this.user && navigator.onLine) {
          if (this.pendingPush) this.pushToCloud();
          else this.syncWithCloud({ silent: true });
        }
      });

      global.addEventListener('pagehide', () => {
        if (this.user && navigator.onLine && this.pendingPush) {
          this._flushPush();
        }
      });

      this.client.auth.onAuthStateChange((event, session) => {
        const nextUser = session?.user || null;
        const prevUid = this.user?.id || null;
        const nextUid = nextUser?.id || null;
        this.user = nextUser;

        if (nextUser && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || prevUid !== nextUid)) {
          if (global.location?.hash && /access_token=|refresh_token=/.test(global.location.hash)) {
            try {
              global.history.replaceState(null, '', `${global.location.pathname}${global.location.search}`);
            } catch (e) {}
          }
          setTimeout(() => {
            this.syncWithCloud({ silent: event === 'INITIAL_SESSION' });
          }, 0);
        } else if (!nextUser && event === 'SIGNED_OUT') {
          this.lastSyncedAt = null;
          this.pendingPush = false;
          this.setStatus('disconnected');
          this._emit('signed_out');
        }
      });

      try {
        const { data } = await this.client.auth.getSession();
        if (data?.session?.user) {
          this.user = data.session.user;
          await this.syncWithCloud({ silent: true });
        } else {
          this.setStatus(navigator.onLine ? 'disconnected' : 'offline');
        }
      } catch (err) {
        console.warn('Falha ao checar sessão Supabase:', err);
        this.setStatus(navigator.onLine ? 'disconnected' : 'offline');
      }
    },

    // ---- AUTENTICAÇÃO POR E-MAIL ----
    async signUpWithPassword(rawEmail, password) {
      if (!this.client) throw new Error('Conexão com a nuvem indisponível no momento.');
      const email = String(rawEmail || '').trim().toLowerCase();
      const pwd = String(password || '');
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('Informe um e-mail válido.');
      }
      if (pwd.length < 6) {
        throw new Error('A senha deve ter pelo menos 6 caracteres.');
      }

      const { data, error } = await this.client.auth.signUp({ email, password: pwd });
      if (error) {
        if (/already registered|already exists/i.test(error.message)) {
          throw new Error('Este e-mail já está cadastrado. Use a aba "Entrar".');
        }
        throw new Error(error.message || 'Não foi possível criar sua conta agora.');
      }

      const signedUser = data?.session?.user || null;
      if (signedUser) {
        this.user = signedUser;
        await this.syncWithCloud({ silent: false });
        return { user: this.user, needsConfirmation: false };
      }
      return { user: data?.user || null, needsConfirmation: true };
    },

    async signInWithPassword(rawEmail, password) {
      if (!this.client) throw new Error('Conexão com a nuvem indisponível no momento.');
      const email = String(rawEmail || '').trim().toLowerCase();
      const pwd = String(password || '');
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('Informe um e-mail válido.');
      }
      if (!pwd) throw new Error('Digite sua senha.');

      const { data, error } = await this.client.auth.signInWithPassword({ email, password: pwd });
      if (error) {
        if (/invalid login credentials/i.test(error.message)) {
          throw new Error('E-mail ou senha incorretos. Confira seus dados ou clique em "Criar Conta".');
        }
        if (/email not confirmed/i.test(error.message)) {
          throw new Error('Confirme seu e-mail na caixa de entrada antes de entrar.');
        }
        throw new Error(error.message || 'Não foi possível entrar agora.');
      }

      this.user = data?.user || data?.session?.user || null;
      if (this.user) {
        await this.syncWithCloud({ silent: false });
      }
      return { user: this.user };
    },

    async sendEmailOtp(rawEmail) {
      if (!this.client) throw new Error('Conexão com a nuvem indisponível no momento.');
      const email = String(rawEmail || '').trim().toLowerCase();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('Informe um e-mail válido.');
      }
      const redirectUrl = (global.location.protocol === 'https:' || global.location.protocol === 'http:')
        ? `${global.location.origin}${global.location.pathname}`
        : undefined;

      const { error } = await this.client.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: true,
          emailRedirectTo: redirectUrl
        }
      });
      if (error) throw new Error(error.message || 'Não foi possível enviar o código.');
      return { sent: true };
    },

    async verifyEmailOtp(rawEmail, token) {
      if (!this.client) throw new Error('Conexão com a nuvem indisponível no momento.');
      const email = String(rawEmail || '').trim().toLowerCase();
      const code = String(token || '').replace(/\s+/g, '');
      if (!code) throw new Error('Digite o código recebido no e-mail.');

      const { data, error } = await this.client.auth.verifyOtp({
        email,
        token: code,
        type: 'email'
      });
      if (error) throw new Error('Código inválido ou expirado. Solicite um novo.');

      this.user = data?.user || data?.session?.user || null;
      if (this.user) {
        await this.syncWithCloud({ silent: false });
      }
      return { user: this.user };
    },

    async signOut() {
      if (!this.client) return;
      if (this.pendingPush && navigator.onLine) {
        await this.pushToCloud();
      }
      await this.client.auth.signOut();
      this.user = null;
      this.lastSyncedAt = null;
      this.pendingPush = false;
      this.setStatus('disconnected');
    },

    // ---- MERGE & SYNC ----
    _mergeArraysById(localArr, remoteArr, deletedSet, localIsNewer) {
      const map = new Map();
      const first = localIsNewer ? (remoteArr || []) : (localArr || []);
      const second = localIsNewer ? (localArr || []) : (remoteArr || []);

      for (const item of first) {
        if (!item || !item.id || deletedSet.has(item.id)) continue;
        map.set(item.id, item);
      }
      for (const item of second) {
        if (!item || !item.id || deletedSet.has(item.id)) continue;
        const prev = map.get(item.id);
        if (!prev) {
          map.set(item.id, item);
        } else {
          const prevTs = Date.parse(prev.updatedAt || prev.createdAt || 0) || 0;
          const curTs = Date.parse(item.updatedAt || item.createdAt || 0) || 0;
          map.set(item.id, curTs >= prevTs ? item : prev);
        }
      }
      return Array.from(map.values());
    },

    _mergeCheckins(localMap, remoteMap) {
      const merged = {};
      const keys = new Set([
        ...Object.keys(localMap && typeof localMap === 'object' ? localMap : {}),
        ...Object.keys(remoteMap && typeof remoteMap === 'object' ? remoteMap : {})
      ]);
      for (const dateKey of keys) {
        const l = localMap?.[dateKey];
        const r = remoteMap?.[dateKey];
        if (l && !r) merged[dateKey] = l;
        else if (!l && r) merged[dateKey] = r;
        else {
          const lTs = Date.parse(l.updatedAt || 0) || 0;
          const rTs = Date.parse(r.updatedAt || 0) || 0;
          const newer = lTs >= rTs ? l : r;
          const older = lTs >= rTs ? r : l;
          merged[dateKey] = {
            ...older,
            ...newer,
            habitsDone: Array.from(new Set([...(older.habitsDone || []), ...(newer.habitsDone || [])]))
          };
        }
      }
      return merged;
    },

    _mergeLocalAndRemote(localState, remoteRow) {
      // Se o estado local é apenas o modelo inicial de boas-vindas, prioriza os dados da nuvem
      if (localState?.settings?._isStarter) {
        return this._store.normalize({
          schemaVersion: remoteRow.schema_version || 1,
          updatedAt: remoteRow.client_updated_at || remoteRow.updated_at || new Date().toISOString(),
          tasks: remoteRow.tasks,
          goals: remoteRow.goals,
          habits: remoteRow.habits,
          checkins: remoteRow.checkins,
          settings: remoteRow.settings
        });
      }

      const localTs = Date.parse(localState?.updatedAt || 0) || 0;
      const remoteTs = Date.parse(remoteRow?.client_updated_at || remoteRow?.updated_at || 0) || 0;
      const localIsNewer = localTs >= remoteTs;

      const localDel = Array.isArray(localState?.settings?._deletedIds) ? localState.settings._deletedIds : [];
      const remoteDel = Array.isArray(remoteRow?.settings?._deletedIds) ? remoteRow.settings._deletedIds : [];
      const deletedList = Array.from(new Set([...remoteDel, ...localDel])).slice(-500);
      const deletedSet = new Set(deletedList);

      const mergedSettings = {
        ...(localIsNewer ? (remoteRow?.settings || {}) : (localState?.settings || {})),
        ...(localIsNewer ? (localState?.settings || {}) : (remoteRow?.settings || {})),
        _deletedIds: deletedList
      };
      delete mergedSettings._isStarter;

      return this._store.normalize({
        schemaVersion: Math.max(Number(localState?.schemaVersion) || 1, Number(remoteRow?.schema_version) || 1),
        updatedAt: new Date(Math.max(localTs, remoteTs, Date.now())).toISOString(),
        tasks: this._mergeArraysById(localState?.tasks, remoteRow?.tasks, deletedSet, localIsNewer),
        goals: this._mergeArraysById(localState?.goals, remoteRow?.goals, deletedSet, localIsNewer),
        habits: this._mergeArraysById(localState?.habits, remoteRow?.habits, deletedSet, localIsNewer),
        checkins: this._mergeCheckins(localState?.checkins, remoteRow?.checkins),
        settings: mergedSettings
      });
    },

    _applyStateSilently(nextState) {
      this._isApplyingRemote = true;
      try {
        this._store._write(nextState, true);
        this._store.notify();
      } finally {
        this._isApplyingRemote = false;
      }
      this._emit('remote_applied');
    },

    schedulePush() {
      this.pendingPush = true;
      if (!navigator.onLine) {
        this.setStatus('offline');
        return;
      }
      if (this._pushTimer) clearTimeout(this._pushTimer);
      this._pushTimer = setTimeout(() => {
        this._pushTimer = null;
        this.pushToCloud();
      }, 900);
    },

    _flushPush() {
      if (this._pushTimer) {
        clearTimeout(this._pushTimer);
        this._pushTimer = null;
      }
      this.pushToCloud();
    },

    async syncWithCloud({ silent = false } = {}) {
      if (!this.client || !this.user) return;
      if (!navigator.onLine) {
        this.setStatus('offline');
        return;
      }
      if (this._isSyncing) return;
      this._isSyncing = true;
      if (!silent) this.setStatus('syncing');

      try {
        const { data: remoteRow, error } = await this.client
          .from(TABLE_NAME)
          .select('*')
          .eq('user_id', this.user.id)
          .maybeSingle();

        if (error) throw error;

        if (!remoteRow) {
          // Primeira vez deste e-mail na nuvem: sobe o estado atual (migração automática)
          await this._upsertCurrentState();
        } else {
          const merged = this._mergeLocalAndRemote(this._store.state, remoteRow);
          this._applyStateSilently(merged);
          await this._upsertCurrentState();
        }

        this.pendingPush = false;
        this.lastSyncedAt = new Date().toISOString();
        this.setStatus('synced');
      } catch (err) {
        console.error('Erro na sincronização Supabase:', err);
        this.setStatus('error', err.message || 'Falha ao sincronizar');
      } finally {
        this._isSyncing = false;
      }
    },

    async _upsertCurrentState() {
      const s = this._store.state;
      const payload = {
        user_id: this.user.id,
        email: this.user.email || '',
        schema_version: s.schemaVersion || 1,
        tasks: s.tasks || [],
        goals: s.goals || [],
        habits: s.habits || [],
        checkins: s.checkins || {},
        settings: s.settings || {},
        client_updated_at: s.updatedAt || new Date().toISOString()
      };

      const { error } = await this.client
        .from(TABLE_NAME)
        .upsert(payload, { onConflict: 'user_id' });

      if (error) throw error;
    },

    async pushToCloud() {
      if (!this.client || !this.user) return;
      if (!navigator.onLine) {
        this.setStatus('offline');
        return;
      }
      if (this._isSyncing) return;
      this._isSyncing = true;
      this.setStatus('syncing');

      try {
        await this._upsertCurrentState();
        this.pendingPush = false;
        this.lastSyncedAt = new Date().toISOString();
        this.setStatus('synced');
      } catch (err) {
        console.error('Erro ao enviar para nuvem:', err);
        this.setStatus('error', err.message || 'Erro ao salvar na nuvem');
      } finally {
        this._isSyncing = false;
      }
    }
  };

  global.AgendaCloud = Cloud;
})(window);
