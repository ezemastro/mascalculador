// Cómputo de la submuración anclada para un tramo de largo L (m):
//   hormigón del tabique y la zapata, acero por diámetro y anclajes
//   (cantidad, metros de perforación y de cordón, placas).
// Criterios (largos teóricos de colocación, sin empalmes):
// - Verticales de cada cara: L/sep + 1 barras de largo H + altura de zapata.
// - Horizontales mínimas de cada cara: H/sep + 1 barras de largo L.
// - Fajas de cada fila: las barras por cara × 2 caras, de largo L.
// - Zapata: transversales L/sep + 1 de largo B; longitudinales de reparto
//   Ø10 c/20 en el ancho B, de largo L.
// - Anclajes por fila: L/s redondeado hacia arriba. Cordón = largo total +
//   1 m de cola para el tesado.
import { ComputoAcc, type Computo } from "./computo";
import type { SubmuracionInput, SubmuracionResult } from "./submuracion-calc";
import type { DisenoResult, DisenoSubmuracion } from "./submuracion-diseno";
import type { BulboInput, BulboResult } from "./submuracion-bulbo";

export const COLA_TESADO = 1; // m de cordón fuera del tabique para tesar

export interface AnclajesFila {
  fila: number;
  cantidad: number;
  largoIGU: number;
  largoIRS: number;
  cordones: number; // por anclaje
}

export interface ComputoSubmuracion {
  L: number;
  computo: Computo;
  anclajes: AnclajesFila[];
  totAnclajes: number;
  perfIGU: number; // m de perforación con IGU
  perfIRS: number;
  cordonIGU: number; // m de cordón con IGU
  cordonIRS: number;
  tipoCordon: string;
}

export function computarSubmuracion(
  input: SubmuracionInput,
  r: SubmuracionResult,
  D: DisenoSubmuracion,
  dis: DisenoResult,
  B: BulboInput,
  bul: BulboResult,
): ComputoSubmuracion {
  const L = Math.max(0, D.largo);
  const H = input.H;
  const acc = new ComputoAcc();
  acc.concrete(D.e * H * L);
  acc.concrete(D.B * D.Hz * L);
  const nSep = (largoM: number, sepCm: number) => (sepCm > 0 ? Math.floor((largoM * 100) / sepCm) + 1 : 0);
  // Tabique
  acc.bar(dis.caraExc.barras.diam, nSep(L, dis.caraExc.barras.sep), H + D.Hz);
  acc.bar(dis.caraSuelo.barras.diam, nSep(L, dis.caraSuelo.barras.sep), H + D.Hz);
  acc.bar(dis.horizontal.diam, 2 * nSep(H, dis.horizontal.sep), L);
  for (const f of dis.fajas) acc.bar(f.diam, 2 * f.nBarras, L);
  // Zapata
  acc.bar(dis.zapata.barras.diam, nSep(L, dis.zapata.barras.sep), D.B);
  acc.bar(10, nSep(D.B, 20), L);

  const anclajes: AnclajesFila[] = bul.filas.map((f) => {
    const s = r.tiros.find((t) => t.fila === f.fila)?.s ?? 1;
    return {
      fila: f.fila,
      cantidad: L > 0 ? Math.ceil(L / s - 1e-9) : 0,
      largoIGU: f.IGU.Ltotal,
      largoIRS: f.IRS.Ltotal,
      cordones: f.toron,
    };
  });
  let perfIGU = 0;
  let perfIRS = 0;
  let cordonIGU = 0;
  let cordonIRS = 0;
  let totAnclajes = 0;
  for (const a of anclajes) {
    totAnclajes += a.cantidad;
    perfIGU += a.cantidad * a.largoIGU;
    perfIRS += a.cantidad * a.largoIRS;
    cordonIGU += a.cantidad * a.cordones * (a.largoIGU + COLA_TESADO);
    cordonIRS += a.cantidad * a.cordones * (a.largoIRS + COLA_TESADO);
  }
  return {
    L,
    computo: acc.finish(),
    anclajes,
    totAnclajes,
    perfIGU,
    perfIRS,
    cordonIGU,
    cordonIRS,
    tipoCordon: B.cordon,
  };
}
