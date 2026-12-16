// Exportación del detallado de una viga a AutoCAD: alzado y cortes en el
// espacio modelo (medidas reales en cm) y planilla de doblado en láminas A4.
import { Espacio, type Punto } from "./dxf";
import {
  ARMADURA,
  armarDxf,
  COTAS,
  descargarDxf,
  ESTRIBOS,
  HORMIGON,
  LETRA,
  TEXTOS,
} from "./planilla-dxf";
import { ganchoExterior, type DetalleViga } from "./viga-detalle";
import {
  cm,
  enFilas,
  puntosSeccion,
  rotuloBarra,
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

export const vigaDxf = (v: VigaDxfInput): string =>
  armarDxf(dibujarModelo(v), {
    titulo: `Viga ${titulo(v)}`,
    plural: "vigas",
    iguales: v.iguales,
    posiciones: v.det.posiciones,
    nota: NOTA_DOBLADO,
  });

/** Descarga el DXF de la viga. */
export const exportarVigaDxf = (v: VigaDxfInput) =>
  descargarDxf(`Viga ${v.nombre ?? ""}`, vigaDxf(v));
