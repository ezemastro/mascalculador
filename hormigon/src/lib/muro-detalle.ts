// Detallado de un muro o tabique con zapata corrida (contención y submuración).
// Todo en mm. El dibujo es ilustrativo: un corte típico y un tramo; la planilla
// se arma para el largo indicado.
//
// Criterios (CIRSOC 201-05):
// - Verticales por fuera de las horizontales, como las toma el cálculo.
// - Contención: esperas desde la zapata con pata a 90° y empalme Clase B
//   (1,3·ld) arriba de la zapata.
// - Submuración: se hormigona de arriba hacia abajo, así que las verticales se
//   empalman en la junta de cada etapa de excavación.
// - Las barras de cada faja reemplazan ahí a la horizontal mínima.
import type { DetalleMuroOpciones } from "@mascalculador/shared";
import type { MuroInput, MuroResult } from "./muro-calc";
import type { SubmuracionInput, SubmuracionResult } from "./submuracion-calc";
import type { DisenoResult, DisenoSubmuracion } from "./submuracion-diseno";
import { Dibujo } from "./dibujo";
import { columnaRotulos, zigzag, type Etiqueta } from "./dibujo-util";
import type { Punto } from "./dxf";
import {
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
import { cm, num } from "./viga-dibujo";

export const NOTA_MURO =
  "Medidas exteriores en cm; largo de corte por el eje de la barra. Los dibujos son ilustrativos de un tramo; las cantidades corresponden al largo indicado. En las barras verticales con doblez, la pata es el extremo izquierdo de la planilla. Estribos y ramas con ganchos a 135° y cola de 10·Ø. No incluye la armadura de las losas.";

export const LARGO_DEF = 10000;

interface Malla {
  diam: number;
  sep: number;
}
type Cara = "suelo" | "libre";
const CARAS = ["suelo", "libre"] as const;

export interface MuroDetalleInput {
  submuracion: boolean;
  H: number;
  e: number;
  rec: number;
  B: number;
  Hz: number;
  recZ: number;
  /** El tabique va contra el borde de la zapata del lado del suelo. */
  borde: boolean;
  fc: number;
  fy: number;
  largo: number;
  batache: number;
  vert: Record<Cara, Malla>;
  horiz: Record<Cara, Malla>;
  /** Acero requerido / adoptado al pie de la cara del suelo; 0 si el pie es
   *  una articulación. */
  usoPie: number;
  /** Espesor de la losa que apoya en la cabeza (0 = no hay). */
  losa: number;
  trans: Malla & { uso: number };
  /** Transversales de arriba, por el talón; null si no hacen falta. */
  transSup: (Malla & { uso: number }) | null;
  longInf: Malla;
  longSup: Malla | null;
  estribo: (Malla & { ramas: number }) | null;
  /** Profundidades desde el coronamiento. */
  fajas: {
    fila: number;
    z: number;
    alto: number;
    cant: number;
    diam: number;
  }[];
  anclajes: { z: number; alpha: number }[];
  placa: number;
  losas: number[];
  juntas: number[];
  /** Avisos propios del cálculo de origen. */
  previos: string[];
}

export interface TramoVertical {
  pos: number;
  cara: Cara;
  diam: number;
  sep: number;
  largo: number;
  z0: number; // desde el fondo de la zapata
  z1: number;
  pata: number;
  /** Gancho arriba, hacia la losa. */
  gancho: number;
  espera: boolean;
}

export interface DetalleMuro {
  posiciones: Posicion[];
  vert: TramoVertical[];
  horiz: Record<Cara, { pos: number; niveles: number[] }>;
  fajas: { pos: number; niveles: number[]; z: number; cant: number }[];
  trans: { pos: number; ganchos: [boolean, boolean]; gancho: number };
  transSup: DetalleMuro["trans"] | null;
  longInf: { pos: number; xs: number[]; z: number };
  longSup: { pos: number; xs: number[]; z: number } | null;
  estribo: { pos: number } | null;
  zPata: number;
  avisos: string[];
}

/** Posición del tabique sobre la zapata. */
const xMuro = (p: MuroDetalleInput) => (p.borde ? 0 : (p.B - p.e) / 2);

/** Reparte barras entre a y b con separación no mayor que `sep`. */
function repartir(a: number, b: number, sep: number): number[] {
  if (b <= a || sep <= 0) return [];
  const n = Math.ceil((b - a) / sep - 1e-6);
  return Array.from({ length: n + 1 }, (_, i) => a + (i * (b - a)) / n);
}

export function detallarMuro(p: MuroDetalleInput): DetalleMuro {
  const { H, e, rec, B, Hz, recZ, fc, fy, largo } = p;
  const avisos = [...p.previos];
  const { posiciones, agregar } = crearPlanilla(avisos);
  const zTope = Hz + H - rec;
  const xm = xMuro(p);
  const ldh = (db: number, uso: number) =>
    Math.max(((0.24 * fy) / Math.sqrt(fc)) * db * uso, 8 * db, 150);
  const lapsoB = (q: Malla, r: number, superior: boolean) =>
    ceilTo(
      1.3 *
        ldTraccion(
          q.diam,
          fc,
          fy,
          superior,
          q.sep >= 3 * q.diam && r >= q.diam,
        ),
      50,
    );

  // ---- Zapata ----
  const disponible: [number, number] = p.borde
    ? [e - recZ, B - e - recZ]
    : [xm - recZ, xm - recZ];
  const aT = floorTo(B - 2 * recZ, 10);
  const nLargo = (sep: number, r: number) => repartir(r, largo - r, sep).length;
  /** Transversales de lado a lado, con gancho donde no anclan rectas. */
  const transversal = (
    q: Malla & { uso: number },
    disp: [number, number],
    arriba: boolean,
  ): DetalleMuro["trans"] => {
    const nombre = arriba ? "transversales superiores" : "transversales";
    const favorable = q.sep >= 3 * q.diam && recZ >= q.diam;
    const uso = Math.min(q.uso, 1);
    // Barra "superior": más de 30 cm de hormigón fresco por debajo.
    const superior = arriba && Hz - recZ - q.diam > 300;
    const ld = Math.max(
      ldTraccion(q.diam, fc, fy, superior, favorable) * uso,
      300,
    );
    const ganchos = disp.map((v) => v < ld) as [boolean, boolean];
    const nG = ganchos.filter(Boolean).length;
    const bT = nG ? ganchoExterior(q.diam) : 0;
    if (nG) {
      const corto = Math.min(...disp.filter((_, i) => ganchos[i]));
      const pide = ldh(q.diam, uso);
      if (corto < pide)
        avisos.push(
          `Zapata: las ${nombre} Ø${q.diam} no anclan ni con gancho. Necesitan ${cm(ceilTo(pide, 10))} cm y hay ${cm(Math.max(corto, 0))} cm. Usá barras más finas.`,
        );
      if (bT > Hz - 2 * recZ)
        avisos.push(
          `Zapata: el gancho de Ø${q.diam} mide ${cm(bT)} cm y no entra en la altura de ${cm(Hz)} cm.`,
        );
    }
    const { pos } = agregar(
      q.diam,
      nG === 2 ? "U" : nG === 1 ? "L" : "recta",
      aT,
      bT,
      nLargo(q.sep, recZ),
      largoDoblada(aT, bT, nG, q.diam),
      0,
      `Zapata: ${nombre}`,
      { haciaArriba: !arriba, ganchoIzq: ganchos[0], ganchoDer: ganchos[1] },
    );
    return { pos, ganchos, gancho: bT };
  };
  const trans = transversal(p.trans, disponible, false);
  // La de arriba tira en la cara del tabique del lado del talón.
  const transSup =
    p.transSup && transversal(p.transSup, [xm - recZ, B - xm - recZ], true);

  /** Barras a lo largo del muro: corridas o cortadas por batache. */
  const corridas = (
    q: Malla,
    cant: number,
    r: number,
    superior: boolean,
    ubic: string,
  ) => {
    const lapso = lapsoB(q, r, superior);
    const porBatache = p.batache > 0 && p.batache < largo;
    const n = porBatache ? Math.ceil(largo / p.batache - 1e-6) : 1;
    const a = porBatache
      ? ceilTo(p.batache + lapso, 10)
      : floorTo(largo - 2 * r, 10);
    return agregar(q.diam, "recta", a, 0, cant * n, a, lapso, ubic).pos;
  };
  const zBase = recZ + Math.max(p.trans.diam, p.estribo?.diam ?? 0);
  const deZ = p.estribo?.diam ?? 0;
  const xsZ = (q: Malla) =>
    repartir(recZ + deZ + q.diam / 2, B - recZ - deZ - q.diam / 2, q.sep);
  const xsInf = xsZ(p.longInf);
  const longInf = {
    pos: corridas(
      p.longInf,
      xsInf.length,
      recZ,
      false,
      "Zapata: longitudinales inferiores",
    ),
    xs: xsInf,
    z: zBase + p.longInf.diam / 2,
  };
  let longSup: DetalleMuro["longSup"] = null;
  if (p.longSup) {
    const xs = xsZ(p.longSup);
    longSup = {
      pos: corridas(
        p.longSup,
        xs.length,
        recZ,
        true,
        "Zapata: longitudinales superiores",
      ),
      xs,
      z: Hz - recZ - Math.max(deZ, p.transSup?.diam ?? 0) - p.longSup.diam / 2,
    };
  }
  let estribo: DetalleMuro["estribo"] = null;
  if (p.estribo) {
    const [a, b] = [floorTo(B - 2 * recZ, 10), Hz - 2 * recZ];
    const n = nLargo(p.estribo.sep, recZ);
    estribo = agregar(
      p.estribo.diam,
      "estribo",
      a,
      b,
      n,
      largoEstribo(a, b, p.estribo.diam),
      0,
      "Zapata: estribos",
    );
    if (p.estribo.ramas > 2)
      agregar(
        p.estribo.diam,
        "gancho",
        0,
        b,
        n * (p.estribo.ramas - 2),
        largoRama(b, p.estribo.diam),
        0,
        "Zapata: ramas interiores",
      );
  }

  // ---- Verticales ----
  const zPata = zBase + p.longInf.diam;
  const vert: TramoVertical[] = [];
  const vertical = (
    cara: Cara,
    z0: number,
    z1: number,
    pata: boolean,
    gancho: boolean,
    espera: boolean,
    ubic: string,
  ) => {
    const q = p.vert[cara];
    const a = floorTo(z1 - z0, 10);
    const b = pata || gancho ? ganchoExterior(q.diam) : 0;
    const n = (pata ? 1 : 0) + (gancho ? 1 : 0);
    const po = agregar(
      q.diam,
      n === 2 ? "U" : n === 1 ? "L" : "recta",
      a,
      b,
      nLargo(q.sep, rec),
      largoDoblada(a, b, n, q.diam),
      lapsoB(q, rec, false),
      ubic,
      { haciaArriba: true, ganchoIzq: pata, ganchoDer: gancho },
    );
    vert.push({
      pos: po.pos,
      cara,
      diam: q.diam,
      sep: q.sep,
      largo: po.largo,
      z0,
      z1: z0 + a,
      pata: pata ? b : 0,
      gancho: gancho ? b : 0,
      espera,
    });
  };
  const nombreCara = {
    suelo: "cara del suelo",
    libre: p.submuracion ? "cara de excavación" : "cara libre",
  };
  for (const cara of CARAS) {
    const q = p.vert[cara];
    const lapso = lapsoB(q, rec, false);
    if (p.submuracion) {
      const cortes = [...p.juntas, H];
      let desde = rec;
      cortes.forEach((z, i) => {
        const ultimo = i === cortes.length - 1;
        const ubic = `Verticales, ${nombreCara[cara]}${cortes.length > 1 ? `: etapa ${i + 1}` : ""}`;
        vertical(
          cara,
          ultimo ? zPata : Hz + H - z - lapso,
          Hz + H - desde,
          ultimo,
          false,
          false,
          ubic,
        );
        desde = z;
      });
    } else {
      vertical(
        cara,
        zPata,
        ceilTo(Hz + lapso - zPata, 10) + zPata,
        true,
        false,
        true,
        `Esperas, ${nombreCara[cara]}`,
      );
      vertical(
        cara,
        Hz,
        zTope,
        false,
        cara === "suelo" && p.losa > 0,
        false,
        `Verticales, ${nombreCara[cara]}`,
      );
    }
    const pide = ldh(q.diam, Math.min(p.usoPie, 1));
    if (cara === "suelo" && p.usoPie > 0 && Hz - zPata < pide)
      avisos.push(
        `Pie del tabique: las barras Ø${q.diam} de la cara del suelo necesitan ${cm(ceilTo(pide, 10))} cm para anclar en la zapata y hay ${cm(Hz - zPata)} cm. Usá barras más finas o una zapata más alta.`,
      );
  }

  // ---- Horizontales y fajas ----
  const [zh0, zh1] = [Hz + 50, zTope];
  const tramosFaja = p.fajas.map((f): [number, number] => {
    const zc = Hz + H - f.z;
    return [Math.max(zc - f.alto / 2, zh0), Math.min(zc + f.alto / 2, zh1)];
  });
  const horiz = {} as DetalleMuro["horiz"];
  for (const cara of CARAS) {
    const q = p.horiz[cara];
    const niveles = repartir(zh0, zh1, q.sep).filter(
      (z) => !tramosFaja.some(([a, b]) => z > a - 1 && z < b + 1),
    );
    horiz[cara] = {
      niveles,
      pos: niveles.length
        ? corridas(
            q,
            niveles.length,
            rec,
            true,
            `Horizontales, ${nombreCara[cara]}`,
          )
        : 0,
    };
  }
  const fajas = p.fajas.map((f, i) => {
    const [a, b] = tramosFaja[i];
    const sep = f.cant > 1 ? (b - a) / (f.cant - 1) : 0;
    return {
      z: f.z,
      cant: f.cant,
      niveles: Array.from({ length: f.cant }, (_, k) => a + k * sep),
      pos: corridas(
        { diam: f.diam, sep },
        2 * f.cant,
        rec,
        true,
        `Faja de anclajes F${f.fila}`,
      ),
    };
  });
  if (p.submuracion && p.batache <= 0)
    avisos.push(
      "Las horizontales están contadas corridas. Si hormigonás por bataches, poné su ancho para sumar los empalmes de cada junta.",
    );
  return {
    posiciones,
    vert,
    horiz,
    fajas,
    trans,
    transSup,
    longInf,
    longSup,
    estribo: estribo && { pos: estribo.pos },
    zPata,
    avisos: [...new Set(avisos)],
  };
}

// ---------------------------------------------------------------------------
// Datos desde cada módulo
// ---------------------------------------------------------------------------

export function datosMuro(
  i: MuroInput,
  r: MuroResult,
  o: DetalleMuroOpciones,
): MuroDetalleInput {
  const mm = (m: number) => Math.round(m * 1000);
  const m = (s: { diam: number; sep: number }): Malla => ({
    diam: s.diam,
    sep: s.sep * 10,
  });
  const conLosa = i.con_losa !== false;
  const borde = i.tipo_zapata === "excentrica";
  const pie = conLosa ? r.M_u_nudo > 0 : true;
  return {
    submuracion: false,
    H: mm(i.H),
    e: mm(i.e_muro),
    rec: i.rec_muro,
    B: mm(i.B_zap),
    Hz: mm(i.H_zap),
    recZ: i.rec_zap,
    borde,
    fc: i.fc,
    fy: i.fy,
    largo: o.largo ?? LARGO_DEF,
    batache: 0,
    vert: { suelo: m(r.vertInt), libre: m(r.vertExt) },
    horiz: { suelo: m(r.horizInt), libre: m(r.horizExt) },
    usoPie: pie ? r.As_req / Math.max(r.vertInt.asProv, 1e-6) : 0,
    losa: conLosa ? mm(i.e_losa) : 0,
    trans: {
      ...m(r.trans),
      uso: r.As_trans_req / Math.max(r.trans.asProv, 1e-6),
    },
    longInf: m(r.longInf),
    transSup: r.transSup && {
      ...m(r.transSup),
      uso:
        r.As_talon_req /
        Math.max(r.As_talon_estribos + r.transSup.asProv, 1e-6),
    },
    longSup: m(r.longSup),
    estribo: { ...m(r.estribo), ramas: r.estribo.legs ?? 2 },
    fajas: [],
    anclajes: [],
    placa: 0,
    losas: [],
    juntas: [],
    previos: [],
  };
}

export function datosSubmuracion(
  i: SubmuracionInput,
  r: SubmuracionResult,
  D: DisenoSubmuracion,
  dis: DisenoResult,
  o: DetalleMuroOpciones,
): MuroDetalleInput {
  const mm = (m: number) => Math.round(m * 1000);
  const m = (s: { diam: number; sep: number }): Malla => ({
    diam: s.diam,
    sep: s.sep * 10,
  });
  const juntas =
    o.porEtapas === false
      ? []
      : [...i.anclajes]
          .map((a) => a.z + i.sobreexc)
          .sort((a, b) => a - b)
          .filter((z) => z < i.H - 0.3)
          .map(mm);
  return {
    submuracion: true,
    H: mm(i.H),
    e: mm(D.e),
    rec: D.rec,
    B: mm(D.B),
    Hz: mm(D.Hz),
    recZ: 50,
    borde: true,
    fc: D.fc,
    fy: D.fy,
    largo: o.largo ?? mm(D.largo),
    batache: o.batache ?? 0,
    vert: { suelo: m(dis.caraSuelo.barras), libre: m(dis.caraExc.barras) },
    horiz: { suelo: m(dis.horizontal), libre: m(dis.horizontal) },
    usoPie: 0,
    losa: 0,
    trans: {
      ...m(dis.zapata.barras),
      uso: dis.zapata.AsReq / Math.max(dis.zapata.barras.asProv, 1e-6),
    },
    transSup: null,
    longInf: { diam: 10, sep: 200 },
    longSup: null,
    estribo: null,
    fajas: dis.fajas.map((f) => ({
      fila: f.fila,
      z: mm(f.z),
      alto: mm(D.fajaH),
      cant: f.nBarras,
      diam: f.diam,
    })),
    anclajes: r.tiros.map((t) => ({ z: mm(t.z), alpha: t.alpha })),
    placa: D.placa * 10,
    losas: i.losas.map(mm),
    juntas,
    previos: [],
  };
}

// ---------------------------------------------------------------------------
// Dibujos (cm)
// ---------------------------------------------------------------------------

const texV = (v: TramoVertical) =>
  `Ø${v.diam} c/${cm(v.sep)}  L = ${num(v.largo / 1000)} m`;

export function dibujarMuroCorte(
  p: MuroDetalleInput,
  det: DetalleMuro,
  titulo: string,
  tFijo?: number,
): Dibujo {
  const d = new Dibujo();
  const [H, e, B, Hz, rec, recZ, xm] = [
    p.H,
    p.e,
    p.B,
    p.Hz,
    p.rec,
    p.recZ,
    xMuro(p),
  ].map((v) => v / 10);
  const t = tFijo ?? Math.max(H + Hz, B) / 48;
  const top = Hz + H;

  // Hormigón.
  d.rect("hormigon", 0, 0, B, Hz);
  d.poli("hormigon", [
    [xm, Hz],
    [xm, top],
    [xm + e, top],
    [xm + e, Hz],
  ]);
  const alas = Math.max(e * 1.5, 45);
  const losa = (z: number, h: number) => {
    for (const y of [z, z - h])
      d.poli("cotas", [
        [xm + e, y],
        [xm + e + alas, y],
      ]);
    zigzag(d, [xm + e + alas, z - h], [xm + e + alas, z], t * 0.4);
  };
  if (p.losa) losa(top, p.losa / 10);
  for (const z of p.losas) losa(top - z / 10 + 10, 20);

  // Terreno del lado del suelo.
  const tierra = xm - Math.max(alas, t * 4);
  d.poli("cotas", [
    [tierra, top - t * 0.4],
    [xm, top - t * 0.4],
  ]);
  for (let i = 0; i < 4; i++) {
    const x = tierra + ((xm - tierra) * (i + 0.5)) / 4;
    d.poli("cotas", [
      [x, top - t * 0.4],
      [x - t * 0.6, top - t],
    ]);
  }

  // Anclajes y placas.
  for (const q of p.anclajes) {
    const z = top - q.z / 10;
    const pl = p.placa / 20;
    const g = Math.tan((q.alpha * Math.PI) / 180);
    const x0 = xm - alas * 1.3;
    d.poli("estribos", [
      [xm + e + t * 0.5, z + (e / 2 + t * 0.5) * g],
      [x0, z - (xm + e / 2 - x0) * g],
    ]);
    d.rect("hormigon", xm + e, z - pl, t * 0.4, 2 * pl);
  }
  for (const z of p.juntas)
    d.poli("cotas", [
      [xm, top - z / 10],
      [xm + e, top - z / 10],
    ]);

  // Verticales.
  const xBarra = (v: TramoVertical) => {
    const s = v.cara === "suelo" ? 1 : -1;
    const x = v.cara === "suelo" ? xm + rec : xm + e - rec;
    // La espera y la barra empalmada van una al lado de la otra.
    const i = det.vert.filter((q) => q.cara === v.cara).indexOf(v);
    const corr = v.espera || (p.submuracion && i % 2 === 1);
    return x + s * (v.diam / 20 + (corr ? Math.max(v.diam / 10, t * 0.22) : 0));
  };
  const izq: Etiqueta[] = [];
  const der: Etiqueta[] = [];
  for (const v of det.vert) {
    const x = xBarra(v);
    const [z0, z1] = [v.z0 / 10, v.z1 / 10];
    const pts: Punto[] = [
      [x, z0],
      [x, z1],
    ];
    if (v.pata) {
      // La cara del suelo dobla hacia la puntera, que es donde sigue el tiro.
      const aDer = v.cara === "suelo" || x - v.pata / 10 < recZ;
      pts.unshift([x + ((aDer ? 1 : -1) * v.pata) / 10, z0]);
    }
    if (v.gancho) pts.push([x + v.gancho / 10, z1]);
    d.poli("armadura", pts);
    const y = v.espera
      ? Hz + (z1 - Hz) * 0.55
      : p.submuracion
        ? (Math.max(z0, Hz) + z1) / 2
        : Hz + H * 0.62;
    (v.cara === "suelo" ? izq : der).push({
      y,
      s: `${v.espera ? "Esperas " : ""}${texV(v)}`,
      pos: v.pos,
      a: [x, y],
    });
  }

  // Horizontales.
  const punto = (x: number, z: number, diam: number) =>
    d.circulo("armadura", x, z, Math.max(diam / 20, t * 0.1), true);
  const xH = (cara: Cara, diam: number) => {
    const r = rec + p.vert[cara].diam / 10 + diam / 20;
    return cara === "suelo" ? xm + r : xm + e - r;
  };
  for (const cara of CARAS) {
    const q = p.horiz[cara];
    const { niveles, pos } = det.horiz[cara];
    for (const z of niveles) punto(xH(cara, q.diam), z / 10, q.diam);
    if (!niveles.length) continue;
    const ref = Hz + H * (p.submuracion ? 0.93 : 0.4);
    const z = niveles.reduce((a, b) =>
      Math.abs(b / 10 - ref) < Math.abs(a / 10 - ref) ? b : a,
    );
    (cara === "suelo" ? izq : der).push({
      y: z / 10,
      s: `Horiz. Ø${q.diam} c/${cm(q.sep)}`,
      pos,
      a: [xH(cara, q.diam), z / 10],
    });
  }
  det.fajas.forEach((f, i) => {
    const { diam } = p.fajas[i];
    for (const cara of CARAS)
      for (const z of f.niveles) punto(xH(cara, diam), z / 10, diam);
    const z = f.niveles[f.niveles.length - 1] / 10;
    der.push({
      y: z,
      s: `F${p.fajas[i].fila}: ${f.cant} Ø${diam} por cara`,
      pos: f.pos,
      a: [xH("libre", diam), z],
    });
  });

  // Zapata.
  const zT = recZ + p.trans.diam / 20;
  const fin = recZ + Math.floor(p.B - 2 * p.recZ) / 10;
  const pts: Punto[] = [
    [recZ, zT],
    [fin, zT],
  ];
  if (det.trans.ganchos[0]) pts.unshift([recZ, zT + det.trans.gancho / 10]);
  if (det.trans.ganchos[1]) pts.push([fin, zT + det.trans.gancho / 10]);
  if (p.estribo) d.rect("estribos", recZ, recZ, B - 2 * recZ, Hz - 2 * recZ);
  d.poli("armadura", pts);
  if (p.transSup && det.transSup) {
    const z = Hz - recZ - p.transSup.diam / 20;
    const { ganchos, gancho } = det.transSup;
    const sup: Punto[] = [
      [recZ, z],
      [fin, z],
    ];
    if (ganchos[0]) sup.unshift([recZ, z - gancho / 10]);
    if (ganchos[1]) sup.push([fin, z - gancho / 10]);
    d.poli("armadura", sup);
  }
  for (const q of [det.longInf, det.longSup])
    for (const x of q?.xs ?? [])
      punto(
        x / 10,
        q!.z / 10,
        (q === det.longInf ? p.longInf : p.longSup!).diam,
      );
  const pie: Etiqueta[] = [];
  const alPie = (s: string, pos: number, a: Punto) =>
    pie.push({ y: Hz - t * (1.2 + 2.2 * pie.length), s, pos, a });
  if (p.transSup && det.transSup)
    alPie(
      `Transv. sup. Ø${p.transSup.diam} c/${cm(p.transSup.sep)}`,
      det.transSup.pos,
      [fin - t, Hz - recZ - p.transSup.diam / 20],
    );
  if (det.longSup)
    alPie(
      `Long. sup. Ø${p.longSup!.diam} c/${cm(p.longSup!.sep)}`,
      det.longSup.pos,
      [det.longSup.xs.at(-1)! / 10, det.longSup.z / 10],
    );
  if (p.estribo && det.estribo)
    alPie(
      `Estribos Ø${p.estribo.diam} c/${cm(p.estribo.sep)}${p.estribo.ramas > 2 ? ` ${p.estribo.ramas} ramas` : ""}`,
      det.estribo.pos,
      [B - recZ, Hz / 2],
    );
  alPie(
    `Long. inf. Ø${p.longInf.diam} c/${cm(p.longInf.sep)}`,
    det.longInf.pos,
    [det.longInf.xs.at(-1)! / 10, det.longInf.z / 10],
  );
  alPie(`Transv. Ø${p.trans.diam} c/${cm(p.trans.sep)}`, det.trans.pos, [
    fin - t,
    zT,
  ]);
  der.push(...pie);

  const xDer = Math.max(B, xm + e + alas) + t * 1.8;
  columnaRotulos(d, der, xDer, 1, t);
  const xIzq = Math.min(0, xm - alas * 1.3) - t * 1.5;
  const borde = columnaRotulos(d, izq, xIzq, -1, t) - t * 1.6;
  d.cota([borde, 0], [borde, Hz], t, cm(p.Hz));
  if (p.juntas.length) {
    const zs = [H * 10, ...[...p.juntas].reverse(), 0];
    for (let i = 1; i < zs.length; i++)
      d.cota(
        [borde, top - zs[i - 1] / 10],
        [borde, top - zs[i] / 10],
        t,
        cm(zs[i - 1] - zs[i]),
      );
  }
  const bt = p.juntas.length ? borde - t * 2.2 : borde;
  d.cota([bt, Hz], [bt, top], t, cm(p.H));
  const y = -t * 2.6;
  if (xm > 0) d.cota([0, y], [xm, y], t, cm(xMuro(p)));
  d.cota([xm, y], [xm + e, y], t, cm(p.e));
  d.cota([xm + e, y], [B, y], t, cm(p.B - p.e - xMuro(p)));
  d.cota([0, y - t * 2.4], [B, y - t * 2.4], t, cm(p.B));
  d.texto(bt, top + t * 2, t * 1.3, titulo);
  return d;
}

/** Tramo ilustrativo visto de frente: media vista por cara. */
export function dibujarMuroTramo(
  p: MuroDetalleInput,
  det: DetalleMuro,
  tFijo?: number,
): Dibujo {
  const d = new Dibujo();
  const [H, Hz] = [p.H / 10, p.Hz / 10];
  const w = p.submuracion ? 150 : 100;
  const t = tFijo ?? Math.max(H + Hz, 2 * w) / 62;
  const top = Hz + H;
  const xs = (sep: number) => {
    const n = Math.max(1, Math.floor((w - 1) / (sep / 10)));
    const m = (w - (n * sep) / 10) / 2;
    return Array.from({ length: n + 1 }, (_, i) => m + (i * sep) / 10);
  };
  d.poli("hormigon", [
    [0, top],
    [2 * w, top],
  ]);
  for (const y of [0, Hz])
    d.poli("hormigon", [
      [0, y],
      [2 * w, y],
    ]);
  zigzag(d, [0, 0], [0, top], t * 0.6);
  zigzag(d, [2 * w, 0], [2 * w, top], t * 0.6);
  d.poli("cotas", [
    [w, 0],
    [w, top],
  ]);
  for (const z of p.juntas)
    d.poli("cotas", [
      [0, top - z / 10],
      [2 * w, top - z / 10],
    ]);
  CARAS.forEach((cara, k) => {
    const x0 = k * w;
    const tramos = det.vert.filter((v) => v.cara === cara);
    tramos.forEach((v, i) => {
      const corr = v.espera || (p.submuracion && i % 2 === 1) ? t * 0.35 : 0;
      for (const x of xs(v.sep)) {
        if (x + corr > w - 0.5) continue;
        d.poli(v.espera ? "estribos" : "armadura", [
          [x0 + x + corr, v.z0 / 10],
          [x0 + x + corr, v.z1 / 10],
        ]);
      }
    });
    const niveles = [
      ...det.horiz[cara].niveles,
      ...det.fajas.flatMap((f) => f.niveles),
    ];
    for (const z of niveles)
      d.poli("armadura", [
        [x0, z / 10],
        [x0 + w, z / 10],
      ]);
    d.texto(
      x0 + w / 2,
      top + t,
      Math.min(t, w / 14),
      cara === "suelo"
        ? "CARA DEL SUELO"
        : p.submuracion
          ? "CARA EXCAVACIÓN"
          : "CARA LIBRE",
      "centro",
    );
  });
  for (const q of p.anclajes) {
    const pl = p.placa / 10;
    d.rect("hormigon", 1.5 * w - pl / 2, top - q.z / 10 - pl / 2, pl, pl);
  }
  const lapsos = det.vert.filter((v) => v.cara === "libre" && v.espera);
  for (const v of lapsos)
    d.cota(
      [2 * w + t * 3, Hz],
      [2 * w + t * 3, v.z1 / 10],
      t,
      cm(floorTo(v.z1 - p.Hz, 10)),
    );
  if (p.submuracion)
    det.vert
      .filter((v) => v.cara === "libre" && !v.pata)
      .forEach((v, i) => {
        const z = top - p.juntas[i] / 10;
        d.cota(
          [2 * w + t * 3, v.z0 / 10],
          [2 * w + t * 3, z],
          t,
          cm(z * 10 - v.z0),
        );
      });
  d.cota([0, -t * 2.6], [w, -t * 2.6], t, cm(w * 10));
  d.cota([w, -t * 2.6], [2 * w, -t * 2.6], t, cm(w * 10));
  d.texto(0, top + t * 3, t * 1.3, "TRAMO ILUSTRATIVO");
  return d;
}

/** Corte horizontal del tabique en 1 m. */
export function dibujarMuroPlanta(
  p: MuroDetalleInput,
  det: DetalleMuro,
  tFijo?: number,
): Dibujo {
  const d = new Dibujo();
  const [e, rec] = [p.e / 10, p.rec / 10];
  const w = 100;
  const t = tFijo ?? 2.4;
  for (const y of [0, e])
    d.poli("hormigon", [
      [0, y],
      [w, y],
    ]);
  zigzag(d, [0, 0], [0, e], t * 0.4);
  zigzag(d, [w, 0], [w, e], t * 0.4);
  // El suelo queda arriba.
  CARAS.forEach((cara) => {
    const s = cara === "suelo" ? -1 : 1;
    const y0 = cara === "suelo" ? e - rec : rec;
    const [v, h] = [p.vert[cara], p.horiz[cara]];
    const yv = y0 + (s * v.diam) / 20;
    const yh = y0 + s * (v.diam / 10 + h.diam / 20);
    d.poli("armadura", [
      [0, yh],
      [w, yh],
    ]);
    const n = Math.floor(w / (v.sep / 10) - 1e-6);
    const m = (w - (n * v.sep) / 10) / 2;
    for (let i = 0; i <= n; i++)
      d.circulo("armadura", m + (i * v.sep) / 10, yv, v.diam / 20, true);
    const pv = det.vert.find((q) => q.cara === cara && !q.espera)!;
    const y = cara === "suelo" ? e + t * 1.2 : -t * 2.2;
    const etiqueta = (x: number, texto: string, pos: number) => {
      const ancho = texto.length * t * 0.8 + t * 2.5;
      d.rotulo(x + ancho / 2, y, t, texto, pos);
    };
    etiqueta(0, `Vert. Ø${v.diam} c/${cm(v.sep)}`, pv.pos);
    if (det.horiz[cara].pos)
      etiqueta(
        w * 0.45,
        `Horiz. Ø${h.diam} c/${cm(h.sep)}`,
        det.horiz[cara].pos,
      );
  });
  d.cota([-t * 1.5, 0], [-t * 1.5, e], t, cm(p.e));
  d.cota([0, -t * 5], [w, -t * 5], t, "100");
  d.texto(0, e + t * 4, t * 1.3, "CORTE HORIZONTAL (suelo arriba)");
  return d;
}
