import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { GoogleGenAI } from "npm:@google/genai@3.8.0";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MODEL = "gemini-4-hydrogen";

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    reply: {
      type: "string",
      description: "Resposta objetiva, natural e útil em português do Brasil para o usuário.",
    },
    actions: {
      type: "array",
      description: "Lista opcional de ações concretas para executar na Agenda Pro quando o usuário pedir para criar, concluir, mover, reagendar ou planejar itens.",
      items: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: [
              "create_task",
              "complete_task",
              "move_task",
              "reschedule_task",
              "create_goal",
              "create_habit",
              "save_checkin",
            ],
          },
          summary: {
            type: "string",
            description: "Resumo curto em 1 linha do que esta ação faz.",
          },
          taskId: { type: "string" },
          title: { type: "string" },
          description: { type: "string" },
          dueDate: { type: "string", description: "Data YYYY-MM-DD" },
          dueTime: { type: "string", description: "Horário HH:MM opcional" },
          priority: { type: "string", enum: ["alta", "media", "baixa"] },
          status: { type: "string", enum: ["todo", "doing", "done"] },
          category: { type: "string" },
          goalId: { type: "string" },
          targetDate: { type: "string", description: "Data YYYY-MM-DD para metas" },
          mood: { type: "string", enum: ["otimo", "bom", "regular", "dificil"] },
          note: { type: "string" },
          subtasks: {
            type: "array",
            items: { type: "string" },
          },
        },
        required: ["type", "summary"],
      },
    },
  },
  required: ["reply", "actions"],
};

function buildSystemInstruction(context: Record<string, unknown>) {
  const today = String(context?.today || new Date().toISOString().slice(0, 10));
  const weekday = String(context?.weekday || "");
  const tasks = Array.isArray(context?.tasks) ? context.tasks.slice(0, 60) : [];
  const goals = Array.isArray(context?.goals) ? context.goals.slice(0, 25) : [];
  const habits = Array.isArray(context?.habits) ? context.habits.slice(0, 25) : [];
  const todayCheckin = context?.todayCheckin || {};

  return `Você é a IA integrada da Agenda Pro (assistente pessoal de produtividade, calendário, Kanban, metas e check-in diário).
Responda SEMPRE em português do Brasil, com tom claro, organizado e objetivo.

DATA ATUAL: ${today} (${weekday})

ESTADO ATUAL DA AGENDA DO USUÁRIO:
- Tarefas (${tasks.length}): ${JSON.stringify(tasks)}
- Metas (${goals.length}): ${JSON.stringify(goals)}
- Rotinas diárias (${habits.length}): ${JSON.stringify(habits)}
- Check-in de hoje: ${JSON.stringify(todayCheckin)}

REGRAS IMPORTANTES:
1. Quando o usuário pedir para criar tarefas, agendar eventos, decompor um objetivo em etapas, reagendar atrasadas, concluir tarefas, mover cartões no Kanban, criar metas/rotinas ou registrar check-in, preencha o array "actions" com ações válidas e precisas.
2. Se o usuário fizer apenas uma pergunta de consulta, análise ou conselho (sem pedir alteração), retorne "actions": [].
3. Use SEMPRE datas no formato YYYY-MM-DD calculadas a partir de ${today} (ex.: "amanhã", "segunda", "próxima semana").
4. Para complete_task, move_task e reschedule_task, informe o "taskId" exato presente no estado atual da agenda (e também o "title" para clareza).
5. Nunca invente tarefas ou metas que não existam no estado atual ao fazer resumos.`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Método não permitido." }), {
      status: 405,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) {
    return new Response(
      JSON.stringify({
        error: "GEMINI_API_KEY_MISSING",
        message: "A chave GEMINI_API_KEY ainda não foi configurada no Supabase.",
      }),
      {
        status: 503,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      },
    );
  }

  try {
    const body = await req.json();
    const message = String(body?.message || "").trim();
    if (!message) {
      return new Response(JSON.stringify({ error: "Mensagem vazia." }), {
        status: 400,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      });
    }

    const history = Array.isArray(body?.history) ? body.history.slice(-10) : [];
    const context = (body?.context && typeof body.context === "object") ? body.context : {};

    const transcript = history
      .map((m: { role?: string; text?: string }) => `${m.role === "user" ? "Usuário" : "Assistente"}: ${String(m.text || "").slice(0, 800)}`)
      .join("\n");

    const promptInput = transcript
      ? `Histórico recente:\n${transcript}\n\nPedido atual do usuário:\n${message}`
      : message;

    const ai = new GoogleGenAI({ apiKey });
    const interaction = await ai.interactions.create({
      model: MODEL,
      input: promptInput,
      system_instruction: buildSystemInstruction(context),
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: RESPONSE_SCHEMA,
      },
    });

    const rawText = (interaction as { output_text?: string | null })?.output_text || "";
    let parsed: { reply?: string; actions?: unknown[] } = { reply: rawText, actions: [] };
    try {
      const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      parsed = JSON.parse(cleaned);
    } catch {
      parsed = { reply: rawText || "Não consegui estruturar a resposta agora. Tente novamente.", actions: [] };
    }

    return new Response(
      JSON.stringify({
        reply: String(parsed.reply || "Pronto!"),
        actions: Array.isArray(parsed.actions) ? parsed.actions : [],
        model: MODEL,
      }),
      {
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      },
    );
  } catch (err) {
    console.error("agenda-assistant error:", err);
    return new Response(
      JSON.stringify({
        error: "AI_ERROR",
        message: err instanceof Error ? err.message : "Erro interno ao consultar o Gemini.",
      }),
      {
        status: 500,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      },
    );
  }
});
