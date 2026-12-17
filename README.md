# Agenda Pro — Tarefas, Metas, Check-in Diário & Kanban

Aplicação web (PWA) híbrida para gerenciamento de tarefas, metas, objetivos, prazos, acompanhamento diário com check-in e notificações — com autenticação por e-mail e sincronização em nuvem via **Supabase**.

## Recursos
- **Hoje (Check-in Diário):** progresso do dia, tarefas atrasadas com reagendamento em 1 clique, tarefas de hoje, próximos 7 dias, rotinas diárias com sequência (*streak*) e diário de fechamento do dia.
- **Quadro Kanban (estilo Trello):** colunas *A Fazer*, *Em Andamento* e *Concluído* com arrastar-e-soltar (desktop) e botões rápidos (mobile), filtros por busca, prioridade e meta.
- **Metas & Objetivos:** acompanhamento de progresso automático (baseado nas tarefas vinculadas) ou manual.
- **Calendário:** visão mensal com marcadores de tarefas e check-ins realizados por data.
- **Nuvem & Offline-First:** login vinculado ao e-mail (E-mail + Senha ou Código OTP / Link Mágico) com sincronização automática no Supabase e segurança via RLS (`auth.uid()`).
- **Notificações:** alertas no navegador/celular para tarefas com horário e lembrete configurável de check-in diário.

## Como rodar ou publicar
Como é um app web estático (HTML + CSS + JS + PWA), não exige etapa de build:
- **Local:** abra com qualquer servidor estático (ex.: `npx serve .` ou `python -m http.server 8080`).
- **Online (repositório privado):** conecte este repositório na **Netlify** ou **Vercel** (já inclui `netlify.toml`) para obter um link HTTPS instantâneo para PC e celular.
