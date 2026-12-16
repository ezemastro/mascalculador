// Escritor mínimo de DXF (AutoCAD 2000 en adelante, texto ASCII): espacio
// modelo en cm reales y láminas A4 verticales en mm, listas para imprimir 1:1.

export type Punto = [x: number, y: number];
export type Alineacion = "izq" | "centro" | "der";

export interface CapaDxf {
  nombre: string;
  color: number; // índice de color de AutoCAD
  grosor: number; // centésimas de mm
}

/** Texto seguro para DXF: sin caracteres de control y con los no ASCII (Ø, ñ,
 *  tildes) en la forma \U+XXXX, que AutoCAD lee en cualquier idioma. */
const texto = (s: string) =>
  s
    .replace(/\s/g, " ")
    .replace(/\\/g, "/")
    .replace(/%%/g, "%")
    .replace(/\^/g, "^ ")
    .replace(
      /[^\x20-\x7e]/g,
      (c) =>
        `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}`,
    );

const n = (v: number) => String(Math.round(v * 1e4) / 1e4);

/** Entidades de un espacio (modelo o lámina). */
export class Espacio {
  readonly ents: { tipo: string; capa: string; datos: string[] }[] = [];
  minX = Infinity;
  minY = Infinity;
  maxX = -Infinity;
  maxY = -Infinity;

  private tocar(x: number, y: number) {
    this.minX = Math.min(this.minX, x);
    this.maxX = Math.max(this.maxX, x);
    this.minY = Math.min(this.minY, y);
    this.maxY = Math.max(this.maxY, y);
  }

  linea(capa: string, a: Punto, b: Punto) {
    this.tocar(...a);
    this.tocar(...b);
    this.ents.push({
      tipo: "LINE",
      capa,
      datos: [
        "100",
        "AcDbLine",
        "10",
        n(a[0]),
        "20",
        n(a[1]),
        "30",
        "0",
        "11",
        n(b[0]),
        "21",
        n(b[1]),
        "31",
        "0",
      ],
    });
  }

  /** Polilínea; `curvas[i]` es el bulge del lado que sale del punto i. */
  poli(
    capa: string,
    pts: Punto[],
    o: { cerrada?: boolean; ancho?: number; curvas?: number[] } = {},
  ) {
    const datos = [
      "100",
      "AcDbPolyline",
      "90",
      String(pts.length),
      "70",
      o.cerrada ? "1" : "0",
      "43",
      n(o.ancho ?? 0),
    ];
    pts.forEach(([x, y], i) => {
      this.tocar(x, y);
      datos.push("10", n(x), "20", n(y));
      if (o.curvas?.[i]) datos.push("42", n(o.curvas[i]));
    });
    this.ents.push({ tipo: "LWPOLYLINE", capa, datos });
  }

  rect(capa: string, x: number, y: number, w: number, h: number) {
    this.poli(
      capa,
      [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ],
      { cerrada: true },
    );
  }

  circulo(capa: string, x: number, y: number, r: number) {
    this.tocar(x - r, y - r);
    this.tocar(x + r, y + r);
    this.ents.push({
      tipo: "CIRCLE",
      capa,
      datos: [
        "100",
        "AcDbCircle",
        "10",
        n(x),
        "20",
        n(y),
        "30",
        "0",
        "40",
        n(r),
      ],
    });
  }

  /** Círculo lleno (polilínea con ancho). */
  disco(capa: string, x: number, y: number, r: number) {
    this.poli(
      capa,
      [
        [x - r / 2, y],
        [x + r / 2, y],
      ],
      { cerrada: true, ancho: r, curvas: [1, 1] },
    );
  }

  texto(
    capa: string,
    x: number,
    y: number,
    alto: number,
    s: string,
    al: Alineacion = "izq",
    giro = 0,
  ) {
    this.tocar(x, y);
    this.tocar(x, y + alto);
    const h = al === "centro" ? "1" : al === "der" ? "2" : "0";
    this.ents.push({
      tipo: "TEXT",
      capa,
      datos: [
        "100",
        "AcDbText",
        "10",
        n(x),
        "20",
        n(y),
        "30",
        "0",
        "40",
        n(alto),
        "1",
        texto(s),
        "50",
        n(giro),
        "7",
        "MAS",
        "72",
        h,
        ...(al === "izq" ? [] : ["11", n(x), "21", n(y), "31", "0"]),
        "100",
        "AcDbText",
      ],
    });
  }
}

export interface Lamina {
  nombre: string;
  espacio: Espacio;
}

export function escribirDxf(
  capas: CapaDxf[],
  modelo: Espacio,
  laminas: Lamina[],
): string {
  const out: string[] = [];
  const p = (...xs: (string | number)[]) => {
    for (const x of xs) out.push(String(x));
  };
  let ultimo = 0x100;
  const id = () => (ultimo++).toString(16).toUpperCase();

  const T = {
    vport: id(),
    ltype: id(),
    layer: id(),
    style: id(),
    view: id(),
    ucs: id(),
    appid: id(),
    dimstyle: id(),
    blkrec: id(),
  };
  const raiz = id();
  const dGrupo = id();
  const dLayout = id();
  // Estilo de impresión "Normal", que AutoCAD exige en cada capa.
  const dEstilos = id();
  const normal = id();
  const espacios = [
    { bloque: "*Model_Space", nombre: "Model", esp: modelo },
    ...laminas.map((l, i) => ({
      bloque: i === 0 ? "*Paper_Space" : `*Paper_Space${i - 1}`,
      nombre: l.nombre,
      esp: l.espacio,
    })),
  ].map((e) => ({ ...e, rec: id(), layout: id(), ini: id(), fin: id() }));
  const extension = (e: Espacio) =>
    e.ents.length ? [e.minX, e.minY, e.maxX, e.maxY] : [0, 0, 1, 1];
  const [mx0, my0, mx1, my1] = extension(modelo);

  // ---- Tablas, bloques, entidades y objetos (el encabezado va al final,
  //      cuando ya se sabe el último identificador) ----
  const tabla = (nombre: string, h: string, cant: number) =>
    p(0, "TABLE", 2, nombre, 5, h, 330, 0, 100, "AcDbSymbolTable", 70, cant);
  const registro = (tipo: string, h: string, dueno: string, clase: string) =>
    p(
      0,
      tipo,
      tipo === "DIMSTYLE" ? 105 : 5,
      h,
      330,
      dueno,
      100,
      "AcDbSymbolTableRecord",
      100,
      clase,
    );
  const finTabla = () => p(0, "ENDTAB");

  p(0, "SECTION", 2, "CLASSES", 0, "ENDSEC");
  p(0, "SECTION", 2, "TABLES");

  tabla("VPORT", T.vport, 1);
  registro("VPORT", id(), T.vport, "AcDbViewportTableRecord");
  const alto = Math.max((my1 - my0) * 1.1, ((mx1 - mx0) * 1.1) / 1.8);
  p(
    2,
    "*Active",
    70,
    0,
    10,
    0,
    20,
    0,
    11,
    1,
    21,
    1,
    12,
    n((mx0 + mx1) / 2),
    22,
    n((my0 + my1) / 2),
    13,
    0,
    23,
    0,
    14,
    10,
    24,
    10,
    15,
    10,
    25,
    10,
    16,
    0,
    26,
    0,
    36,
    1,
    17,
    0,
    27,
    0,
    37,
    0,
    40,
    n(alto),
    41,
    1.8,
    42,
    50,
    43,
    0,
    44,
    0,
    50,
    0,
    51,
    0,
    71,
    0,
    72,
    1000,
    73,
    1,
    74,
    3,
    75,
    0,
    76,
    0,
    77,
    0,
    78,
    0,
  );
  finTabla();

  tabla("LTYPE", T.ltype, 3);
  for (const [nom, desc] of [
    ["ByBlock", ""],
    ["ByLayer", ""],
    ["Continuous", "Solid line"],
  ]) {
    registro("LTYPE", id(), T.ltype, "AcDbLinetypeTableRecord");
    p(2, nom, 70, 0, 3, desc, 72, 65, 73, 0, 40, 0);
  }
  finTabla();

  tabla("LAYER", T.layer, capas.length + 1);
  for (const c of [{ nombre: "0", color: 7, grosor: 25 }, ...capas]) {
    registro("LAYER", id(), T.layer, "AcDbLayerTableRecord");
    p(
      2,
      c.nombre,
      70,
      0,
      62,
      c.color,
      6,
      "Continuous",
      370,
      c.grosor,
      390,
      normal,
    );
  }
  finTabla();

  tabla("STYLE", T.style, 2);
  for (const nom of ["Standard", "MAS"]) {
    registro("STYLE", id(), T.style, "AcDbTextStyleTableRecord");
    p(
      2,
      nom,
      70,
      0,
      40,
      0,
      41,
      1,
      50,
      0,
      71,
      0,
      42,
      2.5,
      3,
      "arial.ttf",
      4,
      "",
    );
  }
  finTabla();

  tabla("VIEW", T.view, 0);
  finTabla();
  tabla("UCS", T.ucs, 0);
  finTabla();

  tabla("APPID", T.appid, 1);
  registro("APPID", id(), T.appid, "AcDbRegAppTableRecord");
  p(2, "ACAD", 70, 0);
  finTabla();

  tabla("DIMSTYLE", T.dimstyle, 1);
  p(100, "AcDbDimStyleTable", 71, 0);
  registro("DIMSTYLE", id(), T.dimstyle, "AcDbDimStyleTableRecord");
  p(2, "Standard", 70, 0);
  finTabla();

  tabla("BLOCK_RECORD", T.blkrec, espacios.length);
  for (const e of espacios) {
    registro("BLOCK_RECORD", e.rec, T.blkrec, "AcDbBlockTableRecord");
    p(2, e.bloque, 340, e.layout);
  }
  finTabla();
  p(0, "ENDSEC");

  const entidades = (e: (typeof espacios)[number], papel: boolean) => {
    for (const x of e.esp.ents) {
      p(0, x.tipo, 5, id(), 330, e.rec, 100, "AcDbEntity");
      if (papel) p(67, 1);
      p(8, x.capa, ...x.datos);
    }
  };

  p(0, "SECTION", 2, "BLOCKS");
  espacios.forEach((e, i) => {
    const papel = i > 0;
    p(0, "BLOCK", 5, e.ini, 330, e.rec, 100, "AcDbEntity");
    if (papel) p(67, 1);
    p(
      8,
      0,
      100,
      "AcDbBlockBegin",
      2,
      e.bloque,
      70,
      0,
      10,
      0,
      20,
      0,
      30,
      0,
      3,
      e.bloque,
      1,
      "",
    );
    // La primera lámina es la activa: sus entidades van en ENTITIES.
    if (i > 1) entidades(e, papel);
    p(0, "ENDBLK", 5, e.fin, 330, e.rec, 100, "AcDbEntity");
    if (papel) p(67, 1);
    p(8, 0, 100, "AcDbBlockEnd");
  });
  p(0, "ENDSEC");

  p(0, "SECTION", 2, "ENTITIES");
  entidades(espacios[0], false);
  if (espacios[1]) entidades(espacios[1], true);
  p(0, "ENDSEC");

  p(0, "SECTION", 2, "OBJECTS");
  p(0, "DICTIONARY", 5, raiz, 330, 0, 100, "AcDbDictionary", 281, 1);
  p(3, "ACAD_GROUP", 350, dGrupo, 3, "ACAD_LAYOUT", 350, dLayout);
  p(3, "ACAD_PLOTSTYLENAME", 350, dEstilos);
  p(0, "DICTIONARY", 5, dGrupo, 330, raiz, 100, "AcDbDictionary", 281, 1);
  p(0, "ACDBDICTIONARYWDFLT", 5, dEstilos, 330, raiz);
  p(100, "AcDbDictionary", 281, 1, 3, "Normal", 350, normal);
  p(100, "AcDbDictionaryWithDefault", 340, normal);
  p(0, "ACDBPLACEHOLDER", 5, normal, 330, dEstilos);
  p(0, "DICTIONARY", 5, dLayout, 330, raiz, 100, "AcDbDictionary", 281, 1);
  for (const e of espacios) p(3, e.nombre, 350, e.layout);
  espacios.forEach((e, i) => {
    const papel = i > 0;
    const [x0, y0, x1, y1] = extension(e.esp);
    p(0, "LAYOUT", 5, e.layout, 330, dLayout, 100, "AcDbPlotSettings");
    p(
      1,
      "",
      2,
      papel ? "DWG To PDF.pc3" : "none_device",
      4,
      "ISO_full_bleed_A4_(210.00_x_297.00_MM)",
      6,
      "",
      40,
      0,
      41,
      0,
      42,
      0,
      43,
      0,
      44,
      210,
      45,
      297,
      46,
      0,
      47,
      0,
      // Ventana = contorno de la lámina, centrada en la hoja.
      48,
      n(x0),
      49,
      n(y0),
      140,
      n(x1),
      141,
      n(y1),
      142,
      1,
      143,
      1,
      // Con estilos y espesores; el modelo, además, ajustado a la hoja.
      70,
      papel ? 4 + 32 + 128 + 512 : 4 + 16 + 32 + 128 + 1024,
      72,
      1,
      73,
      papel ? 0 : 1,
      74,
      papel ? 4 : 1,
      7,
      "monochrome.ctb",
      75,
      papel ? 16 : 0,
      147,
      1,
      148,
      0,
      149,
      0,
    );
    p(
      100,
      "AcDbLayout",
      1,
      e.nombre,
      70,
      1,
      71,
      i,
      10,
      0,
      20,
      0,
      11,
      papel ? 210 : 420,
      21,
      297,
      12,
      0,
      22,
      0,
      32,
      0,
      14,
      n(x0),
      24,
      n(y0),
      34,
      0,
      15,
      n(x1),
      25,
      n(y1),
      35,
      0,
      146,
      0,
      13,
      0,
      23,
      0,
      33,
      0,
      16,
      1,
      26,
      0,
      36,
      0,
      17,
      0,
      27,
      1,
      37,
      0,
      76,
      0,
      330,
      e.rec,
    );
  });
  p(0, "ENDSEC", 0, "EOF");

  const encabezado = [
    0,
    "SECTION",
    2,
    "HEADER",
    9,
    "$ACADVER",
    1,
    "AC1015",
    9,
    "$DWGCODEPAGE",
    3,
    "ANSI_1252",
    9,
    "$HANDSEED",
    5,
    ultimo.toString(16).toUpperCase(),
    9,
    "$INSUNITS",
    70,
    5, // cm
    9,
    "$MEASUREMENT",
    70,
    1,
    9,
    "$LUNITS",
    70,
    2,
    9,
    "$TILEMODE",
    70,
    1,
    9,
    "$PSTYLEMODE",
    290,
    1,
    9,
    "$LWDISPLAY",
    290,
    1,
    9,
    "$EXTMIN",
    10,
    n(mx0),
    20,
    n(my0),
    30,
    0,
    9,
    "$EXTMAX",
    10,
    n(mx1),
    20,
    n(my1),
    30,
    0,
    0,
    "ENDSEC",
  ];
  return [...encabezado, ...out].join("\r\n") + "\r\n";
}
