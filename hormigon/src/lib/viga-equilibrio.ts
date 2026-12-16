// Vigas de equilibrio de bases de esquina: corte (mismo criterio que la viga
// de fundación de medianera, pasos V7) y propuesta de armadura.
import type { VigaEquilibrioAdopcion } from "@mascalculador/shared";
import type { BaseInput, BaseResult } from "./bases-calc";

export interface CorteVigaEquilibrio {
  d: number; // cm
  vuVol: number; // kN
  vuTramo: number; // kN
  phiVc: number; // kN
  avsReqVol: number; // cm²/m
  avsReqTramo: number; // cm²/m
  avsMin: number; // cm²/m
  sMax: number; // cm
  /** cm — del borde exterior a la sección de momento máximo. */
  xMax: number;
  /** El corte no supera la capacidad máxima de la sección con estribos. */
  seccionOK: boolean;
}

const area = (db: number) => (Math.PI * (db / 10) ** 2) / 4; // cm²

type EntradaEquilibrio = Pick<BaseInput, "cx" | "cy" | "fc" | "fy" | "cover">;

export function corteVigaEquilibrio(
  input: EntradaEquilibrio,
  r: Partial<BaseResult>,
  eje: "X" | "Y",
): CorteVigaEquilibrio {
  const enX = eje === "X";
  const L = (enX ? r.Lx : r.Ly) ?? 0;
  const c = enX ? input.cx : input.cy;
  const b = (enX ? r.b_vigaX : r.b_vigaY) ?? 0;
  const h = (enX ? r.h_vigaX : r.h_vigaY) ?? 0;
  const Ru = (enX ? r.Rux : r.Ruy) ?? 0;
  const Pu = r.Pu ?? 0;
  const d = h - (input.cover ?? 7);
  const w = (Pu + Ru) / L; // kN/cm hacia arriba
  const raiz = Math.sqrt(input.fc);
  const phiVc = (0.75 * b * d * raiz) / 60;
  const vuVol = Math.max(0, Pu - w * c);
  const vuTramo = Ru;
  const vs = (v: number) => Math.max(0, (v - phiVc) / 0.75);
  const avs = (v: number) => (vs(v) / (input.fy * 0.1 * d)) * 100;
  return {
    d,
    vuVol,
    vuTramo,
    phiVc,
    avsReqVol: avs(vuVol),
    avsReqTramo: avs(vuTramo),
    avsMin: (Math.max(0.0625 * raiz, 0.33) * b * 100) / input.fy,
    sMax:
      vs(vuVol) > (raiz * b * d) / 30
        ? Math.min(d / 4, 20)
        : Math.min(d / 2, 40),
    xMax: Math.min(Pu / w, L),
    seccionOK: vuVol / 0.75 <= (raiz * b * d) / 12,
  };
}

/** Barras para cubrir `as` (cm²) que entran en una capa de la viga. */
function barras(as: number, bCm: number) {
  const util = bCm * 10 - 2 * 50 - 2 * 8;
  for (const diam of [12, 16, 20, 25]) {
    const qty = Math.max(2, Math.ceil(as / area(diam) - 1e-9));
    if (qty * diam + (qty - 1) * Math.max(25, diam) <= util)
      return { qty, diam };
  }
  return { qty: Math.max(2, Math.ceil(as / area(25))), diam: 25 };
}

function estribos(avs: number, sMax: number) {
  const sep = (db: number) =>
    Math.max(
      5,
      Math.floor(Math.min(sMax, (2 * area(db) * 100) / avs) / 5 + 1e-9) * 5,
    );
  const diam = [8, 10, 12].find((db) => sep(db) >= 10) ?? 12;
  return { legs: 2, diam, sep: sep(diam) };
}

/** Armadura propuesta cuando el usuario todavía no eligió. */
export function proponerVigaEquilibrio(
  input: EntradaEquilibrio,
  r: Partial<BaseResult>,
  eje: "X" | "Y",
): VigaEquilibrioAdopcion {
  const enX = eje === "X";
  const b = (enX ? r.b_vigaX : r.b_vigaY) ?? 0;
  const q = corteVigaEquilibrio(input, r, eje);
  return {
    sup: barras((enX ? r.As_supX : r.As_supY) ?? 0, b),
    inf: barras((enX ? r.As_infX : r.As_infY) ?? 0, b),
    vol: estribos(Math.max(q.avsReqVol, q.avsMin), q.sMax),
    tramo: estribos(Math.max(q.avsReqTramo, q.avsMin), q.sMax),
  };
}
