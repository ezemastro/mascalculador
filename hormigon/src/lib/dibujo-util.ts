// Piezas comunes de los dibujos de detalle.
import type { Dibujo } from "./dibujo";
import type { Punto } from "./dxf";

/** Línea de corte en zigzag entre dos puntos alineados. */
export function zigzag(d: Dibujo, a: Punto, b: Punto, q: number) {
  const vertical = a[0] === b[0];
  const P = (u: number, v: number): Punto =>
    vertical ? [a[0] + v, u] : [u, a[1] + v];
  const [i, f] = vertical ? [a[1], b[1]] : [a[0], b[0]];
  const m = (i + f) / 2;
  d.poli("cotas", [
    P(i - q, 0),
    P(m - q, 0),
    P(m - q / 2, q),
    P(m + q / 2, -q),
    P(m + q, 0),
    P(f + q, 0),
  ]);
}

export interface Etiqueta {
  y: number;
  s: string;
  pos: number;
  a: Punto; // a dónde apunta
}

/** Rótulos en columna a un lado del dibujo, sin pisarse, con su línea.
 *  Devuelve el borde exterior de la columna. */
export function columnaRotulos(
  d: Dibujo,
  lista: Etiqueta[],
  x: number,
  lado: 1 | -1,
  t: number,
): number {
  let libre = Infinity;
  let borde = x;
  for (const q of [...lista].sort((a, b) => b.y - a.y)) {
    const y = Math.min(q.y, libre);
    libre = y - t * 2.2;
    const w = q.s.length * t * 0.8 + t * 2.5;
    d.poli("cotas", [[x - lado * t * 0.3, y + t * 0.5], q.a]);
    d.rotulo(x + (lado * w) / 2 + lado * t * 0.4, y, t, q.s, q.pos);
    borde = lado > 0 ? Math.max(borde, x + w + t) : Math.min(borde, x - w - t);
  }
  return borde;
}
