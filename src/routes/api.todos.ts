import { createFileRoute } from "@tanstack/react-router";
import { supabase } from "@/lib/supabase";

// Used by the Claude Home screen widget. No notes or recipients are sent or changed.
// GET    /api/todos                       -> { todos: [{ id, title, priority, custom_date, created_at }] } (pending only)
// POST   /api/todos  { title, priority? } -> { todo }   add a pending todo (no reminder)
// PATCH  /api/todos  { id, title }        -> { ok }     rename a todo
// DELETE /api/todos  { id }               -> { ok }     delete a todo (and its recipients)
const RANK: Record<string, number> = { High: 0, Medium: 1, Normal: 2 };
const PRIORITIES = ["High", "Medium", "Normal"];

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const readBody = async (request: Request): Promise<any> => request.json().catch(() => null);
const cleanTitle = (t: unknown) => (typeof t === "string" ? t.trim().slice(0, 500) : "");

export const Route = createFileRoute("/api/todos")({
  server: {
    handlers: {
      GET: async () => {
        const { data, error } = await supabase
          .from("todos")
          .select("id, title, priority, custom_date, created_at")
          .eq("done", false)
          .order("created_at", { ascending: false })
          .limit(90);
        if (error) return json({ error: error.message }, 500);
        const todos = (data ?? []).sort(
          (a, b) => (RANK[a.priority] ?? 2) - (RANK[b.priority] ?? 2)
        );
        return json({ todos });
      },
      POST: async ({ request }) => {
        const body = await readBody(request);
        const title = cleanTitle(body?.title);
        if (!title) return json({ error: "title is required" }, 400);
        const priority = PRIORITIES.includes(body?.priority) ? body.priority : "Normal";
        const { data, error } = await supabase
          .from("todos")
          .insert({ title, priority, type: "Daily", custom_date: null, done: false })
          .select("id, title, priority, custom_date, created_at")
          .single();
        if (error) return json({ error: error.message }, 500);
        return json({ todo: data }, 201);
      },
      PATCH: async ({ request }) => {
        const body = await readBody(request);
        const title = cleanTitle(body?.title);
        if (typeof body?.id !== "string" || !title) return json({ error: "id and title are required" }, 400);
        const { error } = await supabase.from("todos").update({ title }).eq("id", body.id);
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true });
      },
      DELETE: async ({ request }) => {
        const body = await readBody(request);
        if (typeof body?.id !== "string") return json({ error: "id is required" }, 400);
        await supabase.from("todo_recipients").delete().eq("todo_id", body.id);
        const { error } = await supabase.from("todos").delete().eq("id", body.id);
        if (error) return json({ error: error.message }, 500);
        return json({ ok: true });
      },
    },
  },
});
