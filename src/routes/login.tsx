import { createFileRoute, redirect } from "@tanstack/react-router";

// Login was removed — the app is open. Old /login links just go to the dashboard.
export const Route = createFileRoute("/login")({
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
});
