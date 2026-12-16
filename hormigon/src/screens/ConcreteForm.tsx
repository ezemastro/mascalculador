import { useState, useMemo, useRef, useEffect } from "react";
import ScreenHeader from "../components/ScreenHeader";
import { useLocation, useNavigate } from "react-router";
import { MainLayout } from "@mascalculador/shared";
import { SavedBeams } from "@mascalculador/shared";
import {
  saveBeam,
  updateSave,
  getSavedSlabs,
  loadSlab,
  getSavedBeams,
  deleteSave,
  saveLastConcreteFormState,
  loadLastConcreteFormState,
  shouldAskObraOnSave,
} from "../lib/storage";
import { pickObraIfNeeded } from "../components/ObraPicker";
import { registerAssistantForm } from "../lib/assistant/form-bus";
import { DecimalInput } from "@mascalculador/shared";
import { hasSlabDL, slabReactionToBeamLoad } from "../lib/slab-to-beam";
import type { SlabEdge } from "../lib/slab-to-beam";
import { CONCRETE_DENSITY } from "../lib/constants";
import type { DetalleOpciones } from "../components/VigaDetalle";

interface ConcreteLoad {
  id: string;
  type: "point" | "distributed";
  D: number;
  L: number;
  position?: number;
  start?: number;
  end?: number;
  // Modo "Importar de losa" (editor de fila): solo presente mientras
  // el editor está abierto; al confirmar se convierte en carga distribuida
  importMode?: boolean;
  slabId?: string;
  slabEdge?: SlabEdge;
  // Nota identificatoria para cargas importadas (p. ej. "Losa Terraza — Izquierdo")
  note?: string;
}

const EDGE_LABELS: Record<SlabEdge, string> = {
  izq: "Izquierdo",
  der: "Derecho",
  arr: "Arriba",
  aba: "Abajo",
};

export interface ConcreteState {
  spans: number[];
  supportTypes: SupportType[];
  concreteLoads: ConcreteLoad[];
  bw: number;
  h: number;
  cover: number;
  fc: number;
  fy: number;
  includeSelfWeight?: boolean;
  directSupport?: boolean;
  loadedSaveId?: string | null;
  loadedSaveName?: string | null;
  // Armaduras elegidas por tramo (desde resultados guardados).
  // Pueden venir como escalar en guardados viejos; resultados las normaliza.
  barQty?: number[] | number;
  barDiam?: number[] | number;
  compBarQty?: number[] | number;
  compBarDiam?: number[] | number;
  stirrupLegs?: number[] | number;
  stirrupDiam?: number[] | number;
  stirrupSpacing?: number[] | number;
  supBarQty?: number[] | number;
  supBarDiam?: number[] | number;
  supportWidths?: number[];
  // Flechas (estado de servicio)
  sustainedPct?: number;
  timeFactor?: number;
  ieMethod?: "branson" | "bischoff";
  // Detallado y planilla de doblado
  detalle?: DetalleOpciones;
  // Viga placa (CIRSOC 201-05 Art. 8.10): T (losa a ambos lados) o L.
  // hf: espesor de losa; clearLeft/clearRight: separación libre (mm) entre la
  // cara del nervio y la cara del alma vecina, a cada lado.
  flangeType?: "T" | "L" | null;
  flangeHf?: number;
  flangeClearLeft?: number;
  flangeClearRight?: number;
  // Modo de zona de viga placa: none = todo rectangular; spans = losa
  // colabora en momentos positivos de tramo; supports = losa colabora en
  // momentos negativos de apoyo. Legacy: si falta, flangeType ? "spans" : "none".
  flangeMode?: "none" | "spans" | "supports";
}

export default function ConcreteForm() {
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as
    | (ConcreteState & {
        slabImport?: {
          slabId: string;
          savedName: string;
          edge: SlabEdge;
          deadLoad: number;
          liveLoad: number;
        };
      })
    | null;

  // Luz inicial: se usa para ubicar la carga importada (0 → luz total),
  // igual que la versión original.
  // Init hierarchy: state > lastForm (borrador auto-persistido) > defaults.
  // Sin esto, cualquier remount sin router-state (Volver, nav, otra módulo y
  // vuelta) reinicializa el form y el desplegable "Cantidad de tramos" vuelve
  // a 1 — el único form del monorepo sin borrador (paridad con SlabForm).
  const lastForm = !state ? loadLastConcreteFormState() : null;
  const initialSpanLengths =
    state?.spans ??
    (Array.isArray(lastForm?.spans) && lastForm.spans.length > 0
      ? lastForm.spans
      : [6]);
  const initialTotalLength = initialSpanLengths.reduce((a, b) => a + b, 0);

  const [spanCount, setSpanCount] = useState(initialSpanLengths.length);
  const [spanLengths, setSpanLengths] = useState<number[]>(initialSpanLengths);
  const [supportTypes, setSupportTypes] = useState<SupportType[]>(
    state?.supportTypes ??
      ((lastForm?.supportTypes ?? null) as SupportType[] | null) ?? [
        "simple",
        "simple",
      ],
  );
  // slabImport tiene prioridad sobre cualquier estado restaurado (criterio original)
  const [concreteLoads, setConcreteLoads] = useState<ConcreteLoad[]>(() => {
    if (state?.slabImport) {
      const imp = state.slabImport;
      const note = `Losa ${imp.savedName || "sin nombre"} — ${EDGE_LABELS[imp.edge]}`;
      const data = loadSlab(imp.slabId);
      const dl = data
        ? slabReactionToBeamLoad(data.result, imp.edge, 0, initialTotalLength)
        : null;
      if (dl) {
        return [
          {
            id: dl.id,
            type: "distributed",
            D: dl.deadLoad ?? 0,
            L: dl.liveLoad ?? 0,
            start: 0,
            end: initialTotalLength,
            note,
          },
        ];
      }
      // Losa no encontrada o sin reacciones D/L: usar los valores del payload
      return [
        {
          id: crypto.randomUUID(),
          type: "distributed",
          D: imp.deadLoad,
          L: imp.liveLoad,
          start: 0,
          end: initialTotalLength,
          note,
        },
      ];
    }
    return (
      state?.concreteLoads ??
      ((lastForm?.concreteLoads ?? null) as ConcreteLoad[] | null) ??
      []
    );
  });
  const [bw, setBw] = useState(state?.bw ?? lastForm?.bw ?? 200);
  const [h, setH] = useState(state?.h ?? lastForm?.h ?? 500);
  const [cover, setCover] = useState(state?.cover ?? lastForm?.cover ?? 30);
  const [fc, setFc] = useState(state?.fc ?? lastForm?.fc ?? 25);
  const [fy, setFy] = useState(state?.fy ?? lastForm?.fy ?? 420);

  const [loadedSaveId, setLoadedSaveId] = useState<string | null>(
    state?.loadedSaveId ?? null,
  );
  const [loadedSaveName, setLoadedSaveName] = useState<string | null>(
    state?.loadedSaveName ?? null,
  );
  const [includeSelfWeight, setIncludeSelfWeight] = useState(
    state?.includeSelfWeight ?? lastForm?.includeSelfWeight ?? true,
  );
  const [supportWidths, setSupportWidths] = useState<number[]>(() =>
    state?.supportWidths?.length
      ? state.supportWidths
      : lastForm?.supportWidths?.length
        ? lastForm.supportWidths
        : Array(supportTypes.length).fill(300),
  );
  const [directSupport, setDirectSupport] = useState(
    state?.directSupport ?? lastForm?.directSupport ?? true,
  );
  const [flangeType, setFlangeType] = useState<"T" | "L" | null>(
    state?.flangeType ?? lastForm?.flangeType ?? null,
  );
  const [flangeHf, setFlangeHf] = useState(
    state?.flangeHf ?? lastForm?.flangeHf ?? 120,
  );
  const [flangeClearLeft, setFlangeClearLeft] = useState(
    state?.flangeClearLeft ?? lastForm?.flangeClearLeft ?? 3000,
  );
  const [flangeClearRight, setFlangeClearRight] = useState(
    state?.flangeClearRight ?? lastForm?.flangeClearRight ?? 3000,
  );
  const [flangeMode, setFlangeMode] = useState<"none" | "spans" | "supports">(
    state?.flangeMode ??
      lastForm?.flangeMode ??
      ((state?.flangeType ?? lastForm?.flangeType) ? "spans" : "none"),
  );

  // Armaduras elegidas en resultados (se pasan de vuelta al calcular)
  const savedReinf = useRef<Record<string, unknown>>({});

  const totalLength = spanLengths.reduce((a, b) => a + b, 0);

  // Auto-persist del borrador (patrón SlabForm): en cada cambio, salteando el
  // primer montaje para no pisar el draft recién restaurado con los defaults.
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    saveLastConcreteFormState({
      spans: spanLengths,
      supportTypes,
      concreteLoads,
      bw,
      h,
      cover,
      fc,
      fy,
      includeSelfWeight,
      supportWidths,
      directSupport,
      flangeType,
      flangeHf,
      flangeClearLeft,
      flangeClearRight,
      flangeMode,
    });
  }, [
    spanLengths,
    supportTypes,
    concreteLoads,
    bw,
    h,
    cover,
    fc,
    fy,
    includeSelfWeight,
    supportWidths,
    directSupport,
    flangeType,
    flangeHf,
    flangeClearLeft,
    flangeClearRight,
    flangeMode,
  ]);

  // Abreviaturas y alias del glosario que acepta el asistente para apoyos de
  // viga. "fixed" es el apoyo empotrado; "continuo" también se mapea acá.
  const SUPPORT_ALIAS: Record<string, SupportType> = {
    simple: "simple",
    articulado: "simple",
    apoyado: "simple",
    fixed: "fixed",
    empotrado: "fixed",
    encastrado: "fixed",
    continuo: "fixed",
    free: "free",
    libre: "free",
    voladizo: "free",
    volado: "free",
  };

  // ---- Asistente virtual: estado y edición asistida de la viga ----
  const assistantStateRef = useRef<Record<string, unknown>>({});
  useEffect(() => {
    assistantStateRef.current = {
      spans: spanLengths,
      supportTypes,
      concreteLoads,
      bw,
      h,
      cover,
      fc,
      fy,
      includeSelfWeight,
      supportWidths,
      directSupport,
      flangeType,
      flangeHf,
      flangeClearLeft,
      flangeClearRight,
      flangeMode,
      loadedSaveId,
      loadedSaveName: loadedSaveName ?? null,
    };
  });

  useEffect(() => {
    const num = (v: unknown): number | null => {
      if (typeof v === "number" && Number.isFinite(v)) return v;
      if (typeof v === "string") {
        const parsed = Number(v.trim().replace(",", "."));
        if (Number.isFinite(parsed)) return parsed;
      }
      return null;
    };
    const mapSupport = (v: string): SupportType | null =>
      SUPPORT_ALIAS[v] ?? null;

    return registerAssistantForm({
      screen: "/concrete",
      title: "Viga de hormigón",
      fieldDocs: `Campos (nombres exactos, unidades de UI):
- spans: array de luces en metros (ej [6, 5]); define la cantidad de tramos.
- supportTypes: array de apoyos, largo = tramos + 1; valores "simple" (articulado/apoyado), "fixed" (empotrado/encastrado/continuo), "free" (libre/voladizo, solo en extremos).
- concreteLoads: array de cargas. Puntual: {type:"point", D, L, position} (kN, posición en metros desde la izquierda). Distribuida: {type:"distributed", D, L, start, end} (kN/m). D=muerta, L=viva; U=1.2·D+1.6·L.
- bw, h: ancho y alto de la viga en mm. cover: recubrimiento en mm.
- fc: hormigón en MPa; solo 20, 25, 30 o 35. fy: acero en MPa; 420 o 500.
- includeSelfWeight, directSupport: boolean.
- supportWidths: (opcional) array de ancho de apoyos en mm, largo = tramos + 1.
- flangeType: "T" | "L" | null — forma de la viga placa (losa colaborante). T = losa a ambos lados, L = un solo lado, null (o "") desactiva. Solo aplica si flangeMode != "none". Con viga placa, h es el alto TOTAL (nervio + losa).
- flangeMode: "none" | "spans" | "supports" — zona de viga placa. "none" = todo rectangular; "spans" = la losa colabora en los momentos positivos de tramo (comportamiento actual); "supports" = la losa colabora en los momentos negativos de apoyo (T invertida). Si flangeMode != "none" y flangeType es null, se asume "T".
- flangeHf_cm: espesor de losa en cm (viga placa, > 0).
- flangeClearLeft_cm, flangeClearRight_cm: separación libre en cm entre la cara del nervio y la cara del alma vecina (T usa ambos lados; L solo la izquierda).`,
      getState: () => assistantStateRef.current,
      apply: (values) => {
        const applied: string[] = [];
        const errors: string[] = [];
        const s = assistantStateRef.current;
        const totalLength = (s.spans as number[]).reduce((a, b) => a + b, 0);

        const checkArray = (
          raw: unknown,
          validator: (v: unknown) => boolean,
        ): boolean => Array.isArray(raw) && raw.every(validator);

        for (const [key, raw] of Object.entries(values)) {
          switch (key) {
            case "spans": {
              if (
                !checkArray(raw, (v) => {
                  const n = num(v);
                  return n !== null && n > 0;
                })
              ) {
                errors.push("spans: array de números > 0 (luces en m)");
                break;
              }
              const arr = (raw as unknown[]).map((v) => num(v) as number);
              setSpanLengths(arr);
              setSpanCount(arr.length);
              const nSupp = arr.length + 1;
              setSupportTypes((prev) => {
                const next = prev.slice(0, nSupp);
                while (next.length < nSupp) next.push("simple");
                return next;
              });
              setSupportWidths((prev) => {
                const next = prev.slice(0, nSupp);
                while (next.length < nSupp) next.push(300);
                return next;
              });
              applied.push("spans");
              break;
            }
            case "supportTypes": {
              if (!Array.isArray(raw)) {
                errors.push("supportTypes: array de apoyos");
                break;
              }
              const mapped = (raw as unknown[]).map((v) =>
                mapSupport(String(v).trim().toLowerCase()),
              );
              if (mapped.some((v) => v === null)) {
                errors.push('supportTypes: valores "simple", "fixed" o "free"');
                break;
              }
              setSupportTypes(mapped as SupportType[]);
              applied.push("supportTypes");
              break;
            }
            case "concreteLoads": {
              if (!Array.isArray(raw)) {
                errors.push("concreteLoads: array de cargas");
                break;
              }
              const loads: ConcreteLoad[] = [];
              let ok = true;
              for (const item of raw as unknown[]) {
                if (!item || typeof item !== "object") {
                  ok = false;
                  break;
                }
                const o = item as Record<string, unknown>;
                const D = num(o.D) ?? 0;
                const L = num(o.L) ?? 0;
                const distributed = o.type === "distributed";
                if (distributed) {
                  loads.push({
                    id:
                      Math.random().toString(36).slice(2) +
                      Date.now().toString(36),
                    type: "distributed",
                    D,
                    L,
                    start: num(o.start) ?? 0,
                    end: num(o.end) ?? totalLength,
                  });
                } else {
                  loads.push({
                    id:
                      Math.random().toString(36).slice(2) +
                      Date.now().toString(36),
                    type: "point",
                    D,
                    L,
                    position: num(o.position) ?? 0,
                  });
                }
              }
              if (!ok) {
                errors.push(
                  "concreteLoads: cada carga debe ser {type, D, L, ...}",
                );
                break;
              }
              setConcreteLoads(loads);
              applied.push("concreteLoads");
              break;
            }
            case "bw":
            case "h":
            case "cover": {
              const v = num(raw);
              if (v === null || v <= 0) {
                errors.push(`${key}: se esperaba un número > 0 (mm)`);
                break;
              }
              if (key === "bw") setBw(v);
              else if (key === "h") setH(v);
              else setCover(v);
              applied.push(key);
              break;
            }
            case "supportWidths": {
              if (
                !checkArray(raw, (v) => {
                  const n = num(v);
                  return n !== null && n > 0;
                })
              ) {
                errors.push("supportWidths: array de números > 0 (mm)");
                break;
              }
              setSupportWidths((raw as unknown[]).map((v) => num(v) as number));
              applied.push("supportWidths");
              break;
            }
            case "fc": {
              const v = num(raw);
              if (v === null || ![20, 25, 30, 35].includes(v)) {
                errors.push("fc: solo 20, 25, 30 o 35 (MPa)");
                break;
              }
              setFc(v);
              applied.push("fc");
              break;
            }
            case "fy": {
              const v = num(raw);
              if (v === null || ![420, 500].includes(v)) {
                errors.push("fy: solo 420 o 500 (MPa)");
                break;
              }
              setFy(v);
              applied.push("fy");
              break;
            }
            case "includeSelfWeight":
            case "directSupport": {
              const truthy =
                raw === true ||
                raw === 1 ||
                raw === "1" ||
                raw === "true" ||
                raw === "si" ||
                raw === "sí";
              const falsy =
                raw === false ||
                raw === 0 ||
                raw === "0" ||
                raw === "false" ||
                raw === "no";
              if (!truthy && !falsy) {
                errors.push(`${key}: se esperaba true o false`);
                break;
              }
              if (key === "includeSelfWeight") setIncludeSelfWeight(truthy);
              else setDirectSupport(truthy);
              applied.push(key);
              break;
            }
            case "flangeType": {
              const v = String(raw ?? "")
                .trim()
                .toLowerCase();
              if (v === "t" || v === "te" || v === "viga t") {
                setFlangeType("T");
                if ((assistantStateRef.current.flangeMode ?? "none") === "none")
                  setFlangeMode("spans");
                applied.push("flangeType");
              } else if (v === "l" || v === "ele" || v === "viga l") {
                setFlangeType("L");
                if ((assistantStateRef.current.flangeMode ?? "none") === "none")
                  setFlangeMode("spans");
                applied.push("flangeType");
              } else if (
                v === "" ||
                v === "null" ||
                v === "ninguno" ||
                v === "no" ||
                raw === null ||
                raw === false
              ) {
                setFlangeType(null);
                setFlangeMode("none");
                applied.push("flangeType");
              } else {
                errors.push('flangeType: "T", "L" o null');
              }
              break;
            }
            case "flangeMode": {
              const v = String(raw ?? "")
                .trim()
                .toLowerCase();
              let mode: "none" | "spans" | "supports" | null = null;
              if (
                v === "none" ||
                v === "rectangular" ||
                v === "todo rectangular"
              )
                mode = "none";
              else if (v === "spans" || v === "tramos" || v === "tramos placa")
                mode = "spans";
              else if (
                v === "supports" ||
                v === "apoyos" ||
                v === "apoyos placa"
              )
                mode = "supports";
              if (mode === null) {
                errors.push('flangeMode: "none", "spans" o "supports"');
                break;
              }
              setFlangeMode(mode);
              if (mode !== "none") {
                if (assistantStateRef.current.flangeType == null)
                  setFlangeType("T");
              } else if (assistantStateRef.current.flangeType != null) {
                setFlangeType(null);
              }
              applied.push("flangeMode");
              break;
            }
            case "flangeHf_cm":
            case "flangeClearLeft_cm":
            case "flangeClearRight_cm": {
              const v = num(raw);
              if (v === null || v < 0) {
                errors.push(`${key}: número en cm ≥ 0`);
                break;
              }
              const mm = v * 10;
              if (key === "flangeHf_cm") setFlangeHf(mm);
              else if (key === "flangeClearLeft_cm") setFlangeClearLeft(mm);
              else setFlangeClearRight(mm);
              applied.push(key);
              break;
            }
            default:
              errors.push(`campo desconocido: ${key}`);
          }
        }
        return { applied, errors };
      },
      save: async ({ name }) => {
        const trimmed = name.trim();
        if (!trimmed) return { applied: [], errors: ["se requiere un nombre"] };
        if (shouldAskObraOnSave()) {
          return {
            applied: [],
            errors: [
              'la obra activa es "Sin obra": avisale al usuario que elija una obra y volvé a intentar',
            ],
          };
        }
        const s = assistantStateRef.current;
        const data: Record<string, unknown> = {
          spans: s.spans,
          supportTypes: s.supportTypes,
          concreteLoads: s.concreteLoads,
          bw: s.bw,
          h: s.h,
          cover: s.cover,
          fc: s.fc,
          fy: s.fy,
          includeSelfWeight: s.includeSelfWeight,
          flangeType: s.flangeType,
          flangeHf: s.flangeHf,
          flangeClearLeft: s.flangeClearLeft,
          flangeClearRight: s.flangeClearRight,
          flangeMode: s.flangeMode,
        };
        try {
          if (s.loadedSaveId) {
            updateSave(s.loadedSaveId as string, data);
            return {
              applied: [`guardado actualizado: ${s.loadedSaveName ?? ""}`],
              errors: [],
            };
          }
          const saved = saveBeam(trimmed, "hormigon", data);
          setLoadedSaveId(saved.id);
          setLoadedSaveName(trimmed);
          return {
            applied: [`guardado en la obra activa como "${trimmed}"`],
            errors: [],
          };
        } catch (err) {
          return {
            applied: [],
            errors: [err instanceof Error ? err.message : "error al guardar"],
          };
        }
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- registro único por montaje
  }, []);

  // Peso propio auto-calculado: (bw·h / 1e6) × γ_hormigón [kN/m], en mm.
  // Viga placa: la losa ya está incluida en las cargas → solo el nervio
  // sobresaliente: bw·(h − h_f).
  const selfWeightD = useMemo(
    () =>
      includeSelfWeight
        ? ((bw * (flangeMode !== "none" ? Math.max(h - flangeHf, 0) : h)) /
            1e6) *
          CONCRETE_DENSITY
        : 0,
    [bw, h, includeSelfWeight, flangeMode, flangeHf],
  );

  function setSpanCountAndAdjust(count: number) {
    setSpanLengths((prev) =>
      count > prev.length
        ? [...prev, ...Array(count - prev.length).fill(6)]
        : prev.slice(0, count),
    );
    setSupportTypes((prev) =>
      count + 1 > prev.length
        ? [...prev, ...Array(count + 1 - prev.length).fill("simple")]
        : prev.slice(0, count + 1),
    );
    setSupportWidths((prev) =>
      count + 1 > prev.length
        ? [...prev, ...Array(count + 1 - prev.length).fill(300)]
        : prev.slice(0, count + 1),
    );
    setSpanCount(count);
  }

  function addLoad() {
    setConcreteLoads([
      ...concreteLoads,
      {
        id: Math.random().toString(36).slice(2) + Date.now().toString(36),
        type: "point",
        D: 0,
        L: 0,
      },
    ]);
  }
  function removeLoad(id: string) {
    setConcreteLoads(concreteLoads.filter((l) => l.id !== id));
  }
  function updateLoad(id: string, patch: Partial<ConcreteLoad>) {
    setConcreteLoads(
      concreteLoads.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    );
  }

  // ---- Importar carga de losa (editor dentro de la fila) ----

  /** Convierte una fila en modo importación en una carga distribuida normal */
  function confirmSlabImport(id: string) {
    const load = concreteLoads.find((l) => l.id === id);
    if (!load || !load.slabId || load.slabEdge === undefined) return;
    const edge = load.slabEdge;
    // Rango editado por el usuario en la fila (Inicio/Fin)
    const start = load.start ?? 0;
    const end = load.end ?? totalLength;
    const data = loadSlab(load.slabId);
    if (!data || !hasSlabDL(data.result)) return;
    const dl = slabReactionToBeamLoad(data.result, edge, start, end);
    if (!dl) return;
    const slabName =
      getSavedSlabs().find((s) => s.id === load.slabId)?.name ?? "";
    setConcreteLoads((prev) =>
      prev.map((l) =>
        l.id === id
          ? {
              ...l,
              importMode: false,
              type: "distributed",
              D: dl.deadLoad ?? 0,
              L: dl.liveLoad ?? 0,
              start,
              end,
              note: `Losa ${slabName || "sin nombre"} — ${EDGE_LABELS[edge]}`,
              slabId: undefined,
              slabEdge: undefined,
            }
          : l,
      ),
    );
  }

  async function handleSave() {
    const data: Record<string, unknown> = {
      spans: spanLengths,
      supportTypes,
      concreteLoads,
      bw,
      h,
      cover,
      fc,
      fy,
      includeSelfWeight,
      flangeType,
      flangeHf,
      flangeClearLeft,
      flangeClearRight,
      flangeMode,
      // Conservar armaduras/resultados guardados al corregir la viga
      ...savedReinf.current,
    };

    if (loadedSaveId) {
      updateSave(loadedSaveId, data);
      return;
    }

    const name = prompt("Nombre para guardar esta viga:");
    if (!name) return;
    const target = await pickObraIfNeeded();
    if (target === null) return;
    try {
      const saved = saveBeam(name, "hormigon", data, target);
      setLoadedSaveId(saved.id);
      setLoadedSaveName(name);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Error al guardar");
    }
  }

  function handleNew() {
    setSpanCount(1);
    setSpanLengths([6]);
    setSupportTypes(["simple", "simple"]);
    setConcreteLoads([]);
    setBw(200);
    setH(500);
    setCover(30);
    setFc(25);
    setFy(420);
    setIncludeSelfWeight(true);
    setSupportWidths([300, 300]);
    setDirectSupport(true);
    setFlangeType(null);
    setFlangeHf(120);
    setFlangeClearLeft(3000);
    setFlangeClearRight(3000);
    setFlangeMode("none");
    setLoadedSaveId(null);
    setLoadedSaveName(null);
    savedReinf.current = {};
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    navigate("/concrete-results", {
      state: {
        spans: spanLengths,
        supportTypes,
        concreteLoads,
        bw,
        h,
        cover,
        fc,
        fy,
        includeSelfWeight,
        supportWidths,
        directSupport,
        flangeType,
        flangeHf,
        flangeClearLeft,
        flangeClearRight,
        flangeMode,
        loadedSaveId,
        loadedSaveName,
        // Armaduras de un guardado cargado...
        ...savedReinf.current,
        // ...o de la navegación ← Volver (tienen prioridad)
        ...(state
          ? {
              barQty: state.barQty,
              barDiam: state.barDiam,
              compBarQty: state.compBarQty,
              compBarDiam: state.compBarDiam,
              stirrupLegs: state.stirrupLegs,
              stirrupDiam: state.stirrupDiam,
              stirrupSpacing: state.stirrupSpacing,
              supBarQty: state.supBarQty,
              supBarDiam: state.supBarDiam,
              sustainedPct: state.sustainedPct,
              timeFactor: state.timeFactor,
              ieMethod: state.ieMethod,
              detalle: state.detalle,
            }
          : {}),
      } as ConcreteState,
    });
  }

  const valid =
    spanLengths.every((l) => l > 0) &&
    supportTypes.some((t) => t !== "free") &&
    (concreteLoads.length > 0 || includeSelfWeight) &&
    concreteLoads.every((l) => l.D + l.L > 0 && !l.importMode);

  return (
    <MainLayout>
      <ScreenHeader
        title="Dimensionado de Vigas"
        subtitle="CIRSOC 201-05"
        badge={
          loadedSaveName
            ? {
                label: /^\d+$/.test(loadedSaveName)
                  ? `Viga Nº ${loadedSaveName}`
                  : loadedSaveName,
                tone: "saved",
              }
            : { label: "Sin guardar", tone: "unsaved" }
        }
        actions={
          <button
            type="button"
            onClick={handleNew}
            className="rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-semibold text-text-muted transition-colors hover:bg-surface-alt hover:text-text active:translate-y-px"
          >
            + Nueva
          </button>
        }
      />

      <SavedBeams
        app="concrete"
        type="hormigon"
        listSaves={() => getSavedBeams("hormigon")}
        deleteSave={(id) => deleteSave(id)}
        onLoad={(data, save) => {
          setLoadedSaveId(save.id);
          setLoadedSaveName(save.name);
          const d = data as Record<string, unknown>;
          if (d.spans) {
            setSpanCount((d.spans as number[]).length);
            setSpanLengths(d.spans as number[]);
          }
          if (d.supportTypes) setSupportTypes(d.supportTypes as SupportType[]);
          if (d.concreteLoads)
            setConcreteLoads(d.concreteLoads as typeof concreteLoads);
          if (typeof d.bw === "number") setBw(d.bw);
          if (typeof d.h === "number") setH(d.h);
          if (typeof d.cover === "number") setCover(d.cover);
          if (typeof d.fc === "number") setFc(d.fc);
          if (typeof d.fy === "number") setFy(d.fy);
          if (typeof d.includeSelfWeight === "boolean")
            setIncludeSelfWeight(d.includeSelfWeight);
          if (d.flangeType === "T" || d.flangeType === "L")
            setFlangeType(d.flangeType);
          else if (d.flangeType === null || d.flangeType === undefined)
            setFlangeType(null);
          if (
            d.flangeMode === "none" ||
            d.flangeMode === "spans" ||
            d.flangeMode === "supports"
          )
            setFlangeMode(d.flangeMode);
          if (typeof d.flangeHf === "number") setFlangeHf(d.flangeHf);
          if (typeof d.flangeClearLeft === "number")
            setFlangeClearLeft(d.flangeClearLeft);
          if (typeof d.flangeClearRight === "number")
            setFlangeClearRight(d.flangeClearRight);
          // Guardar armaduras elegidas para pasarlas a resultados
          savedReinf.current = {
            barQty: d.barQty,
            barDiam: d.barDiam,
            compBarQty: d.compBarQty,
            compBarDiam: d.compBarDiam,
            stirrupLegs: d.stirrupLegs,
            stirrupDiam: d.stirrupDiam,
            stirrupSpacing: d.stirrupSpacing,
            supportWidths: d.supportWidths,
            supBarQty: d.supBarQty,
            supBarDiam: d.supBarDiam,
            directSupport: d.directSupport,
            sustainedPct: d.sustainedPct,
            timeFactor: d.timeFactor,
            ieMethod: d.ieMethod,
            detalle: d.detalle,
          };
        }}
      />

      <form
        onSubmit={handleSubmit}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.preventDefault();
        }}
        className="flex flex-col gap-6"
      >
        <section className="bg-surface rounded-xl border border-border p-5">
          <h2 className="section-title mb-4">Viga</h2>
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs text-text-muted font-medium">
                Cantidad de tramos
              </span>
              <select
                value={spanCount}
                onChange={(e) => setSpanCountAndAdjust(Number(e.target.value))}
                className="w-40"
              >
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {spanLengths.map((len, i) => (
                <label key={i} className="flex flex-col gap-1.5">
                  <span className="text-xs text-text-muted font-medium">
                    Tramo {i + 1} (m)
                  </span>
                  <DecimalInput
                    value={len}
                    onChange={(n) =>
                      setSpanLengths((p) => p.map((l, j) => (j === i ? n : l)))
                    }
                  />
                </label>
              ))}
            </div>
            <p className="text-xs text-text-muted">
              Luz total: {totalLength.toFixed(2)} m
            </p>
          </div>
        </section>

        <div className="flex flex-col gap-6">
          <section className="bg-surface rounded-xl border border-border p-4">
            <h2 className="section-title mb-3">Apoyos</h2>
            <div className="flex flex-wrap gap-2">
              {supportTypes.map((type, i) => {
                const isEnd = i === 0 || i === supportTypes.length - 1;
                const pos = spanLengths.slice(0, i).reduce((a, b) => a + b, 0);
                return (
                  <div
                    key={i}
                    className="flex items-center gap-2 p-1.5 bg-surface-alt rounded-lg"
                  >
                    <span className="text-xs text-text-muted whitespace-nowrap">
                      {supportTypes.length === 2
                        ? i === 0
                          ? "Ap. A"
                          : "Ap. B"
                        : `Ap. ${i + 1}`}
                    </span>
                    <span className="text-xs text-text-muted whitespace-nowrap">
                      x={pos.toFixed(1)}
                    </span>
                    <select
                      value={type}
                      onChange={(e) =>
                        setSupportTypes((p) =>
                          p.map((t, j) =>
                            j === i ? (e.target.value as SupportType) : t,
                          ),
                        )
                      }
                      className="text-xs py-1 w-32"
                    >
                      <option value="simple">Articulado</option>
                      <option value="fixed">Empotrado</option>
                      {isEnd && <option value="free">Libre</option>}
                    </select>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="bg-surface rounded-xl border border-border p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="section-title">Cargas D + L → U</h2>
              <button
                type="button"
                onClick={addLoad}
                className="text-sm bg-primary/10 text-primary border-primary/20 hover:bg-primary/20"
              >
                + Añadir
              </button>
            </div>
            <p className="text-xs text-text-muted mb-2">U = 1.2·D + 1.6·L</p>
            {concreteLoads.length === 0 && (
              <p className="text-sm text-text-muted py-4 text-center">
                No hay cargas.
              </p>
            )}
            <div className="flex flex-col gap-2">
              {concreteLoads.map((load) => {
                // Avisos del modo importación (misma lógica que SlabResults)
                const slabData = load.slabId ? loadSlab(load.slabId) : null;
                const slabWarning = (() => {
                  if (!load.importMode || !load.slabId) return null;
                  if (!slabData || !hasSlabDL(slabData.result))
                    return "Recalcular primero — D/L no disponible";
                  if (
                    load.slabEdge !== undefined &&
                    slabReactionToBeamLoad(
                      slabData.result,
                      load.slabEdge,
                      0,
                      0,
                    ) === null
                  )
                    return "Este borde no transfiere carga";
                  return null;
                })();
                return (
                  <div
                    key={load.id}
                    className="flex flex-wrap items-end gap-2 p-2 bg-surface-alt rounded-lg"
                  >
                    <label className="flex flex-col gap-0.5">
                      <span className="text-xs text-text-muted">Tipo</span>
                      <select
                        value={load.importMode ? "slab" : load.type}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "slab") {
                            // Entrar al modo importación: por defecto la
                            // carga cubre toda la luz de la viga
                            setConcreteLoads((prev) =>
                              prev.map((l) =>
                                l.id === load.id
                                  ? {
                                      ...l,
                                      importMode: true,
                                      start: l.start ?? 0,
                                      end: l.end ?? totalLength,
                                    }
                                  : l,
                              ),
                            );
                            return;
                          }
                          // Salir del modo importación: queda como carga
                          // manual conservando los valores ya definidos
                          setConcreteLoads((prev) =>
                            prev.map((l) => {
                              if (l.id !== load.id) return l;
                              const nextType = val as "point" | "distributed";
                              const base = {
                                ...l,
                                importMode: false,
                                type: nextType,
                                slabId: undefined,
                                slabEdge: undefined,
                              };
                              // Al cambiar de tipo, inicializar los campos que
                              // el nuevo tipo necesita: si quedan undefined la
                              // carga se guarda sin Inicio/Fin (o sin posición)
                              // y al importar reacciones se pierde.
                              if (nextType === "distributed") {
                                return {
                                  ...base,
                                  start: l.start ?? 0,
                                  end: l.end ?? totalLength,
                                  position: undefined,
                                };
                              }
                              return {
                                ...base,
                                position: l.position ?? totalLength / 2,
                                start: undefined,
                                end: undefined,
                              };
                            }),
                          );
                        }}
                        className="w-28"
                      >
                        <option value="point">Puntual</option>
                        <option value="distributed">Distribuida</option>
                        <option value="slab">Importar de losa</option>
                      </select>
                    </label>
                    {load.importMode ? (
                      <>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-xs text-text-muted">Losa</span>
                          <select
                            value={load.slabId ?? ""}
                            onChange={(e) => {
                              const slabId = e.target.value;
                              setConcreteLoads((prev) =>
                                prev.map((l) => {
                                  if (l.id !== load.id) return l;
                                  // Si ya hay un borde elegido, recalcular
                                  // D/L con la losa recién seleccionada
                                  const data = slabId ? loadSlab(slabId) : null;
                                  const dl =
                                    data && l.slabEdge && hasSlabDL(data.result)
                                      ? slabReactionToBeamLoad(
                                          data.result,
                                          l.slabEdge,
                                          0,
                                          0,
                                        )
                                      : null;
                                  return {
                                    ...l,
                                    slabId: slabId || undefined,
                                    D: dl ? (dl.deadLoad ?? 0) : 0,
                                    L: dl ? (dl.liveLoad ?? 0) : 0,
                                  };
                                }),
                              );
                            }}
                            className="w-36"
                          >
                            <option value="">— Seleccionar —</option>
                            {getSavedSlabs().map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-xs text-text-muted">Borde</span>
                          <select
                            value={load.slabEdge ?? ""}
                            onChange={(e) => {
                              const edge = e.target.value
                                ? (e.target.value as SlabEdge)
                                : undefined;
                              const data = load.slabId
                                ? loadSlab(load.slabId)
                                : null;
                              const dl =
                                data && edge && hasSlabDL(data.result)
                                  ? slabReactionToBeamLoad(
                                      data.result,
                                      edge,
                                      0,
                                      0,
                                    )
                                  : null;
                              setConcreteLoads((prev) =>
                                prev.map((l) =>
                                  l.id === load.id
                                    ? {
                                        ...l,
                                        slabEdge: edge,
                                        D: dl ? (dl.deadLoad ?? 0) : 0,
                                        L: dl ? (dl.liveLoad ?? 0) : 0,
                                      }
                                    : l,
                                ),
                              );
                            }}
                            disabled={!load.slabId}
                            className="w-24"
                          >
                            <option value="">— Seleccionar —</option>
                            <option value="izq">Izquierdo</option>
                            <option value="der">Derecho</option>
                            <option value="arr">Arriba</option>
                            <option value="aba">Abajo</option>
                          </select>
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-xs text-text-muted">
                            Inicio
                          </span>
                          <DecimalInput
                            value={load.start ?? 0}
                            onChange={(n) => updateLoad(load.id, { start: n })}
                            className="w-20"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-xs text-text-muted">Fin</span>
                          <DecimalInput
                            value={load.end ?? totalLength}
                            onChange={(n) => updateLoad(load.id, { end: n })}
                            className="w-20"
                          />
                        </label>
                        <span className="text-xs text-text-muted pb-2">
                          D = {load.D.toFixed(2)} kN/m
                        </span>
                        <span className="text-xs text-text-muted pb-2">
                          L = {load.L.toFixed(2)} kN/m
                        </span>
                        {slabWarning && (
                          <span className="w-full text-xs text-warning">
                            {slabWarning}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => confirmSlabImport(load.id)}
                          disabled={
                            !load.slabId ||
                            load.slabEdge === undefined ||
                            !!slabWarning
                          }
                          className="text-sm bg-primary/10 text-primary border-primary/20 hover:bg-primary/20 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          Agregar carga
                        </button>
                        <button
                          type="button"
                          onClick={() => removeLoad(load.id)}
                          className="ml-auto text-danger hover:bg-danger/10 border-danger/20 text-sm px-2 py-1"
                        >
                          ✕
                        </button>
                      </>
                    ) : (
                      <>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-xs text-text-muted">
                            D (kN{load.type === "distributed" ? "/m" : ""})
                          </span>
                          <DecimalInput
                            value={load.D ?? 0}
                            onChange={(n) => updateLoad(load.id, { D: n })}
                            decimals={2}
                            className="w-20"
                          />
                        </label>
                        <label className="flex flex-col gap-0.5">
                          <span className="text-xs text-text-muted">
                            L (kN{load.type === "distributed" ? "/m" : ""})
                          </span>
                          <DecimalInput
                            value={load.L ?? 0}
                            onChange={(n) => updateLoad(load.id, { L: n })}
                            decimals={2}
                            className="w-20"
                          />
                        </label>
                        <span className="text-xs text-text-muted pb-2">
                          U={(1.2 * load.D + 1.6 * load.L).toFixed(1)}
                        </span>
                        {load.note && (
                          <span className="text-xs text-text-muted pb-2">
                            {load.note}
                          </span>
                        )}
                        {load.type === "point" ? (
                          <label className="flex flex-col gap-0.5">
                            <span className="text-xs text-text-muted">
                              Pos (m)
                            </span>
                            <DecimalInput
                              value={load.position ?? 0}
                              onChange={(n) =>
                                updateLoad(load.id, { position: n })
                              }
                              className="w-20"
                            />
                          </label>
                        ) : (
                          <>
                            <label className="flex flex-col gap-0.5">
                              <span className="text-xs text-text-muted">
                                Inicio
                              </span>
                              <DecimalInput
                                value={load.start ?? 0}
                                onChange={(n) =>
                                  updateLoad(load.id, { start: n })
                                }
                                className="w-20"
                              />
                            </label>
                            <label className="flex flex-col gap-0.5">
                              <span className="text-xs text-text-muted">
                                Fin
                              </span>
                              <DecimalInput
                                value={load.end ?? totalLength}
                                onChange={(n) =>
                                  updateLoad(load.id, { end: n })
                                }
                                className="w-20"
                              />
                            </label>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => removeLoad(load.id)}
                          className="ml-auto text-danger hover:bg-danger/10 border-danger/20 text-sm px-2 py-1"
                        >
                          ✕
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
            {/* Peso propio */}
            <div className="mt-3 pt-3 border-t border-border flex items-center gap-2">
              <input
                type="checkbox"
                id="includeSelfWeight"
                checked={includeSelfWeight}
                onChange={(e) => setIncludeSelfWeight(e.target.checked)}
                className="w-4 h-4 accent-primary"
              />
              <label
                htmlFor="includeSelfWeight"
                className="text-xs text-text-muted cursor-pointer"
              >
                Incluir peso propio
              </label>
              <span className="text-xs text-text-muted">
                ({selfWeightD.toFixed(2)} kN/m)
              </span>
            </div>
          </section>
        </div>

        <section className="bg-surface rounded-xl border border-border p-5">
          <h2 className="section-title mb-4">Geometría</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-text-muted">
                b<sub>w</sub> (cm)
              </span>
              <DecimalInput value={bw / 10} onChange={(n) => setBw(n * 10)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-text-muted">h (cm)</span>
              <DecimalInput value={h / 10} onChange={(n) => setH(n * 10)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-text-muted">
                Recubrimiento (cm)
              </span>
              <DecimalInput
                value={cover / 10}
                onChange={(n) => setCover(n * 10)}
              />
            </label>
            <div className="flex flex-col gap-1">
              <span className="text-xs text-text-muted">d = h − rec</span>
              <span className="text-sm font-semibold bg-surface-alt rounded px-2 py-1.5">
                {((h - cover) / 10).toFixed(1)} cm
              </span>
            </div>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-text-muted">
                f'<sub>c</sub> (MPa)
              </span>
              <select
                value={fc}
                onChange={(e) => setFc(Number(e.target.value))}
              >
                <option value={20}>20 (H-20)</option>
                <option value={25}>25 (H-25)</option>
                <option value={30}>30 (H-30)</option>
                <option value={35}>35 (H-35)</option>
                <option value={40}>40 (H-40)</option>
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-text-muted">
                f<sub>y</sub> (MPa)
              </span>
              <select
                value={fy}
                onChange={(e) => setFy(Number(e.target.value))}
              >
                <option value={420}>420 (ADN 420)</option>
                <option value={500}>500 (ADN 500)</option>
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1.5 mt-4">
            <span className="text-xs text-text-muted font-medium">
              Viga placa
            </span>
            <select
              value={flangeMode}
              onChange={(e) => {
                const mode = e.target.value as "none" | "spans" | "supports";
                setFlangeMode(mode);
                if (mode !== "none") {
                  if (flangeType === null) setFlangeType("T");
                } else if (flangeType !== null) {
                  setFlangeType(null);
                }
              }}
              className="w-60"
            >
              <option value="none">Todo rectangular</option>
              <option value="spans">Tramos placa</option>
              <option value="supports">Apoyos placa</option>
            </select>
          </label>
          {flangeMode === "spans" && (
            <p className="text-xs text-text-muted mt-2">
              La losa colabora en compresión en los momentos positivos (losa
              superior).
            </p>
          )}
          {flangeMode === "supports" && (
            <p className="text-xs text-text-muted mt-2">
              La losa colabora en compresión en los momentos negativos (losa
              inferior / T invertida); los voladizos entran como apoyos.
            </p>
          )}
          {flangeMode !== "none" && (
            <div className="mt-3 rounded-lg border border-border bg-surface-alt/50 p-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-end">
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-text-muted">Sección</span>
                  <select
                    value={flangeType ?? "T"}
                    onChange={(e) => setFlangeType(e.target.value as "T" | "L")}
                  >
                    <option value="T">T — losa a ambos lados</option>
                    <option value="L">L — losa de un solo lado</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-text-muted">
                    Espesor de losa h<sub>f</sub> (cm)
                  </span>
                  <DecimalInput
                    value={flangeHf / 10}
                    onChange={(n) => setFlangeHf(n * 10)}
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-text-muted">
                    {flangeType === "T"
                      ? "Libre al alma vecina — izquierda (cm)"
                      : "Libre al alma vecina (cm)"}
                  </span>
                  <DecimalInput
                    value={flangeClearLeft / 10}
                    onChange={(n) => setFlangeClearLeft(n * 10)}
                  />
                </label>
                {flangeType === "T" && (
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-text-muted">
                      Libre al alma vecina — derecha (cm)
                    </span>
                    <DecimalInput
                      value={flangeClearRight / 10}
                      onChange={(n) => setFlangeClearRight(n * 10)}
                    />
                  </label>
                )}
              </div>
              <p className="text-xs text-text-muted/60 mt-3">
                h = alto total del nervio (incluye el espesor de losa). El ancho
                de colaboración se calcula por tramo según CIRSOC 201-05 Art.
                8.10; el peso propio considera solo el nervio (la losa ya está
                en las cargas).
              </p>
            </div>
          )}
          <div className="mt-4 pt-3 border-t border-border">
            <span className="text-xs font-semibold text-text-muted uppercase tracking-wider">
              Anchos de apoyo (cm)
            </span>
            <div className="flex flex-wrap gap-3 items-end mt-2">
              {supportTypes.map((_t, i) => (
                <label key={i} className="flex flex-col gap-1">
                  <span className="text-xs text-text-muted">
                    {supportTypes.length === 2
                      ? i === 0
                        ? "Ap. A"
                        : "Ap. B"
                      : `Ap. ${i + 1}`}
                  </span>
                  <DecimalInput
                    value={(supportWidths[i] ?? 300) / 10}
                    onChange={(n) =>
                      setSupportWidths((p) => {
                        const arr = supportTypes.map((_s, j) => p[j] ?? 300);
                        arr[i] = n * 10;
                        return arr;
                      })
                    }
                    className="w-20"
                  />
                </label>
              ))}
              <label className="flex items-center gap-1 pb-2">
                <input
                  type="checkbox"
                  checked={directSupport}
                  onChange={(e) => setDirectSupport(e.target.checked)}
                  className="w-4 h-4 accent-primary"
                />
                <span className="text-xs text-text-muted">Apoyo directo</span>
              </label>
            </div>
          </div>
        </section>

        <div className="self-center flex gap-3">
          <button
            type="submit"
            disabled={!valid}
            className="bg-primary text-white font-semibold px-8 py-3 rounded-lg disabled:opacity-40 disabled:cursor-not-allowed hover:bg-primary-hover transition-colors"
          >
            Calcular
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="bg-surface-alt border border-border text-text-muted font-semibold px-6 py-3 rounded-lg hover:bg-surface transition-colors"
          >
            Guardar
          </button>
        </div>
      </form>
    </MainLayout>
  );
}
