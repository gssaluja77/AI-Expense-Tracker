import { AlertCircle } from "lucide-react";

/** One-line message under a field. Renders nothing when there's no error. */
export function FieldError({ children }: { children?: string | null }) {
  if (!children) return null;
  return (
    <span role="alert" className="mt-1 flex items-start gap-1 text-xs font-medium text-rose-600 dark:text-rose-400">
      <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" />
      {children}
    </span>
  );
}
