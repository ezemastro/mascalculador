import type { ReactNode } from "react";
import { imprimirDetalle } from "../lib/imprimir-detalle";

const boton =
  "rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-semibold text-text-muted transition-colors hover:bg-surface-alt hover:text-text";

/** Recuadro del detallado: título, botones de exportar e imprimir, opciones y
 *  avisos. La clase `detalle-viga` es la que usa la impresión (index.css). */
export default function DetalleMarco({
  titulo,
  onExportar,
  opciones,
  avisos,
  children,
  planilla,
}: {
  titulo: string;
  onExportar: () => void;
  opciones?: ReactNode;
  avisos: string[];
  children: ReactNode;
  planilla: ReactNode;
}) {
  return (
    <div className="detalle-viga flex flex-col gap-6 print:block">
      <section className="bg-surface rounded-xl border border-border p-5 print:break-before-page print:mb-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="section-title">{titulo}</h2>
          <div className="flex flex-wrap gap-2 print:hidden">
            <button type="button" onClick={onExportar} className={boton}>
              Exportar a AutoCAD
            </button>
            <button type="button" onClick={imprimirDetalle} className={boton}>
              Imprimir detalle y planilla
            </button>
          </div>
        </div>
        {opciones && (
          <div className="flex flex-wrap gap-4 items-end mb-4">{opciones}</div>
        )}
        {avisos.length > 0 && (
          <ul className="detalle-avisos mb-4 rounded-lg bg-warning/10 p-3 text-sm text-warning space-y-1">
            {avisos.map((a) => (
              <li key={a}>⚠ {a}</li>
            ))}
          </ul>
        )}
        {children}
      </section>
      {planilla}
    </div>
  );
}
