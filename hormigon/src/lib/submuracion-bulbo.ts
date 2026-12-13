// Submuración anclada — etapa 3: bulbo de los anclajes.
// Método de Bustamante y Doix (1985), con los dos sistemas de inyección:
//   IGU — inyección global única (una sola inyección a baja presión).
//   IRS — inyección repetitiva y selectiva (tubo manguito, reinyecciones).
// Capacidad límite del bulbo: T_lím = Σ π·Ds·qs·ΔL, con Ds = α·Dd.
//   α  depende del suelo y del sistema (tabla de Bustamante).
//   qs fricción lateral límite (kPa), del estudio de suelos o del ábaco.
// Largo de bulbo: el necesario para T_lím ≥ FS·T (T tiro de servicio).
// Largo libre: el bulbo arranca detrás de la cuña activa (plano a 45° + φ/2
// desde el pie de la excavación) más un margen que carga el usuario.
import type { SubmuracionInput, SubmuracionResult } from "./submuracion-calc";

export type TipoSuelo = "arcilla" | "limo" | "tosca" | "arena" | "grava" | "roca";

export const SUELOS: Record<TipoSuelo, { nombre: string; aIGU: number; aIRS: number }> = {
  arcilla: { nombre: "Arcilla", aIGU: 1.2, aIRS: 1.9 },
  limo: { nombre: "Limo", aIGU: 1.15, aIRS: 1.5 },
  tosca: { nombre: "Tosca / marga", aIGU: 1.15, aIRS: 1.8 },
  arena: { nombre: "Arena", aIGU: 1.15, aIRS: 1.45 },
  grava: { nombre: "Grava", aIGU: 1.35, aIRS: 1.8 },
  roca: { nombre: "Roca alterada", aIGU: 1.1, aIRS: 1.2 },
};

export interface Estrato {
  hasta: number; // m — profundidad del fondo del estrato (desde el coronamiento)
  tipo: TipoSuelo;
  N: number; // SPT (orientativo, para sugerir qs)
  qsIGU: number; // kPa — fricción límite con IGU
  qsIRS: number; // kPa — fricción límite con IRS
  aIGU: number; // coeficiente de ensanche del bulbo con IGU (Ds = α·Dd)
  aIRS: number; // ídem con IRS
}

export type TipoCordon = "T13" | "T15";
export const CORDONES: Record<TipoCordon, { nombre: string; area: number; cargaDef: number }> = {
  T13: { nombre: 'T13 (½", 0.987 cm²)', area: 0.987, cargaDef: 13 },
  T15: { nombre: 'T15 (0.6", 1.40 cm²)', area: 1.4, cargaDef: 18 },
};

export interface BulboInput {
  phi: number; // ° — para la cuña activa
  Dd: number; // m — diámetro de perforación
  FS: number; // factor de seguridad del bulbo
  libreMin: number; // m — largo libre mínimo
  bulboMin: number; // m — largo de bulbo mínimo
  margen: number; // m — distancia libre detrás de la cuña activa
  cordon: TipoCordon;
  cargaCordon: number; // t — carga máxima de servicio por cordón
  estratos: Estrato[];
}

/** qs orientativo (kPa) según suelo, SPT y sistema. Arcillas y limos con IGU:
 *  qs = 1/(0.55/N + 0.02) t/m² (correlación usada en memorias locales); con IRS
 *  ≈ 1.6 veces IGU (relación entre las curvas AL1 y AL2 de Bustamante). Resto:
 *  aproximación de los ábacos de Bustamante-Doix. Reemplazar por el valor del
 *  estudio de suelos cuando lo dé. */
export function qsSugerido(tipo: TipoSuelo, N: number, sistema: "IGU" | "IRS"): number {
  const n = Math.max(0, N);
  const irs = sistema === "IRS";
  switch (tipo) {
    case "arcilla":
    case "limo": {
      const igu = n > 0 ? 9.81 / (0.55 / n + 0.02) : 0;
      return Math.round(irs ? 1.6 * igu : igu);
    }
    case "tosca":
      return irs ? Math.min(800, 50 + 12 * n) : Math.min(400, 40 + 6 * n);
    case "arena":
    case "grava":
      return irs ? Math.min(1000, 40 + 12 * n) : Math.min(500, 30 + 6 * n);
    case "roca":
      return irs ? 600 : 400;
  }
}

export function estratoInicial(hasta: number, tipo: TipoSuelo, N: number): Estrato {
  return {
    hasta,
    tipo,
    N,
    qsIGU: qsSugerido(tipo, N, "IGU"),
    qsIRS: qsSugerido(tipo, N, "IRS"),
    aIGU: SUELOS[tipo].aIGU,
    aIRS: SUELOS[tipo].aIRS,
  };
}

export const BULBO_INICIAL: BulboInput = {
  phi: 30,
  Dd: 0.3,
  FS: 2.2,
  libreMin: 2,
  bulboMin: 3,
  margen: 0,
  cordon: "T13",
  cargaCordon: 13,
  estratos: [estratoInicial(6, "limo", 12), estratoInicial(30, "tosca", 35)],
};


export interface ResultadoSistema {
  Ls: number; // m — bulbo adoptado (múltiplo de 0.5 m)
  LsCalc: number; // m — bulbo estricto
  Tlim: number; // kN — capacidad límite del bulbo adoptado
  FSreal: number;
  Ds: string; // diámetro(s) de bulbo atravesados
  zFin: number; // m — profundidad del extremo
  xFin: number; // m — distancia horizontal desde el tabique al extremo
  Ltotal: number; // m
  ok: boolean;
}

export interface BulboFila {
  fila: number;
  z: number;
  alpha: number;
  T: number; // kN servicio
  Tt: number; // t adoptado
  libreGeo: number; // m — por la cuña activa
  libre: number; // m — adoptado (múltiplo de 0.5 m)
  toron: number; // cantidad de cordones
  IGU: ResultadoSistema;
  IRS: ResultadoSistema;
}

export interface BulboResult {
  filas: BulboFila[];
  avisos: string[];
  pasos: string[];
}

const KN_T = 10;
const ceil05 = (x: number) => Math.ceil(x * 2 - 1e-9) / 2;
const f1 = (n: number) => (Number.isFinite(n) ? n.toFixed(1) : "—");
const f2 = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : "—");

function estratoEn(est: Estrato[], z: number): Estrato {
  for (const e of est) if (z < e.hasta - 1e-9) return e;
  return est[est.length - 1];
}

export function calcularBulbos(input: SubmuracionInput, r: SubmuracionResult, B: BulboInput): BulboResult {
  const avisos: string[] = [];
  const pasos: string[] = [];
  const H = input.H;
  const est = [...B.estratos].sort((a, b) => a.hasta - b.hasta);
  const t = Math.tan(((45 - B.phi / 2) * Math.PI) / 180);
  const margen = Math.max(0, B.margen);

  pasos.push("Bulbo de anclajes — método de Bustamante y Doix");
  pasos.push("   T_lím = Σ π·Ds·qs·ΔL ≥ FS·T, con Ds = α·Dd (α según suelo y sistema)");
  pasos.push(
    `   Dd = ${f2(B.Dd)} m · FS = ${f2(B.FS)} · cuña activa a 45° + φ/2 = ${f1(45 + B.phi / 2)}° desde el pie (φ = ${f1(B.phi)}°), margen detrás de la cuña = ${f2(margen)} m`,
  );
  pasos.push("   Estratos:");
  let zPrev = 0;
  for (const e of est) {
    const s = SUELOS[e.tipo];
    pasos.push(
      `     ${f2(zPrev)}–${f2(e.hasta)} m ${s.nombre} (N ${e.N}): α IGU ${f2(e.aIGU)} / IRS ${f2(e.aIRS)} · qs IGU ${f1(e.qsIGU)} / IRS ${f1(e.qsIRS)} kPa`,
    );
    zPrev = e.hasta;
  }

  const filas: BulboFila[] = r.tiros.map((tr) => {
    const a = (tr.alpha * Math.PI) / 180;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    // Largo libre: x(L) = L·cos α ≥ (H − z(L))·tg(45 − φ/2) + margen, con z(L) = z0 + L·sen α.
    const libreGeo = Math.max(0, ((H - tr.z) * t + margen) / (ca + sa * t));
    const libre = ceil05(Math.max(libreGeo, B.libreMin));
    const T = tr.T;
    const Tt = tr.Tadopt;
    const Tdis = Tt * KN_T; // se dimensiona con el tiro adoptado
    const cargaCordonKN = B.cargaCordon * KN_T;
    const toron = Math.max(1, Math.ceil(Tdis / cargaCordonKN - 1e-9));

    const sistema = (sis: "IGU" | "IRS"): ResultadoSistema => {
      const req = B.FS * Tdis;
      const dl = 0.05;
      let L = 0;
      let cap = 0;
      const dsSet = new Set<string>();
      let LsCalc = NaN;
      while (L < 40) {
        const zMid = tr.z + (libre + L + dl / 2) * sa;
        const e = estratoEn(est, zMid);
        const Ds = (sis === "IGU" ? e.aIGU : e.aIRS) * B.Dd;
        const qs = sis === "IGU" ? e.qsIGU : e.qsIRS;
        dsSet.add(Ds.toFixed(3));
        const dcap = Math.PI * Ds * qs * dl;
        if (cap + dcap >= req) {
          LsCalc = L + (dcap > 0 ? ((req - cap) / dcap) * dl : dl);
          break;
        }
        cap += dcap;
        L += dl;
      }
      const ok = Number.isFinite(LsCalc);
      const Ls = ok ? Math.max(B.bulboMin, ceil05(LsCalc)) : 40;
      // capacidad del bulbo adoptado
      let Tlim = 0;
      for (let x = 0; x < Ls - 1e-9; x += dl) {
        const zMid = tr.z + (libre + x + dl / 2) * sa;
        const e = estratoEn(est, zMid);
        Tlim += Math.PI * (sis === "IGU" ? e.aIGU : e.aIRS) * B.Dd * (sis === "IGU" ? e.qsIGU : e.qsIRS) * dl;
      }
      const Ltotal = libre + Ls;
      return {
        Ls,
        LsCalc,
        Tlim,
        FSreal: Tlim / Tdis,
        Ds: [...dsSet].map((d) => (Number(d) * 100).toFixed(1)).join(" / "),
        zFin: tr.z + Ltotal * sa,
        xFin: Ltotal * ca,
        Ltotal,
        ok,
      };
    };
    const IGU = sistema("IGU");
    const IRS = sistema("IRS");

    pasos.push("");
    pasos.push(`   F${tr.fila} — z = ${f2(tr.z)} m, α = ${f1(tr.alpha)}°, tiro T = ${f1(T)} kN → adoptado ${Tt} t = ${f1(Tdis)} kN`);
    pasos.push(
      `     Libre: ((H − z)·tg(45 − φ/2) + margen)/(cos α + sen α·tg(45 − φ/2)) = ${f2(libreGeo)} m → adoptado ${f2(libre)} m (mín ${f2(B.libreMin)} m)`,
    );
    pasos.push(
      `     Cordones ${B.cordon}: T / carga por cordón = ${f1(Tdis / KN_T)} t / ${f1(B.cargaCordon)} t → ${toron} cordón${toron > 1 ? "es" : ""} (${f2(toron * CORDONES[B.cordon].area)} cm²)`,
    );
    for (const [nom, R] of [["IGU", IGU] as const, ["IRS", IRS] as const]) {
      pasos.push(
        `     ${nom}: Ds = ${R.Ds} cm · FS·T = ${f1(B.FS * Tdis)} kN → bulbo ${f2(R.LsCalc)} m → adoptado ${f2(R.Ls)} m (T_lím = ${f1(R.Tlim)} kN, FS = ${f2(R.FSreal)}) · total ${f2(R.Ltotal)} m, extremo a z = ${f2(R.zFin)} m y ${f2(R.xFin)} m del tabique`,
      );
    }
    if (!IGU.ok) avisos.push(`F${tr.fila}: con IGU el bulbo no alcanza ni con 40 m — usá IRS, más diámetro o menos separación.`);
    if (!IRS.ok) avisos.push(`F${tr.fila}: con IRS el bulbo no alcanza ni con 40 m.`);
    if (IGU.ok && IGU.Ls > 10)
      avisos.push(`F${tr.fila}: con IGU el bulbo da ${f1(IGU.Ls)} m; más de 10 m rinde poco — conviene IRS.`);
    if (IRS.ok && IRS.Ls > 10) avisos.push(`F${tr.fila}: con IRS el bulbo da ${f1(IRS.Ls)} m (más de 10 m).`);
    if (tr.z + libre * sa < 4)
      avisos.push(`F${tr.fila}: el bulbo arranca a menos de 4 m de profundidad; revisá la tapada sobre el bulbo.`);
    return { fila: tr.fila, z: tr.z, alpha: tr.alpha, T, Tt, libreGeo, libre, toron, IGU, IRS };
  });

  const zMaxFin = Math.max(...filas.map((f) => Math.max(f.IGU.zFin, f.IRS.zFin)));
  if (est.length && zMaxFin > est[est.length - 1].hasta)
    avisos.push(
      `Algún bulbo llega a ${f1(zMaxFin)} m, más abajo que el último estrato cargado (${f1(est[est.length - 1].hasta)} m): se extendió el último estrato.`,
    );
  return { filas, avisos, pasos };
}

export function validarBulbo(B: BulboInput): string | null {
  if (!(B.phi > 0 && B.phi < 50)) return "El ángulo φ para la cuña activa debe estar entre 0 y 50°.";
  if (!(B.Dd > 0.03 && B.Dd < 0.5)) return "Revisá el diámetro de perforación (en m, ej. 0.12).";
  if (!(B.FS >= 1)) return "El factor de seguridad del bulbo debe ser ≥ 1.";
  if (!(B.cargaCordon > 0)) return "Cargá la carga máxima por cordón.";
  if (!(B.margen >= 0)) return "El margen detrás de la cuña no puede ser negativo.";
  if (!B.estratos.length) return "Cargá al menos un estrato de suelo para el bulbo.";
  for (const e of B.estratos) {
    if (!(e.hasta > 0)) return "La profundidad de cada estrato debe ser mayor que 0.";
    if (!(e.qsIGU > 0) || !(e.qsIRS > 0)) return "Cargá qs (IGU e IRS) en todos los estratos.";
    if (!(e.aIGU > 0) || !(e.aIRS > 0)) return "Cargá α (IGU e IRS) en todos los estratos.";
  }
  return null;
}
