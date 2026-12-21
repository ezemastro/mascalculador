// Estado inicial y normalización de datos guardados del formulario de submuración.
import type { SubmuracionInput } from "./submuracion-calc";
import { DISENO_INICIAL, type DisenoSubmuracion } from "./submuracion-diseno";
import { BULBO_INICIAL, CORDONES, SUELOS, type BulboInput, type TipoSuelo, type TipoCordon } from "./submuracion-bulbo";

export const SUBMURACION_INICIAL: SubmuracionInput = {
  H: 8.5,
  anclajes: [
    { z: 1.5, s: 2, alpha: 15 },
    { z: 3.8, s: 2, alpha: 15 },
    { z: 6.8, s: 2, alpha: 15 },
  ],
  sobreexc: 0.5,
  apoyoFondoEtapas: true,
  losas: [0.05, 4.15, 7.0],
  empProv: [
    { z: 0, p: 17 },
    { z: 4.25, p: 17 },
    { z: 4.25, p: 8.5 },
    { z: 8.5, p: 8.5 },
  ],
  qProv: 12,
  napaProv: null,
  empDef: [
    { z: 0, p: 14 },
    { z: 3.5, p: 14 },
    { z: 3.5, p: 7 },
    { z: 8.5, p: 7 },
  ],
  factorDef: 1,
  qDef: 12,
  napaDef: 4.7,
  gammaF: 1.6,
  diseno: DISENO_INICIAL,
  bulbo: BULBO_INICIAL,
};

/** Normaliza datos guardados (o viejos) al formato actual. */
export function normalizarSubmuracion(d: Record<string, unknown>): SubmuracionInput {
  const f = (d.input && typeof d.input === "object" ? d.input : d) as Record<string, unknown>;
  const num = (v: unknown, def: number) => (typeof v === "number" && Number.isFinite(v) ? v : def);
  const nOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const arr = <T>(v: unknown, map: (x: Record<string, unknown>) => T): T[] =>
    Array.isArray(v) ? v.filter((x) => x && typeof x === "object").map((x) => map(x as Record<string, unknown>)) : [];
  const I = SUBMURACION_INICIAL;
  return {
    H: num(f.H, I.H),
    anclajes: arr(f.anclajes, (x) => ({ z: num(x.z, 0), s: num(x.s, 2), alpha: num(x.alpha, 15) })),
    sobreexc: num(f.sobreexc, I.sobreexc),
    apoyoFondoEtapas: f.apoyoFondoEtapas !== false,
    losas: Array.isArray(f.losas) ? (f.losas as unknown[]).filter((z): z is number => typeof z === "number") : [],
    empProv: arr(f.empProv, (x) => ({ z: num(x.z, 0), p: num(x.p, 0) })),
    qProv: num(f.qProv, 0),
    napaProv: nOrNull(f.napaProv),
    empDef: arr(f.empDef, (x) => ({ z: num(x.z, 0), p: num(x.p, 0) })),
    factorDef: num(f.factorDef, 1),
    qDef: num(f.qDef, 0),
    napaDef: nOrNull(f.napaDef),
    gammaF: num(f.gammaF, 1.6),
    diseno: normalizarDiseno(f.diseno),
    bulbo: normalizarBulbo(f.bulbo),
    detalle: f.detalle && typeof f.detalle === "object" ? (f.detalle as SubmuracionInput["detalle"]) : undefined,
  };
}


/** Completa los datos de dimensionado con los valores por defecto. */
export function normalizarDiseno(v: unknown): DisenoSubmuracion {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out = { ...DISENO_INICIAL };
  for (const k of Object.keys(DISENO_INICIAL) as (keyof DisenoSubmuracion)[]) {
    const x = o[k];
    if (typeof x === typeof DISENO_INICIAL[k] && (typeof x !== "number" || Number.isFinite(x)))
      (out as Record<string, unknown>)[k] = x;
  }
  return out;
}

/** Completa los datos del bulbo con los valores por defecto. */
export function normalizarBulbo(v: unknown): BulboInput {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const n = (x: unknown, d: number) => (typeof x === "number" && Number.isFinite(x) ? x : d);
  const I = BULBO_INICIAL;
  const est = Array.isArray(o.estratos)
    ? (o.estratos as Record<string, unknown>[])
        .filter((e) => e && typeof e === "object")
        .map((e) => {
          const tipo = (typeof e.tipo === "string" && e.tipo in SUELOS ? e.tipo : "limo") as TipoSuelo;
          return {
            hasta: n(e.hasta, 10),
            tipo,
            N: n(e.N, 10),
            qsIGU: n(e.qsIGU, 100),
            qsIRS: n(e.qsIRS, 200),
            aIGU: n(e.aIGU, SUELOS[tipo].aIGU),
            aIRS: n(e.aIRS, SUELOS[tipo].aIRS),
          };
        })
    : I.estratos;
  return {
    phi: n(o.phi, I.phi),
    Dd: n(o.Dd, I.Dd),
    FS: n(o.FS, I.FS),
    libreMin: n(o.libreMin, I.libreMin),
    bulboMin: n(o.bulboMin, I.bulboMin),
    // Datos guardados antes de existir el margen usaban máx(1.5 m; 0.2·H).
    margen: n(o.margen, "phi" in o ? 1.5 : I.margen),
    cordon: (typeof o.cordon === "string" && o.cordon in CORDONES ? o.cordon : I.cordon) as TipoCordon,
    cargaCordon: n(o.cargaCordon, I.cargaCordon),
    estratos: est,
  };
}
