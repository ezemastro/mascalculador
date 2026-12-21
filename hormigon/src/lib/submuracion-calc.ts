// submuracion-calc.ts — Submuración anclada: análisis del tabique por etapas.
//
// El tabique se analiza por metro lineal como una viga vertical continua
// (EI constante, apoyos rígidos). La profundidad z se mide hacia abajo desde
// el coronamiento (z = 0) hasta el fondo de excavación / apoyo del pie (z = H).
//
// Estado provisorio (anclajes activos), etapa por etapa:
//   Etapa k (k = 1..n): anclajes 1..k tensados, excavación hasta
//   z_{k+1} + sobreexcavación (la última etapa llega al fondo H).
//   - Etapas intermedias: el fondo de la excavación apoya el pie del batache
//     (opcional, por defecto sí).
//   - Etapa final: se calcula dos veces, "sin pie" (zapata aún sin trabajar,
//     el tramo bajo el último anclaje queda en ménsula) y "con pie" (zapata
//     trabajando). Se toma la envolvente.
// Estado definitivo: anclajes destensados; apoyos en las losas y en la base.
//
// Cargas: diagrama de empujes cargado por tabla (kN/m², lineal por tramos,
// admite saltos repitiendo la profundidad) + sobrecarga lateral uniforme +
// agua (triángulo desde la napa). El definitivo tiene su propio diagrama
// multiplicado por un factor opcional.
//
// Reacciones y tiros: en servicio. Momentos y cortes del tabique: mayorados
// por γ (default 1.6, empuje de suelo).
//
// Método: elementos de viga de Hermite entre puntos críticos (apoyos, quiebres
// del diagrama, napa) con vector de cargas consistente para carga lineal —
// las reacciones son exactas — y luego M(z), V(z) por equilibrio desde el
// coronamiento (exacto para carga lineal por tramos).
//
// Convención de signos (reportada):
//   M > 0 → tracciona la cara expuesta (lado excavación, tramos entre apoyos)
//   M < 0 → tracciona la cara contra el suelo (sobre los anclajes / losas)

export const GAMMA_W = 9.81; // kN/m³
export const KN_PER_T = 10; // conversión práctica usada en memorias (1 t ≈ 10 kN)

export interface PuntoEmpuje {
  z: number; // m (profundidad desde el coronamiento)
  p: number; // kN/m² (presión horizontal de servicio)
}

export interface FilaAnclaje {
  z: number; // m
  s: number; // m — separación horizontal
  alpha: number; // ° — inclinación respecto de la horizontal
}

export interface SubmuracionInput {
  H: number; // m — fondo de excavación / apoyo del pie
  anclajes: FilaAnclaje[];
  sobreexc: number; // m — excavación por debajo de la fila siguiente antes de tensarla
  apoyoFondoEtapas: boolean; // el fondo de las etapas intermedias apoya el pie
  losas: number[]; // m — cotas de los apoyos definitivos (losas); la base H se agrega sola
  // Provisorio
  empProv: PuntoEmpuje[];
  qProv: number; // kN/m² — sobrecarga lateral uniforme (ya afectada por K)
  napaProv: number | null; // m — profundidad de la napa (null = sin agua)
  // Definitivo
  empDef: PuntoEmpuje[];
  factorDef: number;
  qDef: number;
  napaDef: number | null;
  gammaF: number; // factor de mayoración del empuje (1.6)
  diseno?: import("./submuracion-diseno").DisenoSubmuracion; // etapa 2 (opcional en datos viejos)
  bulbo?: import("./submuracion-bulbo").BulboInput; // etapa 3
  detalle?: import("@mascalculador/shared").DetalleMuroOpciones; // opciones del detallado
}

export type TipoApoyo = "anclaje" | "fondo" | "losa" | "base";

export interface ApoyoEtapa {
  z: number;
  tipo: TipoApoyo;
  idx: number; // índice de anclaje o losa (−1 para fondo/base)
  R: number; // kN/m — reacción de servicio (positiva: sostiene el muro)
}

export interface Etapa {
  id: string;
  nombre: string;
  estado: "provisorio" | "definitivo";
  L: number; // m — largo del tabique en la etapa (0..L)
  apoyos: ApoyoEtapa[];
  presion: (z: number) => number; // kN/m² servicio
  z: number[]; // muestreo
  M: number[]; // kN·m/m mayorados
  V: number[]; // kN/m mayorados
  Mpos: number;
  zMpos: number;
  Mneg: number;
  zMneg: number;
  Vmax: number;
  zVmax: number;
  aviso?: string;
}

export interface TiroAnclaje {
  fila: number; // 1-based
  z: number;
  s: number;
  alpha: number;
  R: number; // kN/m servicio (máximo entre etapas)
  etapa: string; // etapa que manda
  T: number; // kN — tiro por anclaje = R·s/cos α
  Tt: number; // t
  Tadopt: number; // t — redondeo hacia arriba al entero
  Vcomp: number; // kN — componente vertical por anclaje (T·sen α)
}

export interface SubmuracionResult {
  etapas: Etapa[];
  envolvente: {
    z: number[];
    Mpos: number[];
    Mneg: number[];
    V: number[];
  };
  MposMax: { v: number; z: number; etapa: string };
  MnegMax: { v: number; z: number; etapa: string };
  VMax: { v: number; z: number; etapa: string };
  tiros: TiroAnclaje[];
  losas: { idx: number; z: number; R: number }[]; // reacciones definitivas (servicio)
  baseProv: number; // kN/m — reacción en el pie, provisorio con pie (servicio)
  baseDef: number; // kN/m — reacción en la base, definitivo (servicio)
  avisos: string[];
}

// ─────────────────────────────────────────────────────────────────────────────
// Diagrama de presiones

interface Tramo {
  a: number;
  b: number;
  pa: number;
  pb: number;
}

/** Convierte la tabla (z, p) en tramos lineales. Puntos con la misma z
 *  generan un salto. Fuera de la tabla, la presión se mantiene constante con
 *  el último valor (debajo) y con el primero (arriba). */
function tramosTabla(pts: PuntoEmpuje[], H: number): Tramo[] {
  const ps = pts
    .filter((p) => Number.isFinite(p.z) && Number.isFinite(p.p))
    .map((p, i) => ({ ...p, i }))
    .sort((u, v) => u.z - v.z || u.i - v.i);
  if (ps.length === 0) return [{ a: 0, b: H, pa: 0, pb: 0 }];
  const out: Tramo[] = [];
  if (ps[0].z > 0) out.push({ a: 0, b: ps[0].z, pa: ps[0].p, pb: ps[0].p });
  for (let i = 0; i < ps.length - 1; i++) {
    const u = ps[i],
      v = ps[i + 1];
    if (v.z - u.z > 1e-9) out.push({ a: u.z, b: v.z, pa: u.p, pb: v.p });
  }
  const last = ps[ps.length - 1];
  if (last.z < H) out.push({ a: last.z, b: H, pa: last.p, pb: last.p });
  return out;
}

export interface Diagrama {
  /** Presión de servicio total en z (lado derecho, z⁺). */
  p: (z: number) => number;
  /** Presión justo arriba de z (z⁻), para dibujar saltos. */
  pIzq: (z: number) => number;
  quiebres: number[];
}

export function armarDiagrama(
  pts: PuntoEmpuje[],
  factor: number,
  q: number,
  napa: number | null,
  H: number,
): Diagrama {
  const tr = tramosTabla(pts, H);
  const evalTab = (z: number, izq: boolean) => {
    for (const t of tr) {
      const dentro = izq ? z > t.a && z <= t.b : z >= t.a && z < t.b;
      if (dentro) return t.pa + ((t.pb - t.pa) * (z - t.a)) / (t.b - t.a);
    }
    if (tr.length === 0) return 0;
    return z <= tr[0].a ? tr[0].pa : tr[tr.length - 1].pb;
  };
  const agua = (z: number) =>
    napa !== null && z > napa ? GAMMA_W * (z - napa) : 0;
  const quiebres = new Set<number>();
  for (const t of tr) {
    quiebres.add(t.a);
    quiebres.add(t.b);
  }
  if (napa !== null && napa > 0 && napa < H) quiebres.add(napa);
  return {
    p: (z) => factor * evalTab(z, false) + q + agua(z),
    pIzq: (z) => factor * evalTab(z, true) + q + agua(z),
    quiebres: [...quiebres].filter((z) => z >= 0 && z <= H),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Viga continua vertical

function gaussSolve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r) => r.slice());
  const x = b.slice();
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++)
      if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) throw new Error("Esquema inestable");
    [M[c], M[p]] = [M[p], M[c]];
    [x[c], x[p]] = [x[p], x[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      if (f === 0) continue;
      for (let k = c; k < n; k++) M[r][k] -= f * M[c][k];
      x[r] -= f * x[c];
    }
  }
  for (let r = n - 1; r >= 0; r--) {
    let s = x[r];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

/** Resuelve la viga 0..L con apoyos simples en `apoyos` (cotas) y carga
 *  lineal por tramos. Devuelve las reacciones (positivas sostienen el muro). */
function resolverViga(
  L: number,
  apoyos: number[],
  diag: Diagrama,
): number[] {
  const nodos = [
    ...new Set(
      [0, L, ...apoyos, ...diag.quiebres]
        .filter((z) => z >= -1e-9 && z <= L + 1e-9)
        .map((z) => Math.round(z * 1e6) / 1e6),
    ),
  ].sort((a, b) => a - b);
  const n = nodos.length;
  const N = 2 * n;
  const K = Array.from({ length: N }, () => new Array<number>(N).fill(0));
  const F = new Array<number>(N).fill(0);
  for (let e = 0; e < n - 1; e++) {
    const a = nodos[e],
      b = nodos[e + 1],
      h = b - a;
    const qa = diag.p(a),
      qb = diag.pIzq(b);
    const k = [
      [12, 6 * h, -12, 6 * h],
      [6 * h, 4 * h * h, -6 * h, 2 * h * h],
      [-12, -6 * h, 12, -6 * h],
      [6 * h, 2 * h * h, -6 * h, 4 * h * h],
    ];
    const fe = [
      (h * (7 * qa + 3 * qb)) / 20,
      (h * h * (3 * qa + 2 * qb)) / 60,
      (h * (3 * qa + 7 * qb)) / 20,
      (-h * h * (2 * qa + 3 * qb)) / 60,
    ];
    const d = [2 * e, 2 * e + 1, 2 * e + 2, 2 * e + 3];
    for (let i = 0; i < 4; i++) {
      F[d[i]] += fe[i];
      for (let j = 0; j < 4; j++) K[d[i]][d[j]] += k[i][j] / h ** 3;
    }
  }
  const fijos = apoyos.map(
    (z) => 2 * nodos.findIndex((x) => Math.abs(x - z) < 1e-6),
  );
  const libres = [...Array(N).keys()].filter((d) => !fijos.includes(d));
  const u = new Array<number>(N).fill(0);
  const sol = gaussSolve(
    libres.map((i) => libres.map((j) => K[i][j])),
    libres.map((i) => F[i]),
  );
  libres.forEach((d, i) => (u[d] = sol[i]));
  // K·u = F + R  →  R = K·u − F (fuerza del apoyo sobre el muro, en +z de
  // empuje). La reportamos positiva cuando sostiene: −R.
  return fijos.map((d) => {
    let s = -F[d];
    for (let j = 0; j < N; j++) s += K[d][j] * u[j];
    return -s;
  });
}

/** Integrales de la carga desde 0 hasta z (Simpson, exacto por tramos lineales). */
function cargaHasta(z: number, diag: Diagrama, cortes: number[]) {
  // ∫p dt y ∫p(z−t) dt
  let F = 0,
    Mo = 0;
  const pts = [
    0,
    ...[...new Set(cortes.filter((c) => c > 0 && c < z))].sort((a, b) => a - b),
    z,
  ];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i],
      b = pts[i + 1];
    if (b - a < 1e-12) continue;
    const m = (a + b) / 2;
    const pa = diag.p(a),
      pm = diag.p(m),
      pb = diag.pIzq(b);
    F += ((b - a) / 6) * (pa + 4 * pm + pb);
    Mo += ((b - a) / 6) * (pa * (z - a) + 4 * pm * (z - m) + pb * (z - b));
  }
  return { F, Mo };
}

interface ApoyoDef {
  z: number;
  tipo: TipoApoyo;
  idx: number;
}

function analizarEtapa(
  id: string,
  nombre: string,
  estado: Etapa["estado"],
  L: number,
  apoyosDef: ApoyoDef[],
  diag: Diagrama,
  gammaF: number,
): Etapa {
  const apoyosOrd = [...apoyosDef].sort((a, b) => a.z - b.z);
  const R = resolverViga(
    L,
    apoyosOrd.map((a) => a.z),
    diag,
  );
  const apoyos: ApoyoEtapa[] = apoyosOrd.map((a, i) => ({ ...a, R: R[i] }));
  const cortes = [...diag.quiebres, ...apoyos.map((a) => a.z)];
  const zs = new Set<number>();
  const NS = 160;
  for (let i = 0; i <= NS; i++) zs.add((L * i) / NS);
  for (const c of cortes) if (c >= 0 && c <= L) zs.add(c);
  const zArr = [...zs].sort((a, b) => a - b);
  const Ms: number[] = [],
    Vs: number[] = [],
    zOut: number[] = [];
  for (const z of zArr) {
    // A cada lado de un apoyo el corte salta: muestreamos z⁻ y z⁺.
    const lados = apoyos.some((a) => Math.abs(a.z - z) < 1e-9) ? [-1, 1] : [1];
    for (const lado of lados) {
      const { F, Mo } = cargaHasta(z, diag, cortes);
      let Vr = 0,
        Mr = 0;
      for (const a of apoyos) {
        const incluye = lado < 0 ? a.z < z - 1e-9 : a.z <= z + 1e-9;
        if (incluye) {
          Vr += a.R;
          Mr += a.R * (z - a.z);
        }
      }
      // Mreport = −(Mo − Mr): voladizo superior → negativo (cara suelo)
      zOut.push(z);
      Ms.push(gammaF * (Mr - Mo));
      Vs.push(gammaF * (F - Vr));
    }
  }
  let Mpos = 0,
    zMpos = 0,
    Mneg = 0,
    zMneg = 0,
    Vmax = 0,
    zVmax = 0;
  zOut.forEach((z, i) => {
    if (Ms[i] > Mpos) [Mpos, zMpos] = [Ms[i], z];
    if (Ms[i] < Mneg) [Mneg, zMneg] = [Ms[i], z];
    if (Math.abs(Vs[i]) > Math.abs(Vmax)) [Vmax, zVmax] = [Vs[i], z];
  });
  return {
    id,
    nombre,
    estado,
    L,
    apoyos,
    presion: diag.p,
    z: zOut,
    M: Ms,
    V: Vs,
    Mpos,
    zMpos,
    Mneg,
    zMneg,
    Vmax,
    zVmax,
  };
}

// ─────────────────────────────────────────────────────────────────────────────

export function validarSubmuracion(input: SubmuracionInput): string | null {
  const { H } = input;
  if (!(H > 0)) return "La profundidad H del fondo de excavación debe ser > 0.";
  if (input.anclajes.length === 0) return "Cargá al menos una fila de anclajes.";
  for (const [i, a] of input.anclajes.entries()) {
    if (!(a.z > 0 && a.z < H))
      return `La fila ${i + 1} de anclajes debe estar entre 0 y H (${H} m).`;
    if (!(a.s > 0))
      return `La separación horizontal de la fila ${i + 1} debe ser > 0.`;
    if (!(a.alpha >= 0 && a.alpha < 60))
      return `La inclinación de la fila ${i + 1} debe estar entre 0° y 60°.`;
  }
  const zs = input.anclajes.map((a) => a.z);
  for (let i = 1; i < zs.length; i++)
    if (!(zs[i] > zs[i - 1]))
      return "Las filas de anclajes deben estar ordenadas de arriba hacia abajo, sin repetir cotas.";
  for (const z of input.losas)
    if (!(z >= 0 && z < H))
      return `Las losas deben estar entre 0 y H (${H} m); revisá la cota ${z}.`;
  if (input.losas.length === 0)
    return "Cargá al menos una losa para el estado definitivo (además de la base).";
  if (input.empProv.length === 0)
    return "Cargá el diagrama de empujes del estado provisorio.";
  if (!(input.gammaF > 0)) return "El factor de mayoración debe ser > 0.";
  return null;
}

export function calcularSubmuracion(input: SubmuracionInput): SubmuracionResult {
  const err = validarSubmuracion(input);
  if (err) throw new Error(err);
  const { H, gammaF } = input;
  const anc = input.anclajes;
  const n = anc.length;
  const avisos: string[] = [];

  const diagP = armarDiagrama(
    input.empProv,
    1,
    input.qProv,
    input.napaProv,
    H,
  );
  const empDef = input.empDef.length > 0 ? input.empDef : input.empProv;
  if (input.empDef.length === 0)
    avisos.push(
      "No se cargó diagrama definitivo: se usó el del provisorio (por el factor).",
    );
  const diagD = armarDiagrama(
    empDef,
    input.factorDef > 0 ? input.factorDef : 1,
    input.qDef,
    input.napaDef,
    H,
  );

  const etapas: Etapa[] = [];
  const apAnc = (k: number): ApoyoDef[] =>
    anc.slice(0, k).map((a, i) => ({ z: a.z, tipo: "anclaje", idx: i }));

  // Etapas intermedias
  for (let k = 1; k < n; k++) {
    const exc = Math.min(H, anc[k].z + Math.max(0, input.sobreexc));
    const apoyos = apAnc(k);
    if (input.apoyoFondoEtapas)
      apoyos.push({ z: exc, tipo: "fondo", idx: -1 });
    if (apoyos.length < 2) {
      avisos.push(
        `Etapa ${k}: con una sola fila y sin apoyo en el fondo el esquema es inestable; no se calculó.`,
      );
      continue;
    }
    etapas.push(
      analizarEtapa(
        `P${k}`,
        `Etapa ${k}: ${k === 1 ? "fila 1 tensada" : `filas 1 a ${k} tensadas`}, excavación a ${exc.toFixed(2)} m`,
        "provisorio",
        exc,
        apoyos,
        diagP,
        gammaF,
      ),
    );
  }
  // Etapa final sin pie
  if (n >= 2) {
    etapas.push(
      analizarEtapa(
        `P${n}s`,
        `Etapa ${n}: todas las filas, excavación al fondo (${H.toFixed(2)} m), pie sin apoyar`,
        "provisorio",
        H,
        apAnc(n),
        diagP,
        gammaF,
      ),
    );
  } else {
    avisos.push(
      "Con una sola fila de anclajes, la etapa final sin apoyo del pie es inestable: solo se calcula con el pie apoyado.",
    );
  }
  // Etapa final con pie
  const finalPie = analizarEtapa(
    `P${n}c`,
    `Etapa ${n}: todas las filas, excavación al fondo, pie apoyado en la zapata`,
    "provisorio",
    H,
    [...apAnc(n), { z: H, tipo: "base", idx: -1 }],
    diagP,
    gammaF,
  );
  etapas.push(finalPie);

  // Definitivo
  const losasOrd = [...input.losas]
    .map((z, idx) => ({ z, idx }))
    .sort((a, b) => a.z - b.z);
  const def = analizarEtapa(
    "D",
    "Estado definitivo: anclajes destensados, apoyos en losas y base",
    "definitivo",
    H,
    [
      ...losasOrd.map((l) => ({ z: l.z, tipo: "losa" as const, idx: l.idx })),
      { z: H, tipo: "base", idx: -1 },
    ],
    diagD,
    gammaF,
  );
  if (losasOrd[0].z > 0.01) {
    def.aviso = `El tramo sobre la primera losa (0 a ${losasOrd[0].z.toFixed(2)} m) queda en voladizo.`;
  }
  etapas.push(def);

  // Envolvente sobre una grilla común
  const NG = 200;
  const zgSet = new Set<number>();
  for (let i = 0; i <= NG; i++) zgSet.add((H * i) / NG);
  for (const e of etapas) for (const z of e.z) zgSet.add(z);
  const zg = [...zgSet].sort((a, b) => a - b);
  // Valores de la etapa en z (en un apoyo hay dos: a cada lado).
  const interp = (e: Etapa, z: number): { M: number; V: number }[] => {
    if (z > e.L + 1e-9) return [];
    const exactos: { M: number; V: number }[] = [];
    e.z.forEach((x, k) => {
      if (Math.abs(x - z) < 1e-9) exactos.push({ M: e.M[k], V: e.V[k] });
    });
    if (exactos.length) return exactos;
    let i = e.z.findIndex((x) => x > z);
    if (i <= 0) i = e.z.length - 1;
    const t = (z - e.z[i - 1]) / (e.z[i] - e.z[i - 1]);
    return [
      {
        M: e.M[i - 1] + t * (e.M[i] - e.M[i - 1]),
        V: e.V[i - 1] + t * (e.V[i] - e.V[i - 1]),
      },
    ];
  };
  const envMpos = zg.map(() => 0),
    envMneg = zg.map(() => 0),
    envV = zg.map(() => 0);
  for (const e of etapas) {
    zg.forEach((z, i) => {
      for (const r of interp(e, z)) {
        envMpos[i] = Math.max(envMpos[i], r.M);
        envMneg[i] = Math.min(envMneg[i], r.M);
        envV[i] = Math.max(envV[i], Math.abs(r.V));
      }
    });
  }
  const best = (pick: (e: Etapa) => [number, number], cmp: (a: number, b: number) => boolean) => {
    let out = { v: 0, z: 0, etapa: "" };
    for (const e of etapas) {
      const [v, z] = pick(e);
      if (cmp(v, out.v)) out = { v, z, etapa: e.nombre };
    }
    return out;
  };

  // Tiros: reacción máxima de cada fila entre las etapas provisorias
  const tiros: TiroAnclaje[] = anc.map((a, i) => {
    let R = 0,
      etapa = "";
    for (const e of etapas) {
      if (e.estado !== "provisorio") continue;
      const ap = e.apoyos.find((x) => x.tipo === "anclaje" && x.idx === i);
      if (ap && ap.R > R) [R, etapa] = [ap.R, e.nombre];
    }
    const cos = Math.cos((a.alpha * Math.PI) / 180);
    const T = (R * a.s) / cos;
    const Tt = T / KN_PER_T;
    return {
      fila: i + 1,
      z: a.z,
      s: a.s,
      alpha: a.alpha,
      R,
      etapa,
      T,
      Tt,
      Tadopt: Math.ceil(Tt - 1e-9),
      Vcomp: T * Math.sin((a.alpha * Math.PI) / 180),
    };
  });
  for (const t of tiros)
    if (t.R < 0)
      avisos.push(
        `La fila ${t.fila} queda comprimida en alguna etapa: revisá la ubicación de los anclajes.`,
      );
  for (const e of etapas)
    for (const a of e.apoyos)
      if (a.tipo === "anclaje" && a.R < -1e-6)
        avisos.push(
          `${e.nombre}: la fila ${a.idx + 1} resulta comprimida (R = ${a.R.toFixed(1)} kN/m). Un anclaje no puede empujar: revisá la ubicación de las filas.`,
        );

  return {
    etapas,
    envolvente: { z: zg, Mpos: envMpos, Mneg: envMneg, V: envV },
    MposMax: best((e) => [e.Mpos, e.zMpos], (a, b) => a > b),
    MnegMax: best((e) => [e.Mneg, e.zMneg], (a, b) => a < b),
    VMax: best((e) => [Math.abs(e.Vmax), e.zVmax], (a, b) => a > b),
    tiros,
    losas: def.apoyos
      .filter((a) => a.tipo === "losa")
      .map((a) => ({ idx: a.idx, z: a.z, R: a.R })),
    baseProv: finalPie.apoyos.find((a) => a.tipo === "base")?.R ?? 0,
    baseDef: def.apoyos.find((a) => a.tipo === "base")?.R ?? 0,
    avisos,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Atajos para llenar la tabla de empujes

/** Triangular (Rankine): p = K·γ·z, de 0 a H. */
export function diagramaTriangular(H: number, K: number, gamma: number): PuntoEmpuje[] {
  return [
    { z: 0, p: 0 },
    { z: H, p: round2(K * gamma * H) },
  ];
}

/** Trapezoidal aparente: crece linealmente hasta pmax en la profundidad
 *  `fracSup`·H, constante hasta el fondo. */
export function diagramaTrapezoidal(H: number, pmax: number, fracSup = 0.25): PuntoEmpuje[] {
  return [
    { z: 0, p: 0 },
    { z: round2(fracSup * H), p: pmax },
    { z: H, p: pmax },
  ];
}

/** Rectangular: presión constante en toda la altura. */
export function diagramaRectangular(H: number, p: number): PuntoEmpuje[] {
  return [
    { z: 0, p },
    { z: H, p },
  ];
}

function round2(x: number) {
  return Math.round(x * 100) / 100;
}
