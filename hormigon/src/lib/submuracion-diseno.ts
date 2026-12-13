// Submuración anclada — etapa 2: dimensionado de hormigón armado.
// Toma los esfuerzos de submuracion-calc (envolvente mayorada, tiros y
// reacciones de servicio) y verifica:
//   1. Flexión vertical del tabique en ambas caras.
//   2. Corte del tabique.
//   3. Faja horizontal a la altura de cada fila (el tabique reparte la
//      reacción entre anclajes separados s).
//   4. Punzonado de la placa de anclaje.
//   5. Zapata corrida: ancho (tensión), deslizamiento y armadura del vuelo.
// Unidades: kN, m, salvo donde se indica cm / cm².
import { BAR_AREA_MM2 } from "./computo";
import type { SubmuracionInput, SubmuracionResult } from "./submuracion-calc";

const PHI_B = 0.9;
const PHI_V = 0.75;
const GAMMA_HA = 25; // kN/m³
const KPA_PER_KGCM2 = 98.0665;

export interface DisenoSubmuracion {
  e: number; // m — espesor del tabique
  rec: number; // mm — recubrimiento libre
  fc: number; // MPa
  fy: number; // MPa
  placa: number; // cm — lado de la placa de anclaje (cuadrada)
  fajaH: number; // m — altura de la faja horizontal que reparte entre anclajes
  Nsup: number; // kN/m — carga vertical de servicio sobre el tabique (medianera vecina)
  B: number; // m — ancho de la zapata
  Hz: number; // m — altura de la zapata
  sigmaAdm: number; // kg/cm²
  mu: number; // coeficiente de fricción zapata-suelo
  FSdesl: number; // factor de seguridad al deslizamiento
  pieTrabadoDef: boolean; // en el definitivo la platea / contrapiso traba el pie
  largo: number; // m — largo del tramo de submuración (para el cómputo)
}

export const DISENO_INICIAL: DisenoSubmuracion = {
  e: 0.25,
  rec: 30,
  fc: 25,
  fy: 420,
  placa: 25,
  fajaH: 1.0,
  Nsup: 0,
  B: 0.8,
  Hz: 0.4,
  sigmaAdm: 2,
  mu: 0.45,
  FSdesl: 1.5,
  pieTrabadoDef: true,
  largo: 10,
};

export interface Barras {
  diam: number; // mm
  sep: number; // cm
  asProv: number; // cm²/m
  ok: boolean;
}

export interface Verif {
  titulo: string;
  detalle: string;
  ratio: number; // demanda / capacidad
  ok: boolean;
}

export interface CaraTabique {
  Mu: number; // kN·m/m
  z: number;
  etapa: string;
  AsReq: number; // cm²/m
  barras: Barras;
  fail: boolean;
}

export interface FajaFila {
  fila: number;
  z: number;
  R: number; // kN/m servicio
  s: number;
  Mu: number; // kN·m (en la faja)
  AsReq: number; // cm² totales en la faja, por cara
  nBarras: number;
  diam: number;
}

export interface PunzonadoFila {
  fila: number;
  Pu: number; // kN — fuerza normal al tabique mayorada
  b0: number; // cm
  phiVc: number; // kN
  ratio: number;
  ok: boolean;
}

export interface DisenoResult {
  d: number; // cm — altura útil del tabique
  AsMin: number; // cm²/m
  caraExc: CaraTabique; // M+ (cara excavación)
  caraSuelo: CaraTabique; // M− (cara suelo)
  horizontal: Barras; // malla horizontal mínima por cara
  corte: Verif;
  fajas: FajaFila[];
  punzonado: PunzonadoFila[];
  zapata: {
    Nprov: number; // kN/m servicio
    Ndef: number;
    sigmaProv: number; // kPa
    sigmaDef: number;
    sigmaAdm: number; // kPa
    Bmin: number; // m
    tension: Verif;
    deslProv: Verif;
    deslDef: Verif;
    vuelo: number; // m
    Mu: number; // kN·m/m
    Vu: number; // kN/m
    d: number; // cm
    AsReq: number; // cm²/m
    barras: Barras;
    corte: Verif;
  };
  verificaciones: Verif[];
  avisos: string[];
  pasos: string[]; // memoria de cálculo en texto
}

const DIAMS = [8, 10, 12, 16, 20, 25];

function aBar(d: number): number {
  return BAR_AREA_MM2[d] / 100; // cm²
}

/** Ø y separación (múltiplo de 5 cm, entre 10 cm y smax) con el menor As
 *  provisto que cumple; a igualdad (±3 %) se prefiere separación ≥ 15 cm. */
export function elegirBarras(asReq: number, smax: number): Barras {
  let best: Barras | null = null;
  const smax5 = Math.floor(smax / 5) * 5;
  for (const diam of DIAMS) {
    const a = aBar(diam);
    const sep = Math.min(smax5, Math.floor((a * 100) / Math.max(asReq, 1e-9) / 5) * 5);
    if (sep < 10) continue;
    const asProv = (a * 100) / sep;
    const cand = { diam, sep, asProv, ok: true };
    if (!best) best = cand;
    else if (asProv < best.asProv * 0.97 || (asProv <= best.asProv * 1.03 && best.sep < 15 && sep >= 15)) best = cand;
  }
  if (best) return best;
  const diam = DIAMS[DIAMS.length - 1];
  return { diam, sep: 10, asProv: (aBar(diam) * 100) / 10, ok: (aBar(diam) * 100) / 10 >= asReq };
}

/** As (cm²) para Mu (kN·m) en sección b×d (cm), bloque rectangular. */
function asFlexion(Mu: number, b: number, d: number, fc: number, fy: number) {
  const fcK = fc / 10; // kN/cm²
  const fyK = fy / 10;
  const mn = (Math.abs(Mu) * 100) / (PHI_B * 0.85 * fcK * b * d * d);
  const disc = 1 - 2 * mn;
  const fail = mn > 0.32 || disc <= 0;
  const omega = disc > 0 ? 1 - Math.sqrt(disc) : 1;
  return { As: Mu === 0 ? 0 : (omega * 0.85 * fcK * b * d) / fyK, fail, mn };
}

const f1 = (n: number) => (Number.isFinite(n) ? n.toFixed(1) : "—");
const f2 = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : "—");

export function disenarSubmuracion(
  input: SubmuracionInput,
  r: SubmuracionResult,
  D: DisenoSubmuracion,
): DisenoResult {
  const avisos: string[] = [];
  const pasos: string[] = [];
  const g = input.gammaF;
  const b = 100;
  const eCm = D.e * 100;
  const d = eCm - D.rec / 10 - 0.6; // supone Ø12
  const sqfc = Math.sqrt(D.fc);
  const smax = Math.min(3 * eCm, 30);

  // ── 1. Flexión vertical ──
  // Mínimos: retracción 0.0018·b·e repartida en las dos caras, y en la cara
  // traccionada el de flexión (o 4/3 del calculado si es menor).
  const AsMinRet = (0.0018 * b * eCm) / 2;
  const AsMinFlex = Math.max((0.25 * sqfc) / D.fy, 1.4 / D.fy) * b * d;
  const AsMin = AsMinRet;
  pasos.push("1. Flexión vertical del tabique");
  pasos.push(`   d = e − rec − Ø/2 = ${f1(eCm)} − ${f1(D.rec / 10)} − 0.6 = ${f2(d)} cm`);
  pasos.push(
    `   As mín: retracción 0.0018·b·e/2 = ${f2(AsMinRet)} cm²/m por cara · flexión máx(0.25√f'c, 1.4)/fy·b·d = ${f2(AsMinFlex)} cm²/m (o 4/3 del calculado)`,
  );
  const cara = (Mu: number, z: number, etapa: string, nombre: string): CaraTabique => {
    const { As, fail, mn } = asFlexion(Mu, b, d, D.fc, D.fy);
    const AsReq = Math.max(AsMinRet, As >= AsMinFlex ? As : Math.min(AsMinFlex, (4 / 3) * As));
    const barras = elegirBarras(AsReq, smax);
    pasos.push(
      `   ${nombre}: Mu = ${f1(Math.abs(Mu))} kN·m/m (z = ${f2(z)} m, ${etapa}) · m_n = ${mn.toFixed(4)} · As = ${f2(As)} → As req = ${f2(AsReq)} cm²/m → Ø${barras.diam} c/${barras.sep} (${f2(barras.asProv)} cm²/m)`,
    );
    if (fail) avisos.push(`${nombre}: la sección no alcanza para el momento (aumentá el espesor del tabique o f'c).`);
    return { Mu: Math.abs(Mu), z, etapa, AsReq, barras, fail };
  };
  const caraExc = cara(r.MposMax.v, r.MposMax.z, r.MposMax.etapa, "Cara excavación (M+)");
  const caraSuelo = cara(r.MnegMax.v, r.MnegMax.z, r.MnegMax.etapa, "Cara suelo (M−)");
  const AsH = 0.0018 * b * eCm / 2;
  const horizontal = elegirBarras(AsH, 30);
  pasos.push(`   Horizontal mínima por cara: 0.0018·b·e/2 = ${f2(AsH)} cm²/m → Ø${horizontal.diam} c/${horizontal.sep}`);

  // ── 2. Corte ──
  const phiVc = (PHI_V * 0.17 * sqfc * b * d) / 10; // kN/m (MPa·cm² = 0.1 kN)
  const Vu = r.VMax.v;
  const corte: Verif = {
    titulo: "Corte del tabique",
    detalle: `Vu = ${f1(Vu)} kN/m (z = ${f2(r.VMax.z)} m) · φVc = 0.75·0.17·√f'c·b·d = ${f1(phiVc)} kN/m`,
    ratio: Vu / phiVc,
    ok: Vu <= phiVc,
  };
  pasos.push("", "2. Corte del tabique", `   ${corte.detalle} → ${f2(corte.ratio)} ${corte.ok ? "✓" : "✗"}`);
  if (!corte.ok) avisos.push("El corte del tabique no verifica sin estribos: aumentá el espesor.");

  // ── 3. Fajas horizontales ──
  pasos.push("", "3. Faja horizontal en cada fila de anclajes (viga continua de luz s)");
  pasos.push(`   Mu = γ·R·s²/10 (apoyo y tramo) · faja de ${f2(D.fajaH)} m de alto · d = ${f2(d)} cm`);
  const fajas: FajaFila[] = r.tiros.map((t) => {
    const Mu = (g * t.R * t.s * t.s) / 10;
    const bF = D.fajaH * 100;
    const { As, fail } = asFlexion(Mu, bF, d, D.fc, D.fy);
    const AsReq = Math.max(As, (AsH * bF) / 100);
    let diam = 10;
    for (const dd of [10, 12, 16, 20]) {
      diam = dd;
      if (Math.ceil(AsReq / aBar(dd)) <= Math.max(3, Math.floor(bF / 12.5))) break;
    }
    const nBarras = Math.max(2, Math.ceil(AsReq / aBar(diam)));
    if (fail) avisos.push(`Fila F${t.fila}: la faja horizontal no alcanza (reducí la separación entre anclajes o aumentá el espesor).`);
    pasos.push(
      `   F${t.fila}: Mu = ${f2(g)}·${f1(t.R)}·${f2(t.s)}²/10 = ${f1(Mu)} kN·m → As = ${f2(AsReq)} cm² por cara → ${nBarras} Ø${diam}`,
    );
    return { fila: t.fila, z: t.z, R: t.R, s: t.s, Mu, AsReq, nBarras, diam };
  });

  // ── 4. Punzonado de la placa ──
  pasos.push("", "4. Punzonado de la placa de anclaje");
  const c = D.placa;
  const b0 = 4 * (c + d);
  const vc = Math.min(0.33, 0.083 * ((40 * d) / b0 + 2), 0.17 * 3) * sqfc; // MPa (β = 1)
  const phiVp = (PHI_V * vc * b0 * d) / 10; // kN
  pasos.push(
    `   Placa ${f1(c)}×${f1(c)} cm · b0 = 4·(c + d) = ${f1(b0)} cm · vc = mín(0.33; 0.083(αs·d/b0 + 2))·√f'c = ${vc.toFixed(3)} MPa · φVc = ${f1(phiVp)} kN`,
  );
  const punzonado: PunzonadoFila[] = r.tiros.map((t) => {
    const Pu = g * t.R * t.s; // componente normal al tabique
    const ok = Pu <= phiVp;
    pasos.push(`   F${t.fila}: Pu = γ·R·s = ${f2(g)}·${f1(t.R)}·${f2(t.s)} = ${f1(Pu)} kN → ${f2(Pu / phiVp)} ${ok ? "✓" : "✗"}`);
    if (!ok) avisos.push(`Fila F${t.fila}: no verifica el punzonado de la placa (agrandá la placa o el espesor).`);
    return { fila: t.fila, Pu, b0, phiVc: phiVp, ratio: Pu / phiVp, ok };
  });

  // ── 5. Zapata ──
  pasos.push("", "5. Zapata corrida");
  const PPt = GAMMA_HA * D.e * input.H;
  const PPz = GAMMA_HA * D.B * D.Hz;
  const Vanc = r.tiros.reduce((acc, t) => acc + t.Vcomp / t.s, 0); // kN/m
  const Nprov = D.Nsup + PPt + PPz + Vanc;
  const Ndef = D.Nsup + PPt + PPz;
  const sAdm = D.sigmaAdm * KPA_PER_KGCM2;
  const sigmaProv = Nprov / D.B;
  const sigmaDef = Ndef / D.B;
  const Bmin = Math.max(Nprov, Ndef) / sAdm;
  pasos.push(
    `   Provisorio: N = N_sup + PP tabique + PP zapata + Σ T·sen α / s = ${f1(D.Nsup)} + ${f1(PPt)} + ${f1(PPz)} + ${f1(Vanc)} = ${f1(Nprov)} kN/m`,
  );
  pasos.push(`   Definitivo (anclajes destensados): N = ${f1(Ndef)} kN/m`);
  pasos.push(
    `   σ = N/B = ${f1(sigmaProv)} kPa (prov.) · ${f1(sigmaDef)} kPa (def.) ≤ σ adm = ${f2(D.sigmaAdm)} kg/cm² = ${f1(sAdm)} kPa · B mín = ${f2(Bmin)} m`,
  );
  pasos.push("   (Presión uniforme: la excentricidad de la zapata la toman los anclajes / losas como cupla.)");
  const sMax = Math.max(sigmaProv, sigmaDef);
  const tension: Verif = {
    titulo: "Tensión en el suelo",
    detalle: `σ = ${f1(sMax)} kPa ≤ σ adm = ${f1(sAdm)} kPa (B mín = ${f2(Bmin)} m)`,
    ratio: sMax / sAdm,
    ok: sMax <= sAdm,
  };
  if (!tension.ok) avisos.push(`La zapata no verifica la tensión del suelo: hace falta B ≥ ${f2(Bmin)} m.`);
  const desl = (Hh: number, N: number, nombre: string): Verif => {
    const cap = (D.mu * N) / D.FSdesl;
    return {
      titulo: `Deslizamiento ${nombre}`,
      detalle: `H = ${f1(Hh)} kN/m ≤ μ·N/FS = ${f2(D.mu)}·${f1(N)}/${f2(D.FSdesl)} = ${f1(cap)} kN/m`,
      ratio: cap > 0 ? Hh / cap : Infinity,
      ok: Hh <= cap,
    };
  };
  const deslProv = desl(r.baseProv, Nprov - Vanc, "provisorio");
  const deslDef: Verif = D.pieTrabadoDef
    ? {
        titulo: "Deslizamiento definitivo",
        detalle: `H = ${f1(r.baseDef)} kN/m tomado por la platea / contrapiso que traba el pie`,
        ratio: 0,
        ok: true,
      }
    : desl(r.baseDef, Ndef, "definitivo");
  // En el provisorio se toma N sin la componente vertical de los anclajes del lado
  // seguro (no se cuenta con ella como estabilizante).
  pasos.push(`   ${deslProv.titulo}: ${deslProv.detalle} → ${deslProv.ok ? "✓" : "✗"} (sin contar la componente vertical de los anclajes)`);
  pasos.push(`   ${deslDef.titulo}: ${deslDef.detalle} → ${deslDef.ok ? "✓" : "✗"}`);
  if (!deslProv.ok || !deslDef.ok)
    avisos.push("El pie desliza: hace falta una traba (losa de fondo / platea o diente) o más ancho de zapata.");

  const vuelo = Math.max(0, D.B - D.e);
  const dz = D.Hz * 100 - 5 - 0.6;
  const NuProv = 1.2 * (D.Nsup + PPt) + 1.6 * Vanc;
  const NuDef = 1.2 * (D.Nsup + PPt);
  const qu = Math.max(NuProv, NuDef) / D.B; // kPa neto (sin PP zapata)
  const MuZ = (qu * vuelo * vuelo) / 2;
  const VuZ = qu * Math.max(0, vuelo - dz / 100);
  const fz = asFlexion(MuZ, b, dz, D.fc, D.fy);
  const AsMinZ = 0.0018 * b * D.Hz * 100;
  const AsReqZ = Math.max(fz.As, AsMinZ);
  const barrasZ = elegirBarras(AsReqZ, 25);
  const phiVcZ = (PHI_V * 0.17 * sqfc * b * dz) / 10;
  const corteZ: Verif = {
    titulo: "Corte de la zapata",
    detalle: `Vu = ${f1(VuZ)} kN/m ≤ φVc = ${f1(phiVcZ)} kN/m`,
    ratio: VuZ / phiVcZ,
    ok: VuZ <= phiVcZ,
  };
  pasos.push(
    `   Vuelo hacia la excavación v = B − e = ${f2(vuelo)} m · q_u = máx(1.2·(N_sup + PP tab) + 1.6·ΣT·sen α/s)/B = ${f1(qu)} kPa`,
  );
  pasos.push(
    `   Mu = q_u·v²/2 = ${f1(MuZ)} kN·m/m · d = ${f1(dz)} cm · As = ${f2(fz.As)} (mín ${f2(AsMinZ)}) → Ø${barrasZ.diam} c/${barrasZ.sep} cm (transversal inferior)`,
  );
  pasos.push(`   ${corteZ.titulo}: ${corteZ.detalle} → ${corteZ.ok ? "✓" : "✗"}`);
  if (!corteZ.ok) avisos.push("La zapata no verifica al corte: aumentá su altura.");
  if (vuelo > 2 * D.Hz) avisos.push("El vuelo de la zapata supera 2 veces su altura: conviene aumentar la altura.");

  const verificaciones: Verif[] = [
    {
      titulo: "Flexión cara excavación",
      detalle: `As req ${f2(caraExc.AsReq)} ≤ As prov ${f2(caraExc.barras.asProv)} cm²/m`,
      ratio: caraExc.AsReq / caraExc.barras.asProv,
      ok: !caraExc.fail && caraExc.barras.ok,
    },
    {
      titulo: "Flexión cara suelo",
      detalle: `As req ${f2(caraSuelo.AsReq)} ≤ As prov ${f2(caraSuelo.barras.asProv)} cm²/m`,
      ratio: caraSuelo.AsReq / caraSuelo.barras.asProv,
      ok: !caraSuelo.fail && caraSuelo.barras.ok,
    },
    corte,
    ...punzonado.map((p) => ({
      titulo: `Punzonado placa F${p.fila}`,
      detalle: `Pu = ${f1(p.Pu)} kN ≤ φVc = ${f1(p.phiVc)} kN`,
      ratio: p.ratio,
      ok: p.ok,
    })),
    tension,
    deslProv,
    deslDef,
    corteZ,
  ];

  return {
    d,
    AsMin,
    caraExc,
    caraSuelo,
    horizontal,
    corte,
    fajas,
    punzonado,
    zapata: {
      Nprov,
      Ndef,
      sigmaProv,
      sigmaDef,
      sigmaAdm: sAdm,
      Bmin,
      tension,
      deslProv,
      deslDef,
      vuelo,
      Mu: MuZ,
      Vu: VuZ,
      d: dz,
      AsReq: AsReqZ,
      barras: barrasZ,
      corte: corteZ,
    },
    verificaciones,
    avisos,
    pasos,
  };
}

/** Mensaje de error si los datos de dimensionado no son válidos. */
export function validarDiseno(D: DisenoSubmuracion): string | null {
  if (!(D.e > 0.1)) return "El espesor del tabique debe ser mayor que 0.10 m.";
  if (!(D.rec > 0) || D.rec / 10 + 1 >= D.e * 100) return "Revisá el recubrimiento del tabique.";
  if (!(D.fc > 0) || !(D.fy > 0)) return "Cargá f'c y fy.";
  if (!(D.placa > 0)) return "Cargá el lado de la placa de anclaje.";
  if (!(D.fajaH > 0)) return "Cargá la altura de la faja horizontal.";
  if (!(D.B >= D.e)) return "El ancho de la zapata no puede ser menor que el espesor del tabique.";
  if (!(D.Hz > 0.1)) return "La altura de la zapata debe ser mayor que 0.10 m.";
  if (!(D.sigmaAdm > 0)) return "Cargá la tensión admisible del suelo.";
  if (!(D.mu > 0) || !(D.FSdesl > 0)) return "Cargá la fricción y el factor de seguridad al deslizamiento.";
  if (D.Nsup < 0) return "La carga vertical sobre el tabique no puede ser negativa.";
  return null;
}
