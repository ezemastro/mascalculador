// Cómputo de materiales: hormigón (m³) y acero (metros lineales + kg,
// discriminado por diámetro) a partir del diseño adoptado en cada pantalla
// de resultados.
//
// Criterios de cómputo (longitudes teóricas de colocación):
// - Losa: malla por dirección a cara vista (largo de barra = dimensión de la
//   losa), una barra más por borde (redondeo hacia abajo + 1).
// - Viga: barras de tramo (inferior/compresión) = largo del tramo; barras de
//   apoyo superior extienden 1/3 de cada tramo adyacente (voladizos: 1.5 ×
//   la luz del voladizo, porque el hierro sigue dentro de la viga continua);
//   estribos con gancho 10·Ø y travesaños para ramas extra.
// - Columna: barras longitudinales = lu (sin traslapos); estribos con
//   recubrimiento supuesto 2.5 cm y gancho 10·Ø.
// - Base: barras X/Y a cara vista (Lx/Ly); el hormigón se computa como prisma
//   del talón (Lx·Ly·h_talón) más el troncopiramidal de la paleta (fórmula
//   exacta, ver computoBase). El cómputo incluye además el hormigón y el
//   acero de las vigas de fundación/equilibrio y de los tensores cuando se
//   pasan (barras superior/inferior de la viga, estribos por zona y, en los
//   tensores, barras longitudinales + estribos Ø6 c/20), usando las
//   dimensiones y armaduras adoptadas en pantalla.

export interface ComputoAceroRow {
  /** Diámetro nominal en mm. */
  diam: number;
  /** Metros lineales de barra. */
  metros: number;
  /** Peso en kg. */
  kg: number;
}

export interface Computo {
  /** Volumen de hormigón en m³. */
  hormigonM3: number;
  /** Acero discriminado por diámetro, ordenado ascendente. */
  acero: ComputoAceroRow[];
  /** Peso total de acero en kg. */
  kgTotal: number;
}

/** kg por mm²·m: 7850 kg/m³ → 0.00785 kg por mm² de sección y metro. */
const STEEL_KG_PER_MM2_M = 0.00785;

/** Áreas comerciales de barras (mm²) por diámetro nominal (mm). */
export const BAR_AREA_MM2: Record<number, number> = {
  6: 28,
  8: 50,
  10: 79,
  12: 113,
  16: 201,
  20: 314,
  25: 491,
  32: 804,
};

/** Recubrimiento supuesto para estribos de columna (cm). */
export const COLUMN_COVER_CM = 2.5;

/** Gancho de estribo: 10·Ø por extremo. */
const HOOK_D = 10;

/** Área de barra en cm² a partir del diámetro nominal (mm). */
export function barAreaCm2(diam: number): number {
  return (BAR_AREA_MM2[diam] ?? 0) / 100;
}

/** Grupo de barras longitudinales adoptado: Ø (mm) y cantidad. */
export interface ComputoBarSpec {
  diam: number;
  qty: number;
}

/** Estribo adoptado: Ø (mm), separación (cm), ramas y recubrimiento (cm). */
export interface ComputoStirrupSpec {
  diam: number;
  sepCm: number;
  legs?: number;
  coverCm: number;
}

/** Viga de fundación/equilibrio de una base (con armadura adoptada). */
export interface ComputoBaseBeam {
  bCm: number;
  hCm: number;
  lengthCm: number;
  /** Barras superiores (corren todo el largo). */
  sup?: ComputoBarSpec;
  /** Barras inferiores / perchas (corren todo el largo). */
  inf?: ComputoBarSpec;
  /** Estribos de la zona de voladizo (dentro de la zapata). */
  stirrupVol?: ComputoStirrupSpec;
  /** Estribos de la zona de tramo (resto de la luz). */
  stirrupTramo?: ComputoStirrupSpec;
  /** Largo de la zona de voladizo (cm). */
  volLengthCm?: number;
  /** Largo de la zona de tramo (cm). */
  tramoLengthCm?: number;
}

/** Tensor de una base (con armadura adoptada). */
export interface ComputoBaseTensor {
  bCm: number;
  hCm: number;
  lengthCm: number;
  bars?: ComputoBarSpec;
  /** Ø de estribos (mm). Por defecto 6. */
  stirrupDiam?: number;
  /** Separación de estribos (cm). Por defecto 20. */
  stirrupSepCm?: number;
  /** Recubrimiento de estribos (cm). Por defecto COLUMN_COVER_CM. */
  coverCm?: number;
  /** Ramas de estribos. Por defecto 2. */
  legs?: number;
}

/** Perímetro de un estribo cerrado (mm): 2·(w+hh) + 2·10·Ø + travesaños. */
function stirrupPerimeterMm(
  bCm: number,
  hCm: number,
  coverCm: number,
  diam: number,
  legs: number,
): number {
  const c = coverCm * 10;
  const w = bCm * 10 - 2 * c;
  const hh = hCm * 10 - 2 * c;
  let per = 2 * (w + hh) + 2 * HOOK_D * diam;
  const ties = Math.max(0, legs - 2); // un travesaño por rama interior
  per += ties * (hh + 2 * HOOK_D * diam);
  return per;
}

/** Agrega los estribos de una zona (cerrados, con ganchos). */
function addStirrupZone(
  acc: ComputoAcc,
  bCm: number,
  hCm: number,
  lengthCm: number,
  spec: ComputoStirrupSpec,
): void {
  const diam = spec.diam;
  const sepCm = spec.sepCm;
  if (!diam || sepCm <= 0 || lengthCm <= 0) return;
  const legs = spec.legs ?? 2;
  const per = stirrupPerimeterMm(bCm, hCm, spec.coverCm, diam, legs);
  const count = Math.floor(lengthCm / sepCm) + 1;
  acc.bar(diam, count, per / 1000);
}

export function kgPerM(diam: number): number {
  return ((Math.PI * diam * diam) / 4) * STEEL_KG_PER_MM2_M;
}

export class ComputoAcc {
  hormigonM3 = 0;
  private bars = new Map<number, number>();

  concrete(m3: number): void {
    if (m3 > 0) this.hormigonM3 += m3;
  }

  /** Agrega `qty` barras de `diam` mm con largo `lengthM` cada una. */
  bar(diam: number, qty: number, lengthM: number): void {
    if (!diam || qty <= 0 || lengthM <= 0) return;
    this.bars.set(diam, (this.bars.get(diam) ?? 0) + qty * lengthM);
  }

  finish(): Computo {
    const acero: ComputoAceroRow[] = [];
    let kgTotal = 0;
    for (const [diam, metros] of [...this.bars.entries()].sort(
      (a, b) => a[0] - b[0],
    )) {
      const kg = metros * kgPerM(diam);
      kgTotal += kg;
      acero.push({ diam, metros, kg });
    }
    return { hormigonM3: this.hormigonM3, acero, kgTotal };
  }
}

/** Suma varios cómputos (agrega hormigón y acero por diámetro). */
export function sumComputos(list: Computo[]): Computo {
  const acc = new ComputoAcc();
  for (const c of list) {
    acc.concrete(c.hormigonM3);
    for (const row of c.acero) acc.bar(row.diam, 1, row.metros);
  }
  return acc.finish();
}

/** Cómputo de una losa: malla X/Y con diámetro y separación adoptados. */
export function computoLosa(p: {
  lx: number; // m
  ly: number; // m
  hMm: number; // mm
  diamX: number; // mm
  sepXCm: number; // cm — separación de barras dirección X
  diamY: number; // mm
  sepYCm: number; // cm — separación de barras dirección Y
}): Computo {
  const acc = new ComputoAcc();
  acc.concrete((p.lx * p.ly * p.hMm) / 1000);
  if (p.sepXCm > 0 && p.diamX)
    acc.bar(p.diamX, Math.floor((p.ly * 100) / p.sepXCm) + 1, p.lx);
  if (p.sepYCm > 0 && p.diamY)
    acc.bar(p.diamY, Math.floor((p.lx * 100) / p.sepYCm) + 1, p.ly);
  return acc.finish();
}

/** Cómputo de una viga continua (por tramo: inferior, superior/perchas,
 *  estribos; por apoyo: barras superiores). */
export function computoViga(p: {
  spansM: number[];
  bwMm: number;
  hMm: number;
  coverMm: number;
  barQty: number[];
  barDiam: number[];
  compBarQty: number[];
  compBarDiam: number[];
  /** Armadura superior de apoyo, indexada por índice absoluto de apoyo. */
  supBarQty: number[];
  supBarDiam: number[];
  designSupportIdx: number[];
  /** Tipos de apoyo (n+1), para detectar voladizos en los extremos. */
  supportTypes: string[];
  stirrupLegs: number[];
  stirrupDiam: number[];
  stirrupSpacingMm: number[];
}): Computo {
  const acc = new ComputoAcc();
  const c = p.coverMm;
  for (let i = 0; i < p.spansM.length; i++) {
    const L = p.spansM[i] ?? 0;
    acc.concrete((p.bwMm / 1000) * (p.hMm / 1000) * L);

    // Longitudinales de tramo (tracción + compresión)
    acc.bar(p.barDiam[i] ?? 0, p.barQty[i] ?? 0, L);
    acc.bar(p.compBarDiam[i] ?? 0, p.compBarQty[i] ?? 0, L);

    // Estribos: perímetro cerrado + ganchos; travesaños para ramas extra
    const d = p.stirrupDiam[i] ?? 0;
    const s = p.stirrupSpacingMm[i] ?? 0;
    const legs = p.stirrupLegs[i] ?? 2;
    if (d && s > 0) {
      const w = p.bwMm - 2 * c;
      const hh = p.hMm - 2 * c;
      let perStirrup = 2 * (w + hh) + 2 * HOOK_D * d; // mm
      const ties = Math.max(0, legs - 2); // un travesaño por rama interior
      perStirrup += ties * (hh + 2 * HOOK_D * d);
      const count = Math.floor((L * 1000) / s) + 1;
      acc.bar(d, count, perStirrup / 1000);
    }
  }

  // Barras superiores de apoyo: 1/3 de cada tramo adyacente; voladizo
  // (extremo lejano del tramo libre) = 1.5 × luz del voladizo (el hierro
  // sigue dentro de la viga continua)
  for (const idx of p.designSupportIdx) {
    const contrib = (spanIdx: number, farSupportIdx: number): number => {
      if (spanIdx < 0 || spanIdx >= p.spansM.length) return 0;
      const span = p.spansM[spanIdx] ?? 0;
      if (span <= 0) return 0;
      return p.supportTypes[farSupportIdx] === "free" ? span * 1.5 : span / 3;
    };
    const len = contrib(idx - 1, idx - 1) + contrib(idx, idx + 1);
    acc.bar(p.supBarDiam[idx] ?? 0, p.supBarQty[idx] ?? 0, len);
  }
  return acc.finish();
}

/** Cómputo de una columna: longitudinales (esquinas + caras X/Y) + estribos. */
export function computoColumna(p: {
  cxCm: number;
  cyCm: number;
  luM: number;
  nEsquinas: number;
  nCarasX: number;
  nCarasY: number;
  dbEsquinas: number;
  dbCarasX: number;
  dbCarasY: number;
  phiStirrup: number; // mm
  sStirrupCm: number; // cm
}): Computo {
  const acc = new ComputoAcc();
  acc.concrete((p.cxCm / 100) * (p.cyCm / 100) * p.luM);
  acc.bar(p.dbEsquinas, p.nEsquinas, p.luM);
  acc.bar(p.dbCarasX, 2 * p.nCarasX, p.luM);
  acc.bar(p.dbCarasY, 2 * p.nCarasY, p.luM);
  const d = p.phiStirrup;
  const s = p.sStirrupCm;
  if (d && s > 0) {
    const w = p.cxCm - 2 * COLUMN_COVER_CM;
    const hh = p.cyCm - 2 * COLUMN_COVER_CM;
    const perStirrupM = (2 * (w + hh) + (2 * HOOK_D * d) / 10) / 100; // d: mm → cm
    acc.bar(d, Math.ceil((p.luM * 100) / s), perStirrupM);
  }
  return acc.finish();
}

/** Cómputo de una base: losa (hormigón + malla X/Y) + vigas de
 *  fundación/equilibrio (hormigón, barras sup/inf y estribos por zona) +
 *  tensores (hormigón, barras longitudinales y estribos). Las vigas y
 *  tensores son opcionales: si no traen armadura, solo suman hormigón. */
/** Cantidad de lados con paleta por eje según el tipo de base:
 *  centrada (2,2), medianera-x (2,1 — columna al borde en Y), medianera-y
 *  (1,2 — columna al borde en X), esquina (1,1 — columna en el vértice). */
function paletaLados(type: string | undefined): [number, number] {
  if (type === "medianera-y") return [1, 2];
  if (type === "esquina") return [1, 1];
  if (type === "medianera-x") return [2, 1];
  return [2, 2];
}

export function computoBase(p: {
  lxCm: number;
  lyCm: number;
  hCm: number;
  /** Espesor del talón (cm). Con kxCm/kyCm activa el cómputo prisma + tronco. */
  heelCm?: number;
  /** Voladizo en X (cm). */
  kxCm?: number;
  /** Voladizo en Y (cm). */
  kyCm?: number;
  /** Tipo de base: define cuántos lados tienen paleta por eje. */
  paletaType?: string;
  diamX: number; // mm
  qtyX: number;
  diamY: number; // mm
  qtyY: number;
  vigas: ComputoBaseBeam[];
  tensores?: ComputoBaseTensor[];
  /** Tronco (pedestal) de la columna: hormigón + acero de la columna. */
  tronco?: {
    cxCm: number;
    cyCm: number;
    luM: number;
    nEsquinas: number;
    nCarasX: number;
    nCarasY: number;
    dbEsquinas: number;
    dbCarasX: number;
    dbCarasY: number;
    phiStirrup: number;
    sStirrupCm: number;
  };
}): Computo {
  const acc = new ComputoAcc();
  const { heelCm, kxCm, kyCm } = p;
  const hasPaleta =
    heelCm !== undefined && kxCm !== undefined && kyCm !== undefined;
  if (!hasPaleta) {
    // Sin datos de talón/voladizos (guardados viejos): prisma lleno.
    acc.concrete((p.lxCm / 100) * (p.lyCm / 100) * (p.hCm / 100));
  } else {
    // Prisma: todo el plan hasta la altura del talón.
    const heel = Math.max(0, Math.min(heelCm, p.hCm));
    acc.concrete((p.lxCm / 100) * (p.lyCm / 100) * (heel / 100));
    const dh = p.hCm - heel;
    if (dh > 0) {
      // Troncopiramidal (paleta): caída uniforme Δh desde el borde de columna
      // (altura h) hasta el borde de la base (altura talón). La superficie
      // ingresa linealmente kx/Δh por cada lado X con paleta (nx lados) y
      // ky/Δh por cada lado Y con paleta (ny lados):
      //   V = Δh·[Lx·Ly − (nx·kx·Ly + ny·ky·Lx)/2 + (nx·ny/3)·kx·ky]
      // Con paleta a 45° en ambos ejes coincide con el tronco de pirámide
      // clásico (Δh/3)·(A1 + A2 + √(A1·A2)).
      const kx = Math.max(0, Math.min(kxCm, p.lxCm));
      const ky = Math.max(0, Math.min(kyCm, p.lyCm));
      const [nx, ny] = paletaLados(p.paletaType);
      const cm3 =
        dh *
        (p.lxCm * p.lyCm -
          (nx * kx * p.lyCm + ny * ky * p.lxCm) / 2 +
          ((nx * ny) / 3) * kx * ky);
      acc.concrete(Math.max(0, cm3) / 1e6);
    }
  }
  for (const v of p.vigas) {
    acc.concrete((v.bCm / 100) * (v.hCm / 100) * (v.lengthCm / 100));
    // Barras longitudinales: corren todo el largo de la viga.
    if (v.sup) acc.bar(v.sup.diam, v.sup.qty, v.lengthCm / 100);
    if (v.inf) acc.bar(v.inf.diam, v.inf.qty, v.lengthCm / 100);
    // Estribos por zona (voladizo dentro de la zapata y tramo restante).
    const L = Math.max(0, v.lengthCm);
    const clamp = (x: number) => Math.max(0, Math.min(x, L));
    const volL = v.volLengthCm === undefined ? 0 : clamp(v.volLengthCm);
    const tramoL = v.tramoLengthCm === undefined ? L : clamp(v.tramoLengthCm);
    if (v.stirrupVol) addStirrupZone(acc, v.bCm, v.hCm, volL, v.stirrupVol);
    if (v.stirrupTramo)
      addStirrupZone(acc, v.bCm, v.hCm, tramoL, v.stirrupTramo);
  }
  for (const t of p.tensores ?? []) {
    const b = Math.max(0, t.bCm);
    const h = Math.max(0, t.hCm);
    const L = Math.max(0, t.lengthCm);
    if (b <= 0 || h <= 0 || L <= 0) continue;
    acc.concrete((b / 100) * (h / 100) * (L / 100));
    if (t.bars) acc.bar(t.bars.diam, t.bars.qty, L / 100);
    const stirrup: ComputoStirrupSpec = {
      diam: t.stirrupDiam ?? 6,
      sepCm: t.stirrupSepCm ?? 20,
      legs: t.legs ?? 2,
      coverCm: t.coverCm ?? COLUMN_COVER_CM,
    };
    addStirrupZone(acc, b, h, L, stirrup);
  }
  acc.bar(p.diamX, p.qtyX, p.lxCm / 100);
  acc.bar(p.diamY, p.qtyY, p.lyCm / 100);
  if (p.tronco) {
    return sumComputos([acc.finish(), computoColumna(p.tronco)]);
  }
  return acc.finish();
}

/** Grupo de barras adoptado: Ø (mm), separación (cm), cantidad por metro
 *  (longitudinales de zapata) y ramas (estribos). */
interface MuroBarGroup {
  diam: number;
  sep: number;
  count?: number;
  legs?: number;
}

/** Cómputo de un muro de contención: analizado por metro lineal (corrida).
 *  Hormigón = prisma del tabique + prisma de la zapata; acero = barras por
 *  grupo desplegadas a la longitud de colocación (sin traslapos ni recortes). */
export function computoMuro(p: {
  H: number; // m — altura libre
  e_muro: number; // m — espesor del tabique
  B_zap: number; // m — ancho de la zapata (transversal al muro)
  H_zap: number; // m — altura de la zapata
  rec_zap: number; // mm — recubrimiento de la zapata
  vertInt: MuroBarGroup;
  vertExt: MuroBarGroup;
  horizInt: MuroBarGroup;
  horizExt: MuroBarGroup;
  trans: MuroBarGroup;
  transSup?: MuroBarGroup | null;
  longInf: MuroBarGroup;
  longSup: MuroBarGroup;
  estribo: MuroBarGroup;
}): Computo {
  const acc = new ComputoAcc();
  // Hormigón por metro lineal
  acc.concrete(p.e_muro * p.H);
  acc.concrete(p.B_zap * p.H_zap);

  // Tabique — verticales (corren en la altura H, separadas en la longitud del
  // muro): por metro, n = 100 cm / sep + 1 barras.
  const nVert = (g: MuroBarGroup) =>
    g.sep > 0 ? Math.floor(100 / g.sep) + 1 : 0;
  acc.bar(p.vertExt.diam, nVert(p.vertExt), p.H);
  acc.bar(p.vertInt.diam, nVert(p.vertInt), p.H);

  // Tabique — horizontales por cara (corren en la longitud 1 m, separadas en
  // la altura): n = H_cm / sep + 1, cada una de 1 m.
  const nHoriz = (g: MuroBarGroup) =>
    g.sep > 0 ? Math.floor((p.H * 100) / g.sep) + 1 : 0;
  acc.bar(p.horizInt.diam, nHoriz(p.horizInt), 1);
  acc.bar(p.horizExt.diam, nHoriz(p.horizExt), 1);

  // Zapata — barras transversales (span B_zap, separadas en la longitud del
  // muro): n = 100 / sep + 1, cada una de B_zap.
  acc.bar(p.trans.diam, nVert(p.trans), p.B_zap);
  if (p.transSup) acc.bar(p.transSup.diam, nVert(p.transSup), p.B_zap);

  // Zapata — longitudinales inferior y superior (corren en la longitud 1 m,
  // separadas en B_zap): cantidad por metro del grupo (o 100/sep+1 sobre B_zap).
  const nLongZap = (g: MuroBarGroup) =>
    g.count ?? (g.sep > 0 ? Math.floor((p.B_zap * 100) / g.sep) + 1 : 0);
  acc.bar(p.longInf.diam, nLongZap(p.longInf), 1);
  acc.bar(p.longSup.diam, nLongZap(p.longSup), 1);

  // Zapata — estribos: cerco cerrado de perímetro 2·(B−2rec)+2·(H−2rec) por
  // cada rama vertical, + ganchos (~10·Ø por extremo). Largo total por estribo
  // ≈ legs·(H_zap−2·rec) + 2·(B_zap−2·rec) + 2·10·Ø. Cantidad por metro =
  // 100/sep. Peso = área(mm²)·7850 kg/m³·largo.
  const recZapCm = p.rec_zap / 10;
  const legs = p.estribo.legs ?? 2;
  const perimetroCm =
    legs * (p.H_zap * 100 - 2 * recZapCm) + 2 * (p.B_zap * 100 - 2 * recZapCm);
  const ganchosCm = 2 * 10 * (p.estribo.diam / 10); // 2 ganchos de ~10·Ø
  const largoEstriboCm = perimetroCm + ganchosCm;
  const nEstribo = p.estribo.sep > 0 ? Math.floor(100 / p.estribo.sep) + 1 : 0;
  acc.bar(p.estribo.diam, nEstribo, largoEstriboCm / 100);

  return acc.finish();
}
