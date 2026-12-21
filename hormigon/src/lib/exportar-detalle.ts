import { aEspacio, type Dibujo } from "./dibujo";
import { armarDxf, descargarDxf } from "./planilla-dxf";

/** Exporta los dibujos, uno debajo del otro, con su planilla de doblado. */
export function exportarDetalle(
  archivo: string,
  dibujos: Dibujo[],
  planilla: Parameters<typeof armarDxf>[1],
) {
  let dy = 0;
  let e: ReturnType<typeof aEspacio> | undefined;
  for (const q of dibujos) {
    const [, y0, , y1] = q.extension();
    e = aEspacio(q, e, dy - y1);
    dy -= y1 - y0 + 50;
  }
  if (e) descargarDxf(archivo, armarDxf(e, planilla));
}
