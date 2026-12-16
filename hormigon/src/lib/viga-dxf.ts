// Exportación del detallado de una viga a AutoCAD: alzado y cortes en el
// espacio modelo (medidas reales en cm) y planilla de doblado en láminas A4.
import { kgPerM } from "./computo";
import { escribirDxf, Espacio, type CapaDxf, type Punto } from "./dxf";
import {
  ganchoExterior,
  resumenAcero,
  type DetalleViga,
  type Posicion,
} from "./viga-detalle";
import {
  cm,
  enFilas,
  num,
  puntosSeccion,
  rotuloBarra,
  ubicaciones,
  NOTA_DOBLADO,
  type BarraEnFila,
} from "./viga-dibujo";

export interface VigaDxfInput {
  det: DetalleViga;
  nombre: string | null;
  bw: number; // mm
  h: number;
  rec: number;
  iguales: number;
}

const HORMIGON = "MAS_HORMIGON";
const ARMADURA = "MAS_ARMADURA";
const ESTRIBOS = "MAS_ESTRIBOS";
const TEXTOS = "MAS_TEXTOS";
const COTAS = "MAS_COTAS";
const PLANILLA = "MAS_PLANILLA";

const CAPAS: CapaDxf[] = [
  { nombre: HORMIGON, color: 7, grosor: 35 },
  { nombre: ARMADURA, color: 1, grosor: 50 },
  { nombre: ESTRIBOS, color: 3, grosor: 25 },
  { nombre: TEXTOS, color: 7, grosor: 18 },
  { nombre: COTAS, color: 8, grosor: 13 },
  { nombre: PLANILLA, color: 8, grosor: 18 },
];

/** Ancho medio de una letra Arial respecto de su altura. */
const LETRA = 0.8;

const titulo = ({ nombre, bw, h }: VigaDxfInput) =>
  `${nombre ? `${nombre} - ` : ""}${cm(bw)}x${cm(h)} cm`;

const marca = (e: Espacio, x: number, y: number, t: number, pos: number) => {
  e.circulo(TEXTOS, x, y, t * 0.95);
  e.texto(TEXTOS, x, y - t * 0.4, t * 0.8, String(pos), "centro");
};

/** Alzado y cortes, en cm reales. Textos del alzado para imprimir 1:50 y de
 *  los cortes para 1:25. */
function dibujarModelo(v: VigaDxfInput): Espacio {
  const { det, bw, h, rec } = v;
  const e = new Espacio();
  const t = 10;
  const X = (mm: number) => mm / 10;
  const x0 = X(det.x0);
  const x1 = X(det.x1);
  const H = h / 10; // la cara inferior de la viga está en y = 0

  const filas = (tipos: string[]) =>
    enFilas(
      tipos.flatMap((q) => det.barras.filter((b) => b.tipo === q)),
      X,
      x0,
      x1,
      t * LETRA,
      t * 2.6,
      t * 0.6,
    );
  const sup = filas(["apoyo", "percha"]);
  const inf = filas(["inf"]);
  const gancho = (fs: BarraEnFila[]) =>
    Math.max(
      0,
      ...fs.map(({ b }) =>
        b.ganchoIzq || b.ganchoDer ? ganchoExterior(b.diam) / 10 : 0,
      ),
    );
  const gSup = gancho(sup);
  const gInf = gancho(inf);
  const pasoDe = (g: number) => Math.max(g + t * 0.6, t * 2.8);
  const nSup = Math.max(0, ...sup.map((s) => s.fila + 1));
  const nInf = Math.max(0, ...inf.map((s) => s.fila + 1));

  const barra = ({ b, a, z, medio, ancho }: BarraEnFila, y: number) => {
    const yg = y + (b.tipo === "inf" ? 1 : -1) * (ganchoExterior(b.diam) / 10);
    const pts: Punto[] = [
      [a, y],
      [z, y],
    ];
    if (b.ganchoIzq) pts.unshift([a, yg]);
    if (b.ganchoDer) pts.push([z, yg]);
    e.poli(ARMADURA, pts);
    const ini = medio - ancho / 2;
    marca(e, ini + t, y + t * 1.25, t, b.pos);
    e.texto(TEXTOS, ini + t * 2.5, y + t * 0.7, t, rotuloBarra(b));
  };

  const ySup = H + t * 1.2 + gSup;
  for (const s of sup) barra(s, ySup + (nSup - 1 - s.fila) * pasoDe(gSup));
  const yTitulo = nSup ? ySup + nSup * pasoDe(gSup) + t : H + t * 2;
  e.texto(TEXTOS, x0, yTitulo, t * 1.5, `VIGA ${titulo(v)}`);

  // Hormigón, apoyos y estribos.
  const alApoyo = 30;
  e.rect(HORMIGON, x0, 0, x1 - x0, H);
  det.ejes.forEach((eje, j) => {
    const w = det.anchos[j] / 10;
    if (w <= 0) return;
    e.rect(HORMIGON, X(eje) - w / 2, -alApoyo, w, alApoyo);
    e.texto(TEXTOS, X(eje), -alApoyo + t * 0.8, t, String(j + 1), "centro");
  });
  for (const s of det.estribos) {
    if (!s) continue;
    const paso = s.cant > 1 ? (s.x1 - s.x0) / (s.cant - 1) : 0;
    for (let k = 0; k < s.cant; k++) {
      const x = X(s.x0 + k * paso);
      e.linea(ESTRIBOS, [x, rec / 10], [x, H - rec / 10]);
    }
    const r = `${s.cant} Ø${s.diam} c/${cm(s.sep)}`;
    const ini = (X(s.x0) + X(s.x1) - (r.length * LETRA + 2.6) * t) / 2;
    marca(e, ini + t, -t * 1.5, t, s.pos);
    e.texto(TEXTOS, ini + t * 2.5, -t * 2, t, r);
  }

  // Inferiores, con los ganchos hacia arriba.
  const yInf = -alApoyo - t - Math.max(gInf, t * 2.2);
  for (const s of inf) barra(s, yInf - s.fila * pasoDe(gInf));

  // Cotas: luces libres y anchos de apoyo.
  const yCota = (nInf ? yInf - (nInf - 1) * pasoDe(gInf) : -alApoyo) - t * 2.5;
  e.linea(COTAS, [x0, yCota], [x1, yCota]);
  const caras = det.ejes.flatMap((eje, j) => [
    X(eje - det.anchos[j] / 2),
    X(eje + det.anchos[j] / 2),
  ]);
  for (const x of new Set(caras)) {
    e.linea(COTAS, [x, yCota - 4], [x, yCota + 4]);
    e.linea(COTAS, [x - 2.5, yCota - 2.5], [x + 2.5, yCota + 2.5]);
  }
  det.ejes.forEach((eje, j) => {
    if (det.anchos[j] > 0)
      e.texto(
        TEXTOS,
        X(eje),
        yCota - t * 1.6,
        t * 0.8,
        cm(det.anchos[j]),
        "centro",
      );
    if (j === 0) return;
    const a = det.ejes[j - 1] + det.anchos[j - 1] / 2;
    const z = eje - det.anchos[j] / 2;
    e.texto(TEXTOS, X((a + z) / 2), yCota + t * 0.5, t, cm(z - a), "centro");
  });

  // Cortes, en fila debajo del alzado.
  const tc = 5;
  const B = bw / 10;
  const r = rec / 10;
  const arriba = yCota - t * 6;
  const paso = Math.max(B + 45, 28 * tc * LETRA);
  det.secciones.forEach((s, i) => {
    const ox = x0 + i * paso;
    const oy = arriba - H;
    e.texto(TEXTOS, ox, arriba + tc * 1.2, tc * 1.2, `CORTE ${s.titulo}`);
    e.rect(HORMIGON, ox, oy, B, H);
    if (s.estribo) {
      const de = s.estribo.diam / 10;
      const g = r + de / 2;
      const rc = 2.5 * de;
      const [xa, xb, ya, yb] = [ox + g, ox + B - g, oy + g, oy + H - g];
      const c = Math.tan(Math.PI / 8);
      e.poli(
        ESTRIBOS,
        [
          [xa + rc, ya],
          [xb - rc, ya],
          [xb, ya + rc],
          [xb, yb - rc],
          [xb - rc, yb],
          [xa + rc, yb],
          [xa, yb - rc],
          [xa, ya + rc],
        ],
        { cerrada: true, ancho: de, curvas: [0, c, 0, c, 0, c, 0, c] },
      );
      const ramas = Math.max(0, s.estribo.ramas - 2);
      for (let q = 1; q <= ramas; q++) {
        const x = xa + (q * (xb - xa)) / (ramas + 1);
        e.poli(
          ESTRIBOS,
          [
            [x, ya],
            [x, yb],
          ],
          { ancho: de },
        );
      }
    }
    for (const q of puntosSeccion(s, bw, h, rec))
      e.disco(ARMADURA, ox + q.x / 10, oy + H - q.y / 10, q.diam / 20);
    e.texto(TEXTOS, ox + B / 2, oy - tc * 1.6, tc, cm(bw), "centro");
    e.texto(TEXTOS, ox + B + 2, oy + H / 2 - tc / 2, tc, cm(h));
    const arm = s.sup
      .filter((b) => b.cant > 0)
      .map((b) => `${b.cant} Ø${b.diam}`)
      .join(" + ");
    const renglones = [
      `Sup.: ${arm || "-"}`,
      `Inf.: ${s.inf.cant > 0 ? `${s.inf.cant} Ø${s.inf.diam}` : "-"}`,
      ...(s.estribo
        ? [
            `Estr.: Ø${s.estribo.diam} c/${cm(s.estribo.sep)}${s.estribo.ramas > 2 ? ` (${s.estribo.ramas} ramas)` : ""}`,
          ]
        : []),
    ];
    renglones.forEach((q, k) =>
      e.texto(TEXTOS, ox, oy - tc * (3.6 + 1.6 * k), tc, q),
    );
  });
  return e;
}

/** Corta un texto en renglones de hasta `max` letras. */
function renglones(s: string, max: number): string[] {
  const out = [""];
  for (const palabra of s.split(" ")) {
    const u = out.length - 1;
    if (out[u] && out[u].length + 1 + palabra.length > max) out.push(palabra);
    else out[u] += (out[u] ? " " : "") + palabra;
  }
  return out;
}

/** Croquis de doblado dentro de una celda de ancho w, centrado en yc (mm). */
function croquis(e: Espacio, p: Posicion, x: number, yc: number, w: number) {
  const t = 2.2;
  const cx = x + w / 2;
  if (p.forma === "estribo") {
    const [a, b] = [9, 10];
    const y = yc - b / 2 + 1.6;
    e.rect(ARMADURA, cx - a / 2, y, a, b);
    const [gx, gy] = [cx - a / 2, y + b];
    e.linea(ARMADURA, [gx + 0.6, gy], [gx + 3.2, gy - 2.6]);
    e.linea(ARMADURA, [gx, gy - 0.6], [gx + 2.6, gy - 3.2]);
    e.texto(TEXTOS, cx, y - t - 0.9, t, cm(p.a), "centro");
    e.texto(TEXTOS, cx + a / 2 + 1.2, y + b / 2 - t / 2, t, cm(p.b));
    return;
  }
  if (p.forma === "gancho") {
    const b = 11;
    e.poli(ARMADURA, [
      [cx + 2.4, yc + b / 2 - 2.4],
      [cx, yc + b / 2],
      [cx, yc - b / 2],
      [cx + 2.4, yc - b / 2 + 2.4],
    ]);
    e.texto(TEXTOS, cx + 4, yc - t / 2, t, cm(p.b));
    return;
  }
  // Mismo sentido que en el alzado.
  const s = p.haciaArriba ? 1 : -1;
  const y = yc - s * 1.2;
  const yg = y + s * 5;
  const [a, z] = [x + 9, x + w - 9];
  const pts: Punto[] = [
    [a, y],
    [z, y],
  ];
  if (p.ganchoIzq) pts.unshift([a, yg]);
  if (p.ganchoDer) pts.push([z, yg]);
  e.poli(ARMADURA, pts);
  e.texto(
    TEXTOS,
    cx,
    p.haciaArriba ? y - t - 1.1 : y + 1.1,
    t,
    cm(p.a),
    "centro",
  );
  const yt = (y + yg) / 2 - t / 2;
  if (p.ganchoIzq) e.texto(TEXTOS, a - 1.2, yt, t, cm(p.b), "der");
  if (p.ganchoDer) e.texto(TEXTOS, z + 1.2, yt, t, cm(p.b));
}

const COLUMNAS: { t: string[]; w: number }[] = [
  { t: ["Pos."], w: 11 },
  { t: ["Ubicación"], w: 44 },
  { t: ["Ø", "(mm)"], w: 11 },
  { t: ["Forma (cm)"], w: 52 },
  { t: ["Cant."], w: 14 },
  { t: ["Largo de", "corte (m)"], w: 19 },
  { t: ["Largo", "total (m)"], w: 20 },
  { t: ["Peso", "(kg)"], w: 19 },
];

/** Planilla de doblado en láminas A4 verticales (mm), con margen de 10. */
function dibujarPlanilla(v: VigaDxfInput): Espacio[] {
  const { det, iguales } = v;
  const [IZQ, DER, ABAJO, TOPE] = [10, 200, 10, 287];
  const bordes = [IZQ];
  for (const c of COLUMNAS) bordes.push(bordes[bordes.length - 1] + c.w);
  const centro = (k: number) => (bordes[k] + bordes[k + 1]) / 2;
  const hojas: Espacio[] = [];
  let e = new Espacio();
  let y = TOPE;

  const nuevaHoja = () => {
    e = new Espacio();
    hojas.push(e);
    e.rect(PLANILLA, IZQ, ABAJO, DER - IZQ, TOPE - ABAJO);
    e.texto(TEXTOS, IZQ + 3, TOPE - 8, 4, "PLANILLA DE DOBLADO");
    const sub = `Viga ${titulo(v)}${iguales > 1 ? ` - ${iguales} vigas iguales` : ""}`;
    e.texto(TEXTOS, IZQ + 3, TOPE - 14, 2.8, sub);
    y = TOPE - 18;
    e.linea(PLANILLA, [IZQ, y], [DER, y]);
  };
  const cabecera = () => {
    const alto = 9;
    COLUMNAS.forEach((c, k) =>
      c.t.forEach((r, i) =>
        e.texto(
          TEXTOS,
          centro(k),
          y - alto / 2 - 1.1 + ((c.t.length - 1) / 2 - i) * 3.4,
          2.2,
          r,
          "centro",
        ),
      ),
    );
    fila(alto);
  };
  /** Cierra un renglón de la planilla: línea inferior y columnas. */
  const fila = (alto: number) => {
    for (const x of bordes.slice(1, -1))
      e.linea(PLANILLA, [x, y], [x, y - alto]);
    y -= alto;
    e.linea(PLANILLA, [IZQ, y], [DER, y]);
  };
  const entra = (alto: number) => y - alto >= ABAJO + 2;

  nuevaHoja();
  cabecera();
  for (const p of det.posiciones) {
    const ub = renglones(ubicaciones(p.ubicacion), 24);
    if (p.empalmes > 0)
      ub.push(
        ...renglones(
          `${p.empalmes} empalme${p.empalmes > 1 ? "s" : ""} de ${cm(p.lapso)} cm incluido${p.empalmes > 1 ? "s" : ""}`,
          24,
        ),
      );
    const alto = Math.max(
      p.forma === "estribo" ? 18 : p.forma === "gancho" ? 15 : 13,
      ub.length * 3.4 + 4,
    );
    if (!entra(alto)) {
      nuevaHoja();
      cabecera();
    }
    const yc = y - alto / 2;
    const base = yc - 1.1;
    e.texto(TEXTOS, centro(0), base - 0.2, 2.8, String(p.pos), "centro");
    ub.forEach((r, i) =>
      e.texto(
        TEXTOS,
        bordes[1] + 1.5,
        base + ((ub.length - 1) / 2 - i) * 3.4,
        2,
        r,
      ),
    );
    e.texto(TEXTOS, centro(2), base, 2.2, String(p.diam), "centro");
    croquis(e, p, bordes[3], yc, COLUMNAS[3].w);
    const total = (p.cant * iguales * p.largo) / 1000;
    [
      String(p.cant * iguales),
      num(p.largo / 1000),
      num(total),
      num(total * kgPerM(p.diam), 1),
    ].forEach((q, k) =>
      e.texto(TEXTOS, bordes[5 + k] - 2, base, 2.2, q, "der"),
    );
    fila(alto);
  }

  // Resumen por diámetro y notas, juntos en la misma hoja.
  const resumen = resumenAcero(det.posiciones, iguales);
  const notas = renglones(`Notas: ${NOTA_DOBLADO}`, 112);
  const altoFinal = 10 + (resumen.length + 2) * 6 + 4 + notas.length * 3.4;
  if (!entra(altoFinal)) nuevaHoja();
  y -= 7;
  e.texto(TEXTOS, IZQ + 3, y, 2.8, "RESUMEN POR DIÁMETRO");
  y -= 3;
  const cols = [IZQ + 3, IZQ + 23, IZQ + 55, IZQ + 85, IZQ + 117];
  const renglon = (celdas: string[]) => {
    celdas.forEach((c, k) => {
      if (c) e.texto(TEXTOS, cols[k + 1] - 2, y - 4.1, 2.2, c, "der");
    });
    e.rect(PLANILLA, cols[0], y - 6, cols[4] - cols[0], 6);
    for (const x of cols.slice(1, -1)) e.linea(PLANILLA, [x, y], [x, y - 6]);
    y -= 6;
  };
  renglon(["Ø (mm)", "Largo total (m)", "Peso (kg)", "Barras de 12 m"]);
  for (const r of resumen)
    renglon([String(r.diam), num(r.metros), num(r.kg, 1), String(r.barras12)]);
  renglon([
    "Total",
    "",
    num(
      resumen.reduce((a, r) => a + r.kg, 0),
      1,
    ),
    "",
  ]);
  y -= 5;
  for (const r of notas) {
    e.texto(TEXTOS, IZQ + 3, y, 1.8, r);
    y -= 3.4;
  }

  hojas.forEach((q, i) =>
    q.texto(
      TEXTOS,
      DER - 3,
      TOPE - 8,
      2.2,
      `Hoja ${i + 1} de ${hojas.length}`,
      "der",
    ),
  );
  return hojas;
}

export function vigaDxf(v: VigaDxfInput): string {
  const hojas = dibujarPlanilla(v);
  return escribirDxf(
    CAPAS,
    dibujarModelo(v),
    hojas.map((espacio, i) => ({
      nombre: hojas.length > 1 ? `Planilla A4 - ${i + 1}` : "Planilla A4",
      espacio,
    })),
  );
}

/** Descarga el DXF de la viga. */
export function exportarVigaDxf(v: VigaDxfInput) {
  const nombre = (v.nombre ?? "").replace(/[^\p{L}\p{N} _-]+/gu, "_").trim();
  const url = URL.createObjectURL(
    new Blob([vigaDxf(v)], { type: "application/dxf" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${nombre ? `Viga ${nombre}` : "Viga"} - detalle.dxf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
