// Detallado de un cabezal sobre pilotes: tirantes entre pilotes y mallas de
// reparto. Todo en mm.
//
// Criterios (CIRSOC 201-05):
// - Los tirantes van sobre los pilotes, por encima de la malla inferior, y se
//   anclan desde el eje del pilote exterior hacia afuera, descontando el
//   recubrimiento. Si la barra recta no alcanza, lleva gancho a 90°.
// - En el cabezal triangular los tres tirantes se cruzan sobre los pilotes, así
//   que van en capas sucesivas.
import type { DetalleCabezalOpciones } from "@mascalculador/shared";
import type { PileCapResult, PileCapTipo } from "./pilecap-calc";
import { Dibujo } from "./dibujo";
import { columnaRotulos, zigzag, type Etiqueta } from "./dibujo-util";
import type { Punto } from "./dxf";
import {
  capas,
  ceilTo,
  crearPlanilla,
  floorTo,
  ganchoExterior,
  largoDoblada,
  ldTraccion,
  type Posicion,
} from "./viga-detalle";
import { cm, num } from "./viga-dibujo";

export const NOTA_CABEZAL =
  "Medidas exteriores en cm; largo de corte por el eje de la barra. Los tirantes van por encima de la malla inferior y centrados sobre los pilotes. No incluye las esperas de la columna ni la armadura de los pilotes.";

export const REC_CABEZAL = 50;
const MALLA = { diam: 8, sep: 150 };
const R3 = Math.sqrt(3);

export interface CabezalDetalleInput {
  tipo: PileCapTipo;
  L1: number;
  L2: number;
  h: number;
  cx: number;
  cy: number;
  Dp: number;
  s: number;
  /** Del fondo a la primera capa de armadura. */
  cover: number;
  d: number;
  fc: number;
  fy: number;
  tie: { cant: number; diam: number; uso: number };
  rec: number;
}

export interface DetalleCabezal {
  posiciones: Posicion[];
  tie: {
    pos: number;
    a: number;
    gancho: number;
    capas: number[];
    ancho: number;
    largo: number;
    /** Eje de la primera capa de cada tirante. */
    z: number[];
  };
  malla: { posX: number; posY: number; xs: number[]; ys: number[] };
  avisos: string[];
}

/** Alto en planta. */
const alto = (p: CabezalDetalleInput) =>
  p.tipo === "triangulo" ? (p.L1 * R3) / 2 : p.L2;

export function pilotes(p: CabezalDetalleInput): Punto[] {
  const x = p.L1 / 2;
  if (p.tipo === "triangulo") {
    const y = (p.L1 * R3) / 6;
    return [
      [x - p.s / 2, y - (p.s * R3) / 6],
      [x + p.s / 2, y - (p.s * R3) / 6],
      [x, y + p.s / R3],
    ];
  }
  const y = p.L2 / 2;
  return p.tipo === "rect2"
    ? [
        [x - p.s / 2, y],
        [x + p.s / 2, y],
      ]
    : [
        [x - p.s, y],
        [x, y],
        [x + p.s, y],
      ];
}

/** Tramo de una barra a la altura `y` (dirección X), con recubrimiento. */
function tramoX(p: CabezalDetalleInput, y: number): [number, number] {
  const m = p.tipo === "triangulo" ? (y + 2 * p.rec) / R3 : p.rec;
  return [m, p.L1 - m];
}
/** Tramo de una barra en la abscisa `x` (dirección Y), con recubrimiento. */
function tramoY(p: CabezalDetalleInput, x: number): [number, number] {
  return [
    p.rec,
    p.tipo === "triangulo"
      ? Math.min(x, p.L1 - x) * R3 - 2 * p.rec
      : p.L2 - p.rec,
  ];
}

/** Reparto simétrico; descarta las barras de menos de 30 cm. */
function lineas(
  a: number,
  b: number,
  tramo: (v: number) => [number, number],
): number[] {
  const n = Math.ceil((b - a) / MALLA.sep - 1e-6);
  return Array.from({ length: n + 1 }, (_, i) => a + (i * (b - a)) / n).filter(
    (v) => {
      const [i, f] = tramo(v);
      return f - i >= 300;
    },
  );
}

export function detallarCabezal(p: CabezalDetalleInput): DetalleCabezal {
  const { fc, fy, rec, h, tie } = p;
  const tri = p.tipo === "triangulo";
  const avisos: string[] = [];
  const { posiciones, agregar } = crearPlanilla(avisos);
  const [P0] = pilotes(p);

  // ---- Tirantes ----
  const sepMin = Math.max(25, tie.diam);
  const junto = tie.cant * tie.diam + (tie.cant - 1) * sepMin;
  const maximo = tri ? 2 * (P0[1] - rec) : p.L2 - 2 * rec;
  const ancho = Math.max(
    Math.min(Math.max(p.Dp, junto), maximo),
    2 * tie.diam + sepMin,
  );
  const filas = capas(tie.cant, tie.diam, ancho);
  // La barra más corta es la de adentro: todas se cortan con ese largo.
  const [x0, x1] = tramoX(p, P0[1] + (tri ? ancho / 2 : 0));
  const a = floorTo(x1 - x0, 10);
  const disponible = P0[0] - (p.L1 - a) / 2;
  const uso = Math.min(tie.uso, 1);
  const sep = filas[0] > 1 ? (ancho - tie.diam) / (filas[0] - 1) : ancho;
  const ld = Math.max(
    ldTraccion(tie.diam, fc, fy, false, sep >= 2 * tie.diam) * uso,
    300,
  );
  const ldh = Math.max(
    ((0.24 * fy) / Math.sqrt(fc)) * tie.diam * uso,
    8 * tie.diam,
    150,
  );
  const conGancho = disponible < ld;
  const gancho = conGancho ? ganchoExterior(tie.diam) : 0;
  const z1 = p.cover + 2 * MALLA.diam + tie.diam / 2;
  const paso = tie.diam + (filas.length > 1 ? 25 : 0);
  const alturaTie = tie.diam + (filas.length - 1) * paso;
  const nTies = tri ? 3 : 1;
  const z = Array.from({ length: nTies }, (_, i) => z1 + i * alturaTie);
  if (conGancho && disponible < ldh)
    avisos.push(
      `Tirantes: ni con gancho anclan. Ø${tie.diam} necesita ${cm(ceilTo(ldh, 10))} cm desde el eje del pilote y hay ${cm(Math.max(disponible, 0))} cm. Alargá el cabezal o usá barras más finas.`,
    );
  if (gancho > h - z[nTies - 1] - (filas.length - 1) * paso - rec)
    avisos.push(
      `Tirantes: el gancho de Ø${tie.diam} mide ${cm(gancho)} cm y no entra en la altura de ${cm(h)} cm.`,
    );
  // Altura útil real del tirante que queda más arriba.
  const centro =
    z[nTies - 1] +
    filas.reduce((q, n, i) => q + n * i * paso, 0) / Math.max(tie.cant, 1);
  if (h - centro < p.d - 10)
    avisos.push(
      `Tirantes: ${tri ? "se cruzan en capas y el de arriba" : "las barras van en más de una capa y su centro"} queda a ${cm(centro)} cm del fondo. La altura útil real es ${cm(h - centro)} cm y el cálculo usa ${cm(p.d)} cm.`,
    );
  const nG = conGancho ? 2 : 0;
  const po = agregar(
    tie.diam,
    nG ? "U" : "recta",
    a,
    gancho,
    tie.cant * nTies,
    largoDoblada(a, gancho, nG, tie.diam),
    ceilTo(1.3 * ldTraccion(tie.diam, fc, fy, false, true), 50),
    tri ? "Tirantes: 3 lados" : "Tirantes",
    { haciaArriba: true, ganchoIzq: conGancho, ganchoDer: conGancho },
  );
  if (po.empalmes > 0)
    avisos.push(
      "Tirantes: superan los 12 m. El empalme de un tirante tiene que ser soldado o mecánico (art. 12.15.5).",
    );

  // ---- Mallas de reparto, arriba y abajo ----
  const ys = lineas(rec, alto(p) - rec, (y) => tramoX(p, y));
  const xs = lineas(rec, p.L1 - rec, (x) => tramoY(p, x));
  const malla = (
    vs: number[],
    tramo: (v: number) => [number, number],
    dir: string,
  ) => {
    if (!vs.length) return 0;
    const largos = vs.map((v) => {
      const [i, f] = tramo(v);
      return floorTo(f - i, 10);
    });
    const [min, max] = [Math.min(...largos), Math.max(...largos)];
    const medio = ceilTo(largos.reduce((q, v) => q + v, 0) / largos.length, 10);
    return agregar(
      MALLA.diam,
      "recta",
      medio,
      0,
      2 * vs.length,
      medio,
      400,
      min === max
        ? `Mallas inferior y superior, ${dir}`
        : `Mallas inferior y superior, ${dir}: largo variable de ${cm(min)} a ${cm(max)} cm (promedio)`,
    ).pos;
  };
  const posX = malla(ys, (y) => tramoX(p, y), "dirección X");
  const posY = malla(xs, (x) => tramoY(p, x), "dirección Y");
  avisos.push(
    "El cálculo no define armadura en las caras laterales del cabezal ni las esperas de la columna: no están en el dibujo ni en la planilla.",
  );
  return {
    posiciones,
    tie: { pos: po.pos, a, gancho, capas: filas, ancho, largo: po.largo, z },
    malla: { posX, posY, xs, ys },
    avisos: [...new Set(avisos)],
  };
}

export function datosCabezal(
  r: PileCapResult,
  o: DetalleCabezalOpciones,
): CabezalDetalleInput {
  const i = r.input;
  return {
    tipo: i.tipo,
    L1: r.L1 * 10,
    L2: r.L2 * 10,
    h: (i.h ?? 0) * 10,
    cx: i.cx * 10,
    cy: i.cy * 10,
    Dp: i.Dp * 10,
    s: i.s * 10,
    cover: (i.cover ?? 7) * 10,
    d: r.d * 10,
    fc: i.fc,
    fy: i.fy,
    tie: {
      cant: r.barN,
      diam: r.barD,
      uso: r.AsNec / Math.max(r.AsProv, 1e-6),
    },
    rec: o.rec ?? REC_CABEZAL,
  };
}

// ---------------------------------------------------------------------------
// Dibujos (cm)
// ---------------------------------------------------------------------------

/** Posiciones transversales de las barras de la primera capa del tirante. */
function transversales(p: CabezalDetalleInput, det: DetalleCabezal): number[] {
  const n = det.tie.capas[0];
  const w = det.tie.ancho - p.tie.diam;
  return Array.from({ length: n }, (_, i) =>
    n === 1 ? 0 : -w / 2 + (i * w) / (n - 1),
  );
}

export function dibujarCabezalPlanta(
  p: CabezalDetalleInput,
  det: DetalleCabezal,
  titulo: string,
  tFijo?: number,
): Dibujo {
  const d = new Dibujo();
  const [L, H] = [p.L1 / 10, alto(p) / 10];
  const tri = p.tipo === "triangulo";
  const t = tFijo ?? Math.max(L, H) / 38;
  if (tri)
    d.poli(
      "hormigon",
      [
        [0, 0],
        [L, 0],
        [L / 2, H],
      ],
      true,
    );
  else d.rect("hormigon", 0, 0, L, H);
  const ps = pilotes(p).map(([x, y]): Punto => [x / 10, y / 10]);
  for (const [x, y] of ps) d.circulo("cotas", x, y, p.Dp / 20);
  const yc = tri ? H / 3 : H / 2;
  d.rect("hormigon", L / 2 - p.cx / 20, yc - p.cy / 20, p.cx / 10, p.cy / 10);
  // Malla: solo unas barras de muestra, para que se lean los tirantes.
  const muestra = (vs: number[]) => {
    const m = Math.floor(vs.length / 2);
    return vs.slice(Math.max(0, m - 1), m + 1);
  };
  for (const y of muestra(det.malla.ys.filter((v) => v > alto(p) * 0.55))) {
    const [a, b] = tramoX(p, y);
    d.poli("estribos", [
      [a / 10, y / 10],
      [b / 10, y / 10],
    ]);
  }
  const mitadX = det.malla.xs.filter((v) => v < p.L1 * 0.45);
  for (const x of muestra(mitadX)) {
    const [a, b] = tramoY(p, x);
    d.poli("estribos", [
      [x / 10, a / 10],
      [x / 10, b / 10],
    ]);
  }
  // Tirantes: el de abajo y, en el triángulo, los otros dos girados 120°.
  const a = det.tie.a / 10;
  const ejeY = ps[0][1];
  const giro = (q: Punto, ang: number): Punto => {
    const [c, s] = [Math.cos(ang), Math.sin(ang)];
    const [dx, dy] = [q[0] - L / 2, q[1] - yc];
    return [L / 2 + dx * c - dy * s, yc + dx * s + dy * c];
  };
  for (const k of tri ? [0, 1, 2] : [0])
    for (const v of transversales(p, det)) {
      const y = ejeY + v / 10;
      const pts: Punto[] = [
        [L / 2 - a / 2, y],
        [L / 2 + a / 2, y],
      ];
      d.poli(
        "armadura",
        pts.map((q) => giro(q, (k * 2 * Math.PI) / 3)),
      );
    }

  const y0 = -t * 2.6;
  const eje = ps.slice(0, tri ? 2 : ps.length).map((q) => q[0]);
  const xs = [0, ...eje, L];
  for (let i = 1; i < xs.length; i++)
    d.cota(
      [xs[i - 1], y0],
      [xs[i], y0],
      t,
      cm(Math.round((xs[i] - xs[i - 1]) * 10)),
    );
  d.cota([0, y0 - t * 2.4], [L, y0 - t * 2.4], t, cm(p.L1));
  d.cota([-t * 2, 0], [-t * 2, H], t, cm(Math.round(H * 10)));

  const der: Etiqueta[] = [];
  const yM = muestra(det.malla.ys.filter((v) => v > alto(p) * 0.55))[0];
  if (yM !== undefined)
    der.push({
      y: yM / 10,
      s: `Malla X Ø${MALLA.diam} c/${cm(MALLA.sep)}, arriba y abajo`,
      pos: det.malla.posX,
      a: [tramoX(p, yM)[1] / 10, yM / 10],
    });
  der.push({
    y: ejeY,
    s: `${p.tie.cant} Ø${p.tie.diam}${tri ? " por lado" : ""}  L = ${num(det.tie.largo / 1000)} m`,
    pos: det.tie.pos,
    a: [L / 2 + a / 2, ejeY],
  });
  const xM = muestra(mitadX)[0];
  if (xM !== undefined)
    der.push({
      y: ejeY - t * 2.4,
      s: `Malla Y Ø${MALLA.diam} c/${cm(MALLA.sep)}, arriba y abajo`,
      pos: det.malla.posY,
      a: [xM / 10, p.rec / 10 + t * 0.3],
    });
  columnaRotulos(d, der, L + t * 1.5, 1, t);
  d.texto(0, H + t * 1.5, t * 1.3, titulo);
  return d;
}

/** Corte por el eje de un tirante. */
export function dibujarCabezalCorte(
  p: CabezalDetalleInput,
  det: DetalleCabezal,
  tFijo?: number,
): Dibujo {
  const d = new Dibujo();
  const tri = p.tipo === "triangulo";
  const ps = pilotes(p).slice(0, tri ? 2 : undefined);
  // En el triángulo, el corte pasa por el eje de dos pilotes.
  const m = tri ? ps[0][1] / R3 : 0;
  const [x0, x1, h, rec, r] = [m, p.L1 - m, p.h, p.rec, p.Dp / 2].map(
    (v) => v / 10,
  );
  const t = tFijo ?? Math.max(x1 - x0, h) / 42;
  d.rect("hormigon", x0, 0, x1 - x0, h);
  const zp = -Math.max(p.Dp / 20, t * 4);
  for (const [x] of ps) {
    for (const u of [x / 10 - r, x / 10 + r])
      d.poli("cotas", [
        [u, 0],
        [u, zp],
      ]);
    zigzag(d, [x / 10 - r, zp], [x / 10 + r, zp], t * 0.4);
  }
  const c = p.L1 / 20;
  const zc = h + t * 4;
  for (const u of [c - p.cx / 20, c + p.cx / 20])
    d.poli("cotas", [
      [u, h],
      [u, zc],
    ]);
  zigzag(d, [c - p.cx / 20, zc], [c + p.cx / 20, zc], t * 0.4);

  // Tirante, con una línea por capa.
  const a = det.tie.a / 10;
  const paso = (p.tie.diam + 25) / 10;
  const g = det.tie.gancho / 10;
  det.tie.capas.forEach((_, i) => {
    const z = det.tie.z[0] / 10 + i * paso;
    const [i0, i1] = [c - a / 2 + i * t * 0.3, c + a / 2 - i * t * 0.3];
    const pts: Punto[] = [
      [i0, z],
      [i1, z],
    ];
    if (g) {
      pts.unshift([i0, z + g]);
      pts.push([i1, z + g]);
    }
    d.poli("armadura", pts);
  });
  // Mallas: barras X en línea, barras Y en punta.
  const rm = MALLA.diam / 20;
  const zi = p.cover / 10 + rm;
  const zs = h - rec - rm;
  for (const z of [zi, zs])
    d.poli("estribos", [
      [x0 + rec, z],
      [x1 - rec, z],
    ]);
  for (const x of det.malla.xs) {
    const u = x / 10;
    if (u < x0 + rec || u > x1 - rec) continue;
    d.circulo("estribos", u, zi + 2 * rm, Math.max(rm, t * 0.12), true);
    d.circulo("estribos", u, zs - 2 * rm, Math.max(rm, t * 0.12), true);
  }

  const der: Etiqueta[] = [
    {
      y: h - t * 1.2,
      s: `Malla sup. Ø${MALLA.diam} c/${cm(MALLA.sep)}`,
      pos: det.malla.posX,
      a: [x1 - rec, zs],
    },
    {
      y: h * 0.4,
      s: `${p.tie.cant} Ø${p.tie.diam}${det.tie.capas.length > 1 ? ` en ${det.tie.capas.length} capas` : ""}`,
      pos: det.tie.pos,
      a: [c + a / 2, det.tie.z[0] / 10 + Math.min(g, h * 0.4) / 2],
    },
    {
      y: 0,
      s: `Malla inf. Ø${MALLA.diam} c/${cm(MALLA.sep)}`,
      pos: det.malla.posX,
      a: [x1 - rec, zi],
    },
  ];
  columnaRotulos(d, der, x1 + t * 1.5, 1, t);
  d.cota([x0 - t * 2, 0], [x0 - t * 2, h], t, cm(p.h));
  // Tirante suelto, abajo.
  let y = zp - t * 2.4 - g;
  const suelta: Punto[] = [
    [c - a / 2, y],
    [c + a / 2, y],
  ];
  if (g) {
    suelta.unshift([c - a / 2, y + g]);
    suelta.push([c + a / 2, y + g]);
  }
  d.poli("armadura", suelta);
  y -= t * 1.8;
  d.rotulo(
    c,
    y,
    t,
    `${p.tie.cant} Ø${p.tie.diam}  L = ${num(det.tie.largo / 1000)} m`,
    det.tie.pos,
  );
  d.texto(x0, zc + t * 1.6, t * 1.3, "CORTE POR LOS PILOTES");
  return d;
}

/** Corte transversal: se ven las barras del tirante en punta. */
export function dibujarCabezalTransversal(
  p: CabezalDetalleInput,
  det: DetalleCabezal,
  tFijo?: number,
): Dibujo {
  const d = new Dibujo();
  const [B, h, rec] = [alto(p), p.h, p.rec].map((v) => v / 10);
  const t = tFijo ?? Math.max(B, h) / 24;
  const y0 = pilotes(p)[0][1];
  const rm = MALLA.diam / 20;
  const [zi, zs] = [p.cover / 10 + rm, h - rec - rm];
  d.rect("hormigon", 0, 0, B, h);
  // En el triángulo, por el eje: las barras llegan hasta el vértice.
  const fin = tramoY(p, p.L1 / 2)[1] / 10;
  for (const z of [zi + 2 * rm, zs - 2 * rm])
    d.poli("estribos", [
      [rec, z],
      [fin, z],
    ]);
  for (const y of det.malla.ys)
    for (const z of [zi, zs])
      d.circulo("estribos", y / 10, z, Math.max(rm, t * 0.1), true);
  const w = det.tie.ancho - p.tie.diam;
  const n0 = det.tie.capas[0];
  det.tie.capas.forEach((n, i) => {
    for (let k = 0; k < n; k++)
      d.circulo(
        "armadura",
        (y0 + (n0 === 1 ? 0 : -w / 2 + (k * w) / (n0 - 1))) / 10,
        (det.tie.z[0] + i * (p.tie.diam + 25)) / 10,
        p.tie.diam / 20,
        true,
      );
  });
  d.cota([0, -t * 2.4], [B, -t * 2.4], t, cm(Math.round(B * 10)));
  d.cota([-t * 1.4, 0], [-t * 1.4, h], t, cm(p.h));
  const s = `${p.tie.cant} Ø${p.tie.diam} en ${cm(Math.round(det.tie.ancho))} cm`;
  d.rotulo((s.length * t * 0.8 + t * 2.5) / 2, -t * 4.8, t, s, det.tie.pos);
  d.texto(0, h + t, t * 1.3, "CORTE TRANSVERSAL");
  return d;
}
