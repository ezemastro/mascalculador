// Detallado de armaduras de losas macizas y de sus apoyos, con planilla de
// doblado. Medidas en mm salvo las luces de entrada (m) y los dibujos (cm).
//
// Criterios:
// - El cálculo de apoyos cuenta el 50 % de la armadura de tramo de cada losa
//   como "barras dobladas": en la dirección que trabaja, una barra de cada dos
//   se levanta a 45° en los dos extremos y la otra va derecha. En un borde
//   continuo se levanta a ln/4 de la cara y sigue arriba dentro de la losa
//   vecina 1/3 de la mayor luz libre (no menos que ld). En uno articulado, a
//   ln/7 (ahí queda la mitad del momento de tramo, que toman las rectas) y
//   termina arriba, en el fondo del apoyo.
// - Las rectas entran 15 cm en apoyos continuos y llegan al fondo (menos el
//   recubrimiento) en apoyos simples.
// - Voladizo: toda la armadura va arriba, entra en la losa vecina el largo del
//   voladizo o ln/3, el mayor, y baja con una pata en el borde libre.
// - Repartición: barras rectas, sin levantar.
// - Eje Y: de abajo (izquierda) hacia arriba (derecha), como se lee en planta
//   girando la hoja.
import { BAR_AREA_MM2 } from "./computo";
import { Dibujo } from "./dibujo";
import type { Punto } from "./dxf";
import { LETRA } from "./planilla-dxf";
import type { EdgeCondition, EdgeIndex } from "./slab-calc";
import {
  ceilTo,
  crearPlanilla,
  floorTo,
  largoDoblada,
  ldTraccion,
  type Forma,
  type Posicion,
} from "./viga-detalle";
import { cm } from "./viga-dibujo";

export type Eje = "X" | "Y";
export type Bordes = readonly [
  EdgeCondition,
  EdgeCondition,
  EdgeCondition,
  EdgeCondition,
];

export const NOMBRE_BORDE = ["izquierdo", "derecho", "superior", "inferior"];

export const NOTA_LOSA =
  "Medidas exteriores en cm; largo de corte por el eje de la barra. Una barra de cada dos se levanta a 45°: a ln/4 de la cara en los apoyos continuos, hasta 1/3 de la mayor luz libre dentro de la losa vecina, y a ln/7 en los articulados. Las barras superiores se atan a una repartición (por ejemplo Ø6 c/25) que no está incluida en la planilla.";

/** Opciones de detallado que se guardan con la losa. */
export interface DetalleLosaOpciones {
  rec?: number; // mm
  apoyo?: number; // ancho de los apoyos, mm
  iguales?: number;
}

export const APOYO_DEF = 200;
export const recLosa = (o: DetalleLosaOpciones | undefined, cover: number) =>
  o?.rec ?? Math.min(Math.max(cover, 15), 30);

export const ejeDeBorde = (b: EdgeIndex): Eje => (b <= 1 ? "X" : "Y");
/** Bordes al inicio y al final de cada eje (Y va de abajo hacia arriba). */
const BORDES_EJE: Record<Eje, [EdgeIndex, EdgeIndex]> = {
  X: [0, 1],
  Y: [3, 2],
};

/** Luz de una losa vista desde un eje: luz libre (mm) y si es un voladizo. */
export interface LuzLosa {
  ln: number;
  voladizo: boolean;
}

export function luzDe(
  lx: number,
  ly: number,
  bordes: Bordes,
  apoyo: number,
  eje: Eje,
): LuzLosa {
  const libres = BORDES_EJE[eje].filter((b) => bordes[b] === "free").length;
  return {
    ln: (eje === "X" ? lx : ly) * 1000 - (apoyo / 2) * (2 - libres),
    voladizo: libres === 1 && bordes.filter((b) => b !== "free").length === 1,
  };
}

/** Cuánto entra una barra superior en la losa `hacia` desde la cara del
 *  apoyo, viniendo de la losa `desde`. */
export function entradaSuperior(
  hacia: LuzLosa,
  desde: LuzLosa,
  ld: number,
  rec: number,
): { ext: number; pata: boolean } {
  if (hacia.voladizo) return { ext: hacia.ln - rec, pata: true };
  const base = desde.voladizo
    ? Math.max(desde.ln, hacia.ln / 3)
    : Math.max(desde.ln, hacia.ln) / 3;
  return {
    ext: Math.min(ceilTo(Math.max(base, ld), 50), hacia.ln),
    pata: false,
  };
}

export interface DireccionLosa {
  diam: number;
  sepCm: number;
  /** Lleva momento (cruzada, o eje de armado de una unidireccional). */
  trabaja: boolean;
  /** Armadura requerida (mm²/m), sin mínimos, y altura útil del cálculo. */
  asReq: number;
  asFlexion: number;
  d: number;
}

export interface LosaDetalleInput {
  lx: number; // m, a ejes de apoyo
  ly: number;
  bordes: Bordes;
  h: number;
  rec: number;
  apoyo: number;
  fc: number;
  fy: number;
  x: DireccionLosa;
  y: DireccionLosa;
  /** Losa al otro lado de cada borde, si hay un apoyo compartido guardado. */
  vecinas: (LuzLosa | null)[];
}

/** Familia de barras iguales de una losa. */
export interface BarraLosa {
  pos: number;
  eje: Eje;
  clase: "recta" | "levantada" | "voladizo";
  cant: number;
  diam: number;
  sep: number; // mm entre barras de esta familia
  /** Eje de la barra: distancia sobre el eje de la losa y altura (mm). */
  pts: Punto[];
}

export interface DetalleLosa {
  posiciones: Posicion[];
  barras: BarraLosa[];
  avisos: string[];
}

const asDe = (diam: number, sepMm: number) =>
  sepMm > 0 ? ((BAR_AREA_MM2[diam] ?? 0) * 1000) / sepMm : 0;

export function detallarLosa(p: LosaDetalleInput): DetalleLosa {
  const { bordes, h, rec, apoyo, fc, fy } = p;
  const avisos: string[] = [];
  const barras: BarraLosa[] = [];
  const { posiciones, agregar } = crearPlanilla(avisos);
  // La dirección que más trabaja va por afuera (mayor altura útil).
  const xAfuera = p.x.trabaja && (!p.y.trabaja || p.x.d >= p.y.d);

  for (const eje of ["X", "Y"] as const) {
    const dir = eje === "X" ? p.x : p.y;
    const otra = eje === "X" ? p.y : p.x;
    const db = dir.diam;
    const sep = dir.sepCm * 10;
    if (!db || sep <= 0) {
      avisos.push(`Dirección ${eje}: falta la separación de las barras.`);
      continue;
    }
    const perp = luzDe(p.lx, p.ly, bordes, apoyo, eje === "X" ? "Y" : "X");
    const cant = Math.max(2, Math.ceil(perp.ln / sep - 1e-6));
    const L = (eje === "X" ? p.lx : p.ly) * 1000;
    const propia = luzDe(p.lx, p.ly, bordes, apoyo, eje);
    const [b0, b1] = BORDES_EJE[eje];
    const cond = [bordes[b0], bordes[b1]];
    const cara = [
      cond[0] === "free" ? 0 : apoyo / 2,
      L - (cond[1] === "free" ? 0 : apoyo / 2),
    ];
    const afuera = (eje === "X") === xAfuera;
    const capa = rec + (afuera ? 0 : otra.diam);
    const zInf = capa + db / 2;
    // Arriba, en cada apoyo, solo hay barras de una dirección: van junto a la
    // cara superior.
    const zSup = h - rec - db / 2;
    const ld = ldTraccion(db, fc, fy, false, rec >= db && sep >= 2 * db);

    const dReal = h - zInf;
    const asHay = asDe(db, sep);
    const asNec = (dir.asFlexion * dir.d) / dReal;
    const cm2 = (v: number) => (v / 100).toFixed(2).replace(".", ",");
    if (dir.trabaja && asHay < dir.asReq)
      avisos.push(
        `Dirección ${eje}: la armadura adoptada (${cm2(asHay)} cm²/m) no alcanza la requerida (${cm2(dir.asReq)} cm²/m).`,
      );
    else if (dir.trabaja && asHay < asNec)
      avisos.push(
        `Dirección ${eje}: la altura útil real es ${cm(dReal)} cm y el cálculo usó ${cm(dir.d)} cm. Con la real hacen falta ${cm2(asNec)} cm²/m y hay ${cm2(asHay)}.`,
      );

    const guardar = (
      clase: BarraLosa["clase"],
      forma: Forma,
      n: number,
      sepFam: number,
      pts: Punto[],
      b: number,
      largo: number,
      ubic: string,
      sentido: Parameters<typeof agregar>[8],
    ) => {
      const a = Math.round(pts[pts.length - 1][0] - pts[0][0]);
      const po = agregar(
        db,
        forma,
        a,
        b,
        n,
        largo,
        ceilTo(1.3 * ld, 50),
        ubic,
        sentido,
      );
      barras.push({
        pos: po.pos,
        eje,
        clase,
        cant: n,
        diam: db,
        sep: sepFam,
        pts,
      });
    };

    // Voladizo: todas arriba.
    if (dir.trabaja && propia.voladizo) {
      const iEmp = cond[0] === "free" ? 1 : 0;
      const s = iEmp === 0 ? -1 : 1;
      const vecina = p.vecinas[iEmp === 0 ? b0 : b1];
      const { ext } = entradaSuperior(
        vecina ?? { ln: propia.ln, voladizo: false },
        propia,
        ld,
        rec,
      );
      const fondo = cara[iEmp] + s * (apoyo + ext);
      const pata = h - 2 * rec;
      const a = floorTo(Math.abs(fondo - (iEmp === 0 ? L : 0)) - rec, 10);
      const punta = fondo - s * a;
      const linea: Punto[] = [
        [fondo, zSup],
        [punta, zSup],
        [punta, rec],
      ];
      guardar(
        "voladizo",
        "L",
        cant,
        sep,
        iEmp === 0 ? linea : linea.reverse(),
        pata,
        largoDoblada(a, pata, 1, db),
        `Superior ${eje}`,
        {
          haciaArriba: false,
          ganchoIzq: iEmp === 1,
          ganchoDer: iEmp === 0,
        },
      );
      // El ancho `a` sale de los extremos de la poligonal.
      if (!vecina)
        avisos.push(
          `Voladizo: no hay un apoyo compartido guardado con la losa de atrás; se ancló el largo del voladizo (${cm(ext)} cm). Verificá que entre.`,
        );
      continue;
    }

    // Extremos de las barras rectas.
    const recto = (i: 0 | 1) => {
      const s = i === 0 ? -1 : 1;
      if (cond[i] === "free") return cara[i] - s * rec;
      if (cond[i] === "simple") return cara[i] + s * (apoyo - rec);
      return cara[i] + s * Math.max(150, apoyo / 2);
    };
    const levanta = ([0, 1] as const).map(
      (i) => dir.trabaja && cond[i] !== "free",
    );
    const H = zSup - zInf;
    const hayLevantadas = H > 0 && (levanta[0] || levanta[1]);
    const nLev = hayLevantadas ? Math.floor(cant / 2) : 0;

    const r0 = recto(0);
    const r1 = r0 + floorTo(recto(1) - r0, 10);
    guardar(
      "recta",
      "recta",
      cant - nLev,
      nLev ? 2 * sep : sep,
      [
        [r0, zInf],
        [r1, zInf],
      ],
      0,
      r1 - r0,
      `Inferior ${eje}`,
      undefined,
    );

    if (nLev) {
      const pts: Punto[] = [];
      // Distancia de la cara al doblez inferior.
      const q = cond.map((c) =>
        c === "continuo"
          ? ceilTo(propia.ln / 4, 10)
          : floorTo(propia.ln / 7, 10),
      );
      /** Largo superior desde el doblez alto (en x) hasta la punta. Contra el
       *  hormigón exterior el redondeo no puede comer el recubrimiento. */
      const largoSup = (i: 0 | 1, x: number) => {
        const s = i === 0 ? -1 : 1;
        if (cond[i] === "simple")
          return floorTo((cara[i] + s * (apoyo - rec) - x) * s, 10);
        const borde = i === 0 ? b0 : b1;
        const vecina = p.vecinas[borde];
        if (!vecina)
          avisos.push(
            `Borde ${NOMBRE_BORDE[borde]}: no hay un apoyo compartido guardado; las barras levantadas suponen una losa vecina de igual luz.`,
          );
        const { ext, pata } = entradaSuperior(
          vecina ?? propia,
          propia,
          ld,
          rec,
        );
        return (pata ? floorTo : ceilTo)(
          (cara[i] + s * (apoyo + ext) - x) * s,
          10,
        );
      };
      const tramos: NonNullable<Posicion["tramos"]> = [0, 0, 0, 0, 0];
      // Los largos se redondean a 1 cm corriendo la punta de la barra.
      let i0 = levanta[0] ? cara[0] + q[0] : r0;
      let i1 = levanta[1] ? cara[1] - q[1] : r1;
      if (levanta[0]) i1 = i0 + floorTo(i1 - i0, 10);
      else i0 = i1 - floorTo(i1 - i0, 10);
      if (levanta[0]) {
        tramos[0] = largoSup(0, i0 - H);
        pts.push([i0 - H - tramos[0], zSup], [i0 - H, zSup]);
        tramos[1] = Math.round(H * Math.SQRT2);
      }
      pts.push([i0, zInf]);
      pts.push([i1, zInf]);
      tramos[2] = Math.round(i1 - i0);
      if (levanta[1]) {
        tramos[4] = largoSup(1, i1 + H);
        pts.push([i1 + H, zSup], [i1 + H + tramos[4], zSup]);
        tramos[3] = Math.round(H * Math.SQRT2);
      }
      guardar(
        "levantada",
        "levantada",
        nLev,
        2 * sep,
        pts,
        Math.round(H + db),
        tramos.reduce((s, v) => s + v, 0),
        `Levantada ${eje}`,
        { haciaArriba: true, ganchoIzq: false, ganchoDer: false, tramos },
      );
    }
    if (cond.includes("simple") && apoyo - rec < 150)
      avisos.push(
        `Dirección ${eje}: en el apoyo simple las barras entran menos de 15 cm (art. 12.11.1).`,
      );
  }

  // Esquinas con dos bordes simples: armadura de torsión (13.3.6).
  if (p.x.trabaja && p.y.trabaja) {
    const esquinas = ([2, 3] as const).flatMap((v) =>
      ([0, 1] as const)
        .filter((u) => bordes[u] === "simple" && bordes[v] === "simple")
        .map((u) => `${NOMBRE_BORDE[v]} ${NOMBRE_BORDE[u]}`),
    );
    if (esquinas.length)
      avisos.push(
        `Esquina${esquinas.length > 1 ? "s" : ""} ${esquinas.join(", ")}: si apoya en vigas rígidas lleva armadura especial arriba y abajo (art. 13.3.6), que no está en esta planilla.`,
      );
  }
  return { posiciones, barras, avisos: [...new Set(avisos)] };
}

/** Punto interior de una línea de corte del hormigón. */
const corteLosa = (
  d: Dibujo,
  x: number,
  y: number,
  h: number,
  hacia: 1 | -1,
) => {
  const q = h * 0.25;
  d.poli("hormigon", [
    [x, y - q],
    [x, y + h * 0.35],
    [x + hacia * q, y + h * 0.45],
    [x - hacia * q, y + h * 0.55],
    [x, y + h * 0.65],
    [x, y + h + q],
  ]);
};

/** Medida en mm, escrita en cm enteros. */
const entero = (mm: number) => cm(Math.round(mm / 10) * 10);

/** Planta con las barras rebatidas y un corte por dirección, en cm. Con
 *  `tFijo` usa ese alto de texto; sin él, uno legible en pantalla. */
export function dibujarLosa(
  p: LosaDetalleInput,
  det: DetalleLosa,
  titulo: string,
  tFijo?: number,
): Dibujo {
  const d = new Dibujo();
  const [LX, LY] = [p.lx * 100, p.ly * 100];
  const t = Math.min(
    tFijo ?? Math.min(Math.max((LX * 1.8) / 85, 4), 14),
    Math.min(LX, LY) / 16,
  );
  const ap = p.apoyo / 10;
  const R = 2 * t; // altura con que se rebate la parte levantada
  const ext = { x: [0, LX], y: [0, LY] };
  for (const b of det.barras) {
    const e = b.eje === "X" ? ext.x : ext.y;
    e[0] = Math.min(e[0], b.pts[0][0] / 10);
    e[1] = Math.max(e[1], b.pts[b.pts.length - 1][0] / 10);
  }

  // ---- Planta ----
  d.rect("hormigon", 0, 0, LX, LY);
  const lados: [EdgeIndex, number, number, number, number][] = [
    [0, -ap / 2, 0, ap, LY],
    [1, LX - ap / 2, 0, ap, LY],
    [2, 0, LY - ap / 2, LX, ap],
    [3, 0, -ap / 2, LX, ap],
  ];
  for (const [b, x, y, w, h] of lados)
    if (p.bordes[b] !== "free") d.rect("cotas", x, y, w, h);
  const FRAC = { recta: 0.13, voladizo: 0.2, levantada: 0.34 };
  for (const b of det.barras) {
    const enX = b.eje === "X";
    const base = FRAC[b.clase] * (enX ? LY : LX);
    const P = (s: number, alto: number): Punto =>
      enX ? [s, base + alto] : [base - alto, s];
    const pts =
      b.clase === "recta"
        ? b.pts.map(([s]): Punto => P(s / 10, 0))
        : rebatir(b.pts, R, P);
    d.poli("armadura", pts);
    const cx = (enX ? LX : LY) * (b.clase === "recta" ? 0.66 : 0.53);
    const alto = (b.clase === "voladizo" ? R : 0) + t * 0.6;
    const [x, y] = P(cx, alto);
    d.rotulo(x, y, t, `${b.cant} Ø${b.diam} c/${cm(b.sep)}`, b.pos, !enX);
  }
  const yTit = ext.y[1] + t * 2.5;
  d.texto(ext.x[0], yTit, t * 1.4, titulo);
  const yc = ext.y[0] - t * 3;
  d.cota([0, yc], [LX, yc], t, cm(LX * 10));
  const xc = ext.x[0] - t * 2;
  d.cota([xc, 0], [xc, LY], t, cm(LY * 10));

  // ---- Cortes ----
  const H = p.h / 10;
  const apoyoAlto = Math.max(20, t * 2);
  let y = yc - t * 5 - H;
  for (const eje of ["X", "Y"] as const) {
    const L = eje === "X" ? LX : LY;
    const [b0, b1] = BORDES_EJE[eje];
    const [e0, e1] = eje === "X" ? ext.x : ext.y;
    const ini = p.bordes[b0] === "free" ? 0 : Math.min(e0 - t, -ap / 2);
    const fin = p.bordes[b1] === "free" ? L : Math.max(e1 + t, L + ap / 2);
    const [sigue0, sigue1] = [b0, b1].map((b) => p.bordes[b] === "continuo");
    const x0 = sigue0 ? ini : p.bordes[b0] === "free" ? 0 : -ap / 2;
    const x1 = sigue1 ? fin : p.bordes[b1] === "free" ? L : L + ap / 2;
    d.texto(
      Math.min(x0, ext.x[0]),
      y + H + t * 1.2,
      t * 1.2,
      `CORTE ${eje}${eje === "Y" ? " (de abajo hacia arriba en planta)" : ""}`,
    );
    d.poli("hormigon", [
      [x0, y],
      [x1, y],
    ]);
    d.poli("hormigon", [
      [x0, y + H],
      [x1, y + H],
    ]);
    if (sigue0) corteLosa(d, x0, y, H, 1);
    else
      d.poli("hormigon", [
        [x0, y],
        [x0, y + H],
      ]);
    if (sigue1) corteLosa(d, x1, y, H, -1);
    else
      d.poli("hormigon", [
        [x1, y],
        [x1, y + H],
      ]);
    [b0, b1].forEach((b, i) => {
      if (p.bordes[b] !== "free")
        d.rect("hormigon", (i ? L : 0) - ap / 2, y - apoyoAlto, ap, apoyoAlto);
    });
    for (const b of det.barras) {
      if (b.eje === eje)
        d.poli(
          "armadura",
          b.pts.map(([s, z]): Punto => [s / 10, y + z / 10]),
        );
    }
    // Barras de la otra dirección, en corte.
    const cruz = det.barras.filter((b) => b.eje !== eje);
    const sepReal = (eje === "X" ? p.y : p.x).sepCm;
    for (const b of cruz.slice(0, 1)) {
      const z = b.pts[0][1] / 10;
      const [c0, c1] = [
        p.bordes[b0] === "free" ? 0 : ap / 2,
        L - (p.bordes[b1] === "free" ? 0 : ap / 2),
      ];
      for (let s = c0 + sepReal / 2; s < c1; s += sepReal)
        d.circulo("armadura", s, y + z, b.diam / 20, true);
    }
    // Cotas: luz libre, ln/4 y largo de las barras superiores.
    const caras = [
      p.bordes[b0] === "free" ? 0 : ap / 2,
      L - (p.bordes[b1] === "free" ? 0 : ap / 2),
    ];
    const yCota = y - apoyoAlto - t * 1.8;
    d.cota(
      [caras[0], yCota],
      [caras[1], yCota],
      t * 0.9,
      entero((caras[1] - caras[0]) * 10),
    );
    const sup = det.barras.find((b) => b.eje === eje && b.clase !== "recta");
    if (sup) {
      const a = sup.pts[0][0] / 10;
      const z = sup.pts[sup.pts.length - 1][0] / 10;
      const tramo = (u: number, v: number) => {
        if (v - u > t)
          d.cota([u, yCota], [v, yCota], t * 0.9, entero((v - u) * 10));
      };
      if (a < -ap / 2) tramo(a, -ap / 2);
      if (z > L + ap / 2) tramo(L + ap / 2, z);
      if (sup.clase === "levantada") {
        const yq = yCota - t * 2;
        const bajos = sup.pts.filter(
          (q) => q[1] === Math.min(...sup.pts.map((w) => w[1])),
        );
        if (p.bordes[b0] !== "free")
          d.cota(
            [caras[0], yq],
            [bajos[0][0] / 10, yq],
            t * 0.9,
            entero(bajos[0][0] - caras[0] * 10),
          );
        if (p.bordes[b1] !== "free") {
          const u = bajos[bajos.length - 1][0] / 10;
          d.cota([u, yq], [caras[1], yq], t * 0.9, entero((caras[1] - u) * 10));
        }
      }
    }
    d.texto(x1 + t, y + H / 2 - t / 2, t, `h = ${cm(p.h)}`);
    y = yCota - t * 7 - H;
  }
  return d;
}

// ---- Armadura de apoyo entre losas ----

/** Una losa vista desde el apoyo. */
export interface LadoApoyo {
  nombre: string;
  luz: LuzLosa;
  h: number;
  /** Dimensiones de la losa a ejes: en el sentido de las barras y el otro. */
  largo: number;
  ancho: number;
  /** Barras de tramo que llegan arriba (levantadas, o todas si es voladizo),
   *  medidas desde el eje del borde izquierdo o inferior de la losa. */
  barra: BarraLosa | null;
}

export interface ApoyoInput {
  nombre: string;
  /** X: losas lado a lado. Y: una arriba de la otra en planta. */
  eje: Eje;
  izq: LadoApoyo | null;
  der: LadoApoyo | null;
  apoyo: number;
  rec: number;
  fc: number;
  fy: number;
  diam: number;
  sep: number; // mm
  ancho: number; // largo libre del apoyo donde se reparten las barras, mm
}

export interface ApoyoDetalle {
  input: ApoyoInput;
  pos: number;
  cant: number;
  largo: number;
  /** Extremos desde el eje del apoyo (mm) y patas hacia abajo. */
  x0: number;
  x1: number;
  pataIzq: boolean;
  pataDer: boolean;
}

export interface DetalleApoyos {
  posiciones: Posicion[];
  apoyos: ApoyoDetalle[];
  avisos: string[];
}

export function detallarApoyos(lista: ApoyoInput[]): DetalleApoyos {
  const avisos: string[] = [];
  const { posiciones, agregar } = crearPlanilla(avisos);
  const apoyos: ApoyoDetalle[] = [];
  for (const p of lista) {
    const conocida = p.izq?.luz ?? p.der?.luz;
    if (!conocida) continue;
    // Sin losa vecina guardada se supone otra igual, pero nunca un voladizo.
    const supuesta: LuzLosa = { ln: conocida.ln, voladizo: false };
    if (!p.izq || !p.der)
      avisos.push(
        `${p.nombre}: es un apoyo individual; del otro lado se supuso una losa de igual luz.`,
      );
    const izq = p.izq?.luz ?? supuesta;
    const der = p.der?.luz ?? supuesta;
    const ld = ldTraccion(
      p.diam,
      p.fc,
      p.fy,
      false,
      p.rec >= p.diam && p.sep >= 2 * p.diam,
    );
    const aIzq = entradaSuperior(izq, der, ld, p.rec);
    const aDer = entradaSuperior(der, izq, ld, p.rec);
    const a = floorTo(aIzq.ext + p.apoyo + aDer.ext, 10);
    const h = Math.min(p.izq?.h ?? Infinity, p.der?.h ?? Infinity);
    const patas = (aIzq.pata ? 1 : 0) + (aDer.pata ? 1 : 0);
    const b = patas ? h - 2 * p.rec : 0;
    const cant = Math.max(2, Math.ceil(p.ancho / p.sep - 1e-6));
    if (p.izq && p.der && p.izq.h !== p.der.h)
      avisos.push(
        `${p.nombre}: las losas tienen distinto espesor (${cm(p.izq.h)} y ${cm(p.der.h)} cm); revisá el nivel de las caras superiores.`,
      );
    const po = agregar(
      p.diam,
      patas === 2 ? "U" : patas ? "L" : "recta",
      a,
      b,
      cant,
      largoDoblada(a, b, patas, p.diam),
      ceilTo(1.3 * ld, 50),
      p.nombre,
      {
        haciaArriba: patas === 0,
        ganchoIzq: aIzq.pata,
        ganchoDer: aDer.pata,
      },
    );
    const x0 = -(p.apoyo / 2 + aIzq.ext);
    apoyos.push({
      input: p,
      pos: po.pos,
      cant,
      largo: po.largo,
      x0,
      x1: x0 + a,
      pataIzq: aIzq.pata,
      pataDer: aDer.pata,
    });
  }
  return { posiciones, apoyos, avisos };
}

/** Puntos de una barra levantada rebatida en planta: lo superior se corre `R`
 *  y la parte inclinada se dibuja a 45°. `P` ubica cada punto en el dibujo. */
function rebatir(
  pts: Punto[],
  R: number,
  P: (s: number, alto: number) => Punto,
): Punto[] {
  const zMin = Math.min(...pts.map((q) => q[1]));
  const bajo = (q: Punto) => q[1] <= zMin + 1;
  return pts.map((q, i) => {
    // Vecino inferior unido por un tramo inclinado (no por una pata vertical).
    const abajo = (v: Punto | undefined) => !!v && bajo(v) && v[0] !== q[0];
    if (bajo(q)) return P(q[0] / 10, 0);
    if (abajo(pts[i + 1])) return P(pts[i + 1][0] / 10 - R, R);
    if (abajo(pts[i - 1])) return P(pts[i - 1][0] / 10 + R, R);
    return P(q[0] / 10, R);
  });
}

/** Planta de un apoyo: las dos losas juntas, la barra adicional cruzando el
 *  apoyo y las que cada losa levanta hacia él. */
export function dibujarApoyoPlanta(a: ApoyoDetalle, tFijo?: number): Dibujo {
  const d = new Dibujo();
  const p = a.input;
  const enX = p.eje === "X";
  const ap = p.apoyo / 10;
  const conocida = (p.izq ?? p.der)!;
  const lados = [p.izq, p.der].map((l) => ({
    l,
    // De la losa que no se conoce se dibuja solo lo que ocupan las barras.
    largo: l ? l.largo / 10 : Math.max(-a.x0, a.x1) / 10 + 40,
    ancho: (l ?? conocida).ancho / 10,
  }));
  const total = lados[0].largo + lados[1].largo;
  const W = Math.min(...lados.map((q) => q.ancho));
  const anchoMax = Math.max(...lados.map((q) => q.ancho));
  // En pantalla el dibujo es más ancho que alto: el texto sigue al lado que manda.
  const [dibX, dibY] = enX ? [total, anchoMax] : [anchoMax, total];
  const t = tFijo ?? Math.min(Math.max(Math.max(dibX, dibY * 1.7) / 75, 4), 16);
  // s: a lo largo de las barras desde el eje del apoyo; w: a lo largo de él.
  const P = (s: number, w: number): Punto => (enX ? [s, w] : [W - w, s]);
  const caja = (
    capa: "hormigon" | "cotas",
    s: number,
    w: number,
    ds: number,
    dw: number,
  ) =>
    d.poli(
      capa,
      [P(s, w), P(s + ds, w), P(s + ds, w + dw), P(s, w + dw)],
      true,
    );

  lados.forEach(({ l, largo, ancho }, i) => {
    const s0 = i ? 0 : -largo;
    caja(l ? "hormigon" : "cotas", s0, 0, largo, ancho);
    const [x, y] = P(
      s0 + largo * (!l || l.luz.voladizo ? 0.5 : i ? 0.72 : 0.28),
      ancho * (enX ? 0.9 : 0.78),
    );
    d.texto(x, y, t * 1.2, l ? `Losa ${l.nombre}` : "Losa vecina", "centro");
    d.texto(
      x,
      y - t * 1.6,
      t * 0.9,
      l ? `h = ${cm(l.h)}` : "(supuesta igual)",
      "centro",
    );
  });
  caja("hormigon", -ap / 2, 0, ap, anchoMax);

  const rotulo = (s: number, w: number, texto: string, pos: number | null) =>
    d.rotulo(...P(s, w), t, texto, pos, !enX);
  // Barras de cada losa que llegan arriba: ya están en la planilla de su losa.
  lados.forEach(({ l, largo }, i) => {
    if (!l?.barra) return;
    const w = W * (i ? 0.3 : 0.12);
    const corre = i ? 0 : -largo;
    const voladizo = l.luz.voladizo;
    d.poli(
      "estribos",
      rebatir(l.barra.pts, 2 * t, (s, alto) => P(s + corre, w + alto)),
    );
    rotulo(
      corre + largo / 2,
      w + (voladizo ? 2.6 : 0.6) * t,
      `${l.nombre}: Ø${l.barra.diam} c/${cm(l.barra.sep)}`,
      null,
    );
  });

  // Barra adicional, con el largo del apoyo en que se reparte.
  const w = W * 0.55;
  const pts: Punto[] = [P(a.x0 / 10, w), P(a.x1 / 10, w)];
  if (a.pataIzq) pts.unshift(P(a.x0 / 10, w - 1.6 * t));
  if (a.pataDer) pts.push(P(a.x1 / 10, w - 1.6 * t));
  d.poli("armadura", pts);
  // El rótulo va sobre una losa y la línea de reparto sobre la otra.
  const rotIzq = !a.pataIzq;
  rotulo(
    (rotIzq ? a.x0 - p.apoyo / 2 : a.x1 + p.apoyo / 2) / 20,
    w + t * 0.6,
    `${a.cant} Ø${p.diam} c/${cm(p.sep)}`,
    a.pos,
  );
  const margen = (W - p.ancho / 10) / 2;
  const sRep = rotIzq ? a.x1 / 10 - 2 * t : a.x0 / 10 + 2 * t;
  d.cota(P(sRep, margen), P(sRep, W - margen), t * 0.9, entero(p.ancho));
  const [cx, cy] = P(sRep, w);
  d.circulo("cotas", cx, cy, t * 0.35);

  // Cotas a cada lado del apoyo.
  const wc = -t * 2.5;
  d.cota(
    P(a.x0 / 10, wc),
    P(-ap / 2, wc),
    t * 0.9,
    entero(-a.x0 - p.apoyo / 2),
  );
  d.cota(P(ap / 2, wc), P(a.x1 / 10, wc), t * 0.9, entero(a.x1 - p.apoyo / 2));
  const arriba = d.extension();
  d.texto(arriba[0], arriba[3] + t * 1.5, t * 1.4, `${p.nombre} - PLANTA`);
  return d;
}

/** Corte por un apoyo: la barra adicional y las que llegan de cada losa. */
export function dibujarApoyo(a: ApoyoDetalle, tFijo?: number): Dibujo {
  const d = new Dibujo();
  const p = a.input;
  const ap = p.apoyo / 10;
  const largo = (a.x1 - a.x0) / 10;
  const t = tFijo ?? Math.min(Math.max((largo * 1.35) / 85, 2.5), 10);
  const rec = p.rec / 10;
  const hMax = Math.max(p.izq?.h ?? 0, p.der?.h ?? 0) / 10;

  // Hormigón, con las caras superiores al mismo nivel (y = 0).
  ([p.izq, p.der] as const).forEach((lado, i) => {
    const s = i ? 1 : -1;
    const h = (lado?.h ?? hMax * 10) / 10;
    const punta = i ? a.x1 / 10 : -a.x0 / 10;
    const fin = lado?.luz.voladizo ? ap / 2 + lado.luz.ln / 10 : punta + 3 * t;
    d.poli("hormigon", [
      [0, 0],
      [s * fin, 0],
    ]);
    d.poli("hormigon", [
      [(s * ap) / 2, -h],
      [s * fin, -h],
    ]);
    if (lado?.luz.voladizo)
      d.poli("hormigon", [
        [s * fin, 0],
        [s * fin, -h],
      ]);
    else corteLosa(d, s * fin, -h, h, i ? -1 : 1);
    d.texto(
      s * (ap / 2 + (fin - ap / 2) / 2),
      -h - t * 1.8,
      t,
      lado ? `Losa ${lado.nombre}` : "Losa vecina",
      "centro",
    );
  });
  const yAp = -hMax - Math.max(20, t * 3);
  d.poli("hormigon", [
    [-ap / 2, -(p.izq?.h ?? hMax * 10) / 10],
    [-ap / 2, yAp],
    [ap / 2, yAp],
    [ap / 2, -(p.der?.h ?? hMax * 10) / 10],
  ]);

  const z = -rec - p.diam / 20;
  const barra = (y: number, pata: number): Punto[] => {
    const pts: Punto[] = [
      [a.x0 / 10, y],
      [a.x1 / 10, y],
    ];
    if (a.pataIzq) pts.unshift([a.x0 / 10, y - pata]);
    if (a.pataDer) pts.push([a.x1 / 10, y - pata]);
    return pts;
  };
  const h = Math.min(p.izq?.h ?? Infinity, p.der?.h ?? Infinity) / 10;
  d.poli("armadura", barra(z, h - 2 * rec));

  // Barra adicional, desplegada arriba, con su largo a cada lado.
  const y1 = t * 4;
  d.poli("armadura", barra(y1, t * 1.6));
  d.rotulo(
    0,
    y1 + t * 0.7,
    t,
    `${a.cant} Ø${p.diam} c/${cm(p.sep)}  L = ${(a.largo / 1000).toFixed(2).replace(".", ",")} m`,
    a.pos,
  );
  const yc = yAp - t * 1.8;
  d.cota([a.x0 / 10, yc], [-ap / 2, yc], t * 0.9, entero(-a.x0 - p.apoyo / 2));
  d.cota([ap / 2, yc], [a.x1 / 10, yc], t * 0.9, entero(a.x1 - p.apoyo / 2));
  d.texto(0, yc - t * 1.5, t * 0.9, cm(p.apoyo), "centro");

  // Barras de tramo que llegan arriba: ya están en la planilla de su losa.
  const de = ([p.izq, p.der] as const)
    .filter((l): l is LadoApoyo => !!l?.barra)
    .map(
      (l) =>
        `${l.luz.voladizo ? "Barras del voladizo" : "Levantadas de losa"} ${l.nombre}: Ø${l.barra!.diam} c/${cm(l.barra!.sep)}`,
    );
  de.forEach((s, i) =>
    d.texto(
      -(s.length * t * LETRA) / 2,
      y1 + t * (2.6 + 1.5 * (de.length - 1 - i)),
      t * 0.9,
      s,
    ),
  );
  d.texto(
    a.x0 / 10,
    y1 + t * (3 + 1.5 * de.length),
    t * 1.3,
    `${p.nombre} - CORTE`,
  );
  return d;
}
