// Dibujo técnico en cm (y hacia arriba), independiente de dónde se muestra:
// DibujoSvg lo pinta en pantalla y `aEspacio` lo pasa a AutoCAD.
import { Espacio, type Alineacion, type Punto } from "./dxf";
import {
  ARMADURA,
  COTAS,
  ESTRIBOS,
  HORMIGON,
  LETRA,
  TEXTOS,
} from "./planilla-dxf";

export type Capa = "hormigon" | "armadura" | "estribos" | "textos" | "cotas";

export type Trazo =
  | { t: "poli"; capa: Capa; pts: Punto[]; cerrada: boolean }
  | {
      t: "circulo";
      capa: Capa;
      x: number;
      y: number;
      r: number;
      lleno: boolean;
    }
  | {
      t: "texto";
      capa: Capa;
      x: number;
      y: number;
      alto: number;
      s: string;
      al: Alineacion;
      giro: number;
    };

export class Dibujo {
  readonly trazos: Trazo[] = [];

  poli(capa: Capa, pts: Punto[], cerrada = false) {
    this.trazos.push({ t: "poli", capa, pts, cerrada });
  }

  rect(capa: Capa, x: number, y: number, w: number, h: number) {
    this.poli(
      capa,
      [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ],
      true,
    );
  }

  circulo(capa: Capa, x: number, y: number, r: number, lleno = false) {
    this.trazos.push({ t: "circulo", capa, x, y, r, lleno });
  }

  texto(
    x: number,
    y: number,
    alto: number,
    s: string,
    al: Alineacion = "izq",
    giro = 0,
  ) {
    this.trazos.push({ t: "texto", capa: "textos", x, y, alto, s, al, giro });
  }

  /** Rótulo centrado en (x, y), con el número de posición en un círculo. Con
   *  `vertical` se lee desde la derecha de la hoja. */
  rotulo(
    x: number,
    y: number,
    alto: number,
    s: string,
    pos: number | null,
    vertical = false,
  ) {
    const ancho = s.length * alto * LETRA + (pos === null ? 0 : alto * 2.5);
    const p = (u: number, v: number): Punto =>
      vertical ? [x - v, y + u] : [x + u, y + v];
    const giro = vertical ? 90 : 0;
    let u = -ancho / 2;
    if (pos !== null) {
      this.circulo("textos", ...p(u + alto, alto * 0.5), alto * 0.95);
      this.texto(
        ...p(u + alto, alto * 0.1),
        alto * 0.8,
        String(pos),
        "centro",
        giro,
      );
      u += alto * 2.5;
    }
    this.texto(...p(u, 0), alto, s, "izq", giro);
  }

  /** Cota entre dos puntos alineados, con el número en cm. */
  cota(a: Punto, b: Punto, alto: number, s: string) {
    this.poli("cotas", [a, b]);
    const vertical = a[0] === b[0];
    const q = alto * 0.3;
    for (const [x, y] of [a, b])
      this.poli("cotas", [
        [x - q, y - q],
        [x + q, y + q],
      ]);
    const [mx, my] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (vertical) this.texto(mx - alto * 0.5, my, alto, s, "centro", 90);
    else this.texto(mx, my + alto * 0.5, alto, s, "centro");
  }

  /** Rectángulo que contiene todo: [x0, y0, x1, y1]. */
  extension(): [number, number, number, number] {
    const xs: number[] = [];
    const ys: number[] = [];
    const tocar = (x: number, y: number) => {
      xs.push(x);
      ys.push(y);
    };
    for (const q of this.trazos) {
      if (q.t === "poli") q.pts.forEach((p) => tocar(...p));
      else if (q.t === "circulo") {
        tocar(q.x - q.r, q.y - q.r);
        tocar(q.x + q.r, q.y + q.r);
      } else {
        const w = q.s.length * q.alto * LETRA;
        const i = q.al === "centro" ? -w / 2 : q.al === "der" ? -w : 0;
        if (q.giro) {
          tocar(q.x - q.alto, q.y + i);
          tocar(q.x, q.y + i + w);
        } else {
          tocar(q.x + i, q.y);
          tocar(q.x + i + w, q.y + q.alto);
        }
      }
    }
    if (!xs.length) return [0, 0, 1, 1];
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
}

const CAPA_DXF: Record<Capa, string> = {
  hormigon: HORMIGON,
  armadura: ARMADURA,
  estribos: ESTRIBOS,
  textos: TEXTOS,
  cotas: COTAS,
};

/** Agrega el dibujo a un espacio de AutoCAD, corrido `dy` cm. */
export function aEspacio(d: Dibujo, e = new Espacio(), dy = 0): Espacio {
  for (const q of d.trazos) {
    const capa = CAPA_DXF[q.capa];
    if (q.t === "poli")
      e.poli(
        capa,
        q.pts.map(([x, y]): Punto => [x, y + dy]),
        { cerrada: q.cerrada },
      );
    else if (q.t === "circulo")
      (q.lleno ? e.disco : e.circulo).call(e, capa, q.x, q.y + dy, q.r);
    else e.texto(capa, q.x, q.y + dy, q.alto, q.s, q.al, q.giro);
  }
  return e;
}
