import { Link } from "@tanstack/react-router";

export function PrivacyLink({ subtle = false }: { subtle?: boolean }) {
  return (
    <Link
      to="/privacy"
      className={
        subtle
          ? "text-xs font-light underline-offset-4 hover:underline transition"
          : "text-sm font-light text-foreground hover:opacity-70 transition-colors"
      }
      style={subtle ? { color: "#8a8378" } : undefined}
    >
      Privacy
    </Link>
  );
}
