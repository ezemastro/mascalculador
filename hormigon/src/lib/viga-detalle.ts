// Detallado de armaduras de una viga y planilla de doblado, a partir de las
// barras adoptadas en la pantalla de resultados y de la envolvente.
// Todo en mm, salvo las posiciones de la envolvente (m).
//
// Criterios (CIRSOC 201-05, caps. 7 y 12):
// - Barras rectas con ganchos a 90° en los extremos; sin barras levantadas a
//   45°: el corte lo toman los estribos, igual que en el cálculo.
// - Inferiores y perchas: corren todo el tramo. En apoyos extremos llegan al
//   fondo del apoyo y doblan a 90°; en apoyos interiores lo cruzan entero.
// - Superiores de apoyo: hasta el punto de momento nulo de la envolvente más
//   máx(d, 12·db, ln/16) (12.12.3), y no menos que ld desde la cara.
// - Largo de corte por el eje de la barra (descuenta los dobleces).
import { designConcreteDetailed } from "./concrete-design";
import { BAR_AREA_MM2, kgPerM } from "./computo";

export const LARGO_COMERCIAL = 12000; // mm

export interface DetalleInput {
  spans: number[]; // m
  supportTypes: string[];
  supportWidths: number[]; // mm
  bw: number;
  h: number;
  cover: number; // recubrimiento usado en el cálculo (d = h − cover)
  rec: number; // recubrimiento libre al estribo
  fc: number;
  fy: number;
  barQty: number[];
  barDiam: number[];
  compBarQty: number[];
  compBarDiam: number[];
  supBarQty: number[];
  supBarDiam: number[];
  designSupportIdx: number[];
  stirrupLegs: number[];
  stirrupDiam: number[];
  stirrupSpacing: number[];
  momentNeg: (x: number) => number;
  supportMuNeg: number[];
  spanVu: number[];
  /** A_s' requerida por tramo (mm²): si es > 0 las perchas trabajan. */
  spanAspReq: number[];
}

export type Forma = "recta" | "L" | "U" | "levantada" | "estribo" | "gancho";

/** Renglón de la planilla de doblado. */
export interface Posicion {
  pos: number;
  diam: number;
  forma: Forma;
  /** Medidas exteriores: a = largo recto (o ancho del estribo), b = gancho
   *  (o alto del estribo). */
  a: number;
  b: number;
  /** Sentido en la viga: ganchos hacia arriba (inferiores) o hacia abajo, y en
   *  qué extremo están. Barras iguales pero espejadas son posiciones distintas. */
  haciaArriba: boolean;
  ganchoIzq: boolean;
  ganchoDer: boolean;
  /** Barra levantada a 45°: largo superior izquierdo, inclinado, inferior,
   *  inclinado y superior derecho (0 donde no se levanta). a = proyección
   *  horizontal total, b = alto exterior. */
  tramos?: [number, number, number, number, number];
  cant: number;
  largo: number; // largo de corte, con empalmes
  empalmes: number;
  lapso: number; // largo de cada empalme
  ubicacion: string[];
}

/** Barra ubicada en la viga, para el dibujo. */
export interface BarraUbicada {
  pos: number;
  tipo: "inf" | "percha" | "apoyo";
  cant: number;
  diam: number;
  x0: number; // mm desde el eje del primer apoyo
  x1: number;
  ganchoIzq: boolean;
  ganchoDer: boolean;
  largo: number;
}

export interface EstribosTramo {
  pos: number;
  cant: number;
  diam: number;
  sep: number; // adoptada en el cálculo
  ramas: number;
  x0: number; // primer estribo
  x1: number; // último estribo
}

export interface SeccionDetalle {
  titulo: string;
  inf: { cant: number; diam: number; capas: number[] };
  sup: { cant: number; diam: number }[];
  supCapas: number[];
  estribo: { diam: number; sep: number; ramas: number } | null;
}

export interface DetalleViga {
  posiciones: Posicion[];
  barras: BarraUbicada[];
  estribos: (EstribosTramo | null)[];
  secciones: SeccionDetalle[];
  ejes: number[]; // mm
  anchos: number[]; // mm (0 en extremos libres)
  x0: number; // extremos del hormigón
  x1: number;
  avisos: string[];
}

export const ceilTo = (v: number, p: number) => Math.ceil(v / p - 1e-6) * p;
export const floorTo = (v: number, p: number) => Math.floor(v / p + 1e-6) * p;
const cm = (v: number) => (v / 10).toFixed(0);

/** Radio interior del doblez del gancho principal (7.2: 6·db hasta Ø25). */
const radio = (db: number) => (db <= 25 ? 3 : 4) * db;
/** Gancho normal a 90°: medida exterior, con cola recta de 12·db. */
export const ganchoExterior = (db: number) =>
  ceilTo(12 * db + radio(db) + db, 10);

/** Largo por el eje de una barra con n dobleces de 90° y medidas exteriores. */
export function largoDoblada(
  a: number,
  b: number,
  n: number,
  db: number,
): number {
  const r = radio(db);
  return a + n * (b - 2 * (r + db) + (Math.PI / 2) * (r + db / 2));
}

/** Estribo cerrado: 3 dobleces a 90° y 2 ganchos a 135° con cola de 10·db. */
export function largoEstribo(a: number, b: number, db: number): number {
  const r = 2 * db;
  return (
    2 * (a + b) -
    8 * (r + db) +
    (3 * (Math.PI / 2) + 2 * ((3 * Math.PI) / 4)) * (r + db / 2) +
    2 * 10 * db
  );
}

/** Rama suelta: recta de alto b con dos ganchos a 135° y cola de 10·db. */
export function largoRama(b: number, db: number): number {
  const r = 2 * db;
  return (
    b - 2 * (r + db) + 2 * ((3 * Math.PI) / 4) * (r + db / 2) + 2 * 10 * db
  );
}

const raizFc = (fc: number) => Math.min(Math.sqrt(fc), 8.3);

/** Longitud de anclaje recta en tracción (12.2.2). */
export function ldTraccion(
  db: number,
  fc: number,
  fy: number,
  superior: boolean,
  favorable: boolean,
): number {
  const k = (favorable ? 12 : 18) / (db <= 16 ? 25 : 20);
  return Math.max(((k * fy * (superior ? 1.3 : 1)) / raizFc(fc)) * db, 300);
}

/** Cantidad de barras por capa, de abajo hacia arriba. */
export function capas(cant: number, db: number, ancho: number): number[] {
  const sep = Math.max(25, db);
  const max = Math.max(2, Math.floor((ancho + sep) / (db + sep)));
  const out: number[] = [];
  for (let n = cant; n > 0; n -= max) out.push(Math.min(n, max));
  return out;
}

export type Sentido = Pick<
  Posicion,
  "haciaArriba" | "ganchoIzq" | "ganchoDer" | "tramos"
>;

/** Planilla de doblado vacía: agrupa en una posición las barras idénticas. */
export function crearPlanilla(avisos: string[]) {
  const posiciones: Posicion[] = [];
  const agregar = (
    diam: number,
    forma: Forma,
    a: number,
    b: number,
    cant: number,
    largoNeto: number,
    lapso: number,
    ubic: string,
    sentido: Sentido = {
      haciaArriba: true,
      ganchoIzq: false,
      ganchoDer: false,
    },
  ): Posicion => {
    let po = posiciones.find(
      (q) =>
        q.diam === diam &&
        q.forma === forma &&
        q.a === a &&
        q.b === b &&
        q.haciaArriba === sentido.haciaArriba &&
        q.ganchoIzq === sentido.ganchoIzq &&
        q.ganchoDer === sentido.ganchoDer &&
        String(q.tramos) === String(sentido.tramos),
    );
    if (!po) {
      const empalmes =
        largoNeto > LARGO_COMERCIAL
          ? Math.ceil((largoNeto - lapso) / (LARGO_COMERCIAL - lapso)) - 1
          : 0;
      po = {
        pos: posiciones.length + 1,
        diam,
        forma,
        a,
        b,
        ...sentido,
        cant: 0,
        largo: ceilTo(largoNeto, 10) + empalmes * lapso,
        empalmes,
        lapso,
        ubicacion: [],
      };
      posiciones.push(po);
      if (empalmes > 0)
        avisos.push(
          `Pos. ${po.pos}: la barra supera los 12 m. Lleva ${empalmes} empalme${empalmes > 1 ? "s" : ""} de ${cm(lapso)} cm (Clase B), ya sumado${empalmes > 1 ? "s" : ""} al largo; ubicalo${empalmes > 1 ? "s" : ""} lejos del momento máximo.`,
        );
    }
    po.cant += cant;
    if (!po.ubicacion.includes(ubic)) po.ubicacion.push(ubic);
    return po;
  };
  return { posiciones, agregar };
}

export function detallarViga(p: DetalleInput): DetalleViga {
  const { bw, h, rec, fc, fy } = p;
  const n = p.spans.length;
  const avisos: string[] = [];
  const ejes = [0];
  for (const s of p.spans) ejes.push(ejes[ejes.length - 1] + s * 1000);
  const libre = (j: number) => p.supportTypes[j] === "free";
  const anchos = ejes.map((_, j) =>
    libre(j) ? 0 : Math.max(0, p.supportWidths[j] ?? 300),
  );
  const xIni = ejes[0] - anchos[0] / 2;
  const xFin = ejes[n] + anchos[n] / 2;
  const d = h - p.cover;
  const ldc = (db: number) =>
    Math.max((0.24 * fy) / raizFc(fc), 0.043 * fy) * db;
  const deDe = (i: number) => p.stirrupDiam[i] || 0;
  const anchoUtil = (i: number) => bw - 2 * rec - 2 * deDe(i);

  const barras: BarraUbicada[] = [];

  const { posiciones, agregar } = crearPlanilla(avisos);

  const longitudinal = (
    tipo: BarraUbicada["tipo"],
    cant: number,
    diam: number,
    x0: number,
    x1: number,
    gi: boolean,
    gd: boolean,
    superior: boolean,
    ubic: string,
  ) => {
    const a = floorTo(x1 - x0, 10);
    if (a <= 0) return;
    const ng = (gi ? 1 : 0) + (gd ? 1 : 0);
    const b = ng ? ganchoExterior(diam) : 0;
    if (ng && b > h - 2 * rec)
      avisos.push(
        `${ubic}: el gancho de Ø${diam} mide ${cm(b)} cm y no entra en la altura de la viga.`,
      );
    const lapso = ceilTo(1.3 * ldTraccion(diam, fc, fy, superior, true), 50);
    const po = agregar(
      diam,
      ng === 2 ? "U" : ng === 1 ? "L" : "recta",
      a,
      b,
      cant,
      largoDoblada(a, b, ng, diam),
      lapso,
      ubic,
      {
        haciaArriba: ng === 0 || tipo === "inf",
        ganchoIzq: gi,
        ganchoDer: gd,
      },
    );
    barras.push({
      pos: po.pos,
      tipo,
      cant,
      diam,
      x0,
      x1: x0 + a,
      ganchoIzq: gi,
      ganchoDer: gd,
      largo: po.largo,
    });
  };

  /** Extremo de una barra que corre hasta el apoyo j, viniendo del lado
   *  `lado` (+1: la barra está a la derecha del apoyo). */
  const extremo = (
    j: number,
    lado: 1 | -1,
    minimo: number,
  ): { x: number; gancho: boolean } => {
    const esExtremo = j === 0 || j === n;
    if (libre(j)) return { x: ejes[j] + lado * rec, gancho: false };
    if (esExtremo)
      return { x: ejes[j] - lado * (anchos[j] / 2 - rec), gancho: true };
    const cara = ejes[j] + (lado * anchos[j]) / 2;
    return { x: cara - lado * Math.max(anchos[j], minimo), gancho: false };
  };

  // Compresión exigida a la armadura inferior en cada apoyo (doble armadura).
  const disApoyo = ejes.map((_, j) =>
    p.designSupportIdx.includes(j)
      ? designConcreteDetailed({
          bw,
          h,
          d: 0,
          dp: 0,
          cover: p.cover,
          fc,
          fy,
          Mu: p.supportMuNeg[j],
          Vu: 0,
          qu: 0,
          c: anchos[j],
          directSupport: true,
          As: 0,
          Av: 0,
          nLegs: 0,
          s: 0,
        })
      : null,
  );

  /** Altura útil real: al baricentro de las barras, con capas a 25 mm. */
  const alturaReal = (diams: number[], cps: number[], i: number): number => {
    const dMax = Math.max(0, ...diams);
    let k = 0;
    let sA = 0;
    let sAy = 0;
    cps.forEach((nc, c) => {
      for (const db of diams.slice(k, k + nc)) {
        sA += db * db;
        sAy += db * db * (rec + deDe(i) + c * (dMax + 25) + db / 2);
      }
      k += nc;
    });
    return sA > 0 ? h - sAy / sA : d;
  };
  const alturas: { donde: string; d: number }[] = [];
  const avisarAltura = (donde: string, dReal: number) => {
    if (dReal < 0.98 * d) alturas.push({ donde, d: dReal });
  };

  // ---- Inferiores ----
  for (let i = 0; i < n; i++) {
    const cant = Math.round(p.barQty[i] || 0);
    const db = p.barDiam[i] || 0;
    if (cant <= 0 || !db) continue;
    const min = (j: number) =>
      Math.max(150, disApoyo[j]?.AspReq ? ceilTo(ldc(db), 10) : 0);
    const a = extremo(i, 1, min(i));
    const b = extremo(i + 1, -1, min(i + 1));
    longitudinal(
      "inf",
      cant,
      db,
      a.x,
      b.x,
      a.gancho,
      b.gancho,
      false,
      `Inferior tramo ${i + 1}`,
    );
    const util = anchoUtil(i);
    const cp = capas(cant, db, util);
    if (cp.length > 1)
      avisos.push(
        `Tramo ${i + 1}: los ${cant} Ø${db} inferiores no entran en una capa; van en ${cp.length}.`,
      );
    avisarAltura(
      `Tramo ${i + 1}`,
      alturaReal(Array<number>(cant).fill(db), cp, i),
    );
    // Anclaje en los apoyos interiores (12.11.3): ld ≤ Mn/Vu + la.
    const As = cant * (BAR_AREA_MM2[db] ?? 0);
    const interior = [i, i + 1].some((j) => j > 0 && j < n);
    if (interior && p.spanVu[i] > 0) {
      const sepLibre = cp[0] > 1 ? (util - cp[0] * db) / (cp[0] - 1) : util;
      const ld = ldTraccion(
        db,
        fc,
        fy,
        false,
        sepLibre >= db - 1e-6 && rec + deDe(i) >= db,
      );
      const Mn = As * fy * (d - (As * fy) / (1.7 * fc * bw)); // N·mm
      const disp = Mn / (p.spanVu[i] * 1000) + Math.max(d, 12 * db);
      if (ld > disp)
        avisos.push(
          `Tramo ${i + 1}: Ø${db} inferior es grueso para el corte en el apoyo interior (ld = ${cm(ld)} cm > ${cm(disp)} cm, art. 12.11.3). Conviene usar más barras de menor diámetro.`,
        );
    }
  }

  // ---- Perchas / superiores de tramo ----
  for (let i = 0; i < n; i++) {
    const cant = Math.round(p.compBarQty[i] || 0);
    const db = p.compBarDiam[i] || 0;
    if (cant <= 0 || !db) continue;
    const a = extremo(i, 1, 150);
    const b = extremo(i + 1, -1, 150);
    longitudinal(
      "percha",
      cant,
      db,
      a.x,
      b.x,
      a.gancho,
      b.gancho,
      true,
      `Superior tramo ${i + 1}`,
    );
    const s = p.stirrupSpacing[i] || 0;
    const sMaxComp = Math.min(16 * db, 48 * deDe(i), bw, h);
    if ((p.spanAspReq[i] ?? 0) > 0 && s > sMaxComp)
      avisos.push(
        `Tramo ${i + 1}: las barras superiores trabajan a compresión y piden estribos cada ${cm(sMaxComp)} cm o menos (art. 7.10.5).`,
      );
  }

  // ---- Superiores de apoyo ----
  for (const j of p.designSupportIdx) {
    const cant = Math.round(p.supBarQty[j] || 0);
    const db = p.supBarDiam[j] || 0;
    const ubic = `Superior apoyo ${j + 1}`;
    if (cant <= 0 || !db) {
      avisos.push(
        `Apoyo ${j + 1}: tiene momento negativo y no hay armadura superior adoptada.`,
      );
      continue;
    }
    const de = deDe(Math.min(j, n - 1));
    const superior = h - rec - de - db > 300;
    const ld = ldTraccion(db, fc, fy, superior, rec + de >= db);
    const Mpico = p.supportMuNeg[j];

    const haciaLado = (lado: 1 | -1): { x: number; gancho: boolean } => {
      const tramo = lado > 0 ? j : j - 1;
      const lejos = j + lado;
      if (tramo < 0 || tramo >= n) {
        // Apoyo extremo: ancla con gancho en el fondo del apoyo.
        const dis = disApoyo[j];
        const As = cant * (BAR_AREA_MM2[db] ?? 0);
        const uso = dis && As > 0 ? Math.min(1, dis.AsReq / As) : 1;
        const ldh = Math.max(
          ((0.24 * fy) / raizFc(fc)) * db * uso,
          8 * db,
          150,
        );
        const disp = anchos[j] - rec;
        if (disp < ldh)
          avisos.push(
            `Apoyo ${j + 1}: el gancho de Ø${db} necesita ${cm(ceilTo(ldh, 10))} cm de anclaje y el apoyo da ${cm(disp)} cm (art. 12.5). Usá barras más finas o un apoyo más ancho.`,
          );
        return { x: ejes[j] + lado * (anchos[j] / 2 - rec), gancho: true };
      }
      if (libre(lejos)) return { x: ejes[lejos] - lado * rec, gancho: true };
      const cara = ejes[j] + (lado * anchos[j]) / 2;
      const caraLejos = ejes[lejos] - (lado * anchos[lejos]) / 2;
      const ln = Math.abs(caraLejos - cara);
      // Punto de momento negativo nulo, saliendo desde el apoyo.
      let x = ejes[j];
      while (
        (ejes[lejos] - x) * lado > 0 &&
        p.momentNeg(x / 1000) > Math.max(0.0005 * Mpico, 0.001)
      )
        x += lado * 10;
      const corte = x + lado * Math.max(d, 12 * db, ln / 16);
      const desdeCara = ceilTo(Math.max((corte - cara) * lado, ld), 50);
      if (desdeCara >= ln) {
        const e = extremo(lejos, -lado as 1 | -1, 150);
        return e;
      }
      return { x: cara + lado * desdeCara, gancho: false };
    };
    const izq = haciaLado(-1);
    const der = haciaLado(1);
    longitudinal(
      "apoyo",
      cant,
      db,
      izq.x,
      der.x,
      izq.gancho,
      der.gancho,
      superior,
      ubic,
    );
  }

  // ---- Estribos ----
  const estribos = p.spans.map((_, i): EstribosTramo | null => {
    const db = deDe(i);
    const sep = p.stirrupSpacing[i] || 0;
    const ramas = Math.round(p.stirrupLegs[i] || 0);
    if (!db || sep <= 0 || ramas < 2) {
      avisos.push(
        `Tramo ${i + 1}: faltan datos de estribos (mínimo 2 ramas); no entran en la planilla.`,
      );
      return null;
    }
    const borde = (j: number) => (libre(j) ? rec + db / 2 : anchos[j] / 2 + 50);
    const x0 = ejes[i] + borde(i);
    const x1 = ejes[i + 1] - borde(i + 1);
    if (x1 <= x0) return null;
    const cant = Math.ceil((x1 - x0) / sep - 1e-6) + 1;
    const a = bw - 2 * rec;
    const b = h - 2 * rec;
    const po = agregar(
      db,
      "estribo",
      a,
      b,
      cant,
      largoEstribo(a, b, db),
      0,
      `Estribos tramo ${i + 1}`,
    );
    return { pos: po.pos, cant, diam: db, sep, ramas, x0, x1 };
  });
  estribos.forEach((e, i) => {
    if (!e || e.ramas <= 2) return;
    const b = h - 2 * rec;
    agregar(
      e.diam,
      "gancho",
      0,
      b,
      e.cant * (e.ramas - 2),
      largoRama(b, e.diam),
      0,
      `Ramas interiores tramo ${i + 1}`,
    );
  });

  if (
    ejes.some(
      (_, j) => !libre(j) && (j === 0 || j === n) && anchos[j] - rec < 150,
    )
  )
    avisos.push(
      "En un apoyo extremo las barras entran menos de 15 cm (art. 12.11.1): revisá el ancho de apoyo.",
    );
  if (d > 900)
    avisos.push(
      "La viga tiene más de 90 cm de altura útil: lleva armadura de piel en las caras (art. 10.6.7), que no está en esta planilla.",
    );

  // ---- Secciones ----
  const est = (i: number) => {
    const e = estribos[i];
    return e ? { diam: e.diam, sep: e.sep, ramas: e.ramas } : null;
  };
  const secciones: SeccionDetalle[] = [];
  const infDe = (i: number) => {
    const cant = Math.round(p.barQty[i] || 0);
    const diam = p.barDiam[i] || 0;
    return { cant, diam, capas: capas(cant, diam, anchoUtil(i)) };
  };
  const perchaDe = (i: number) => ({
    cant: Math.round(p.compBarQty[i] || 0),
    diam: p.compBarDiam[i] || 0,
  });
  for (let i = 0; i < n; i++) {
    const s = perchaDe(i);
    secciones.push({
      titulo: `Tramo ${i + 1}`,
      inf: infDe(i),
      sup: [s],
      supCapas: capas(s.cant, s.diam, anchoUtil(i)),
      estribo: est(i),
    });
  }
  for (const j of p.designSupportIdx) {
    const i = Math.min(j, n - 1);
    const s = perchaDe(i);
    const ap = {
      cant: Math.round(p.supBarQty[j] || 0),
      diam: p.supBarDiam[j] || 0,
    };
    const cp = capas(s.cant + ap.cant, Math.max(s.diam, ap.diam), anchoUtil(i));
    if (cp.length > 1)
      avisos.push(
        `Apoyo ${j + 1}: las barras superiores (${ap.cant} Ø${ap.diam} + ${s.cant} Ø${s.diam}) no entran en una capa; van en ${cp.length}.`,
      );
    avisarAltura(
      `Apoyo ${j + 1}`,
      alturaReal(
        [
          ...Array<number>(s.cant).fill(s.diam),
          ...Array<number>(ap.cant).fill(ap.diam),
        ],
        cp,
        i,
      ),
    );
    secciones.push({
      titulo: `Apoyo ${j + 1}`,
      inf: infDe(i),
      sup: [s, ap],
      supCapas: cp,
      estribo: est(i),
    });
  }

  if (alturas.length > 0) {
    const peor = Math.min(...alturas.map((a) => a.d));
    avisos.unshift(
      `La altura útil real es menor que la del cálculo (${(d / 10).toFixed(1)} cm): ${alturas.map((a) => `${a.donde}, ${(a.d / 10).toFixed(1)} cm`).join("; ")}. Para cubrir el peor caso, cargá ${(Math.ceil((h - peor) / 5) / 2).toFixed(1)} cm de recubrimiento en los datos de la viga y volvé a verificar.`,
    );
  }

  return {
    posiciones,
    barras,
    estribos,
    secciones,
    ejes,
    anchos,
    x0: xIni,
    x1: xFin,
    avisos,
  };
}

export interface ResumenAcero {
  diam: number;
  metros: number;
  kg: number;
  barras12: number; // barras comerciales de 12 m
}

/** Total por diámetro y barras de 12 m a comprar, acomodando los cortes. */
export function resumenAcero(
  posiciones: Posicion[],
  iguales: number,
): ResumenAcero[] {
  const out: ResumenAcero[] = [];
  const diams = [...new Set(posiciones.map((q) => q.diam))].sort(
    (a, b) => a - b,
  );
  for (const diam of diams) {
    const piezas = new Map<number, number>();
    const sumar = (l: number, c: number) =>
      piezas.set(l, (piezas.get(l) ?? 0) + c);
    let mm = 0;
    for (const q of posiciones) {
      if (q.diam !== diam) continue;
      const c = q.cant * iguales;
      mm += c * q.largo;
      if (q.empalmes > 0) sumar(LARGO_COMERCIAL, c * q.empalmes);
      sumar(q.largo - q.empalmes * LARGO_COMERCIAL, c);
    }
    const largos = [...piezas.keys()]
      .filter((l) => l > 0)
      .sort((a, b) => b - a);
    let barras12 = 0;
    while (largos.some((l) => (piezas.get(l) ?? 0) > 0)) {
      let resto = LARGO_COMERCIAL;
      // Patrón de corte de una barra: siempre la pieza más larga que entre.
      const patron: [number, number][] = [];
      for (const l of largos) {
        const c = Math.min(piezas.get(l) ?? 0, Math.floor(resto / l));
        if (c > 0) {
          patron.push([l, c]);
          resto -= c * l;
        }
      }
      if (!patron.length) break;
      const veces = Math.min(
        ...patron.map(([l, c]) => Math.floor((piezas.get(l) ?? 0) / c)),
      );
      for (const [l, c] of patron)
        piezas.set(l, (piezas.get(l) ?? 0) - c * veces);
      barras12 += veces;
    }
    out.push({
      diam,
      metros: mm / 1000,
      kg: (mm / 1000) * kgPerM(diam),
      barras12,
    });
  }
  return out;
}
