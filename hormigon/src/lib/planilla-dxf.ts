// Planilla de doblado en láminas A4 de AutoCAD, común a vigas, losas y demás
// elementos, y armado final del archivo DXF.
import { kgPerM } from "./computo";
import { escribirDxf, Espacio, type CapaDxf, type Punto } from "./dxf";
import { resumenAcero, type Posicion } from "./viga-detalle";
import { cm, num, ubicaciones } from "./viga-dibujo";

export const HORMIGON = "MAS_HORMIGON";
export const ARMADURA = "MAS_ARMADURA";
export const ESTRIBOS = "MAS_ESTRIBOS";
export const TEXTOS = "MAS_TEXTOS";
export const COTAS = "MAS_COTAS";
export const PLANILLA = "MAS_PLANILLA";

export const CAPAS: CapaDxf[] = [
  { nombre: HORMIGON, color: 7, grosor: 35 },
  { nombre: ARMADURA, color: 1, grosor: 50 },
  { nombre: ESTRIBOS, color: 3, grosor: 25 },
  { nombre: TEXTOS, color: 7, grosor: 18 },
  { nombre: COTAS, color: 8, grosor: 13 },
  { nombre: PLANILLA, color: 8, grosor: 18 },
];

/** Ancho medio de una letra Arial respecto de su altura. */
export const LETRA = 0.8;

export interface PlanillaDxfInput {
  /** Ej.: "Viga V1 - 20x50 cm". */
  titulo: string;
  /** Para "3 vigas iguales". */
  plural: string;
  iguales: number;
  posiciones: Posicion[];
  nota: string;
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
  if (p.forma === "levantada" && p.tramos) {
    const [t0, , m, , t1] = p.tramos;
    const [yb, ya] = [yc - 2.2, yc + 2.8];
    const [a, z] = [x + 5, x + w - 5];
    const pts: Punto[] = [];
    if (t0 > 0) pts.push([a, ya], [a + 11, ya], [a + 16, yb]);
    else pts.push([a + 4, yb]);
    if (t1 > 0) pts.push([z - 16, yb], [z - 11, ya], [z, ya]);
    else pts.push([z - 4, yb]);
    e.poli(ARMADURA, pts);
    const [mi, mz] = [t0 > 0 ? a + 16 : a + 4, t1 > 0 ? z - 16 : z - 4];
    e.texto(TEXTOS, (mi + mz) / 2, yb - t - 1, t, cm(m), "centro");
    if (t0 > 0) {
      e.texto(TEXTOS, a + 5.5, ya + 1, t, cm(t0), "centro");
      e.texto(TEXTOS, a + 12.5, yb - 0.6, t, cm(p.tramos[1]), "der");
    }
    if (t1 > 0) {
      e.texto(TEXTOS, z - 5.5, ya + 1, t, cm(t1), "centro");
      e.texto(TEXTOS, z - 12.5, yb - 0.6, t, cm(p.tramos[3]));
    }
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
export function dibujarPlanilla(v: PlanillaDxfInput): Espacio[] {
  const { posiciones, iguales } = v;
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
    const sub = `${v.titulo}${iguales > 1 ? ` - ${iguales} ${v.plural} iguales` : ""}`;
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
  for (const p of posiciones) {
    const ub = renglones(ubicaciones(p.ubicacion), 24);
    if (p.empalmes > 0)
      ub.push(
        ...renglones(
          `${p.empalmes} empalme${p.empalmes > 1 ? "s" : ""} de ${cm(p.lapso)} cm incluido${p.empalmes > 1 ? "s" : ""}`,
          24,
        ),
      );
    const alto = Math.max(
      p.forma === "estribo"
        ? 18
        : p.forma === "gancho" || p.forma === "levantada"
          ? 15
          : 13,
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
  const resumen = resumenAcero(posiciones, iguales);
  const notas = renglones(`Notas: ${v.nota}`, 112);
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

/** Archivo DXF completo: dibujo en el modelo y planilla en láminas A4. */
export function armarDxf(modelo: Espacio, planilla: PlanillaDxfInput): string {
  const hojas = dibujarPlanilla(planilla);
  return escribirDxf(
    CAPAS,
    modelo,
    hojas.map((espacio, i) => ({
      nombre: hojas.length > 1 ? `Planilla A4 - ${i + 1}` : "Planilla A4",
      espacio,
    })),
  );
}

/** Descarga un DXF con un nombre de archivo válido. */
export function descargarDxf(nombre: string, contenido: string) {
  const limpio = nombre.replace(/[^\p{L}\p{N} _-]+/gu, "_").trim();
  const url = URL.createObjectURL(
    new Blob([contenido], { type: "application/dxf" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${limpio} - detalle.dxf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
