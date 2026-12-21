// Detallado de armaduras de una base: parrilla, tronco con las esperas de la
// columna, y vigas de fundación, de equilibrio o tensores. Todo en mm.
//
// Criterios (CIRSOC 201-05):
// - Parrilla: barras de lado a lado. Se controla el anclaje desde la cara de la
//   columna hasta cada extremo (15.6); si la barra recta no alcanza, lleva
//   gancho a 90° hacia arriba.
// - Barras del tronco: nacen con una pata sobre la parrilla y siguen arriba del
//   nivel de piso el largo del empalme, así que son las esperas de la columna.
// - Vigas: las barras corren desde la medianera hasta el fondo de la columna
//   vecina, con gancho en los dos extremos. Estribos en dos zonas.
// - Tensores: igual, con la mitad de las barras arriba y la mitad abajo.
import {
  detallarColumna,
  empalmeCompresion,
  type ColumnaDetalleInput,
  type DetalleColumna,
  type GrupoBarras,
} from "./columna-detalle";
import { Dibujo } from "./dibujo";
import type { Punto } from "./dxf";
import {
  capas,
  ceilTo,
  crearPlanilla,
  floorTo,
  ganchoExterior,
  largoDoblada,
  largoEstribo,
  largoRama,
  ldTraccion,
  type Posicion,
} from "./viga-detalle";
import { cm, num, puntosSeccion } from "./viga-dibujo";

export const NOTA_BASE =
  "Medidas exteriores en cm; largo de corte por el eje de la barra. Las barras del tronco apoyan con una pata sobre la parrilla y su largo incluye el empalme con la columna, arriba del nivel de piso: en la planilla, la pata es el extremo izquierdo. Estribos y ramas con ganchos a 135° y cola de 10·Ø. No incluye la armadura de la columna vecina ni de su base.";

export const NOTA_VIGA_CABEZAL =
  "Medidas exteriores en cm; largo de corte por el eje de la barra. Estribos y ramas con ganchos a 135° y cola de 10·Ø. Solo la viga: no incluye el cabezal, los pilotes ni las esperas de las columnas.";

export const REC_BASE = 50;
export const REC_TRONCO = 40;

export type Eje = "X" | "Y";
const EJES = ["X", "Y"] as const;

export interface VigaBase {
  clase: "viga" | "tensor";
  eje: Eje;
  b: number;
  h: number;
  /** Cota del fondo respecto del fondo de la base. */
  z0: number;
  luz: number; // entre ejes de columnas
  vecina: number; // ancho de la columna vecina
  sup: { cant: number; diam: number };
  inf: { cant: number; diam: number };
  estVol: { ramas: number; diam: number; sep: number } | null;
  estTramo: { ramas: number; diam: number; sep: number };
  /** Acero superior requerido / adoptado (en un tensor, el total). */
  uso: number;
  /** Del borde exterior a la sección donde las barras trabajan al máximo. */
  xMax: number;
}

export interface BaseDetalleInput {
  /** La columna está contra el borde en esa dirección. */
  bordeX: boolean;
  bordeY: boolean;
  Lx: number;
  Ly: number;
  h: number;
  talon: number;
  cx: number;
  cy: number;
  Df: number;
  /** Del fondo al eje de las barras, según el cálculo. */
  cover: number;
  fc: number;
  fy: number;
  parrilla: Record<Eje, { cant: number; diam: number; uso: number }>;
  tronco: {
    bx: number;
    by: number;
    nEsquinas: number;
    nCarasX: number;
    nCarasY: number;
    dbEsquinas: number;
    dbCarasX: number;
    dbCarasY: number;
    phiEstribo: number;
    sEstribo: number;
    Pu: number;
    MuX: number;
    MuY: number;
  } | null;
  vigas: VigaBase[];
  rec: number;
  recTronco: number;
  empalme: "compresion" | "traccion";
  /** Solo la viga de fundación sobre un cabezal de pilotes: comienzo del
   *  cabezal medido desde la medianera (Lx es su borde más alejado). */
  soloViga?: { x0: number };
}

export interface BarraParrilla {
  pos: number;
  eje: Eje;
  cant: number;
  diam: number;
  a: number;
  gancho: number;
  ganchos: [boolean, boolean];
  sep: number;
  largo: number;
  z: number; // eje de la barra
}

export interface VigaUbicada {
  v: VigaBase;
  x1: number; // extremo en la columna vecina
  sup: { pos: number; largo: number; gancho: number };
  inf: { pos: number; largo: number; gancho: number };
  zonas: {
    pos: number;
    cant: number;
    texto: string;
    niveles: number[];
    x0: number;
    x1: number;
  }[];
  supCapas: number[];
  infCapas: number[];
}

export interface DetalleBase {
  posiciones: Posicion[];
  parrilla: BarraParrilla[];
  /** Sección y barras del tronco; z de las esperas desde el fondo de la base. */
  tronco: {
    p: ColumnaDetalleInput;
    det: DetalleColumna;
    z0: number;
    z1: number;
    lapso: number;
    pata: (diam: number) => number;
    niveles: number[];
  } | null;
  vigas: VigaUbicada[];
  /** Indicaciones que van escritas en la planta. */
  notas: string[];
  avisos: string[];
}

const dim = (p: BaseDetalleInput, eje: Eje) =>
  eje === "X"
    ? { L: p.Lx, c: p.cx, t: p.tronco?.bx ?? p.cx, borde: p.bordeX }
    : { L: p.Ly, c: p.cy, t: p.tronco?.by ?? p.cy, borde: p.bordeY };
/** Comienzo de un elemento de ancho `w` sobre un lado de la base. */
const inicio = (L: number, w: number, borde: boolean) =>
  borde ? 0 : (L - w) / 2;

export const nombreViga = (v: VigaBase, varias: boolean) =>
  `${v.clase === "viga" ? "Viga" : "Tensor"}${varias ? ` ${v.eje}` : ""}`;

export function detallarBase(p: BaseDetalleInput): DetalleBase {
  const { fc, fy, rec } = p;
  const avisos: string[] = [];
  const notas: string[] = [];
  const { posiciones, agregar } = crearPlanilla(avisos);
  /** Anclaje con gancho (12.5). `confinado`: 6 cm de recubrimiento lateral y
   *  5 cm detrás del gancho, que permiten reducirlo un 30 % (12.5.3). */
  const ldh = (db: number, uso: number, confinado = false) =>
    Math.max(
      ((0.24 * fy) / Math.sqrt(fc)) * db * uso * (confinado ? 0.7 : 1),
      8 * db,
      150,
    );

  // ---- Parrilla ----
  // Abajo va la dirección de mayor vuelo.
  const vuelo = (eje: Eje) => {
    const q = dim(p, eje);
    return q.L - inicio(q.L, q.c, q.borde) - q.c;
  };
  const abajo: Eje = vuelo("X") >= vuelo("Y") ? "X" : "Y";
  const dbAbajo = p.parrilla[abajo].diam;
  const parrilla: BarraParrilla[] = [];
  for (const eje of EJES) {
    const { cant, diam, uso } = p.parrilla[eje];
    if (cant <= 0 || diam <= 0) continue;
    const { L, c, borde } = dim(p, eje);
    const otro = dim(p, eje === "X" ? "Y" : "X");
    const sep = cant > 1 ? (otro.L - 2 * rec - diam) / (cant - 1) : 0;
    const usoR = Math.min(uso, 1);
    const ld = Math.max(
      ldTraccion(diam, fc, fy, false, sep >= 3 * diam && rec >= diam) * usoR,
      300,
    );
    const c0 = inicio(L, c, borde);
    // Largo disponible desde la sección crítica hasta cada punta. Contra la
    // medianera, la sección crítica es la otra cara de la columna.
    const disponible: [number, number] = [
      borde ? c - rec : c0 - rec,
      L - c0 - c - rec,
    ];
    const ganchos = disponible.map((q) => q < ld) as [boolean, boolean];
    const n = ganchos.filter(Boolean).length;
    const b = n ? ganchoExterior(diam) : 0;
    const nombre = `Parrilla ${eje}`;
    if (n) {
      const corto = Math.min(...disponible.filter((_, i) => ganchos[i]));
      if (corto < ldh(diam, usoR, rec >= 60))
        avisos.push(
          `${nombre}: ni con gancho ancla. Ø${diam} necesita ${cm(ceilTo(ldh(diam, usoR, rec >= 60), 10))} cm y hay ${cm(corto)} cm. Usá barras más finas${rec < 60 ? ", o 6 cm de recubrimiento, que permite reducir ese largo" : ""}.`,
        );
      if (b > p.talon - 2 * rec)
        avisos.push(
          `${nombre}: el gancho de Ø${diam} mide ${cm(b)} cm y no entra en el talón de ${cm(p.talon)} cm.`,
        );
    }
    const a = floorTo(L - 2 * rec, 10);
    const po = agregar(
      diam,
      n === 2 ? "U" : n === 1 ? "L" : "recta",
      a,
      b,
      cant,
      largoDoblada(a, b, n, diam),
      ceilTo(1.3 * ldTraccion(diam, fc, fy, false, true), 50),
      nombre,
      { haciaArriba: true, ganchoIzq: ganchos[0], ganchoDer: ganchos[1] },
    );
    parrilla.push({
      pos: po.pos,
      eje,
      cant,
      diam,
      a,
      gancho: b,
      ganchos,
      sep,
      largo: po.largo,
      z: rec + (eje === abajo ? 0 : dbAbajo) + diam / 2,
    });
  }
  const alta = Math.max(0, ...parrilla.map((b) => b.z));
  if (alta > p.cover + 5)
    avisos.push(
      `El cálculo toma ${cm(p.cover)} cm del fondo al eje de las barras, y la capa de arriba de la parrilla queda a ${cm(alta)} cm: su altura útil es menor que la calculada.`,
    );
  // Bases rectangulares: más barras cortas en la franja central (15.4.4).
  const beta = Math.max(p.Lx, p.Ly) / Math.min(p.Lx, p.Ly);
  if (beta > 1.1 && !p.soloViga) {
    const corta: Eje = p.Lx < p.Ly ? "X" : "Y";
    const q = p.parrilla[corta];
    const franja = Math.min(p.Lx, p.Ly);
    const centro = Math.min(
      q.cant,
      Math.ceil((2 / (beta + 1)) * q.cant - 1e-9),
    );
    notas.push(
      `Parrilla ${corta}: ${centro} de las ${q.cant} barras en la franja de ${cm(franja)} cm centrada en la columna; el resto a los costados.`,
    );
  }

  // ---- Tronco y esperas ----
  let tronco: DetalleBase["tronco"] = null;
  if (p.tronco) {
    const { bx, by, ...arm } = p.tronco;
    const lu = p.Df - p.h;
    const q: ColumnaDetalleInput = {
      ...arm,
      cx: bx,
      cy: by,
      lu,
      fc,
      fy,
      biaxial: arm.MuX !== 0 && arm.MuY !== 0,
      rec: p.recTronco,
      hViga: 0,
      ultimoPiso: false,
      vigas4: true,
      empalme: p.empalme,
    };
    // La sección y las ramas salen del detallado de columnas; acá cambian los
    // largos y las cantidades, que van a la planilla de la base.
    const det = detallarColumna(q);
    avisos.push(...det.avisos.map((a) => `Tronco: ${a}`));
    const zPata = rec + parrilla.reduce((s, b) => s + b.diam, 0);
    const nuevas = new Map<number, number>();
    const grupos: GrupoBarras[] = [];
    const lapsos: number[] = [];
    for (const g of det.grupos) {
      const lapso = ceilTo(
        p.empalme === "traccion"
          ? 1.3 * ldTraccion(g.diam, fc, fy, false, true)
          : empalmeCompresion(g.diam, fc, fy),
        50,
      );
      lapsos.push(lapso);
      const a = ceilTo(p.Df + lapso - zPata, 10);
      const b = ganchoExterior(g.diam);
      const po = agregar(
        g.diam,
        "L",
        a,
        b,
        g.cant,
        largoDoblada(a, b, 1, g.diam),
        0,
        det.posiciones
          .find((r) => r.pos === g.pos)!
          .ubicacion.map((u) => u[0].toLowerCase() + u.slice(1))
          .join(" y ")
          .replace(/^/, "Tronco y esperas: "),
        { haciaArriba: true, ganchoIzq: true, ganchoDer: false },
      );
      nuevas.set(g.pos, po.pos);
      grupos.push({ ...g, pos: po.pos, lapso, largo: po.largo, gancho: b });
      const ldc = Math.max((0.24 * fy) / Math.sqrt(fc), 0.043 * fy) * g.diam;
      if (p.h - zPata < ldc)
        avisos.push(
          `Esperas Ø${g.diam}: para anclar en compresión necesitan ${cm(ceilTo(ldc, 10))} cm dentro de la base y hay ${cm(p.h - zPata)} cm. Aumentá la altura o usá barras más finas.`,
        );
      else if ((arm.MuX || arm.MuY) && p.h - zPata < ldh(g.diam, 1))
        avisos.push(
          `Esperas Ø${g.diam}: para anclar en tracción con la pata necesitan ${cm(ceilTo(ldh(g.diam, 1), 10))} cm dentro de la base y hay ${cm(p.h - zPata)} cm.`,
        );
    }
    // Estribos: los de la altura libre y dos dentro de la base para posicionar.
    const libres = (det.estribo?.niveles ?? []).map((z) => p.h + z);
    const niveles = [
      zPata + (p.h - zPata) / 3,
      zPata + ((p.h - zPata) * 2) / 3,
      ...libres,
    ];
    let estribo = det.estribo;
    for (const r of det.posiciones) {
      if (r.forma !== "estribo" && r.forma !== "gancho") continue;
      const porNivel = r.cant / (det.estribo?.cant || 1);
      const po = agregar(
        r.diam,
        r.forma,
        r.a,
        r.b,
        niveles.length * porNivel,
        r.largo,
        0,
        `Tronco: ${r.ubicacion[0].toLowerCase()}`,
      );
      nuevas.set(r.pos, po.pos);
      if (r.forma === "estribo")
        estribo = { pos: po.pos, cant: niveles.length, niveles };
    }
    const re = (n: number) => nuevas.get(n) ?? n;
    tronco = {
      p: q,
      det: {
        ...det,
        grupos,
        estribo,
        barras: det.barras.map((b) => ({ ...b, pos: re(b.pos) })),
        ramas: det.ramas.map((b) => ({ ...b, pos: re(b.pos) })),
      },
      z0: zPata,
      z1: p.Df + Math.max(0, ...lapsos),
      lapso: Math.max(0, ...lapsos),
      pata: ganchoExterior,
      niveles,
    };
  } else if (!p.soloViga)
    avisos.push(
      "La profundidad de fundación no supera la altura de la base: no hay tronco, y las esperas no están en la planilla.",
    );

  // ---- Vigas y tensores ----
  const vigas: VigaUbicada[] = p.vigas.map((v) => {
    const varias = p.vigas.length > 1;
    const nombre = nombreViga(v, varias);
    const { L, c, t } = dim(p, v.eje);
    const x1 = c / 2 + v.luz + v.vecina / 2;
    const a = floorTo(x1 - 2 * rec, 10);
    const largas = (
      q: { cant: number; diam: number },
      superior: boolean,
    ): VigaUbicada["sup"] => {
      const b = ganchoExterior(q.diam);
      if (b > v.h - 2 * rec)
        avisos.push(
          `${nombre}: el gancho de Ø${q.diam} mide ${cm(b)} cm y no entra en la altura de ${cm(v.h)} cm.`,
        );
      const lapso = ceilTo(
        1.3 * ldTraccion(q.diam, fc, fy, superior, true),
        50,
      );
      const po = agregar(
        q.diam,
        "U",
        a,
        b,
        q.cant,
        largoDoblada(a, b, 2, q.diam),
        lapso,
        `${nombre}: ${superior ? "superiores" : "inferiores"}`,
        { haciaArriba: !superior, ganchoIzq: true, ganchoDer: true },
      );
      if (v.clase === "tensor" && po.empalmes > 0)
        avisos.push(
          `${nombre}: las barras superan los 12 m. En un tensor el empalme tiene que ser soldado o mecánico (art. 12.15.5), no por superposición.`,
        );
      return { pos: po.pos, largo: po.largo, gancho: b };
    };
    const sup = largas(v.sup, true);
    const inf = largas(v.inf, false);

    const dMax = Math.max(v.sup.diam, v.inf.diam);
    const necesita = ldh(
      v.clase === "viga" ? v.sup.diam : dMax,
      Math.min(v.uso, 1),
      rec >= 50 && rec + (v.estVol ?? v.estTramo).diam >= 60,
    );
    const hay = v.xMax - rec;
    if (hay < necesita)
      avisos.push(
        `${nombre}: las barras necesitan ${cm(ceilTo(necesita, 10))} cm para anclar del lado de la medianera y hay ${cm(hay)} cm. Usá más barras y más finas.`,
      );
    if (v.h > 900)
      avisos.push(
        `${nombre}: con más de 90 cm de altura lleva armadura de piel en las caras (art. 10.6.7), que no está en esta planilla.`,
      );

    // Estribos por zona.
    const zonas: VigaUbicada["zonas"] = [];
    const zona = (e: VigaBase["estTramo"], z0: number, z1: number) => {
      if (z1 - z0 <= 0 || e.diam <= 0 || e.sep <= 0) return;
      const cant = Math.ceil((z1 - z0) / e.sep - 1e-6);
      const [bE, hE] = [v.b - 2 * rec, v.h - 2 * rec];
      const po = agregar(
        e.diam,
        "estribo",
        bE,
        hE,
        cant,
        largoEstribo(bE, hE, e.diam),
        0,
        `${nombre}: estribos`,
      );
      if (e.ramas > 2)
        agregar(
          e.diam,
          "gancho",
          0,
          hE,
          cant * (e.ramas - 2),
          largoRama(hE, e.diam),
          0,
          `${nombre}: ramas interiores`,
        );
      zonas.push({
        pos: po.pos,
        cant,
        texto: `${cant} estr. Ø${e.diam} c/${cm(e.sep)}${e.ramas > 2 ? ` ${e.ramas} ramas` : ""}`,
        niveles: Array.from(
          { length: cant },
          (_, i) => z0 + ((i + 0.5) * (z1 - z0)) / cant,
        ),
        x0: z0,
        x1: z1,
      });
    };
    const fin = x1 - v.vecina;
    if (v.estVol) {
      zona(v.estVol, rec, Math.min(L, fin));
      zona(v.estTramo, L, fin);
    } else zona(v.estTramo, t, fin);

    const de = Math.max(v.estVol?.diam ?? 0, v.estTramo.diam);
    const util = v.b - 2 * rec - 2 * de;
    const supCapas = capas(v.sup.cant, v.sup.diam, util);
    const infCapas = capas(v.inf.cant, v.inf.diam, util);
    if (supCapas.length > 1 || infCapas.length > 1)
      avisos.push(
        `${nombre}: las barras no entran en una sola capa en ${cm(v.b)} cm de ancho; la altura útil es menor que la calculada.`,
      );
    return { v, x1, sup, inf, zonas, supCapas, infCapas };
  });
  if (p.vigas.length > 1 && p.vigas[0].z0 === p.vigas[1].z0)
    notas.push(
      p.vigas[0].clase === "viga"
        ? "En el cruce, las barras de una viga pasan por debajo de las de la otra."
        : "En el cruce, las barras de un tensor pasan por debajo de las del otro.",
    );
  return {
    posiciones,
    parrilla,
    tronco,
    vigas,
    notas,
    avisos: [...new Set(avisos)],
  };
}

// ---------------------------------------------------------------------------
// Dibujos (cm)
// ---------------------------------------------------------------------------

/** Línea de corte (zigzag) vertical en x, entre y0 e y1. */
function zigzagV(d: Dibujo, x: number, y0: number, y1: number, q: number) {
  const m = (y0 + y1) / 2;
  d.poli("cotas", [
    [x, y0 - q],
    [x, m - q],
    [x + q, m - q / 2],
    [x - q, m + q / 2],
    [x, m + q],
    [x, y1 + q],
  ]);
}
function zigzagH(d: Dibujo, y: number, x0: number, x1: number, q: number) {
  const m = (x0 + x1) / 2;
  d.poli("cotas", [
    [x0 - q, y],
    [m - q, y],
    [m - q / 2, y + q],
    [m + q / 2, y - q],
    [m + q, y],
    [x1 + q, y],
  ]);
}

const rotuloParrilla = (b: BarraParrilla) =>
  `${b.cant} Ø${b.diam} c/${cm(Math.round(b.sep))}  L = ${num(b.largo / 1000)} m`;

export function dibujarBasePlanta(
  p: BaseDetalleInput,
  det: DetalleBase,
  titulo: string,
  tFijo?: number,
): Dibujo {
  const d = new Dibujo();
  const [Lx, Ly, rec] = [p.Lx / 10, p.Ly / 10, p.rec / 10];
  const t = tFijo ?? Math.max(Lx, Ly) / 38;
  const q = { X: dim(p, "X"), Y: dim(p, "Y") };
  const t0 = (e: Eje) => inicio(q[e].L, q[e].t, q[e].borde) / 10;
  const c0 = (e: Eje) => inicio(q[e].L, q[e].c, q[e].borde) / 10;
  const [tx0, ty0] = [t0("X"), t0("Y")];
  const [tx1, ty1] = [tx0 + q.X.t / 10, ty0 + q.Y.t / 10];

  d.rect("hormigon", 0, 0, Lx, Ly);
  if (p.talon < p.h)
    for (const [a, b] of [
      [
        [0, 0],
        [tx0, ty0],
      ],
      [
        [Lx, 0],
        [tx1, ty0],
      ],
      [
        [0, Ly],
        [tx0, ty1],
      ],
      [
        [Lx, Ly],
        [tx1, ty1],
      ],
    ] as [Punto, Punto][])
      d.poli("cotas", [a, b]);
  if (p.tronco) d.rect("hormigon", tx0, ty0, tx1 - tx0, ty1 - ty0);
  d.rect("hormigon", c0("X"), c0("Y"), p.cx / 10, p.cy / 10);

  // Vigas o tensores que salen hacia la columna vecina.
  const vuelo = t * 9;
  for (const { v } of det.vigas) {
    const enX = v.eje === "X";
    const otro = q[enX ? "Y" : "X"];
    const w = v.b / 10;
    const w0 =
      otro.borde && w <= otro.L / 10
        ? 0
        : c0(enX ? "Y" : "X") + otro.c / 20 - w / 2;
    const s0 = enX ? tx1 : ty1;
    const s1 = (enX ? Lx : Ly) + vuelo;
    const P = (s: number, y: number): Punto => (enX ? [s, y] : [y, s]);
    d.poli("hormigon", [P(s0, w0), P(s1, w0)]);
    d.poli("hormigon", [P(s0, w0 + w), P(s1, w0 + w)]);
    if (enX) zigzagV(d, s1, w0, w0 + w, t * 0.5);
    else zigzagH(d, s1, w0, w0 + w, t * 0.5);
    const nombre = `${nombreViga(v, det.vigas.length > 1)} ${cm(v.b)}x${cm(v.h)}`;
    d.texto(
      ...(enX
        ? ([Lx + t * 0.6, w0 + w + t * 0.7] as Punto)
        : ([w0 + w + t, Ly + t * 5] as Punto)),
      t,
      nombre,
    );
  }

  // Una barra de cada dirección, fuera del tronco y de las vigas.
  for (const b of det.parrilla) {
    const enX = b.eje === "X";
    const otro = enX ? Ly : Lx;
    const w = otro * ((enX ? p.bordeY : p.bordeX) ? 0.72 : enX ? 0.17 : 0.83);
    const s1 = rec + b.a / 10;
    d.poli(
      "armadura",
      enX
        ? [
            [rec, w],
            [s1, w],
          ]
        : [
            [w, rec],
            [w, s1],
          ],
    );
    // Los rótulos van afuera, en la punta de la barra.
    const texto = rotuloParrilla(b);
    const ancho = texto.length * t * 0.8 + t * 2.5;
    if (enX) d.rotulo(Lx + t + ancho / 2, w - t / 2, t, texto, b.pos);
    else {
      const viga = det.vigas.find((u) => u.v.eje === "Y");
      const borde = viga
        ? (p.bordeX ? 0 : Lx / 2 - viga.v.b / 20) + viga.v.b / 10 + t * 1.5
        : -Infinity;
      d.rotulo(Math.max(w, borde + ancho / 2), Ly + t * 0.8, t, texto, b.pos);
    }
  }

  d.cota([0, -t * 2.4], [Lx, -t * 2.4], t, cm(p.Lx));
  d.cota([-t * 2, 0], [-t * 2, Ly], t, cm(p.Ly));
  // Notas en renglones cortos, para no achicar el dibujo.
  const renglones = det.notas.flatMap((s) => {
    const filas = [""];
    for (const palabra of s.split(" ")) {
      if ((filas.at(-1) + palabra).length > 52) filas.push("");
      filas[filas.length - 1] += `${palabra} `;
    }
    return filas;
  });
  renglones.forEach((s, i) =>
    d.texto(0, -t * (4.6 + 1.7 * i), t * 0.9, s.trim()),
  );
  const [, , , y1] = d.extension();
  d.texto(0, y1 + t * 1.4, t * 1.3, titulo);
  return d;
}

/** Corte vertical por el eje de la columna, en la dirección `eje`. */
export function dibujarBaseCorte(
  p: BaseDetalleInput,
  det: DetalleBase,
  eje: Eje,
  tFijo?: number,
): Dibujo {
  const d = new Dibujo();
  const D = dim(p, eje);
  const [L, h, talon, rec, Df] = [D.L, p.h, p.talon, p.rec, p.Df].map(
    (v) => v / 10,
  );
  const t = tFijo ?? Math.max(p.Lx, p.Ly) / 10 / 38;
  const t0 = inicio(D.L, D.t, D.borde) / 10;
  const t1 = t0 + D.t / 10;
  const c0 = inicio(D.L, D.c, D.borde) / 10;
  const c1 = c0 + D.c / 10;

  d.poli(
    "hormigon",
    [
      [0, 0],
      [L, 0],
      [L, talon],
      [t1, h],
      [t0, h],
      [0, D.borde ? h : talon],
    ],
    true,
  );
  const propia = det.parrilla.find((b) => b.eje === eje);
  const otra = det.parrilla.find((b) => b.eje !== eje);
  const conGanchos = (b: BarraParrilla, z: number): Punto[] => {
    const x1 = rec + b.a / 10;
    const pts: Punto[] = [
      [rec, z],
      [x1, z],
    ];
    if (b.ganchos[0]) pts.unshift([rec, z + b.gancho / 10]);
    if (b.ganchos[1]) pts.push([x1, z + b.gancho / 10]);
    return pts;
  };
  if (propia) d.poli("armadura", conGanchos(propia, propia.z / 10));
  if (otra) {
    const r = otra.diam / 20;
    for (let i = 0; i < otra.cant; i++)
      d.circulo(
        "armadura",
        rec + r + (i * otra.sep) / 10,
        otra.z / 10,
        Math.max(r, t * 0.12),
        true,
      );
  }

  const tr = det.tronco;
  let tope = h;
  if (tr) {
    d.poli("hormigon", [
      [t0, h],
      [t0, Df],
      [t1, Df],
      [t1, h],
    ]);
    tope = tr.z1 / 10 + t * 2;
    d.poli("hormigon", [
      [c0, Df],
      [c0, tope],
    ]);
    d.poli("hormigon", [
      [c1, Df],
      [c1, tope],
    ]);
    zigzagH(d, tope, c0, c1, t * 0.5);
    // Nivel de piso.
    const xn = Math.min(L, t1 + t * 8);
    d.poli("cotas", [
      [t1, Df],
      [xn, Df],
    ]);
    d.texto(t1 + t * 2.4, Df + t * 0.5, t * 0.9, "Nivel de piso");

    // Barras de la cara que se ve.
    const enX = eje === "X";
    const borde =
      tr.p.rec +
      tr.p.phiEstribo +
      Math.max(tr.p.dbEsquinas, enX ? tr.p.dbCarasY : tr.p.dbCarasX);
    const vistas = tr.det.barras
      .map((b) => ({ s: enX ? b.x : b.y, prof: enX ? b.y : b.x, b }))
      .filter((v) => v.prof <= borde);
    for (const { s, b } of vistas) {
      const g = tr.det.grupos.find((q) => q.pos === b.pos)!;
      const x = t0 + s / 10;
      const z0 = tr.z0 / 10;
      const pata = g.gancho / 10;
      let lado = x < (t0 + t1) / 2 ? -1 : 1;
      if (x + lado * pata < rec || x + lado * pata > L - rec) lado = -lado;
      d.poli("armadura", [
        [x + lado * pata, z0],
        [x, z0],
        [x, (p.Df + g.lapso) / 10],
      ]);
    }
    for (const z of tr.niveles)
      d.poli("estribos", [
        [t0 + tr.p.rec / 10, z / 10],
        [t1 - tr.p.rec / 10, z / 10],
      ]);

    // Rótulos del tronco a la derecha, uno por renglón.
    const filas: [string, number][] = tr.det.grupos.map((g) => [
      `${g.cant} Ø${g.diam}  L = ${num(g.largo / 1000)} m`,
      g.pos,
    ]);
    if (tr.det.estribo)
      filas.push([
        `${tr.det.estribo.cant} estr. Ø${tr.p.phiEstribo} c/${cm(tr.p.sEstribo)}`,
        tr.det.estribo.pos,
      ]);
    filas.forEach(([s, pos], i) => {
      const w = s.length * t * 0.8 + t * 2.5;
      d.rotulo(t1 + t * 2.4 + w / 2, Df - t * (2 + 2.3 * i), t, s, pos);
    });
    d.cota([-t * 2, Df], [-t * 2, tr.z1 / 10], t, cm(tr.lapso));
  }
  // Tensor o viga que corre en la otra dirección: se ve cortado.
  for (const { v } of det.vigas) {
    if (v.eje === eje) continue;
    const w = v.b / 10;
    d.rect(
      "cotas",
      D.borde ? 0 : (c0 + c1) / 2 - w / 2,
      v.z0 / 10,
      w,
      v.h / 10,
    );
  }

  d.cota([-t * 2, 0], [-t * 2, h], t, cm(p.h));
  if (tr) d.cota([-t * 2, h], [-t * 2, Df], t, cm(p.Df - p.h));
  if (p.talon < p.h) d.cota([L + t * 2, 0], [L + t * 2, talon], t, cm(p.talon));
  // Barra de la parrilla suelta, debajo.
  let y = -t * 1.6;
  if (propia) {
    if (propia.gancho) y -= propia.gancho / 10;
    d.poli("armadura", conGanchos(propia, y));
    d.rotulo(L / 2, y - t * 1.7, t, rotuloParrilla(propia), propia.pos);
    y -= t * 1.7;
  }
  y -= t * 2.8;
  d.cota([0, y], [c0, y], t, c0 > 0 ? cm(c0 * 10) : "");
  d.cota([c0, y], [c1, y], t, cm(D.c));
  d.cota([c1, y], [L, y], t, cm((L - c1) * 10));
  d.texto(0, tope + t * 1.6, t * 1.3, `CORTE ${eje}`);
  return d;
}

/** Alzado de una viga o tensor, de la medianera a la columna vecina. */
export function dibujarVigaBase(
  p: BaseDetalleInput,
  u: VigaUbicada,
  nombre: string,
  tFijo?: number,
): Dibujo {
  const d = new Dibujo();
  const { v } = u;
  const D = dim(p, v.eje);
  const [x1, z0, b, h, rec, L, hb, tr, vec, Df] = [
    u.x1,
    v.z0,
    v.b,
    v.h,
    p.rec,
    D.L,
    p.h,
    D.t,
    v.vecina,
    p.Df,
  ].map((q) => q / 10);
  const t = tFijo ?? Math.min(Math.max(x1 / 75, 4), 12);
  const z1 = z0 + h;
  const tope = Math.max(z1, p.tronco ? Df : hb) + t * 2;

  // Base y columnas, en línea fina.
  if (p.soloViga) {
    const xc = p.soloViga.x0 / 10;
    d.rect("cotas", xc, 0, L - xc, hb);
    d.texto(Math.max(xc, tr) + t * 0.5, z1 + t * 0.5, t * 0.9, "Cabezal");
  } else
    d.poli("cotas", [
      [0, 0],
      [L, 0],
      [L, p.talon / 10],
      [tr, hb],
      [0, hb],
      [0, 0],
    ]);
  for (const [a, z] of [
    [0, tr],
    [x1 - vec, x1],
  ]) {
    d.poli("cotas", [
      [a, z1],
      [a, tope],
    ]);
    d.poli("cotas", [
      [z, z1],
      [z, tope],
    ]);
    zigzagH(d, tope, a, z, t * 0.4);
  }
  d.texto(x1, tope + t * 0.8, t * 0.9, "Columna vecina", "der");
  // Tensor por encima de la base: se ve el tronco entre los dos.
  if (z0 > hb)
    for (const x of [0, tr])
      d.poli("cotas", [
        [x, hb],
        [x, z0],
      ]);
  d.rect("hormigon", 0, z0, x1, h);

  const de = Math.max(v.estVol?.diam ?? 0, v.estTramo.diam) / 10;
  const largo = (p0: number, superior: boolean, g: number): Punto[] => {
    const s = superior ? -1 : 1;
    const xf = x1 - rec;
    return [
      [rec, p0 + s * g],
      [rec, p0],
      [xf, p0],
      [xf, p0 + s * g],
    ];
  };
  const gMax = h - 2 * rec;
  const gs = u.sup.gancho / 10;
  const gi = u.inf.gancho / 10;
  d.poli("armadura", largo(z1 - rec - de, true, Math.min(gs, gMax)));
  d.poli("armadura", largo(z0 + rec + de, false, Math.min(gi, gMax)));
  for (const q of u.zonas)
    for (const x of q.niveles)
      d.poli("estribos", [
        [x / 10, z0 + rec],
        [x / 10, z1 - rec],
      ]);

  // Barras sueltas: superiores arriba, inferiores abajo.
  const ys = tope + t * 2.6 + gs;
  d.poli("armadura", largo(ys, true, gs));
  const rot = (
    y: number,
    q: { cant: number; diam: number },
    r: VigaUbicada["sup"],
  ) =>
    d.rotulo(
      x1 / 2,
      y,
      t,
      `${q.cant} Ø${q.diam}  L = ${num(r.largo / 1000)} m`,
      r.pos,
    );
  rot(ys + t * 0.6, v.sup, u.sup);
  let y = Math.min(0, z0) - t * 2;
  for (const q of u.zonas) d.cota([q.x0 / 10, y], [q.x1 / 10, y], t, "");
  // Zonas angostas: cada rótulo en su renglón para que no se pisen.
  u.zonas.forEach((q, i) => {
    const ancho = q.texto.length * t * 0.8 + t * 2.5;
    d.rotulo(
      Math.max((q.x0 + q.x1) / 20, ancho / 2),
      y - t * (1.8 + 2 * i),
      t,
      q.texto,
      q.pos,
    );
  });
  y -= t * (2.2 + 2 * u.zonas.length) + gi;
  d.poli("armadura", largo(y, false, gi));
  rot(y - t * 1.7, v.inf, u.inf);
  y -= t * 4.4;
  const ejeA = D.c / 20;
  d.cota([ejeA, y], [ejeA + v.luz / 10, y], t, cm(v.luz));
  d.texto(0, ys + t * 2.6, t * 1.3, `${nombre} ${cm(b * 10)}x${cm(h * 10)}`);
  return d;
}

export function dibujarVigaBaseSeccion(
  p: BaseDetalleInput,
  u: VigaUbicada,
  nombre: string,
  tFijo?: number,
): Dibujo {
  const d = new Dibujo();
  const { v } = u;
  const [b, h, rec] = [v.b / 10, v.h / 10, p.rec / 10];
  const t = tFijo ?? Math.max(b, h) / 16;
  const e = v.estVol ?? v.estTramo;
  d.rect("hormigon", 0, 0, b, h);
  d.rect("estribos", rec, rec, b - 2 * rec, h - 2 * rec);
  const pts = puntosSeccion(
    {
      titulo: "",
      inf: { ...v.inf, capas: u.infCapas },
      sup: [v.sup],
      supCapas: u.supCapas,
      estribo: e,
    },
    v.b,
    v.h,
    p.rec,
  );
  for (const q of pts)
    d.circulo("armadura", q.x / 10, h - q.y / 10, q.diam / 20, true);
  d.cota([0, -t * 2.2], [b, -t * 2.2], t, cm(v.b));
  d.cota([-t * 1.2, 0], [-t * 1.2, h], t, cm(v.h));
  const filas: [string, number][] = [
    [`${v.sup.cant} Ø${v.sup.diam} arriba`, u.sup.pos],
    [`${v.inf.cant} Ø${v.inf.diam} abajo`, u.inf.pos],
  ];
  filas.forEach(([s, pos], i) =>
    d.rotulo(
      (s.length * t * 0.8 + t * 2.5) / 2,
      -t * (4.5 + 2.3 * i),
      t,
      s,
      pos,
    ),
  );
  d.texto(0, h + t, t * 1.3, `CORTE ${nombre.toUpperCase()}`);
  return d;
}
