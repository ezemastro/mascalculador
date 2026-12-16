// Datos guardados en la obra que necesita el detallado de losas: la losa
// vecina de cada borde y los apoyos con su armadura adicional.
import {
  APOYO_DEF,
  ejeDeBorde,
  luzDe,
  recLosa,
  type ApoyoInput,
  type LadoApoyo,
  type LuzLosa,
} from "./losa-detalle";
import type { EdgeIndex } from "./slab-calc";
import {
  getCompatReinf,
  getSavedCompats,
  getSavedSupports,
  loadSlab,
} from "./storage";

/** Luz de la losa vecina en cada borde, según los apoyos compartidos. */
export function vecinasDe(id: string | null): (LuzLosa | null)[] {
  const out: (LuzLosa | null)[] = [null, null, null, null];
  if (!id) return out;
  for (const c of getSavedCompats())
    for (const [yo, borde, otra, bordeOtra] of [
      [c.slabA.id, c.edgeA, c.slabB.id, c.edgeB],
      [c.slabB.id, c.edgeB, c.slabA.id, c.edgeA],
    ] as const) {
      const s = yo === id ? loadSlab(otra) : null;
      if (s?.input)
        out[borde] = luzDe(
          s.input.lx,
          s.input.ly,
          s.input.edges,
          s.result?.detalle?.apoyo ?? APOYO_DEF,
          ejeDeBorde(bordeOtra),
        );
    }
  return out;
}

interface Lado {
  lado: LadoApoyo;
  ancho: number;
  apoyo: number;
  rec: number;
  fc: number;
  fy: number;
}

function ladoDe(id: string, nombre: string, borde: EdgeIndex): Lado | null {
  const s = loadSlab(id);
  if (!s?.input || !s.result) return null;
  const { input, result } = s;
  const eje = ejeDeBorde(borde);
  const apoyo = result.detalle?.apoyo ?? APOYO_DEF;
  const luz = luzDe(input.lx, input.ly, input.edges, apoyo, eje);
  const diam = eje === "X" ? result.adoptedDiamX : result.adoptedDiamY;
  const sep = eje === "X" ? result.adoptedSepXCm : result.adoptedSepYCm;
  return {
    lado: {
      nombre,
      luz,
      h: result.h,
      barras:
        diam && sep ? { diam, sep: sep * 10 * (luz.voladizo ? 1 : 2) } : null,
    },
    ancho: luzDe(
      input.lx,
      input.ly,
      input.edges,
      apoyo,
      eje === "X" ? "Y" : "X",
    ).ln,
    apoyo,
    rec: recLosa(result.detalle, input.cover),
    fc: input.fc,
    fy: input.fy,
  };
}

/** La losa queda a la izquierda del apoyo si lo toca con su borde derecho, o
 *  con el superior (el eje Y va de abajo hacia arriba). */
const quedaIzquierda = (borde: EdgeIndex) => borde === 1 || borde === 2;

/** Apoyos guardados en la obra, listos para detallar. */
export function apoyosDeObra(): { apoyos: ApoyoInput[]; fallas: string[] } {
  const apoyos: ApoyoInput[] = [];
  const fallas: string[] = [];
  const agregar = (
    nombre: string,
    a: Lado,
    b: Lado | null,
    bordeA: EdgeIndex,
    diam: number,
    sep: number,
  ) => {
    const izq = quedaIzquierda(bordeA);
    apoyos.push({
      nombre,
      izq: izq ? a.lado : (b?.lado ?? null),
      der: izq ? (b?.lado ?? null) : a.lado,
      apoyo: Math.max(a.apoyo, b?.apoyo ?? 0),
      rec: Math.max(a.rec, b?.rec ?? 0),
      fc: Math.min(a.fc, b?.fc ?? Infinity),
      fy: Math.min(a.fy, b?.fy ?? Infinity),
      diam,
      sep,
      ancho: Math.min(a.ancho, b?.ancho ?? Infinity),
    });
  };
  for (const s of getSavedSupports()) {
    const a = ladoDe(s.slabId, s.slabName, s.edge);
    if (!a) fallas.push(`${s.name}: la losa no está guardada con resultados.`);
    else if (!(s.sep > 0)) fallas.push(`${s.name}: falta la separación.`);
    else agregar(s.name, a, null, s.edge, s.diam, s.sep);
  }
  for (const c of getSavedCompats()) {
    const r = getCompatReinf(c.name);
    const a = ladoDe(c.slabA.id, c.slabA.name, c.edgeA);
    const b = ladoDe(c.slabB.id, c.slabB.name, c.edgeB);
    if (!a || !b)
      fallas.push(`${c.name}: falta una de las losas, o sus resultados.`);
    else if (ejeDeBorde(c.edgeA) !== ejeDeBorde(c.edgeB))
      fallas.push(`${c.name}: los bordes no están enfrentados.`);
    else if (!r || !(r.sep > 0))
      fallas.push(`${c.name}: no tiene armadura adicional definida.`);
    else agregar(c.name, a, b, c.edgeA, r.diam, r.sep);
  }
  return { apoyos, fallas };
}
