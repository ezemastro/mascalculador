// Detallado de armaduras de una columna y planilla de doblado, a partir de las
// barras y estribos adoptados en la pantalla de resultados. Todo en mm.
//
// Criterios (CIRSOC 201-05):
// - Barras rectas desde el nivel de piso hasta el empalme del piso siguiente,
//   justo arriba del entrepiso. En el último piso terminan con gancho a 90°.
// - Empalme (12.16 y 12.17): por compresión si toda la sección queda
//   comprimida con las cargas mayoradas; si no, por tracción Clase B, porque se
//   empalman todas las barras en la misma sección.
// - Estribos (7.10.5): el primero y el último a media separación; toda barra de
//   esquina y una de cada dos intermedias quedan tomadas, y ninguna a más de
//   15 cm libres de una tomada. Las que hace falta tomar llevan una rama con
//   ganchos que une las dos caras.
// - Nudo: lleva estribos salvo que lleguen vigas de los cuatro lados.
import { Dibujo } from "./dibujo";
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

export const NOTA_COLUMNA =
  "Medidas exteriores en cm; largo de corte por el eje de la barra. Las barras nacen en el nivel de piso y su largo incluye el empalme con la columna de arriba; en las barras dobladas, el gancho es el extremo superior. Las barras que siguen se desvían hacia adentro con pendiente 1:6 como máximo, dentro de la altura de la viga. Estribos y ramas con ganchos a 135° y cola de 10·Ø. No incluye las esperas que vienen de abajo.";

export type TipoEmpalme = "auto" | "compresion" | "traccion";

/** Opciones de detallado que se guardan con la columna. */
export interface DetalleColumnaOpciones {
  rec?: number; // recubrimiento libre al estribo, mm
  hViga?: number; // altura de la viga o losa de arriba, mm
  ultimoPiso?: boolean;
  /** Llegan vigas de los cuatro lados: el nudo no lleva estribos. */
  vigas4?: boolean;
  empalme?: TipoEmpalme;
  iguales?: number;
}

export const REC_COLUMNA = 25;
export const H_VIGA_DEF = 400;

export interface ColumnaDetalleInput {
  cx: number;
  cy: number;
  lu: number;
  fc: number;
  fy: number;
  nEsquinas: number;
  nCarasX: number; // por cara izquierda/derecha
  nCarasY: number; // por cara inferior/superior
  dbEsquinas: number;
  dbCarasX: number;
  dbCarasY: number;
  phiEstribo: number;
  sEstribo: number;
  /** Solicitaciones mayoradas: kN y kN·m. */
  Pu: number;
  MuX: number;
  MuY: number;
  /** Hay momentos en las dos direcciones a la vez. Si no, la excentricidad
   *  mínima se considera en una dirección por vez. */
  biaxial: boolean;
  rec: number;
  hViga: number;
  ultimoPiso: boolean;
  vigas4: boolean;
  empalme: TipoEmpalme;
}

export interface BarraSeccion {
  x: number;
  y: number;
  diam: number;
  pos: number;
}

export interface GrupoBarras {
  pos: number;
  cant: number;
  diam: number;
  lapso: number;
  largo: number;
  z1: number; // extremo superior, desde el nivel de piso
  gancho: number; // 0 si sigue
}

export interface DetalleColumna {
  posiciones: Posicion[];
  barras: BarraSeccion[];
  grupos: GrupoBarras[];
  ramas: { a: Punto; b: Punto; pos: number }[];
  estribo: { pos: number; cant: number; niveles: number[] } | null;
  traccion: boolean;
  avisos: string[];
}

/** Barras intermedias (1…n) de una cara que necesitan una rama propia.
 *  `libre` es la distancia libre entre barras vecinas. */
export function intermediasTomadas(n: number, libre: number): number[] {
  const todas = Array.from({ length: n }, (_, i) => i + 1);
  if (libre > 150) return todas;
  if (n <= 1) return [];
  // Entre dos barras tomadas no puede quedar más de una suelta.
  if (n === 2) return todas;
  if (n === 4) return [2, 3];
  return todas.filter((i) => i % 2 === 0);
}

/** Empalme por yuxtaposición en compresión (12.16.1). */
export function empalmeCompresion(db: number, fc: number, fy: number): number {
  const l = (fy <= 420 ? 0.071 * fy : 0.13 * fy - 24) * db;
  return Math.max(l * (fc < 20 ? 4 / 3 : 1), 300);
}

/** Alguna fibra queda traccionada con las cargas mayoradas. */
function hayTraccion(p: ColumnaDetalleInput): boolean {
  const pu = p.Pu * 1e3;
  const mx = (6 * Math.abs(p.MuX) * 1e6) / (p.cy * p.cx ** 2);
  const my = (6 * Math.abs(p.MuY) * 1e6) / (p.cx * p.cy ** 2);
  const m = p.biaxial ? mx + my : Math.max(mx, my);
  return pu / (p.cx * p.cy) - m < 0;
}

export function detallarColumna(p: ColumnaDetalleInput): DetalleColumna {
  const { cx, cy, lu, fc, fy, rec, hViga, phiEstribo: de } = p;
  const avisos: string[] = [];
  const { posiciones, agregar } = crearPlanilla(avisos);
  const traccion =
    p.empalme === "auto" ? hayTraccion(p) : p.empalme === "traccion";

  const grupos: GrupoBarras[] = [];
  const longitudinal = (cant: number, diam: number, ubic: string): number => {
    if (cant <= 0) return 0;
    const lapso = ceilTo(
      traccion
        ? 1.3 * ldTraccion(diam, fc, fy, false, true)
        : empalmeCompresion(diam, fc, fy),
      50,
    );
    const gancho = p.ultimoPiso ? ganchoExterior(diam) : 0;
    const z1 = p.ultimoPiso
      ? floorTo(lu + hViga - rec, 10)
      : ceilTo(lu + hViga + lapso, 10);
    const po = agregar(
      diam,
      gancho ? "L" : "recta",
      z1,
      gancho,
      cant,
      largoDoblada(z1, gancho, gancho ? 1 : 0, diam),
      0,
      ubic,
      { haciaArriba: true, ganchoIzq: false, ganchoDer: gancho > 0 },
    );
    const g = grupos.find((q) => q.pos === po.pos);
    if (g) g.cant += cant;
    else
      grupos.push({
        pos: po.pos,
        cant,
        diam,
        lapso,
        largo: po.largo,
        z1,
        gancho,
      });
    return po.pos;
  };
  const posEsq = longitudinal(p.nEsquinas, p.dbEsquinas, "Esquinas");
  const posX = longitudinal(2 * p.nCarasX, p.dbCarasX, "Caras X");
  const posY = longitudinal(2 * p.nCarasY, p.dbCarasY, "Caras Y");

  // ---- Sección: origen en la esquina inferior izquierda ----
  const interno = rec + de;
  const e0 = interno + p.dbEsquinas / 2;
  const barras: BarraSeccion[] = [];
  const poner = (x: number, y: number, diam: number, pos: number) =>
    barras.push({ x, y, diam, pos });
  for (const [x, y] of [
    [e0, e0],
    [cx - e0, cy - e0],
    [cx - e0, e0],
    [e0, cy - e0],
  ])
    poner(x, y, p.dbEsquinas, posEsq);
  // Más de 4 de esquina: en paquete con la de la esquina, en diagonal primero.
  for (let i = 4; i < p.nEsquinas; i++) {
    const b = barras[i - 4];
    poner(
      b.x + (b.x < cx / 2 ? 1 : -1) * p.dbEsquinas,
      b.y,
      p.dbEsquinas,
      posEsq,
    );
  }
  const reparto = (n: number, largo: number) =>
    Array.from(
      { length: n },
      (_, i) => e0 + ((largo - 2 * e0) * (i + 1)) / (n + 1),
    );
  const ys = reparto(p.nCarasX, cy);
  const xs = reparto(p.nCarasY, cx);
  const ex = interno + p.dbCarasX / 2;
  const ey = interno + p.dbCarasY / 2;
  for (const y of ys) {
    poner(ex, y, p.dbCarasX, posX);
    poner(cx - ex, y, p.dbCarasX, posX);
  }
  for (const x of xs) {
    poner(x, ey, p.dbCarasY, posY);
    poner(x, cy - ey, p.dbCarasY, posY);
  }

  // Separación libre en cada cara (7.6.3) y barras que hay que tomar.
  const cara = (
    nombre: string,
    n: number,
    largo: number,
    db: number,
    paquete: number,
  ): number[] => {
    const paso = (largo - 2 * e0) / (n + 1);
    const gruesa = n ? Math.max(db, p.dbEsquinas) : p.dbEsquinas;
    const libre = paso - (n ? (db + p.dbEsquinas) / 2 : p.dbEsquinas);
    const min = Math.max(1.5 * gruesa, 40);
    if (libre - paquete * p.dbEsquinas < min)
      avisos.push(
        `Caras ${nombre}: quedan ${cm(Math.max(0, libre - paquete * p.dbEsquinas))} cm libres entre barras y el mínimo es ${cm(min)} cm. Poné menos barras o más gruesas.`,
      );
    return intermediasTomadas(n, libre);
  };
  const enPaquete =
    p.nEsquinas <= 4 ? 0 : p.nCarasY ? 1 : p.nEsquinas > 6 ? 2 : 1;
  const tomX = cara("X", p.nCarasX, cy, p.dbCarasX, 0);
  const tomY = cara("Y", p.nCarasY, cx, p.dbCarasY, enPaquete);

  // ---- Estribos ----
  const ramas: DetalleColumna["ramas"] = [];
  let estribo: DetalleColumna["estribo"] = null;
  if (de > 0 && p.sEstribo > 0) {
    const zona = p.vigas4 ? lu : lu + hViga - rec;
    const cant = Math.ceil(zona / p.sEstribo - 1e-6);
    const niveles = Array.from(
      { length: cant },
      (_, i) => ((i + 0.5) * zona) / cant,
    );
    const [a, b] = [cx - 2 * rec, cy - 2 * rec];
    const po = agregar(
      de,
      "estribo",
      a,
      b,
      cant,
      largoEstribo(a, b, de),
      0,
      "Estribos",
    );
    estribo = { pos: po.pos, cant, niveles };
    if (tomX.length) {
      const r = agregar(
        de,
        "gancho",
        0,
        a,
        cant * tomX.length,
        largoRama(a, de),
        0,
        "Ramas según X",
      );
      for (const i of tomX)
        ramas.push({
          a: [rec, ys[i - 1]],
          b: [cx - rec, ys[i - 1]],
          pos: r.pos,
        });
    }
    if (tomY.length) {
      const r = agregar(
        de,
        "gancho",
        0,
        b,
        cant * tomY.length,
        largoRama(b, de),
        0,
        "Ramas según Y",
      );
      for (const i of tomY)
        ramas.push({
          a: [xs[i - 1], rec],
          b: [xs[i - 1], cy - rec],
          pos: r.pos,
        });
    }
    if (ramas.length)
      avisos.push(
        `Hacen falta ${ramas.length} rama${ramas.length > 1 ? "s" : ""} adicional${ramas.length > 1 ? "es" : ""} en cada estribo para tomar las barras intermedias (art. 7.10.5.3). Están en esta planilla, pero no en el cómputo.`,
      );
    // Mínimos del estribo adoptado.
    const usados = [p.dbEsquinas];
    if (p.nCarasX) usados.push(p.dbCarasX);
    if (p.nCarasY) usados.push(p.dbCarasY);
    const [dMin, dMax] = [Math.min(...usados), Math.max(...usados)];
    const deMin = dMax <= 16 ? 6 : dMax <= 25 ? 8 : 10;
    if (de < deMin)
      avisos.push(
        `El estribo Ø${de} es chico para barras Ø${dMax}: el mínimo es Ø${deMin}.`,
      );
    const sMax = Math.min(12 * dMin, 48 * de, cx, cy);
    if (p.sEstribo > sMax + 0.5)
      avisos.push(
        `Estribos c/${cm(p.sEstribo)} cm: la separación máxima es ${cm(sMax)} cm (12·Ø de la barra, 48·Ø del estribo o el lado menor).`,
      );
  }

  // ---- Otros controles ----
  if (p.nEsquinas > 4)
    avisos.push(
      "Hay barras de esquina en paquete: se dibujan en contacto con la de la esquina. Sus empalmes deben alternarse (art. 12.14.2.2) y acá están todos a la misma altura.",
    );
  if (p.ultimoPiso) {
    for (const g of grupos) {
      const ldh = Math.max(
        ((0.24 * fy) / Math.sqrt(fc)) * g.diam,
        8 * g.diam,
        150,
      );
      if (hViga - rec < ldh)
        avisos.push(
          `Último piso: el gancho de Ø${g.diam} necesita ${cm(ceilTo(ldh, 10))} cm dentro de la viga y hay ${cm(hViga - rec)} cm.`,
        );
    }
  }
  const eje = e0;
  if (eje > 32)
    avisos.push(
      `El cálculo a flexión supone 3 cm del borde al eje de las barras; con este recubrimiento y estribo quedan ${cm(eje)} cm. ${eje <= 45 ? "La resistencia a flexión real es algo menor (del orden de 2 a 5 %)." : "La resistencia a flexión real es menor: revisala si está justa."}`,
    );
  return { posiciones, barras, grupos, ramas, estribo, traccion, avisos };
}

/** Alzado: columna con su armadura y, al costado, cada barra suelta. */
export function dibujarColumnaAlzado(
  p: ColumnaDetalleInput,
  det: DetalleColumna,
  titulo: string,
  t = 9,
): Dibujo {
  const d = new Dibujo();
  const [w, lu, hv, rec] = [p.cx, p.lu, p.hViga, p.rec].map((v) => v / 10);
  const techo = lu + hv;
  const lapMax = Math.max(0, ...det.grupos.map((g) => g.lapso)) / 10;
  const zFin = p.ultimoPiso ? techo : techo + lapMax + t * 2;
  const vuelo = Math.max(w * 0.6, 30);
  const abajo = -t * 4;

  // Corte de hormigón: zigzag donde la pieza sigue.
  const corte = (x: number, z: number) => {
    const q = t * 0.5;
    d.poli("cotas", [
      [x - q, z],
      [x + w * 0.4, z],
      [x + w * 0.45, z + q],
      [x + w * 0.55, z - q],
      [x + w * 0.6, z],
      [x + w + q, z],
    ]);
  };
  d.poli("hormigon", [
    [0, abajo],
    [0, 0],
    [-vuelo, 0],
  ]);
  d.poli("hormigon", [
    [w, abajo],
    [w, 0],
    [w + vuelo, 0],
  ]);
  d.poli("hormigon", [
    [-vuelo, lu],
    [0, lu],
    [0, 0],
  ]);
  d.poli("hormigon", [
    [w + vuelo, lu],
    [w, lu],
    [w, 0],
  ]);
  corte(0, abajo);
  if (p.ultimoPiso)
    d.poli("hormigon", [
      [-vuelo, techo],
      [w + vuelo, techo],
    ]);
  else {
    d.poli("hormigon", [
      [-vuelo, techo],
      [0, techo],
      [0, zFin],
    ]);
    d.poli("hormigon", [
      [w + vuelo, techo],
      [w, techo],
      [w, zFin],
    ]);
    corte(0, zFin);
  }

  // Barras que se ven en esta cara: las de la cara inferior de la sección.
  const vistas = det.barras
    .filter((b) => b.y < p.cy / 2 && !esLateral(b, p))
    .sort((a, b) => a.x - b.x);
  for (const b of vistas) {
    const g = det.grupos.find((q) => q.pos === b.pos)!;
    const x = b.x / 10;
    const s = x <= w / 2 ? 1 : -1;
    const db = b.diam / 10;
    const corrida = x + s * db;
    const z1 = g.z1 / 10;
    if (g.gancho) {
      // El gancho se recorta al ancho del dibujo: su medida va en la planilla.
      d.poli("armadura", [
        [x, 0],
        [x, z1],
        [x + s * Math.min(g.gancho / 10, w / 2 + vuelo), z1],
      ]);
    } else {
      const desvio = Math.min(6 * db, hv);
      d.poli("armadura", [
        [x, 0],
        [x, techo - desvio],
        [corrida, techo],
        [corrida, z1],
      ]);
      // Arranque de las barras del piso siguiente.
      d.poli("cotas", [
        [x, techo],
        [x, zFin],
      ]);
    }
    // Esperas del piso de abajo.
    d.poli("cotas", [
      [corrida, abajo],
      [corrida, g.lapso / 10],
    ]);
  }
  for (const z of det.estribo?.niveles ?? [])
    d.poli("estribos", [
      [rec, z / 10],
      [w - rec, z / 10],
    ]);

  // Cotas a la izquierda.
  const x1 = -vuelo - t * 1.5;
  const x2 = x1 - t * 2.2;
  const e = (v: number) => cm(v * 10);
  d.cota([x1, 0], [x1, lu], t, e(lu));
  d.cota([x1, lu], [x1, techo], t, e(hv));
  if (!p.ultimoPiso && lapMax)
    d.cota([x1, techo], [x1, techo + lapMax], t, e(lapMax));
  if (det.estribo) {
    const z = det.estribo.niveles;
    d.cota([x2, z[0] / 10], [x2, z[z.length - 1] / 10], t, "");
    d.rotulo(
      x2 - t * 0.6,
      (z[0] + z[z.length - 1]) / 20,
      t,
      `${det.estribo.cant} estr. Ø${p.phiEstribo} c/${cm(p.sEstribo)}`,
      det.estribo.pos,
      true,
    );
  }

  // Barras sueltas a la derecha, a la misma altura que en la columna.
  let x = w + vuelo + t * 3.5;
  for (const g of det.grupos) {
    const z1 = g.z1 / 10;
    const pts: Punto[] = [
      [x, 0],
      [x, z1],
    ];
    if (g.gancho) pts.push([x + g.gancho / 10, z1]);
    d.poli("armadura", pts);
    d.rotulo(
      x - t * 0.5,
      z1 / 2,
      t,
      `${g.cant} Ø${g.diam}  L = ${num(g.largo / 1000)} m`,
      g.pos,
      true,
    );
    x += Math.max(t * 3.5, g.gancho / 10 + t * 2.5);
  }

  d.texto(w + vuelo, t * 0.5 - t * 2, t * 0.9, "Nivel de piso");
  const [ex0, , , ey1] = d.extension();
  d.texto(ex0, ey1 + t * 1.6, t * 1.3, titulo);
  return d;
}

/** La barra es de una cara lateral (izquierda o derecha), no de la inferior. */
const esLateral = (b: BarraSeccion, p: ColumnaDetalleInput) =>
  b.y > p.rec + p.phiEstribo + Math.max(p.dbEsquinas, p.dbCarasY);

/** Corte horizontal con las barras, el estribo y las ramas en su lugar. */
export function dibujarColumnaSeccion(
  p: ColumnaDetalleInput,
  det: DetalleColumna,
  tFijo?: number,
  titulo = "CORTE",
): Dibujo {
  const d = new Dibujo();
  const [w, h, rec] = [p.cx / 10, p.cy / 10, p.rec / 10];
  const t = tFijo ?? Math.max(w, h) / 16;
  d.rect("hormigon", 0, 0, w, h);
  if (det.estribo) {
    d.rect("estribos", rec, rec, w - 2 * rec, h - 2 * rec);
    // Ganchos a 135° en la esquina superior izquierda.
    const c = Math.min(w, h) * 0.14;
    const q = p.phiEstribo / 10 + p.dbEsquinas / 20;
    d.poli("estribos", [
      [rec + q, h - rec],
      [rec + q + c, h - rec - c],
    ]);
    d.poli("estribos", [
      [rec, h - rec - q],
      [rec + c, h - rec - q - c],
    ]);
  }
  for (const r of det.ramas) {
    const [a, b] = [r.a, r.b].map(([x, y]): Punto => [x / 10, y / 10]);
    const c = Math.min(w, h) * 0.07;
    // La rama pasa al costado de la barra y la abraza con los ganchos.
    const o = p.phiEstribo / 20 + (p.nCarasX ? p.dbCarasX : p.dbCarasY) / 20;
    d.poli(
      "estribos",
      a[1] === b[1]
        ? [
            [a[0] + c, a[1] + o + c * 0.6],
            [a[0], a[1] + o * 0.6],
            [a[0] + c * 0.4, a[1] - o],
            [b[0] - c * 0.4, b[1] - o],
            [b[0], b[1] + o * 0.6],
            [b[0] - c, b[1] + o + c * 0.6],
          ]
        : [
            [a[0] + o + c * 0.6, a[1] + c],
            [a[0] + o * 0.6, a[1]],
            [a[0] - o, a[1] + c * 0.4],
            [b[0] - o, b[1] - c * 0.4],
            [b[0] + o * 0.6, b[1]],
            [b[0] + o + c * 0.6, b[1] - c],
          ],
    );
  }
  for (const b of det.barras)
    d.circulo("armadura", b.x / 10, b.y / 10, b.diam / 20, true);

  d.cota([0, -t * 2.2], [w, -t * 2.2], t, cm(p.cx));
  d.cota([-t * 1.2, 0], [-t * 1.2, h], t, cm(p.cy));
  // Referencias, una por renglón.
  const lineas: [string, number][] = det.grupos.map((g) => [
    `${g.cant} Ø${g.diam}`,
    g.pos,
  ]);
  if (det.estribo)
    lineas.push([
      `Estribos Ø${p.phiEstribo} c/${cm(p.sEstribo)}`,
      det.estribo.pos,
    ]);
  for (const pos of new Set(det.ramas.map((r) => r.pos)))
    lineas.push([
      `Ramas Ø${p.phiEstribo}, ${det.ramas.filter((r) => r.pos === pos).length} por estribo`,
      pos,
    ]);
  lineas.forEach(([s, pos], i) => {
    const ancho = s.length * t * 0.8 + t * 2.5;
    d.rotulo(ancho / 2, -t * (4.5 + 2.3 * i), t, s, pos);
  });
  d.texto(0, h + t, t * 1.3, titulo);
  return d;
}
