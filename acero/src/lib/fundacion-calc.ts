// ===========================================================================
// Fundaciones — muertos de hormigón simple (monobloque)
//
// Métodos (según planilla "Muertos de Hormigón - Todos los métodos"):
//   1. Sulzberger                      → clásico + giro real en servicio
//   2. Equilibrio por peso propio      → con V·H, FS vuelco y deslizamiento
//   3. Bloque rígido clásico (UPV)     → equilibrio resuelto, con/sin despegue
//   4. Bloque rígido simplificado      → réplica exacta de la planilla
//   5. Arrancamiento                   → bases traccionadas (p. ej. puntal)
//
// Criterio de la planilla: si al menos un método aplicable verifica, la
// fundación está OK.
//
// Unidades internas: t, m (como la planilla). C en kg/cm³, σ en kg/cm².
// Las cargas entran en kN (servicio, sin mayorar: estos métodos tienen su
// propio coeficiente de seguridad).
// ===========================================================================

import type { CartelResult } from "./cartel-calc";

/** kN por tonelada-fuerza. */
export const KN_POR_T = 9.80665;

// ---------------------------------------------------------------------------
// Datos
// ---------------------------------------------------------------------------

/** Datos del suelo y del hormigón, comunes a todas las bases del cálculo. */
export interface ParamsFundacion {
  gammaH: number; // t/m³ — peso específico del hormigón
  sigmaAdm: number; // kg/cm² — tensión admisible para cargas permanentes
  incrAcc: number; // fracción — incremento por carga accidental (0.1 = +10 %)
  gammaS: number; // t/m³ — peso específico del suelo
  anguloTierra: number; // ° — ángulo de la tierra gravante
  Ct: number; // kg/cm³ — coef. de compresibilidad lateral a la profundidad H
  cbAuto: boolean; // true: Cb = 1.2·Ct
  Cb: number; // kg/cm³ — coef. de compresibilidad del fondo
  mu: number; // coeficiente de fricción hormigón-suelo
  napa: boolean; // subpresión por napa alta
  anguloArranque: number; // ° — ángulo del tronco de tierra que se levanta
}

/** Datos efectivos de un bloque: suelo + dimensiones. */
export interface FundacionInput extends ParamsFundacion {
  A: number; // m — lado en la dirección de la fuerza V
  B: number; // m — lado perpendicular
  H: number; // m — profundidad del bloque (tope a nivel de terreno)
}

/** Una base a dimensionar: cargas de servicio + medidas del bloque. */
export interface BaseFundacion {
  id: string;
  nombre: string;
  N_kN: number; // axil de servicio en el tope (↓ + ; negativo = tracción)
  V_kN: number; // corte de servicio en el tope
  M_kNm: number; // momento de servicio al nivel del terreno
  A: number;
  B: number;
  H: number;
  /** De dónde salen las cargas (p. ej. desde un cartel). */
  detalle?: string[];
}

/** Estado completo del módulo Fundaciones. */
export interface FundacionesState {
  params: ParamsFundacion;
  bases: BaseFundacion[];
  /** Texto de origen, p. ej. "Cartel: Ruta 9" (informativo). */
  origen?: string;
}

export const DEFAULT_PARAMS: ParamsFundacion = {
  gammaH: 2.5,
  sigmaAdm: 1.5,
  incrAcc: 0.1,
  gammaS: 1.7,
  anguloTierra: 4,
  Ct: 2.5,
  cbAuto: true,
  Cb: 3.0,
  mu: 0.4,
  napa: false,
  anguloArranque: 20,
};

/** Medidas por defecto: bloque de columna y bloque de puntal. */
export const DIM_COLUMNA = { A: 1.5, B: 1.0, H: 1.8 };
export const DIM_PUNTAL = { A: 1.0, B: 1.0, H: 1.5 };

export function nuevaBase(n: number): BaseFundacion {
  return {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    nombre: `Base ${n}`,
    N_kN: 20,
    V_kN: 15,
    M_kNm: 60,
    ...DIM_COLUMNA,
  };
}

function rellenar<T extends object>(def: T, src: unknown): T {
  const o = (src && typeof src === "object" ? src : {}) as Record<
    string,
    unknown
  >;
  const out = { ...def };
  for (const k of Object.keys(out) as (keyof T)[]) {
    const v = o[k as string];
    if (typeof v === typeof out[k])
      (out as Record<string, unknown>)[k as string] = v;
  }
  return out;
}

/** Completa con defaults lo que falte (guardados viejos o parciales). */
export function normalizarFundaciones(s: unknown): FundacionesState {
  const o = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
  const bases = Array.isArray(o.bases)
    ? o.bases.map((b, i) => {
        const d = rellenar({ ...nuevaBase(i + 1), detalle: [] as string[] }, b);
        return d.detalle.length ? d : { ...d, detalle: undefined };
      })
    : [];
  return {
    params: rellenar(DEFAULT_PARAMS, o.params),
    bases: bases.length ? bases : [nuevaBase(1)],
    origen: typeof o.origen === "string" ? o.origen : undefined,
  };
}

/** Valores orientativos de C a 2 m de profundidad (kg/cm³). */
export const SUELOS_C: { nombre: string; min: number; max: number }[] = [
  { nombre: "Pantanoso / turba", min: 0.5, max: 1 },
  { nombre: "Arcilla húmeda / blanda", min: 2, max: 3 },
  { nombre: "Arcilla semidura", min: 4, max: 5 },
  { nombre: "Arcilla dura", min: 6, max: 8 },
  { nombre: "Arena fina firme", min: 8, max: 10 },
  { nombre: "Grava / arena gruesa compacta", min: 10, max: 20 },
];

// ---------------------------------------------------------------------------
// Cargas desde el cartel (servicio)
// ---------------------------------------------------------------------------

export interface CargasFundacion {
  id: string;
  nombre: string;
  N_kN: number; // ↓ + ; negativo = arrancamiento
  V_kN: number;
  M_kNm: number; // al nivel del terreno
  detalle: string[];
}

interface CartelGeom {
  despegue: number;
  altoCartel: number;
  sepColumnas: number;
  tienePuntal: boolean;
  hPuntal: number;
  dPuntal: number;
}

/** Peso de servicio del cartel por columna (mismo criterio que cartel-calc: 0.3 kN/m²). */
const PESO_CARTEL_KN_M2 = 0.3;

export function cargasDesdeCartel(
  g: CartelGeom,
  result: CartelResult,
): CargasFundacion[] {
  const F = result.forces.FcolServ; // kN, servicio
  const zMean = g.despegue + g.altoCartel / 2;
  const Peso = PESO_CARTEL_KN_M2 * g.sepColumnas * g.altoCartel;

  if (!(g.tienePuntal && g.hPuntal > 0 && g.dPuntal > 0)) {
    return [
      {
        id: "unica",
        nombre: "Fundación de columna (voladizo)",
        N_kN: Peso,
        V_kN: F,
        M_kNm: F * zMean,
        detalle: [
          `F_col (servicio) = ${F.toFixed(2)} kN a z = ${zMean.toFixed(2)} m`,
          `N = 0.3 kN/m² · ${g.sepColumnas.toFixed(2)} · ${g.altoCartel.toFixed(2)} = ${Peso.toFixed(2)} kN`,
          `V = F_col = ${F.toFixed(2)} kN`,
          `M = F_col · z = ${F.toFixed(2)} · ${zMean.toFixed(2)} = ${(F * zMean).toFixed(2)} kN·m`,
        ],
      },
    ];
  }

  // Arco triarticulado, mismas ecuaciones que cartel-calc pero en servicio.
  const Rbv = (F * zMean) / g.dPuntal; // ↑ sobre el puntal en B → arranca la base B
  const Rbh = (F * zMean) / g.hPuntal;
  const Rav = Rbv + Peso; // ↓ sobre la base A
  const Rah = Math.abs(Rbh - F);
  return [
    {
      id: "A",
      nombre: "Base A — columna (articulada)",
      N_kN: Rav,
      V_kN: Rah,
      M_kNm: 0,
      detalle: [
        `R_av = F·z/d + Peso = ${Rbv.toFixed(2)} + ${Peso.toFixed(2)} = ${Rav.toFixed(2)} kN ↓`,
        `R_ah = |F·z/h − F| = ${Rah.toFixed(2)} kN`,
        `M = 0 (apoyo articulado)`,
      ],
    },
    {
      id: "B",
      nombre: "Base B — puntal",
      N_kN: -Rbv,
      V_kN: Rbh,
      M_kNm: 0,
      detalle: [
        `R_bv = F·z/d = ${F.toFixed(2)} · ${zMean.toFixed(2)} / ${g.dPuntal.toFixed(2)} = ${Rbv.toFixed(2)} kN ↑ (arrancamiento)`,
        `R_bh = F·z/h = ${Rbh.toFixed(2)} kN`,
      ],
    },
  ];
}

// ---------------------------------------------------------------------------
// Resultados
// ---------------------------------------------------------------------------

export interface Chequeo {
  label: string;
  valor: string; // texto ya formateado (demanda)
  limite: string; // texto ya formateado (capacidad / límite)
  ratio: number; // demanda / capacidad
  ok: boolean;
}

export type EstadoMetodo = "ok" | "no" | "no-aplica" | "pendiente";

export interface MetodoResult {
  id:
    | "sulzberger"
    | "peso-propio"
    | "bloque-clasico"
    | "bloque-simplificado"
    | "arrancamiento";
  nombre: string;
  estado: EstadoMetodo;
  nota?: string;
  valores: { label: string; valor: string }[];
  chequeos: Chequeo[];
  steps: string[];
}

export interface PesosBloque {
  Gb: number; // t — peso del bloque
  Gs: number; // t — suelo colaborante (tierra gravante)
  N: number; // t — carga exterior
  Nt: number; // t — total sobre el fondo
}

export interface FundacionResult {
  /** Datos efectivos del bloque (en la base B: dimensiones del puntal). */
  input: FundacionInput;
  cargas: CargasFundacion;
  pesos: PesosBloque;
  sigmaAdmAcc: number; // kg/cm²
  metodos: MetodoResult[];
  /** Verificación al arrancamiento (sólo si la base está traccionada). */
  arrancamiento?: MetodoResult;
  /** Criterio planilla: al menos un método aplicable verifica (y, si hay
   *  tracción, además verifica el arrancamiento). */
  verifica: boolean;
  aviso?: string;
}

// ---------------------------------------------------------------------------
// Pesos del bloque y del suelo colaborante
// ---------------------------------------------------------------------------

export function calcPesos(
  f: FundacionInput,
  N_t: number,
  angulo: number = f.anguloTierra,
): PesosBloque & {
  d: number;
  steps: string[];
} {
  const { A, B, H } = f;
  const gh = f.napa ? f.gammaH - 1 : f.gammaH;
  const gs = f.napa ? f.gammaS - 1 : f.gammaS;
  const Gb = A * B * H * gh;
  const d = H * Math.tan((angulo * Math.PI) / 180);
  const A1 = (A + 2 * d) * (B + 2 * d);
  const A2 = A * B;
  const Vfr = (H / 3) * (A1 + A2 + Math.sqrt(A1 * A2));
  const Gs = gs * (Vfr - A * B * H);
  const Nt = N_t + Gb + Gs;
  return {
    Gb,
    Gs,
    N: N_t,
    Nt,
    d,
    steps: [
      `γ_H = ${gh.toFixed(2)} t/m³, γ_s = ${gs.toFixed(2)} t/m³${f.napa ? "  (sumergidos: napa alta)" : ""}`,
      `G_bloque = A·B·H·γ_H = ${A.toFixed(2)}·${B.toFixed(2)}·${H.toFixed(2)}·${gh.toFixed(2)} = ${Gb.toFixed(2)} t`,
      `Tierra gravante: H·tg(${angulo}°) = ${d.toFixed(3)} m por lado`,
      `G_suelo = γ_s·[H/3·(A1 + A2 + √(A1·A2)) − A·B·H] = ${Gs.toFixed(2)} t   (A1 = ${A1.toFixed(3)} m², A2 = ${A2.toFixed(3)} m²)`,
      `N_t = N + G_bloque + G_suelo = ${N_t.toFixed(2)} + ${Gb.toFixed(2)} + ${Gs.toFixed(2)} = ${Nt.toFixed(2)} t`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 1. Sulzberger
// ---------------------------------------------------------------------------

/** Coeficiente de seguridad S en función de Ms/Mb (tabla de la planilla). */
export const TABLA_S: [number, number][] = [
  [0, 1.5],
  [0.05, 1.44],
  [0.1, 1.39],
  [0.15, 1.35],
  [0.2, 1.31],
  [0.25, 1.28],
  [0.3, 1.25],
  [0.35, 1.22],
  [0.4, 1.2],
  [0.45, 1.18],
  [0.5, 1.16],
  [0.55, 1.14],
  [0.6, 1.12],
  [0.65, 1.1],
  [0.7, 1.08],
  [0.8, 1.05],
  [0.9, 1.02],
  [1, 1],
];

/** S interpolado linealmente. Ms/Mb ≥ 1 → 1.0. */
export function coefS(r: number): number {
  if (!(r > 0)) return TABLA_S[0][1];
  if (r >= 1) return 1;
  for (let i = 1; i < TABLA_S.length; i++) {
    const [x1, y1] = TABLA_S[i];
    const [x0, y0] = TABLA_S[i - 1];
    if (r <= x1) return y0 + ((r - x0) / (x1 - x0)) * (y1 - y0);
  }
  return 1;
}

const TG_LIM = 0.01;

/** Estado del bloque para un giro tgα dado (t, m). */
interface EstadoSulz {
  tg: number;
  giroFondo: boolean; // true: gira alrededor del fondo (fricción suficiente)
  brazo: number; // m — profundidad del centro de giro
  Ms: number; // t·m
  Mb: number; // t·m
  Mv: number; // t·m — momento de vuelco respecto del centro de giro
  despega: boolean; // la base se levanta (contacto parcial)
  c: number; // m — ancho de contacto en el fondo
  sigFondo: number; // t/m²
  sigLat: number; // t/m²
}

function estadoSulz(
  tg: number,
  f: FundacionInput,
  Nt: number,
  M: number,
  V: number,
  CtT: number,
  CbT: number,
  tg1: number,
  tg2: number,
): EstadoSulz {
  const { A, B, H } = f;
  // Empotramiento lateral. C crece linealmente con la profundidad.
  //  - Si la fricción del fondo alcanza (tgα ≤ tgα1) el bloque gira alrededor
  //    del fondo: Ms = B·H³·Ct·tgα/12, σlat máx = Ct·H·tgα/4 (a H/2).
  //  - Si no, gira alrededor de 2/3·H (ΣH lateral = 0): Ms = B·H³·Ct·tgα/36,
  //    σlat máx = Ct·H·tgα/9 (a H/3).
  const giroFondo = tg <= tg1;
  const brazo = giroFondo ? H : (2 * H) / 3;
  const Ms = (B * H ** 3 * CtT * tg) / (giroFondo ? 12 : 36);
  const sigLat = (CtT * H * tg) / (giroFondo ? 4 : 9);
  // Fondo.
  //  - Sin despegue (tgα ≤ tgα2): Mb = B·A³·Cb·tgα/12.
  //  - Con despegue: contacto triangular de ancho c = √(2·Nt/(B·Cb·tgα)),
  //    Mb = Nt·(A/2 − c/3) = Nt·(A/2 − 0.47·√(Nt/(B·Cb·tgα))).
  const despega = tg > tg2;
  let Mb: number;
  let c: number;
  let sigFondo: number;
  if (!despega) {
    c = A;
    Mb = (B * A ** 3 * CbT * tg) / 12;
    sigFondo = Nt / (A * B) + (CbT * tg * A) / 2;
  } else {
    c = Math.sqrt((2 * Nt) / (B * CbT * tg));
    Mb = Nt * (A / 2 - c / 3);
    sigFondo = (2 * Nt) / (B * c);
  }
  const Mv = M + V * brazo;
  return { tg, giroFondo, brazo, Ms, Mb, Mv, despega, c, sigFondo, sigLat };
}

export function calcSulzberger(
  f: FundacionInput,
  cargas: CargasFundacion,
  pesos: PesosBloque,
  sigmaAdmAcc: number,
): MetodoResult {
  const base: Pick<MetodoResult, "id" | "nombre"> = {
    id: "sulzberger",
    nombre: "Sulzberger",
  };
  if (pesos.Nt <= 0) {
    return {
      ...base,
      estado: "no-aplica",
      nota: "El peso no compensa la tracción: no hay apoyo en el fondo.",
      valores: [],
      chequeos: [],
      steps: [],
    };
  }

  const { A, B, H } = f;
  const Cb = f.cbAuto ? 1.2 * f.Ct : f.Cb;
  const CtT = f.Ct * 1000; // kg/cm³ → t/m³
  const CbT = Cb * 1000;
  const M = cargas.M_kNm / KN_POR_T;
  const V = cargas.V_kN / KN_POR_T;
  const Nt = pesos.Nt;

  const tg1 = (6 * f.mu * Nt) / (B * H ** 2 * CtT);
  const tg2 = (2 * Nt) / (A ** 2 * B * CbT);

  const s = (tg: number) => estadoSulz(tg, f, Nt, M, V, CtT, CbT, tg1, tg2);

  // --- (a) Verificación de momentos al giro límite tgα = 0.01 ---
  const L = s(TG_LIM);
  const ratioMsMb = L.Mb > 0 ? L.Ms / L.Mb : 0;
  const S = L.Mb > 0 ? coefS(ratioMsMb) : TABLA_S[0][1];
  const Mres = L.Ms + Math.max(L.Mb, 0);
  const ratioMom = Mres > 0 ? (S * L.Mv) / Mres : Infinity;

  // --- (b) Giro real en servicio: Ms(α) + Mb(α) = Mv(α) ---
  const fRes = (tg: number) => {
    const e = s(tg);
    return e.Ms + Math.max(e.Mb, 0) - e.Mv;
  };
  let tgReal: number | null = null;
  const TG_MAX = 0.05;
  const nScan = 400;
  let prev = 0;
  for (let i = 1; i <= nScan; i++) {
    const t = (TG_MAX * i) / nScan;
    if (fRes(t) >= 0) {
      let lo = prev;
      let hi = t;
      for (let k = 0; k < 60; k++) {
        const mid = (lo + hi) / 2;
        if (fRes(mid) >= 0) hi = mid;
        else lo = mid;
      }
      tgReal = hi;
      break;
    }
    prev = t;
  }
  const R = tgReal !== null ? s(tgReal) : null;

  const toKg = (tm2: number) => tm2 / 10; // t/m² → kg/cm²

  const chequeos: Chequeo[] = [
    {
      label: "Momentos: S·Mv ≤ Ms + Mb (tgα = 0.01)",
      valor: `${(S * L.Mv).toFixed(2)} t·m`,
      limite: `${Mres.toFixed(2)} t·m`,
      ratio: ratioMom,
      ok: ratioMom <= 1,
    },
  ];
  if (R) {
    chequeos.push(
      {
        label: "Giro en servicio: tgα ≤ 0.01",
        valor: R.tg.toFixed(5),
        limite: "0.01",
        ratio: R.tg / TG_LIM,
        ok: R.tg <= TG_LIM,
      },
      {
        label: "Tensión en el fondo (giro en servicio)",
        valor: `${toKg(R.sigFondo).toFixed(2)} kg/cm²`,
        limite: `${sigmaAdmAcc.toFixed(2)} kg/cm²`,
        ratio: toKg(R.sigFondo) / sigmaAdmAcc,
        ok: toKg(R.sigFondo) <= sigmaAdmAcc,
      },
      {
        label: "Tensión lateral (giro en servicio)",
        valor: `${toKg(R.sigLat).toFixed(2)} kg/cm²`,
        limite: `${sigmaAdmAcc.toFixed(2)} kg/cm²`,
        ratio: toKg(R.sigLat) / sigmaAdmAcc,
        ok: toKg(R.sigLat) <= sigmaAdmAcc,
      },
    );
  } else {
    chequeos.push({
      label: "Giro en servicio: tgα ≤ 0.01",
      valor: `> ${TG_MAX}`,
      limite: "0.01",
      ratio: Infinity,
      ok: false,
    });
  }

  const ok = chequeos.every((c) => c.ok);

  const fmtEstado = (e: EstadoSulz, titulo: string) => [
    `${titulo}  (tgα = ${e.tg.toFixed(5)})`,
    e.giroFondo
      ? `  tgα ≤ tgα1 → la fricción del fondo alcanza: giro alrededor del fondo (brazo = H = ${e.brazo.toFixed(2)} m)`
      : `  tgα > tgα1 → giro alrededor de 2/3·H = ${e.brazo.toFixed(2)} m`,
    e.giroFondo
      ? `  Ms = B·H³·Ct·tgα/12 = ${e.Ms.toFixed(2)} t·m`
      : `  Ms = B·H³·Ct·tgα/36 = ${e.Ms.toFixed(2)} t·m`,
    e.despega
      ? `  tgα > tgα2 → la base despega: c = √(2·Nt/(B·Cb·tgα)) = ${e.c.toFixed(3)} m;  Mb = Nt·(A/2 − c/3) = ${e.Mb.toFixed(2)} t·m`
      : `  tgα ≤ tgα2 → base totalmente apoyada: Mb = B·A³·Cb·tgα/12 = ${e.Mb.toFixed(2)} t·m`,
    `  Mv = M + V·brazo = ${M.toFixed(2)} + ${V.toFixed(2)}·${e.brazo.toFixed(2)} = ${e.Mv.toFixed(2)} t·m`,
  ];

  const steps = [
    `Cargas de servicio: N = ${pesos.N.toFixed(2)} t, V = ${V.toFixed(2)} t, M (terreno) = ${M.toFixed(2)} t·m`,
    `Nt = ${Nt.toFixed(2)} t;  Ct = ${f.Ct.toFixed(2)} kg/cm³;  Cb = ${Cb.toFixed(2)} kg/cm³${f.cbAuto ? " (= 1.2·Ct)" : ""};  μ = ${f.mu}`,
    `tgα1 = 6·μ·Nt/(B·H²·Ct) = ${tg1.toFixed(5)}   (límite de la fricción del fondo)`,
    `tgα2 = 2·Nt/(A²·B·Cb) = ${tg2.toFixed(5)}   (inicio del despegue de la base)`,
    ``,
    ...fmtEstado(L, "(a) Momentos al giro límite"),
    `  Ms/Mb = ${ratioMsMb.toFixed(3)} → S = ${S.toFixed(3)} (interpolado)`,
    `  S·Mv = ${(S * L.Mv).toFixed(2)} t·m  ${ratioMom <= 1 ? "≤" : ">"}  Ms + Mb = ${Mres.toFixed(2)} t·m  → ${ratioMom <= 1 ? "VERIFICA" : "NO VERIFICA"} (${ratioMom.toFixed(3)})`,
    ``,
    ...(R
      ? [
          ...fmtEstado(R, "(b) Giro en servicio: Ms + Mb = Mv"),
          `  σ fondo = ${R.despega ? "2·Nt/(B·c)" : "Nt/(A·B) + Cb·tgα·A/2"} = ${toKg(R.sigFondo).toFixed(3)} kg/cm²`,
          `  σ lateral máx = Ct·H·tgα/${R.giroFondo ? "4" : "9"} = ${toKg(R.sigLat).toFixed(3)} kg/cm²`,
          `  σ adm (accidental) = ${sigmaAdmAcc.toFixed(2)} kg/cm²`,
        ]
      : [
          `(b) El bloque no alcanza el equilibrio con tgα ≤ ${TG_MAX}: giro excesivo.`,
        ]),
  ];

  return {
    ...base,
    estado: ok ? "ok" : "no",
    valores: [
      { label: "tgα1 / tgα2", valor: `${tg1.toFixed(4)} / ${tg2.toFixed(4)}` },
      { label: "Ms (0.01)", valor: `${L.Ms.toFixed(2)} t·m` },
      { label: "Mb (0.01)", valor: `${L.Mb.toFixed(2)} t·m` },
      { label: "S", valor: S.toFixed(3) },
      { label: "Mv (0.01)", valor: `${L.Mv.toFixed(2)} t·m` },
      {
        label: "tgα servicio",
        valor: R ? R.tg.toFixed(5) : `> ${TG_MAX}`,
      },
    ],
    chequeos,
    steps,
  };
}

// ---------------------------------------------------------------------------
// 2. Equilibrio por peso propio
//
// El bloque resiste sólo con su peso apoyado en el fondo (sin empuje lateral
// ni tierra gravante, del lado seguro). No usa Ct ni Cb.
//   P = N + G_bloque ; M_fondo = M + V·H ; e = M_fondo / P
//   e ≤ A/6 → σ = P/(A·B) + 6·M/(B·A²)        (trapezoidal)
//   e > A/6 → σ = 2·P / (3·B·(A/2 − e))       (triangular)
//   Zona comprimida 3·(A/2 − e) ≥ 50 % de A  ⇔  e ≤ A/3  ⇔  FS vuelco ≥ 1.5
//   Deslizamiento: μ·P / V ≥ 1.5
// ---------------------------------------------------------------------------

export const FS_VUELCO = 1.5;
export const FS_DESLIZ = 1.5;

export function calcPesoPropio(
  f: FundacionInput,
  cargas: CargasFundacion,
  pesos: PesosBloque,
  sigmaAdmAcc: number,
): MetodoResult {
  const base: Pick<MetodoResult, "id" | "nombre"> = {
    id: "peso-propio",
    nombre: "Equilibrio por peso propio",
  };
  if (pesos.N + pesos.Gb <= 0) {
    return {
      ...base,
      estado: "no-aplica",
      nota: "El peso del bloque no compensa la tracción: no hay apoyo en el fondo.",
      valores: [],
      chequeos: [],
      steps: [],
    };
  }

  const { A, B, H } = f;
  const M0 = cargas.M_kNm / KN_POR_T;
  const V = cargas.V_kN / KN_POR_T;
  const N = pesos.N;
  const Gb = pesos.Gb;
  const P = N + Gb;
  const M = M0 + V * H;
  const e = P > 0 ? M / P : Infinity;

  const nota = "No usa coeficientes de compresibilidad (Ct, Cb).";
  const stepsBase = [
    `P = N + G_bloque = ${N.toFixed(2)} + ${Gb.toFixed(2)} = ${P.toFixed(2)} t   (sin tierra gravante${f.napa ? "; hormigón sumergido por napa" : ""})`,
    `M fondo = M + V·H = ${M0.toFixed(2)} + ${V.toFixed(2)}·${H.toFixed(2)} = ${M.toFixed(2)} t·m`,
    `e = M/P = ${e.toFixed(3)} m   (A/6 = ${(A / 6).toFixed(3)} m, A/3 = ${(A / 3).toFixed(3)} m, A/2 = ${(A / 2).toFixed(3)} m)`,
  ];

  const FSdes = V > 0 ? (f.mu * P) / V : Infinity;
  const chDesliz: Chequeo = {
    label: `Deslizamiento: μ·P / V ≥ ${FS_DESLIZ}`,
    valor: Number.isFinite(FSdes) ? `FS = ${FSdes.toFixed(2)}` : "V = 0",
    limite: `${FS_DESLIZ}`,
    ratio: Number.isFinite(FSdes) ? FS_DESLIZ / FSdes : 0,
    ok: FSdes >= FS_DESLIZ,
  };
  const stepDesliz = `Deslizamiento: FS = μ·P/V = ${f.mu}·${P.toFixed(2)}/${V.toFixed(2)} = ${Number.isFinite(FSdes) ? FSdes.toFixed(2) : "∞"}  (mín. ${FS_DESLIZ})`;

  if (!(e < A / 2)) {
    return {
      ...base,
      estado: "no",
      nota: `${nota} La resultante cae fuera de la base (e ≥ A/2): no hay equilibrio.`,
      valores: [
        { label: "P", valor: `${P.toFixed(2)} t` },
        { label: "M fondo", valor: `${M.toFixed(2)} t·m` },
        { label: "e", valor: `${e.toFixed(3)} m` },
      ],
      chequeos: [
        {
          label: "Resultante dentro de la base: e < A/2",
          valor: `${e.toFixed(3)} m`,
          limite: `${(A / 2).toFixed(3)} m`,
          ratio: e / (A / 2),
          ok: false,
        },
        chDesliz,
      ],
      steps: [
        ...stepsBase,
        `e ≥ A/2 → la resultante sale de la base: vuelca.`,
        stepDesliz,
      ],
    };
  }

  const trapezoidal = e <= A / 6;
  const sigT = trapezoidal
    ? P / (A * B) + (6 * M) / (B * A ** 2)
    : (2 * P) / (3 * B * (A / 2 - e));
  const sig = sigT / 10; // t/m² → kg/cm²
  const zona = trapezoidal ? A : 3 * (A / 2 - e); // m comprimidos
  const FSv = e > 0 ? A / 2 / e : Infinity;

  const chequeos: Chequeo[] = [
    {
      label: "Tensión en el fondo",
      valor: `${sig.toFixed(2)} kg/cm²`,
      limite: `${sigmaAdmAcc.toFixed(2)} kg/cm²`,
      ratio: sig / sigmaAdmAcc,
      ok: sig <= sigmaAdmAcc,
    },
    {
      label: `Zona comprimida ≥ 50 % (⇔ FS vuelco ≥ ${FS_VUELCO})`,
      valor: `${((zona / A) * 100).toFixed(0)} % · FS = ${Number.isFinite(FSv) ? FSv.toFixed(2) : "∞"}`,
      limite: `50 % · ${FS_VUELCO}`,
      ratio: Number.isFinite(FSv) ? FS_VUELCO / FSv : 0,
      ok: FSv >= FS_VUELCO,
    },
    chDesliz,
  ];
  const ok = chequeos.every((c) => c.ok);

  return {
    ...base,
    estado: ok ? "ok" : "no",
    nota,
    valores: [
      { label: "P", valor: `${P.toFixed(2)} t` },
      { label: "M fondo", valor: `${M.toFixed(2)} t·m` },
      { label: "e", valor: `${e.toFixed(3)} m` },
      { label: "Diagrama", valor: trapezoidal ? "Trapezoidal" : "Triangular" },
      { label: "σ máx", valor: `${sig.toFixed(2)} kg/cm²` },
      {
        label: "FS vuelco",
        valor: Number.isFinite(FSv) ? FSv.toFixed(2) : "∞",
      },
    ],
    chequeos,
    steps: [
      ...stepsBase,
      trapezoidal
        ? `e ≤ A/6 → trapezoidal: σ = P/(A·B) + 6·M/(B·A²) = ${(P / (A * B)).toFixed(2)} + ${((6 * M) / (B * A ** 2)).toFixed(2)} = ${sigT.toFixed(2)} t/m² = ${sig.toFixed(3)} kg/cm²`
        : `e > A/6 → triangular: σ = 2·P/(3·B·(A/2 − e)) = ${sigT.toFixed(2)} t/m² = ${sig.toFixed(3)} kg/cm²`,
      `σ adm (accidental) = ${sigmaAdmAcc.toFixed(2)} kg/cm²`,
      `Zona comprimida = ${trapezoidal ? "A (toda la base)" : "3·(A/2 − e)"} = ${zona.toFixed(3)} m = ${((zona / A) * 100).toFixed(1)} % de A`,
      `FS vuelco = (P·A/2)/M = (A/2)/e = ${Number.isFinite(FSv) ? FSv.toFixed(2) : "∞"}  (≥ ${FS_VUELCO} ⇔ zona comprimida ≥ 50 %)`,
      stepDesliz,
    ],
  };
}

// ---------------------------------------------------------------------------
// 3. Bloque rígido clásico (UPV — cimentaciones semiprofundas)
//
// El bloque gira alrededor del fondo. Reacción lateral con C creciente con la
// profundidad y reacción de fondo elástica, con o sin despegue:
//   M lateral = B·H³·Ct·tgα/12          σ lat máx = Ct·H·tgα/4 (a H/2)
//   sin despegue: M fondo = B·A³·Cb·tgα/12, σ = P/(A·B) + Cb·tgα·A/2
//   con despegue: c = 3·(A/2 − e), tgα = 2P/(B·c²·Cb), σ = 2P/(B·c), M fondo = P·e
// Se resuelve tgα tal que M lateral + M fondo = M + V·H (sin coeficiente S).
// Los momentos y las tensiones dependen sólo de Ct/Cb; el valor absoluto de
// Cb sólo fija el giro tgα (informativo).
// P = N + G_bloque (sin tierra gravante; con napa si corresponde).
// ---------------------------------------------------------------------------

export function calcBloqueClasico(
  f: FundacionInput,
  cargas: CargasFundacion,
  pesos: PesosBloque,
  sigmaAdmAcc: number,
): MetodoResult {
  const base: Pick<MetodoResult, "id" | "nombre"> = {
    id: "bloque-clasico",
    nombre: "Bloque rígido clásico",
  };
  if (pesos.N + pesos.Gb <= 0) {
    return {
      ...base,
      estado: "no-aplica",
      nota: "El peso del bloque no compensa la tracción: no hay apoyo en el fondo.",
      valores: [],
      chequeos: [],
      steps: [],
    };
  }

  const { A, B, H } = f;
  const Cb = f.cbAuto ? 1.2 * f.Ct : f.Cb;
  const CtT = f.Ct * 1000;
  const CbT = Cb * 1000;
  const M0 = cargas.M_kNm / KN_POR_T;
  const V = cargas.V_kN / KN_POR_T;
  const P = pesos.N + pesos.Gb;
  const Mext = M0 + V * H;
  const tg2 = (2 * P) / (A ** 2 * B * CbT);

  // Giro siempre alrededor del fondo (tgα1 = ∞).
  const s = (tg: number) =>
    estadoSulz(tg, f, P, M0, V, CtT, CbT, Infinity, tg2);
  const fRes = (tg: number) => {
    const e = s(tg);
    return e.Ms + Math.max(e.Mb, 0) - Mext;
  };
  let lo = 0;
  let hi = 1e-4;
  while (fRes(hi) < 0 && hi < 10) {
    lo = hi;
    hi *= 2;
  }
  for (let k = 0; k < 80; k++) {
    const mid = (lo + hi) / 2;
    if (fRes(mid) >= 0) hi = mid;
    else lo = mid;
  }
  const R = s(hi);
  const eRes = P > 0 ? Math.max(R.Mb, 0) / P : 0;
  const zona = R.despega ? R.c : A;
  const sig = R.sigFondo / 10;
  const sigLat = R.sigLat / 10;
  const FSdes = V > 0 ? (f.mu * P) / V : Infinity;

  const chequeos: Chequeo[] = [
    {
      label: "Tensión en el fondo",
      valor: `${sig.toFixed(2)} kg/cm²`,
      limite: `${sigmaAdmAcc.toFixed(2)} kg/cm²`,
      ratio: sig / sigmaAdmAcc,
      ok: sig <= sigmaAdmAcc,
    },
    {
      label: "Tensión lateral",
      valor: `${sigLat.toFixed(2)} kg/cm²`,
      limite: `${sigmaAdmAcc.toFixed(2)} kg/cm²`,
      ratio: sigLat / sigmaAdmAcc,
      ok: sigLat <= sigmaAdmAcc,
    },
    {
      label: "Zona comprimida del fondo ≥ 50 %",
      valor: `${((zona / A) * 100).toFixed(0)} %`,
      limite: "50 %",
      ratio: 0.5 / (zona / A),
      ok: zona / A >= 0.5,
    },
    {
      label: `Deslizamiento: μ·P / V ≥ ${FS_DESLIZ}`,
      valor: Number.isFinite(FSdes) ? `FS = ${FSdes.toFixed(2)}` : "V = 0",
      limite: `${FS_DESLIZ}`,
      ratio: Number.isFinite(FSdes) ? FS_DESLIZ / FSdes : 0,
      ok: FSdes >= FS_DESLIZ,
    },
  ];
  const ok = chequeos.every((c) => c.ok);

  return {
    ...base,
    estado: ok ? "ok" : "no",
    nota: `Sólo depende de Ct/Cb = ${(f.Ct / Cb).toFixed(2)} (Cb fija el giro, informativo).`,
    valores: [
      { label: "P", valor: `${P.toFixed(2)} t` },
      { label: "M ext (fondo)", valor: `${Mext.toFixed(2)} t·m` },
      { label: "Diagrama", valor: R.despega ? "Triangular" : "Trapezoidal" },
      { label: "e reacción fondo", valor: `${eRes.toFixed(3)} m` },
      {
        label: "M lateral / fondo",
        valor: `${R.Ms.toFixed(1)} / ${R.Mb.toFixed(1)} t·m`,
      },
      { label: "tgα (inform.)", valor: R.tg.toFixed(5) },
    ],
    chequeos,
    steps: [
      `P = N + G_bloque = ${pesos.N.toFixed(2)} + ${pesos.Gb.toFixed(2)} = ${P.toFixed(2)} t   (sin tierra gravante${f.napa ? "; hormigón sumergido por napa" : ""})`,
      `M ext = M + V·H = ${M0.toFixed(2)} + ${V.toFixed(2)}·${H.toFixed(2)} = ${Mext.toFixed(2)} t·m   (respecto del fondo)`,
      `Ct = ${f.Ct.toFixed(2)}, Cb = ${Cb.toFixed(2)} kg/cm³ → Ct/Cb = ${(f.Ct / Cb).toFixed(3)}`,
      `tgα de inicio de despegue = 2P/(A²·B·Cb) = ${tg2.toFixed(5)}`,
      `Equilibrio M lateral + M fondo = M ext → tgα = ${R.tg.toFixed(5)}`,
      `  M lateral = B·H³·Ct·tgα/12 = ${R.Ms.toFixed(2)} t·m`,
      R.despega
        ? `  Con despegue: c = √(2P/(B·Cb·tgα)) = ${R.c.toFixed(3)} m = 3·(A/2 − e) → e = ${eRes.toFixed(3)} m;  M fondo = P·e = ${R.Mb.toFixed(2)} t·m`
        : `  Sin despegue (trapezoidal): M fondo = B·A³·Cb·tgα/12 = ${R.Mb.toFixed(2)} t·m  (e = M fondo/P = ${eRes.toFixed(3)} m ≤ A/6 = ${(A / 6).toFixed(3)} m)`,
      R.despega
        ? `σ fondo = 2P/(B·c) = ${sig.toFixed(3)} kg/cm²`
        : `σ fondo = P/(A·B) + Cb·tgα·A/2 = ${sig.toFixed(3)} kg/cm²`,
      `σ lateral máx = Ct·H·tgα/4 = ${sigLat.toFixed(3)} kg/cm²`,
      `σ adm (accidental) = ${sigmaAdmAcc.toFixed(2)} kg/cm²`,
      `Zona comprimida = ${zona.toFixed(3)} m = ${((zona / A) * 100).toFixed(1)} % de A  (mín. 50 %)`,
      `Deslizamiento: FS = μ·P/V = ${Number.isFinite(FSdes) ? FSdes.toFixed(2) : "∞"}  (mín. ${FS_DESLIZ})`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 4. Bloque rígido simplificado — réplica de la planilla original
//   (dados de hormigón simple; fuente de los coeficientes sin identificar)
//   b = ancho del dado (lado B, perpendicular al viento)
//   l = largo del dado (lado A, paralelo a la fuerza)
//   d = profundidad; Pv = carga vertical exterior (sin peso del bloque)
//   σc = 2·Pv/(b·l)
//   σ1 = (4.05·M + 4·Ph·d − 0.675·b·Pv)/(d²·l)
//   σ2 = (10.8·M + 3.6·Ph·d − 1.8·b·Pv)/(d²·l)
//   Verifica: máx(σc, σ1, σ2) ≤ σ adm.
// ---------------------------------------------------------------------------

export function calcBloqueSimplificado(
  f: FundacionInput,
  cargas: CargasFundacion,
  sigmaAdmAcc: number,
): MetodoResult {
  const base: Pick<MetodoResult, "id" | "nombre"> = {
    id: "bloque-simplificado",
    nombre: "Bloque rígido simplificado",
  };
  if (cargas.N_kN < 0) {
    return {
      ...base,
      estado: "no-aplica",
      nota: "Con tracción no aplica: la fórmula no considera el peso del bloque.",
      valores: [],
      chequeos: [],
      steps: [],
    };
  }

  const b = f.B;
  const l = f.A;
  const d = f.H;
  const Pv = cargas.N_kN / KN_POR_T; // t
  const Ph = cargas.V_kN / KN_POR_T; // t
  const M = cargas.M_kNm / KN_POR_T; // t·m
  // t/m² → kg/cm²
  const sc = (2 * Pv) / (b * l) / 10;
  const s1 = (4.05 * M + 4 * Ph * d - 0.675 * b * Pv) / (d * d * l) / 10;
  const s2 = (10.8 * M + 3.6 * Ph * d - 1.8 * b * Pv) / (d * d * l) / 10;
  const smax = Math.max(sc, s1, s2);

  const ch = (label: string, s: number): Chequeo => ({
    label,
    valor: `${s.toFixed(2)} kg/cm²`,
    limite: `${sigmaAdmAcc.toFixed(2)} kg/cm²`,
    ratio: s / sigmaAdmAcc,
    ok: s <= sigmaAdmAcc,
  });
  const chequeos = [
    ch("σc — tensión de contacto", sc),
    ch("σ1 — presión en costados", s1),
    ch("σ2 — presión en costados", s2),
  ];

  return {
    ...base,
    estado: smax <= sigmaAdmAcc ? "ok" : "no",
    nota: "Réplica de la planilla original: b = lado B (perpendicular), l = lado A (paralelo), Pv sin peso del bloque. No usa Ct ni Cb.",
    valores: [
      { label: "b / l / d", valor: `${b} / ${l} / ${d} m` },
      { label: "Pv", valor: `${Pv.toFixed(2)} t` },
      { label: "Ph", valor: `${Ph.toFixed(2)} t` },
      { label: "M", valor: `${M.toFixed(2)} t·m` },
      { label: "σ máx", valor: `${smax.toFixed(2)} kg/cm²` },
    ],
    chequeos,
    steps: [
      `b = ${b} m (ancho, lado B), l = ${l} m (largo, lado A, paralelo a la fuerza), d = ${d} m`,
      `Pv = ${Pv.toFixed(2)} t, Ph = ${Ph.toFixed(2)} t, M = ${M.toFixed(2)} t·m (a nivel de terreno)`,
      `σc = 2·Pv/(b·l) = ${sc.toFixed(3)} kg/cm²`,
      `σ1 = (4.05·M + 4·Ph·d − 0.675·b·Pv)/(d²·l) = (${(4.05 * M).toFixed(2)} + ${(4 * Ph * d).toFixed(2)} − ${(0.675 * b * Pv).toFixed(2)})/${(d * d * l).toFixed(3)} = ${s1.toFixed(3)} kg/cm²`,
      `σ2 = (10.8·M + 3.6·Ph·d − 1.8·b·Pv)/(d²·l) = (${(10.8 * M).toFixed(2)} + ${(3.6 * Ph * d).toFixed(2)} − ${(1.8 * b * Pv).toFixed(2)})/${(d * d * l).toFixed(3)} = ${s2.toFixed(3)} kg/cm²`,
      `máx(σc, σ1, σ2) = ${smax.toFixed(3)} kg/cm²  ${smax <= sigmaAdmAcc ? "≤" : ">"}  σ adm = ${sigmaAdmAcc.toFixed(2)} kg/cm²`,
    ],
  };
}

// ---------------------------------------------------------------------------
// 5. Arrancamiento (base traccionada, p. ej. base del puntal)
//   FS = (G_bloque + G_tierra) / T ≥ 1.5
//   G_tierra: tronco de pirámide con el ángulo de arrancamiento, menos el bloque.
//   Con napa: pesos sumergidos. FS con el peso solo del bloque, informativo.
// ---------------------------------------------------------------------------

export const FS_ARRANQUE = 1.5;

export function calcArrancamiento(f: FundacionInput, T: number): MetodoResult {
  const p = calcPesos(f, 0, f.anguloArranque);
  const FS = T > 0 ? (p.Gb + p.Gs) / T : Infinity;
  const FSb = T > 0 ? p.Gb / T : Infinity;
  const ok = FS >= FS_ARRANQUE;
  return {
    id: "arrancamiento",
    nombre: "Arrancamiento",
    estado: ok ? "ok" : "no",
    nota: `Tronco de tierra a ${f.anguloArranque}°. Requisito adicional a los métodos de vuelco.`,
    valores: [
      { label: "T (tracción)", valor: `${T.toFixed(2)} t` },
      { label: "G bloque", valor: `${p.Gb.toFixed(2)} t` },
      { label: "G tierra", valor: `${p.Gs.toFixed(2)} t` },
      { label: "FS solo bloque", valor: FSb.toFixed(2) },
    ],
    chequeos: [
      {
        label: `Arrancamiento: (G bloque + G tierra) / T ≥ ${FS_ARRANQUE}`,
        valor: `FS = ${FS.toFixed(2)}`,
        limite: `${FS_ARRANQUE}`,
        ratio: FS_ARRANQUE / FS,
        ok,
      },
    ],
    steps: [
      `T = ${T.toFixed(2)} t (tracción de servicio)`,
      ...p.steps
        .slice(0, 4)
        .map((s) =>
          s
            .replace("Tierra gravante", "Tronco de arrancamiento")
            .replace("G_suelo", "G_tierra"),
        ),
      `FS = (G_bloque + G_tierra)/T = (${p.Gb.toFixed(2)} + ${p.Gs.toFixed(2)})/${T.toFixed(2)} = ${FS.toFixed(2)}  (mín. ${FS_ARRANQUE})`,
      `FS solo bloque = ${p.Gb.toFixed(2)}/${T.toFixed(2)} = ${FSb.toFixed(2)}  (informativo)`,
    ],
  };
}

// ---------------------------------------------------------------------------
// Orquestador
// ---------------------------------------------------------------------------

export function calcFundacion(
  f: FundacionInput,
  cargas: CargasFundacion,
): FundacionResult {
  const sigmaAdmAcc = f.sigmaAdm * (1 + f.incrAcc);
  const N_t = cargas.N_kN / KN_POR_T;
  const pesos = calcPesos(f, N_t);

  const metodos: MetodoResult[] = [
    calcSulzberger(f, cargas, pesos, sigmaAdmAcc),
    calcPesoPropio(f, cargas, pesos, sigmaAdmAcc),
    calcBloqueClasico(f, cargas, pesos, sigmaAdmAcc),
    calcBloqueSimplificado(f, cargas, sigmaAdmAcc),
  ];

  const arrancamiento =
    cargas.N_kN < 0 ? calcArrancamiento(f, -N_t) : undefined;
  const verifica =
    metodos.some((m) => m.estado === "ok") &&
    (!arrancamiento || arrancamiento.estado === "ok");

  return {
    input: f,
    cargas,
    pesos,
    sigmaAdmAcc,
    metodos,
    arrancamiento,
    verifica,
  };
}

// ---------------------------------------------------------------------------
// Módulo Fundaciones: todas las bases con los mismos datos de suelo
// ---------------------------------------------------------------------------

export function inputDeBase(
  p: ParamsFundacion,
  b: BaseFundacion,
): FundacionInput {
  return { ...p, A: b.A, B: b.B, H: b.H };
}

export function calcFundaciones(s: FundacionesState): FundacionResult[] {
  return s.bases.map((b) =>
    calcFundacion(inputDeBase(s.params, b), {
      id: b.id,
      nombre: b.nombre,
      N_kN: b.N_kN,
      V_kN: b.V_kN,
      M_kNm: b.M_kNm,
      detalle: b.detalle ?? ["Solicitaciones de servicio cargadas a mano."],
    }),
  );
}

/** Bases (con cargas de servicio) que resultan de un cartel, para abrir el
 *  módulo Fundaciones desde Carteles. */
export function basesDesdeCartel(
  g: CartelGeom,
  result: CartelResult,
): BaseFundacion[] {
  return cargasDesdeCartel(g, result).map((c) => ({
    id: c.id,
    nombre: c.nombre,
    N_kN: Math.round(c.N_kN * 100) / 100,
    V_kN: Math.round(c.V_kN * 100) / 100,
    M_kNm: Math.round(c.M_kNm * 100) / 100,
    ...(c.id === "B" ? DIM_PUNTAL : DIM_COLUMNA),
    detalle: c.detalle,
  }));
}

/** Pasos de pesos para mostrar en "cuentas completas". */
export function stepsPesos(
  f: FundacionInput,
  cargas: CargasFundacion,
): string[] {
  return calcPesos(f, cargas.N_kN / KN_POR_T).steps;
}
