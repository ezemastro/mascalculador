/**
 * Storage compartido entre apps/steel y apps/concrete.
 *
 * Estrategia de prefijos: todas las keys de localStorage usan el helper `key()`
 * que devuelve `${app}:${name}`. Asi steel y concrete no colisionan.
 *
 * - Funciones GENERICAS (sobre SavedBeam) reciben `app: App` como primer parametro.
 * - Funciones ESPECIFICAS de acero (viga, columna, cartel) hardcodean `app = "steel"`.
 * - Funciones ESPECIFICAS de hormigon (losas, compat, bases, RC column) hardcodean
 *   `app = "concrete"`. Aunque viven en shared (por reuso con acero), son de uso
 *   exclusivo de apps/concrete.
 */

import type {
  EdgeIndex,
  SlabInput,
  SlabResult,
  CompatResult,
} from "./slab-types";
import type { App, Load, SupportType } from "./types";

export type { App };

export function key(app: App, name: string): string {
  return `${app}:${name}`;
}

// ---- Constantes (nombres base, sin prefijo — `key()` los prefijia) ----

const SAVES_KEY = "beam_saves";
const LAST_FORM_KEY = "last_form";
const LAST_COLUMN_FORM_KEY = "last_column_form";
const LAST_CARTEL_FORM_KEY = "last_cartel_form";
const LAST_BASES_FORM_KEY = "last_bases_form";
const LAST_CABEZAL_FORM_KEY = "last_cabezal_form";
const LAST_PILECAP_FORM_KEY = "last_pilecap_form";
const LAST_CONCRETE_FORM_KEY = "last_concrete_form";
const LAST_RC_COLUMN_FORM_KEY = "last_rc_column_form";
const LAST_SLAB_FORM_KEY = "last_slab_form";
const LAST_MURO_FORM_KEY = "last_muro_form";
const COMPAT_KEY = "saved-compats";
const SUPPORT_KEY = "saved-supports";
const COMPAT_REINF_KEY = "compat-reinf";

// ---- Tipos genericos ----

export type SaveType =
  | "acero"
  | "hormigon"
  | "bases"
  | "columna"
  | "cartel"
  | "losa"
  | "rc-columna"
  | "cabezal"
  | "pilecap"
  | "muro"
  | "submuracion";

export interface SavedBeam {
  id: string;
  name: string;
  type: SaveType;
  date: string;
  data: Record<string, unknown>;
}

// ---- Funciones genericas (reciben `app`) ----

export function listSaves(app: App): SavedBeam[] {
  try {
    const raw = localStorage.getItem(key(app, SAVES_KEY));
    if (!raw) return [];
    return JSON.parse(raw) as SavedBeam[];
  } catch {
    return [];
  }
}

function writeSaves(app: App, saves: SavedBeam[]): void {
  localStorage.setItem(key(app, SAVES_KEY), JSON.stringify(saves));
}

/** Crea un nuevo guardado. Lanza error si ya existe uno con el mismo nombre. */
export function saveBeam(
  app: App,
  name: string,
  type: SaveType,
  data: Record<string, unknown>,
): SavedBeam {
  const saves = listSaves(app);

  const existing = saves.find(
    (s) => s.name.toLowerCase() === name.toLowerCase() && s.type === type,
  );
  if (existing) {
    throw new Error(`Ya existe un elemento guardado con el nombre "${name}".`);
  }

  const dataWithName = { ...data, name };

  const beam: SavedBeam = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name,
    type,
    date: new Date().toLocaleString(),
    data: dataWithName,
  };
  saves.push(beam);
  writeSaves(app, saves);
  return beam;
}

/** Actualiza un guardado existente por id. Mantiene el mismo id, nombre y fecha original. */
export function updateSave(
  app: App,
  id: string,
  data: Record<string, unknown>,
): SavedBeam | null {
  const saves = listSaves(app);
  const idx = saves.findIndex((s) => s.id === id);
  if (idx === -1) return null;

  const dataWithName = { ...data, name: saves[idx].name };

  saves[idx] = {
    ...saves[idx],
    data: dataWithName,
    date: new Date().toLocaleString(),
  };
  writeSaves(app, saves);
  return saves[idx];
}

export function deleteSave(app: App, id: string): void {
  writeSaves(
    app,
    listSaves(app).filter((s) => s.id !== id),
  );
}

export function getSavedBeams(app: App, type: SaveType): SavedBeam[] {
  return listSaves(app).filter((s) => s.type === type);
}

// ---- Especificas de acero (viga) ----

export interface LastFormState {
  spanCount: number;
  spanLengths: number[];
  supportTypes: string[];
  loads: Load[];
  profileName: string;
  profileType?: string;
  Fy: number;
  Lb: number;
  Lb1: number;
  Lb2: number;
  Cb: number;
  deflectionLimit: number;
  loadPosition: string;
}

export function saveLastFormState(state: LastFormState): void {
  try {
    localStorage.setItem(key("steel", LAST_FORM_KEY), JSON.stringify(state));
  } catch {
    /* quota exceeded, ignore */
  }
}

export function loadLastFormState(): LastFormState | null {
  try {
    const raw = localStorage.getItem(key("steel", LAST_FORM_KEY));
    if (!raw) return null;
    return JSON.parse(raw) as LastFormState;
  } catch {
    return null;
  }
}

// ---- Especificas de acero (columna) ----

export interface ColumnFormState {
  profileType: string;
  profileName: string;
  upnName: string;
  upnGap: number;
  tubeName?: string;
  armadaBf?: number;
  armadaTf?: number;
  armadaHw?: number;
  armadaTw?: number;
  cajonH?: number;
  cajonB?: number;
  cajonT?: number;
  Pu: number;
  Mux: number;
  Muy: number;
  L: number;
  Kx: number;
  Ky: number;
  Fy: number;
}

export function saveLastColumnFormState(state: ColumnFormState): void {
  try {
    localStorage.setItem(
      key("steel", LAST_COLUMN_FORM_KEY),
      JSON.stringify(state),
    );
  } catch {
    /* quota exceeded, ignore */
  }
}

export function loadLastColumnFormState(): ColumnFormState | null {
  try {
    const raw = localStorage.getItem(key("steel", LAST_COLUMN_FORM_KEY));
    if (!raw) return null;
    return JSON.parse(raw) as ColumnFormState;
  } catch {
    return null;
  }
}

// ---- Especificas de acero (cartel) ----

export interface CartelFormState {
  anchoCartel: number;
  altoCartel: number;
  despegue: number;
  sepColumnas: number;
  sepCorreas: number;
  tipoColumna: number;
  tienePuntal: boolean;
  hPuntal: number;
  dPuntal: number;
  velocidadViento: number;
  categoria: string;
  exposicion: string;
  hCol: number;
  aCol: number;
  perfilCordon: string;
  perfilDiagonal: string;
  perfilMontante: string;
  Fy: number;
  perfilIPN?: string;
  separacionCol?: number;
  KGlobal?: number;
  cantColumnas?: number;
  vueloLateral?: number;
  tipoPuntal?: number;
}

export function saveLastCartelFormState(state: CartelFormState): void {
  try {
    localStorage.setItem(
      key("steel", LAST_CARTEL_FORM_KEY),
      JSON.stringify(state),
    );
  } catch {
    /* quota exceeded, ignore */
  }
}

export function loadLastCartelFormState(): CartelFormState | null {
  try {
    const raw = localStorage.getItem(key("steel", LAST_CARTEL_FORM_KEY));
    if (!raw) return null;
    return JSON.parse(raw) as CartelFormState;
  } catch {
    return null;
  }
}

// ---- Especificas de hormigon (bases) ----

/** Adopción manual de la sección y armadura del tensor (una por dirección:
 *  el tensor simple, o X/Y en bases de esquina). */
export interface BaseTensorAdopcion {
  b?: number; // cm — lado b de la sección
  h?: number; // cm — lado h de la sección
  qty?: number; // cantidad de barras
  diam?: number; // mm
}

/** Armadura adoptada de una viga de equilibrio (base de esquina). */
export interface VigaEquilibrioAdopcion {
  sup: { qty: number; diam: number };
  inf: { qty: number; diam: number };
  /** Estribos dentro de la zapata y en el tramo; separación en cm. */
  vol: { legs: number; diam: number; sep: number };
  tramo: { legs: number; diam: number; sep: number };
}

/** Opciones del detallado de un muro o submuración (mm). */
export interface DetalleMuroOpciones {
  /** Largo total del muro. */
  largo?: number;
  /** Ancho de batache; 0 = horizontales corridas. */
  batache?: number;
  /** Submuración: verticales empalmadas en cada etapa. */
  porEtapas?: boolean;
}

/** Opciones del detallado de un cabezal sobre pilotes. */
export interface DetalleCabezalOpciones {
  rec?: number; // mm — recubrimiento lateral y superior
  iguales?: number;
}

/** Opciones del detallado de una base (medidas en mm). */
export interface DetalleBaseOpciones {
  rec?: number;
  recTronco?: number;
  /** Ancho de la columna vecina a la que llega la viga o el tensor. */
  vecinaX?: number;
  vecinaY?: number;
  empalme?: "compresion" | "traccion";
  iguales?: number;
}

export interface BasesFormState {
  qa: number;
  Df: number;
  PD: number;
  PL: number;
  cx: number;
  cy: number;
  fc: number;
  fy: number;
  type: "centrada" | "medianera" | "medianera-x" | "medianera-y" | "esquina";
  subType?: "viga-de-fundacion" | "viga-de-equilibrio" | "tensor";
  B?: number;
  L?: number;
  Lx?: number;
  Ly?: number;
  h?: number;
  hTalon?: number;
  includeSelfWeight?: boolean;
  Lcol?: number;
  LcolX?: number;
  LcolY?: number;
  bViga?: number;
  hViga?: number;
  bVigaX?: number;
  hVigaX?: number;
  bVigaY?: number;
  hVigaY?: number;
  H?: number;
  Hx?: number;
  Hy?: number;
  mu?: number;
  cover?: number;
  rebD?: number;
  columnId?: string;
  columnName?: string;
  // Adopción manual de armaduras (viaja plana junto al input y se persiste
  // en el guardado, igual que las armaduras del resto de los módulos).
  diamX?: number;
  qtyX?: number;
  diamY?: number;
  qtyY?: number;
  vigaSupQty?: number;
  vigaSupDiam?: number;
  vigaInfQty?: number;
  vigaInfDiam?: number;
  estVolLegs?: number;
  estVolDiam?: number;
  estVolSep?: number;
  estTramoLegs?: number;
  estTramoDiam?: number;
  estTramoSep?: number;
  tensorAdopt?: BaseTensorAdopcion;
  tensorAdoptX?: BaseTensorAdopcion;
  tensorAdoptY?: BaseTensorAdopcion;
  equilibrioX?: VigaEquilibrioAdopcion;
  equilibrioY?: VigaEquilibrioAdopcion;
  detalle?: DetalleBaseOpciones;
  // Tronco (pedestal) — lados del apoyo (cm) y adopción manual del armado.
  troncoBx?: number;
  troncoBy?: number;
  troncoNEsq?: number;
  troncoNCarasX?: number;
  troncoNCarasY?: number;
  troncoDbEsq?: number;
  troncoDbCarasX?: number;
  troncoDbCarasY?: number;
}

export function saveLastBasesFormState(state: BasesFormState): void {
  try {
    localStorage.setItem(
      key("concrete", LAST_BASES_FORM_KEY),
      JSON.stringify(state),
    );
  } catch {
    /* quota exceeded, ignore */
  }
}

export function loadLastBasesFormState(): BasesFormState | null {
  try {
    const raw = localStorage.getItem(key("concrete", LAST_BASES_FORM_KEY));
    if (!raw) return null;
    return JSON.parse(raw) as BasesFormState;
  } catch {
    return null;
  }
}

// ---- Especificas de hormigon (cabezales) ----

/** Módulo "Vigas de fundación para cabezales": datos del cabezal, de la
 *  columna que apoya en medianera y de la columna que equilibra. */
export interface CabezalFormState {
  qa: number;
  Df: number;
  PD: number;
  PL: number;
  cx: number;
  cy: number;
  fc: number;
  fy: number;
  Lx?: number;
  Ly?: number;
  /** cm — distancia de la medianera al centro del cabezal (puede no estar
   *  pegado: la columna sí apoya en la medianera). */
  dMed?: number;
  h?: number;
  hTalon?: number;
  Lcol?: number;
  bViga?: number;
  hViga?: number;
  cover?: number;
  columnId?: string;
  columnName?: string;
  /** Adopción de armadura de la viga de fundación (viaja por el state para
   *  sobrevivir al ciclo guardar → recargar → re-dimensionar). Opcionales. */
  vigaSupQty?: number;
  detalle?: DetalleBaseOpciones;
  vigaSupDiam?: number;
  vigaInfQty?: number;
  vigaInfDiam?: number;
  estVolLegs?: number;
  estVolDiam?: number;
  estVolSep?: number;
  estTramoLegs?: number;
  estTramoDiam?: number;
  estTramoSep?: number;
}

export function saveLastCabezalFormState(state: CabezalFormState): void {
  try {
    localStorage.setItem(
      key("concrete", LAST_CABEZAL_FORM_KEY),
      JSON.stringify(state),
    );
  } catch {
    /* quota exceeded, ignore */
  }
}

export function loadLastCabezalFormState(): CabezalFormState | null {
  try {
    const raw = localStorage.getItem(key("concrete", LAST_CABEZAL_FORM_KEY));
    if (!raw) return null;
    return JSON.parse(raw) as CabezalFormState;
  } catch {
    return null;
  }
}

// ---- Especificas de hormigon (cabezal sobre pilotes) ----

/** Módulo "Cabezal sobre pilotes" (bielas y tirantes): cargas de columna,
 *  pilotes, geometría del cabezal y materiales. */
export interface PileCapFormState {
  PD: number;
  PL: number;
  /** kN — capacidad del pilote (carga de servicio del estudio geotécnico). */
  Qp: number;
  /** Cantidad de pilotes: 2 (rectangular) o 3 (en línea o triángulo). */
  nPilotes: 2 | 3;
  /** "rect2" = cabezal rectangular con 2 pilotes, "linea3" = rectangular con
   *  3 pilotes en línea, "triangulo" = triangular con 3 pilotes. */
  tipo: "rect2" | "linea3" | "triangulo";
  /** cm — dimensiones de la columna. */
  cx: number;
  cy: number;
  /** cm — diámetro del pilote. */
  Dp: number;
  /** cm — separación entre ejes de pilotes. */
  s: number;
  /** cm — cabezal rectangular: largo (dirección de los pilotes) y ancho. */
  Lx?: number;
  Ly?: number;
  /** cm — cabezal triangular: lado del triángulo equilátero. */
  lado?: number;
  /** cm — altura del cabezal. */
  h?: number;
  /** mm — Ø del tirante elegido por el usuario en resultados (opcional:
   *  si falta, el motor propone automáticamente). */
  tieBarD?: number;
  /** cantidad de barras por tirante elegida por el usuario (opcional). */
  tieBarN?: number;
  detalle?: DetalleCabezalOpciones;
  fc: number;
  fy: number;
  cover?: number;
  columnId?: string;
  columnName?: string;
}

export function saveLastPileCapFormState(state: PileCapFormState): void {
  try {
    localStorage.setItem(
      key("concrete", LAST_PILECAP_FORM_KEY),
      JSON.stringify(state),
    );
  } catch {
    /* quota exceeded, ignore */
  }
}

export function loadLastPileCapFormState(): PileCapFormState | null {
  try {
    const raw = localStorage.getItem(key("concrete", LAST_PILECAP_FORM_KEY));
    if (!raw) return null;
    return JSON.parse(raw) as PileCapFormState;
  } catch {
    return null;
  }
}

// ---- Especificas de hormigon (muro de contencion) ----

/** Módulo "Muro de Contención": geometría, geotecnia, hormigón/cargas y
 *  zapata. Unidades del formulario: metros para geometría (salvo recubrimientos
 *  en mm), kN/m³ y kN/m² para el suelo, MPa para fc/fy. */
export interface MuroAdopcionGrupo {
  diam: number; // mm
  sep: number; // cm
  count?: number; // barras por metro (longitudinales de zapata)
  legs?: number; // ramas (estribos, default 2)
}

/** Adopción manual de armaduras por grupo del muro (override del motor). */
export interface MuroAdopcion {
  vertInt?: MuroAdopcionGrupo;
  vertExt?: MuroAdopcionGrupo;
  horizInt?: MuroAdopcionGrupo;
  horizExt?: MuroAdopcionGrupo;
  trans?: MuroAdopcionGrupo;
  transSup?: MuroAdopcionGrupo;
  longInf?: MuroAdopcionGrupo;
  longSup?: MuroAdopcionGrupo;
  estribo?: MuroAdopcionGrupo;
}

export interface MuroFormState {
  H: number; // m — altura total libre
  e_muro: number; // m — espesor del tabique
  rec_muro: number; // mm — recubrimiento del tabique (def 25)
  H_puntal: number; // m — nivel de apuntalamiento desde la base (def H/2)
  gamma: number; // kN/m³
  gamma_sat: number; // kN/m³ (def gamma+2)
  phi: number; // °
  c: number; // kN/m²
  FS_c: number; // factor de seguridad al corte (def 2.5)
  h_napa: number; // m — altura de napa desde la base (0 = sin napa)
  q_lindero: number; // kN/m²
  sigma_adm_suelo: number; // MPa (o kg/cm² si sigma_adm_unit = "kg/cm2")
  sigma_adm_unit: "MPa" | "kg/cm2";
  fc: number; // MPa
  fy: number; // MPa
  e_losa: number; // m
  ancho_inf: number; // m
  CM_losa: number; // kN/m²
  L_losa: number; // kN/m²
  B_zap: number; // m
  H_zap: number; // m
  rec_zap: number; // mm — recubrimiento de la zapata (def 50)
  tipo_zapata: "centrada" | "excentrica";
  con_losa?: boolean; // losa superior que arriostra la cabeza (default true)
  Q_vec?: number; // kN/m — franja/medianera vecina
  x_Q_vec?: number; // m
  P_vec?: number; // kN — columna vecina
  x_P_vec?: number; // m
  D_vec?: number; // m — profundidad de apoyo desde el coronamiento
  adopcion?: MuroAdopcion; // override manual de armaduras (persistido en el save)
  detalle?: DetalleMuroOpciones;
}

export function saveLastMuroFormState(state: MuroFormState): void {
  try {
    localStorage.setItem(
      key("concrete", LAST_MURO_FORM_KEY),
      JSON.stringify(state),
    );
  } catch {
    /* quota exceeded, ignore */
  }
}

export function loadLastMuroFormState(): MuroFormState | null {
  try {
    const raw = localStorage.getItem(key("concrete", LAST_MURO_FORM_KEY));
    if (!raw) return null;
    return JSON.parse(raw) as MuroFormState;
  } catch {
    return null;
  }
}

// ---- Especificas de hormigon (viga H / modulo "Vigas") ----

/** Módulo "Vigas" (Viga H): último borrador del formulario. Sin
 *  `loadedSaveId`/`loadedSaveName` a propósito: el auto-persist no debe
 *  auto-promover a modo "editando guardado" (ver design.md §11 de
 *  viga-continua-persistencia-nombrada). */
export interface ConcreteLastFormState {
  spans: number[];
  supportTypes: SupportType[];
  concreteLoads: Array<{
    id?: string;
    type: "point" | "distributed";
    D: number;
    L: number;
    position?: number;
    start?: number;
    end?: number;
    note?: string;
  }>;
  bw: number;
  h: number;
  cover: number;
  fc: number;
  fy: number;
  includeSelfWeight?: boolean;
  supportWidths?: number[];
  directSupport?: boolean;
  // Viga placa (CIRSOC 201-05 Art. 8.10). hf: espesor de losa; clears:
  // separación libre (mm) entre la cara del nervio y el alma vecina.
  flangeType?: "T" | "L" | null;
  flangeHf?: number;
  flangeClearLeft?: number;
  flangeClearRight?: number;
  // Modo de zona de viga placa: none = todo rectangular; spans = losa en
  // momentos positivos de tramo; supports = losa en momentos negativos de
  // apoyo. Legacy: si falta, flangeType ? "spans" : "none".
  flangeMode?: "none" | "spans" | "supports";
}

export function saveLastConcreteFormState(state: ConcreteLastFormState): void {
  try {
    localStorage.setItem(
      key("concrete", LAST_CONCRETE_FORM_KEY),
      JSON.stringify(state),
    );
  } catch {
    /* quota exceeded, ignore */
  }
}

export function loadLastConcreteFormState(): ConcreteLastFormState | null {
  try {
    const raw = localStorage.getItem(key("concrete", LAST_CONCRETE_FORM_KEY));
    if (!raw) return null;
    return JSON.parse(raw) as ConcreteLastFormState;
  } catch {
    return null;
  }
}

// ---- Especificas de hormigon (RC column) ----

export interface RCColumnFormState {
  fc: number;
  fy: number;
  PD: number;
  PL: number;
  lu: number;
  MxSup: number;
  MxInf: number;
  MySup: number;
  MyInf: number;
  Cx?: number;
  Cy?: number;
  betaD?: number;
  PD_direct?: number;
  PL_direct?: number;
  PD_adicional?: number;
  PL_adicional?: number;
  includeSelfWeight?: boolean;
  contributedColumns?: { id: string; name: string; PD: number; PL: number }[];
  contributedBeams?: {
    id: string;
    name: string;
    supportIdx: number;
    rD: number;
    rL: number;
  }[];
  nEsquinas?: number;
  nCarasX?: number;
  nCarasY?: number;
  dbEsquinas?: number;
  dbCarasX?: number;
  dbCarasY?: number;
}

export function saveLastRCColumnFormState(state: RCColumnFormState): void {
  try {
    localStorage.setItem(
      key("concrete", LAST_RC_COLUMN_FORM_KEY),
      JSON.stringify(state),
    );
  } catch {
    /* quota exceeded, ignore */
  }
}

export function loadLastRCColumnFormState(): RCColumnFormState | null {
  try {
    const raw = localStorage.getItem(key("concrete", LAST_RC_COLUMN_FORM_KEY));
    if (!raw) return null;
    return JSON.parse(raw) as RCColumnFormState;
  } catch {
    return null;
  }
}

// ---- Especificas de hormigon (slab) ----

export interface SlabLastFormState {
  lx: number;
  ly: number;
  edgeX0: string;
  edgeXL: string;
  edgeY0: string;
  edgeYL: string;
  D: number;
  L: number;
  fc: number;
  fy: number;
  cover: number;
  /**
   * @deprecated Use `hAdop` (cm) instead. Kept only so legacy localStorage
   * entries written by previous versions can still be read. New auto-saves
   * MUST NOT write this field.
   */
  h?: number;
  /**
   * Adopted slab height in cm. `0` (or undefined) means "fall back to the
   * live-predimensioned h computed from the edges and spans".
   */
  hAdop?: number;
  dBarX: number;
  dBarY: number;
  includeSelfWeight?: boolean;
  /**
   * Análisis de carga manual (CIRSOC 101-05): cuando está activo, D y L se
   * calculan como la suma del desglose (deadLoads/liveLoads) y los inputs
   * manuales quedan deshabilitados.
   */
  manualLoad?: boolean;
  deadLoads?: ManualDeadLoadItem[];
  liveLoads?: ManualLiveLoadItem[];
}

/** Ítem de carga muerta persistible (catálogo de valores en la app). */
export interface ManualDeadLoadItem {
  id?: string;
  type: string;
  /** Valor del material elegido (kN/m³ o kN/m² según el tipo). */
  optionValue?: number;
  optionLabel?: string;
  /** Espesor en cm, solo para materiales volumétricos. */
  thicknessCm?: number;
  /** Descripción para el tipo "otros". */
  label?: string;
  /** Valor en kN/m² para el tipo "otros". */
  value?: number;
}

/** Ítem de sobrecarga de uso persistible (valor en kN/m², CIRSOC 101-05 Tabla 4.1). */
export interface ManualLiveLoadItem {
  id?: string;
  label: string;
  value: number;
}

export function saveLastSlabFormState(state: SlabLastFormState): void {
  try {
    localStorage.setItem(
      key("concrete", LAST_SLAB_FORM_KEY),
      JSON.stringify(state),
    );
  } catch {
    /* quota exceeded, ignore */
  }
}

export function loadLastSlabFormState(): SlabLastFormState | null {
  try {
    const raw = localStorage.getItem(key("concrete", LAST_SLAB_FORM_KEY));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SlabLastFormState;
    // Migration: legacy `h` was stored in mm; the new field `hAdop` is in cm.
    // Only migrate when the new field is missing so we never clobber a newer save.
    if (parsed.hAdop === undefined && typeof parsed.h === "number") {
      parsed.hAdop = parsed.h / 10;
    }
    return parsed;
  } catch {
    return null;
  }
}

// ---- Especificas de hormigon (slab saved) ----

export interface SavedSlabData {
  input: SlabInput;
  result: SlabResult;
}

export function getSavedSlabs(): SavedBeam[] {
  return getSavedBeams("concrete", "losa");
}

export function saveSlab(
  name: string,
  input: SlabInput,
  result: SlabResult,
): SavedBeam {
  const data: SavedSlabData = { input, result };
  return saveBeam(
    "concrete",
    name,
    "losa",
    data as unknown as Record<string, unknown>,
  );
}

export function updateSlab(
  id: string,
  input: SlabInput,
  result: SlabResult,
): SavedBeam | null {
  const data: SavedSlabData = { input, result };
  return updateSave("concrete", id, data as unknown as Record<string, unknown>);
}

export function saveSlabInput(name: string, input: SlabInput): SavedBeam {
  const data = { input };
  return saveBeam(
    "concrete",
    name,
    "losa",
    data as unknown as Record<string, unknown>,
  );
}

export function updateSlabInput(
  id: string,
  input: SlabInput,
): SavedBeam | null {
  const data = { input };
  return updateSave("concrete", id, data as unknown as Record<string, unknown>);
}

export function loadSlab(id: string): SavedSlabData | null {
  const items = getSavedBeams("concrete", "losa");
  const item = items.find((b) => b.id === id);
  if (!item) return null;
  return item.data as unknown as SavedSlabData;
}

export function deleteSlab(id: string): void {
  deleteSave("concrete", id);
}

// ---- Especificas de hormigon (compatibilizacion) ----

export interface SavedCompatData {
  name: string;
  savedAt: string;
  slabA: { id: string; name: string };
  slabB: { id: string; name: string };
  edgeA: EdgeIndex;
  edgeB: EdgeIndex;
  result: CompatResult;
}

export function saveCompat(
  name: string,
  slabA: { id: string; name: string },
  slabB: { id: string; name: string },
  edgeA: EdgeIndex,
  edgeB: EdgeIndex,
  result: CompatResult,
): void {
  const saved: SavedCompatData[] = JSON.parse(
    localStorage.getItem(key("concrete", COMPAT_KEY)) || "[]",
  );
  if (saved.some((c) => c.name === name)) {
    throw new Error(`Ya existe una compatibilización con nombre "${name}".`);
  }
  saved.push({
    name,
    savedAt: new Date().toISOString(),
    slabA,
    slabB,
    edgeA,
    edgeB,
    result,
  });
  localStorage.setItem(key("concrete", COMPAT_KEY), JSON.stringify(saved));
}

export function getSavedCompats(): SavedCompatData[] {
  return JSON.parse(localStorage.getItem(key("concrete", COMPAT_KEY)) || "[]");
}

export function deleteCompat(name: string): void {
  const saved: SavedCompatData[] = JSON.parse(
    localStorage.getItem(key("concrete", COMPAT_KEY)) || "[]",
  );
  localStorage.setItem(
    key("concrete", COMPAT_KEY),
    JSON.stringify(saved.filter((c) => c.name !== name)),
  );
  removeCompatReinf(name);
}

// ---- Especificas de hormigon (apoyo individual) ----

export interface SavedSupportData {
  name: string;
  savedAt: string;
  slabId: string;
  slabName: string;
  edge: EdgeIndex;
  diam: number;
  sep: number;
}

export function getSavedSupports(): SavedSupportData[] {
  return JSON.parse(localStorage.getItem(key("concrete", SUPPORT_KEY)) || "[]");
}

/** Guarda (o actualiza si ya existe con el mismo nombre) un diseño de apoyo. */
export function saveSupport(data: Omit<SavedSupportData, "savedAt">): void {
  const saved = getSavedSupports();
  const entry: SavedSupportData = {
    ...data,
    savedAt: new Date().toISOString(),
  };
  const existing = saved.find((s) => s.name === data.name);
  if (existing) {
    Object.assign(existing, entry);
  } else {
    saved.push(entry);
  }
  localStorage.setItem(key("concrete", SUPPORT_KEY), JSON.stringify(saved));
}

export function deleteSupport(name: string): void {
  localStorage.setItem(
    key("concrete", SUPPORT_KEY),
    JSON.stringify(getSavedSupports().filter((s) => s.name !== name)),
  );
}

// ---- Especificas de hormigon (armadura elegida por compatibilizacion) ----

export interface CompatReinf {
  compatName: string;
  diam: number;
  sep: number;
}

export function getCompatReinf(compatName: string): CompatReinf | null {
  const saved: CompatReinf[] = JSON.parse(
    localStorage.getItem(key("concrete", COMPAT_REINF_KEY)) || "[]",
  );
  return saved.find((r) => r.compatName === compatName) ?? null;
}

export function saveCompatReinf(
  compatName: string,
  diam: number,
  sep: number,
): void {
  const saved: CompatReinf[] = JSON.parse(
    localStorage.getItem(key("concrete", COMPAT_REINF_KEY)) || "[]",
  );
  const existing = saved.find((r) => r.compatName === compatName);
  if (existing) {
    existing.diam = diam;
    existing.sep = sep;
  } else {
    saved.push({ compatName, diam, sep });
  }
  localStorage.setItem(
    key("concrete", COMPAT_REINF_KEY),
    JSON.stringify(saved),
  );
}

export function removeCompatReinf(compatName: string): void {
  const saved: CompatReinf[] = JSON.parse(
    localStorage.getItem(key("concrete", COMPAT_REINF_KEY)) || "[]",
  );
  localStorage.setItem(
    key("concrete", COMPAT_REINF_KEY),
    JSON.stringify(saved.filter((r) => r.compatName !== compatName)),
  );
}
