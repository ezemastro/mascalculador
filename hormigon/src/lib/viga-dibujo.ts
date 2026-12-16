// Funciones de dibujo compartidas por la pantalla (VigaDetalle) y la
// exportación a AutoCAD (viga-dxf).
import type { BarraUbicada, SeccionDetalle } from "./viga-detalle";

export const num = (v: number, d = 2) =>
  v.toLocaleString("es-AR", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });

/** Medida en mm escrita en cm. */
export const cm = (mm: number) =>
  (mm / 10).toLocaleString("es-AR", {
    maximumFractionDigits: 1,
    useGrouping: false,
  });

/** "Estribos tramo 1", "Estribos tramo 2" → "Estribos tramo 1, 2". */
export function ubicaciones(lista: string[]): string {
  const grupos = new Map<string, string[]>();
  for (const u of lista) {
    const k = u.lastIndexOf(" ");
    const g = k < 0 ? "" : u.slice(0, k);
    grupos.set(g, [...(grupos.get(g) ?? []), u.slice(k + 1)]);
  }
  return [...grupos].map(([g, n]) => `${g} ${n.join(", ")}`.trim()).join(" · ");
}

export const rotuloBarra = (b: BarraUbicada) =>
  `${b.cant} Ø${b.diam}  L = ${num(b.largo / 1000)} m`;

export const NOTA_DOBLADO =
  "Medidas exteriores de la barra; el largo de corte descuenta los dobleces. Ganchos a 90° con cola de 12·Ø y diámetro de doblado 6·Ø; estribos con ganchos a 135°, cola de 10·Ø y diámetro de doblado 4·Ø.";

export interface BarraEnFila {
  b: BarraUbicada;
  a: number;
  z: number;
  medio: number; // centro del rótulo
  ancho: number; // ancho del rótulo con su marca
  fila: number;
}

/** Ubica cada barra en la primera fila donde no se pisa con otra. */
export function enFilas(
  barras: BarraUbicada[],
  X: (mm: number) => number,
  min: number,
  max: number,
  anchoLetra: number,
  anchoMarca: number,
  aire: number,
): BarraEnFila[] {
  const ocupado: [number, number][][] = [];
  return barras.map((b) => {
    const a = X(b.x0);
    const z = X(b.x1);
    const ancho = rotuloBarra(b).length * anchoLetra + anchoMarca;
    const medio = Math.min(
      Math.max((a + z) / 2, min + ancho / 2),
      max - ancho / 2,
    );
    const ini = Math.min(a, medio - ancho / 2) - aire;
    const fin = Math.max(z, medio + ancho / 2) + aire;
    let fila = 0;
    while (ocupado[fila]?.some(([p, q]) => ini < q && fin > p)) fila++;
    (ocupado[fila] ??= []).push([ini, fin]);
    return { b, a, z, medio, ancho, fila };
  });
}

/** Centros de las barras de un corte, en mm desde la esquina superior
 *  izquierda del hormigón. */
export function puntosSeccion(
  s: SeccionDetalle,
  bw: number,
  h: number,
  rec: number,
): { x: number; y: number; diam: number }[] {
  const interno = rec + (s.estribo?.diam ?? 0);
  const puntos = (barras: number[], capas: number[], arriba: boolean) => {
    const out: { x: number; y: number; diam: number }[] = [];
    const dMax = Math.max(0, ...barras);
    let idx = 0;
    capas.forEach((n, c) => {
      const fila = barras.slice(idx, idx + n);
      idx += n;
      // En la primera capa superior, dos perchas a las esquinas.
      const orden =
        arriba && c === 0 && n > 2
          ? [fila[0], ...fila.slice(2), fila[1]]
          : fila;
      const prof = interno + c * (dMax + 25);
      orden.forEach((db, q) => {
        const x0 = interno + db / 2;
        const x =
          n === 1
            ? c === 0
              ? bw / 2
              : x0
            : x0 + (q * (bw - 2 * x0)) / (n - 1);
        const y = prof + db / 2;
        out.push({ x, y: arriba ? y : h - y, diam: db });
      });
    });
    return out;
  };
  return [
    ...puntos(
      s.sup.flatMap((b) => Array<number>(b.cant).fill(b.diam)),
      s.supCapas,
      true,
    ),
    ...puntos(Array<number>(s.inf.cant).fill(s.inf.diam), s.inf.capas, false),
  ];
}
