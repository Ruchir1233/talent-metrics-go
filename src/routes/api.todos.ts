import { createFileRoute } from "@tanstack/react-router";
import { supabase } from "@/lib/supabase";

// GET /api/todos -> { todos: [{ id, title, priority, custom_date, created_at }] }
// Pending todos only, High first, then Medium, then Normal; newest first within each.
// Used by the Claude Home screen widget. No notes or recipients are sent.
const RANK: Record<string, number> = { High: 0, Medium: 1, Normal: 2 };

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
        if (error) {
          return new Response(JSON.stringify({ error: error.message }), {
            status: 500,
            headers: { "content-type": "application/json" },
          });
        }
        const todos = (data ?? []).sort(
          (a, b) => (RANK[a.priority] ?? 2) - (RANK[b.priority] ?? 2)
        );
        return new Response(JSON.stringify({ todos }), {
          headers: {
            "content-type": "application/json",
            "cache-control": "no-store",
          },
        });
      },
    },
  },
});
