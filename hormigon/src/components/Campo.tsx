import type { ReactNode } from "react";

/** Opción del detallado: etiqueta arriba y control abajo. */
export default function Campo({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-text-muted">{label}</span>
      {children}
    </label>
  );
}
