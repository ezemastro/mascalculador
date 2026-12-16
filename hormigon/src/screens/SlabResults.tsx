import { useState, useMemo } from "react";
import ScreenHeader from "../components/ScreenHeader";
import { useLocation, useNavigate } from "react-router";
import { MainLayout } from "@mascalculador/shared";
import { SlabPlan } from "@mascalculador/shared";
import {
  designSlab,
  unidirectionalDirection,
  validateSlabSupports,
  type DirectionResult,
} from "../lib/slab-calc";
import { hasSlabDL, slabReactionToBeamLoad } from "../lib/slab-to-beam";
import type { SlabEdge } from "../lib/slab-to-beam";
import {
  saveSlab,
  updateSlab,
  loadSlab,
  type SavedSlabData,
} from "../lib/storage";
import { pickObraIfNeeded } from "../components/ObraPicker";
import type { SlabInput } from "../lib/slab-calc";
import { computoLosa } from "../lib/computo";
import ComputoSection from "../components/ComputoSection";
import LosaDetalle from "../components/LosaDetalle";
import type { DetalleLosaOpciones } from "../lib/losa-detalle";
import { vecinasDe } from "../lib/losa-detalle-datos";
import type { SlabState } from "./SlabForm";

/** Convierte los pasos del motor (mm) a cm para su visualización.
 *  Solo se protegen los diámetros de barras (designación comercial en mm)
 *  y el ratio mm²/mm (el patrón mm²/m matchea dentro de "mm²/mm").
 *  La geometría lineal también pasa a cm. */
function postSteps(steps: string[]): string[] {
  const PROTECT_PATTERNS: RegExp[] = [
    /Ø\s*[\d.,]+\s*mm/g,
    /diámetro[^\n]*?mm/g,
    /[\d.,]+\s*mm²\/mm/g,
  ];

  return steps.map((line) => {
    const saved: string[] = [];
    let out = line;
    for (const re of PROTECT_PATTERNS) {
      out = out.replace(re, (m) => {
        saved.push(m);
        return `@@P${saved.length - 1}@@`;
      });
    }
    out = out
      .replace(
        /(\d+\.?\d*)\s*mm²\/m/g,
        (_m: string, n: string) => `${(Number(n) / 100).toFixed(2)} cm²/m`,
      )
      .replace(
        /(\d+\.?\d*)\s*mm²(?!\/)/g,
        (_m: string, n: string) => `${(Number(n) / 100).toFixed(2)} cm²`,
      )
      .replace(
        /(\d+\.?\d*)\s*mm(?!²)/g,
        (_m: string, n: string) => `${(Number(n) / 10).toFixed(1)} cm`,
      );
    // Restaurar los tokens protegidos
    for (let i = 0; i < saved.length; i++) {
      out = out.replace(`@@P${i}@@`, () => saved[i]);
    }
    return out;
  });
}

const BAR_DIAMETERS = [6, 8, 10, 12, 16, 20];
const BAR_AREA: Record<number, number> = {
  6: 28,
  8: 50,
  10: 79,
  12: 113,
  16: 201,
  20: 314,
};

/**
 * Resolves the initial adopted reinforcement (diameter in mm + spacing in cm)
 * for one axis, with this priority:
 *   1. router state (s.adoptedDiamX / s.adoptedSepX and Y equivalents) when both are > 0;
 *   2. saved payload new fields (result.adoptedDiamX + result.adoptedSepXCm, and Y) > 0;
 *   3. legacy saved payload with only adoptedAs: diameter from the saved
 *      input (or router state), spacing derived from the area (clamped 1..50) —
 *      preserves today's print behavior for old saves;
 *   4. fallback: form dBarX/dBarY as diameter, 15 cm spacing.
 */
function resolveInitialAdoption(
  axis: "X" | "Y",
  state: SlabState | null,
  saved: SavedSlabData | null,
): { diam: number; sep: number } {
  const stateDiam = axis === "X" ? state?.adoptedDiamX : state?.adoptedDiamY;
  const stateSep = axis === "X" ? state?.adoptedSepX : state?.adoptedSepY;
  if (stateDiam && stateSep && stateDiam > 0 && stateSep > 0) {
    return {
      diam: stateDiam,
      sep: Math.min(50, Math.max(1, Math.round(stateSep))),
    };
  }

  const result = saved?.result;
  const savedInput = saved?.input;
  const inputDiam =
    axis === "X"
      ? (state?.dBarX ?? 0) || (savedInput?.dBarX ?? 0)
      : (state?.dBarY ?? 0) || (savedInput?.dBarY ?? 0);

  const adoptedDiam =
    axis === "X" ? result?.adoptedDiamX : result?.adoptedDiamY;
  const adoptedSepCm =
    axis === "X" ? result?.adoptedSepXCm : result?.adoptedSepYCm;
  if (adoptedDiam && adoptedSepCm && adoptedDiam > 0 && adoptedSepCm > 0) {
    return {
      diam: adoptedDiam,
      sep: Math.min(50, Math.max(1, Math.round(adoptedSepCm))),
    };
  }

  const legacyAs = axis === "X" ? result?.adoptedAsX : result?.adoptedAsY;
  if (legacyAs && legacyAs > 0) {
    const diam =
      (axis === "X"
        ? (savedInput?.dBarX ?? state?.dBarX)
        : (savedInput?.dBarY ?? state?.dBarY)) ?? 10;
    const sep = Math.min(
      50,
      Math.max(1, Math.round(((BAR_AREA[diam] ?? 0) * 100) / legacyAs)),
    );
    return { diam, sep };
  }

  return { diam: inputDiam || 10, sep: 15 };
}

function SupportSection({
  label,
  dir,
}: {
  label: string;
  dir: DirectionResult;
}) {
  return (
    <div className="bg-surface rounded-xl border border-border p-4">
      <span className="text-xs text-text-muted uppercase tracking-wider font-semibold">
        Apoyo {label}
      </span>
      <p className="text-sm mt-1">
        M<sub>u</sub> = {dir.Mu.toFixed(2)} kN·m/m
      </p>
    </div>
  );
}

function DirSection({
  label,
  dir,
  principal,
  diam,
  setDiam,
  sep,
  setSep,
}: {
  label: string;
  dir: DirectionResult;
  /** true = armadura principal (a flexión); false = armadura de repartición */
  principal: boolean;
  diam: number;
  setDiam: (d: number) => void;
  sep: number;
  setSep: (s: number) => void;
}) {
  const areaBar = BAR_AREA[diam] || 0;
  // sep is in cm; convert to mm for the asProvided calculation:
  // areaBar (mm²) * 100 (cm/m) / sep (cm) = mm²/m
  const asProvided = sep > 0 ? Math.round((areaBar * 100) / sep) : 0;
  const asReqCm = (dir.AsReq / 100).toFixed(2);
  const asMinCm = (dir.AsMin / 100).toFixed(2);

  return (
    <div className="bg-surface rounded-xl border border-border p-4">
      <span className="text-xs text-text-muted uppercase tracking-wider font-semibold">
        {label}
      </span>
      {principal ? (
        <>
          <p className="text-sm mt-1">
            M<sub>u</sub> = {dir.Mu.toFixed(2)} kN·m/m
          </p>
          <p className="text-sm font-bold text-primary">
            A<sub>s</sub> req = {asReqCm} cm²/m
          </p>
          <p className="text-xs text-text-muted">
            mín: {asMinCm} &middot; s<sub>máx</sub>:{" "}
            {(dir.sMax / 10).toFixed(1)} cm
          </p>
        </>
      ) : (
        <>
          <p className="text-sm mt-1 text-text-muted">
            Armadura de repartición
          </p>
          <p className="text-sm font-bold text-primary">
            A<sub>s</sub> repartición = {asReqCm} cm²/m
          </p>
          <p className="text-xs text-text-muted">
            s<sub>máx</sub>: {(dir.sMax / 10).toFixed(1)} cm &middot; min(3·h,
            30 cm)
          </p>
        </>
      )}
      <div className="border-t border-border mt-2 pt-2 flex gap-2 items-end">
        <label className="flex flex-col gap-0.5">
          <span className="text-xs text-text-muted">Ø</span>
          <select
            value={diam}
            onChange={(e) => setDiam(Number(e.target.value))}
            className="w-16"
          >
            {BAR_DIAMETERS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="text-xs text-text-muted">Sep (cm)</span>
          <input
            type="number"
            min={1}
            max={50}
            step={1}
            value={sep === 0 ? "" : sep}
            onChange={(e) => {
              const num = parseFloat(e.target.value);
              if (isNaN(num)) {
                setSep(0);
                return;
              }
              setSep(Math.min(50, Math.max(1, Math.round(num))));
            }}
            className="w-20"
          />
        </label>
        <span className="text-sm pb-2">
          → {(asProvided / 100).toFixed(2)} cm²/m
        </span>
        <span
          className={`text-sm font-bold pb-2 ${asProvided >= dir.AsReq ? "text-success" : "text-danger"}`}
        >
          {asProvided >= dir.AsReq ? "✓" : "✗"}
        </span>
      </div>
    </div>
  );
}

export default function SlabResults() {
  const location = useLocation();
  const navigate = useNavigate();
  const s = location.state as SlabState | null;

  // Payload de guardado/impresión (mismos campos que persiste "Guardar")
  const currentSlabInput = useMemo<SlabInput>(
    () => ({
      lx: s?.lx ?? 0,
      ly: s?.ly ?? 0,
      edges: [
        s?.edgeX0 ?? "simple",
        s?.edgeXL ?? "simple",
        s?.edgeY0 ?? "simple",
        s?.edgeYL ?? "simple",
      ],
      D: s?.D ?? 0,
      L: s?.L ?? 0,
      fc: s?.fc ?? 0,
      fy: s?.fy ?? 0,
      cover: s?.cover ?? 0,
      h: s?.h ?? 0,
      dBarX: s?.dBarX ?? 0,
      dBarY: s?.dBarY ?? 0,
      includeSelfWeight: s?.includeSelfWeight ?? false,
    }),
    [s],
  );

  // Payload de guardado/impresión (mismos campos que persiste "Guardar")
  const savedSlab = useMemo<SavedSlabData | null>(
    () => (s?.loadedSaveId ? loadSlab(s.loadedSaveId) : null),
    [s?.loadedSaveId],
  );

  // Seed adopted reinforcement (diameter mm + spacing cm) from router state or
  // the stored save, so reopening a saved slab restores the user's choice.
  const initX = resolveInitialAdoption("X", s, savedSlab);
  const initY = resolveInitialAdoption("Y", s, savedSlab);
  const [diamX, setDiamX] = useState(initX.diam);
  const [sepX, setSepX] = useState(initX.sep);
  const [diamY, setDiamY] = useState(initY.diam);
  const [sepY, setSepY] = useState(initY.sep);

  const [detalle, setDetalle] = useState<DetalleLosaOpciones>(
    s?.detalle ?? savedSlab?.result?.detalle ?? {},
  );

  // Track save state (starts from router state, updates on save)
  const [savedId, setSavedId] = useState<string | null>(
    s?.loadedSaveId ?? null,
  );
  const [savedName, setSavedName] = useState<string | null>(
    s?.loadedSaveName ?? null,
  );

  if (!s)
    return (
      <MainLayout>
        <p className="text-text-muted p-8">No hay datos.</p>
      </MainLayout>
    );

  const {
    lx,
    ly,
    edgeX0,
    edgeXL,
    edgeY0,
    edgeYL,
    D,
    L,
    fc,
    fy,
    cover,
    h,
    dBarX,
    dBarY,
    includeSelfWeight,
  } = s;

  const supportError = validateSlabSupports([edgeX0, edgeXL, edgeY0, edgeYL]);
  if (supportError) {
    return (
      <MainLayout>
        <div className="bg-surface rounded-xl border border-danger/30 p-6 text-center">
          <h1 className="text-lg font-semibold text-danger mb-2">
            Configuración de apoyos inválida
          </h1>
          <p className="text-sm text-text-muted">{supportError}</p>
          <button
            onClick={() => navigate("/slab")}
            className="mt-4 text-sm bg-surface-alt border border-border text-text-muted px-4 py-1.5 rounded-lg hover:bg-surface hover:text-text transition-colors"
          >
            ← Volver
          </button>
        </div>
      </MainLayout>
    );
  }

  // Slab typology, same rules as the engine: crossed needs 4 supported edges
  // with ratio > 0.5; otherwise unidirectional with a single spanning axis
  // (the other axis only carries repartición).
  const supEdges = [edgeX0, edgeXL, edgeY0, edgeYL].filter(
    (e) => e !== "free",
  ).length;
  const ratio = Math.min(lx, ly) / Math.max(lx, ly);
  const isCrossed = supEdges === 4 && ratio > 0.5;
  const spanningAxis: "X" | "Y" | null = isCrossed
    ? null
    : unidirectionalDirection(lx, ly, [edgeX0, edgeXL, edgeY0, edgeYL]);

  const result = designSlab({
    lx,
    ly,
    edges: [edgeX0, edgeXL, edgeY0, edgeYL],
    D,
    L,
    fc,
    fy,
    cover,
    h,
    dBarX,
    dBarY,
    includeSelfWeight,
  });

  // Reacciones por borde: factoradas (R) + D/L sin factorar (para envío a viga)
  const EDGE_REACTIONS: {
    label: string;
    sub: string;
    edge: SlabEdge;
    value: number;
    dead?: number;
    live?: number;
  }[] = [
    {
      label: "Izquierdo",
      sub: "x",
      edge: "izq",
      value: result.RxIzq,
      dead: result.RD_izq,
      live: result.RL_izq,
    },
    {
      label: "Derecho",
      sub: "x",
      edge: "der",
      value: result.RxDer,
      dead: result.RD_der,
      live: result.RL_der,
    },
    {
      label: "Arriba",
      sub: "y",
      edge: "arr",
      value: result.RyArr,
      dead: result.RD_arr,
      live: result.RL_arr,
    },
    {
      label: "Abajo",
      sub: "y",
      edge: "aba",
      value: result.RyAba,
      dead: result.RD_aba,
      live: result.RL_aba,
    },
  ];

  // Adopted reinforcement area (derived from the seeded diameter/spacing)
  const adoptedAsX =
    sepX > 0 ? Math.round(((BAR_AREA[diamX] || 0) * 100) / sepX) : 0;
  const adoptedAsY =
    sepY > 0 ? Math.round(((BAR_AREA[diamY] || 0) * 100) / sepY) : 0;

  // Datos de cada dirección para el detallado
  const direccion = (eje: "X" | "Y") => {
    const r = eje === "X" ? result.x : result.y;
    return {
      diam: eje === "X" ? diamX : diamY,
      sepCm: eje === "X" ? sepX : sepY,
      trabaja: isCrossed || spanningAxis === eje,
      asReq: r.AsReq,
      asFlexion: r.AsRaw ?? r.AsReq,
      d: r.d ?? result.d,
    };
  };

  return (
    <MainLayout>
      <ScreenHeader
        title={
          <>
            Losa {lx}×{ly} m
          </>
        }
        subtitle={
          <>
            q<sub>u</sub> = {result.qu.toFixed(2)} kN/m²
          </>
        }
        badge={
          savedName
            ? {
                label: /^\d+$/.test(savedName)
                  ? `Losa Nº ${savedName}`
                  : savedName,
                tone: "saved",
              }
            : { label: "Sin guardar", tone: "unsaved" }
        }
        actions={
          <>
            <button
              type="button"
              onClick={async () => {
                const slabInput = currentSlabInput;
                if (savedId) {
                  updateSlab(savedId, slabInput, {
                    ...result,
                    adoptedAsX,
                    adoptedAsY,
                    adoptedDiamX: diamX,
                    adoptedSepXCm: sepX,
                    adoptedDiamY: diamY,
                    adoptedSepYCm: sepY,
                    detalle,
                  });
                  return;
                }
                const name = prompt("Nombre para guardar la losa:");
                if (!name) return;
                const target = await pickObraIfNeeded();
                if (target === null) return;
                try {
                  const saved = saveSlab(
                    name,
                    slabInput,
                    {
                      ...result,
                      adoptedAsX,
                      adoptedAsY,
                      adoptedDiamX: diamX,
                      adoptedSepXCm: sepX,
                      adoptedDiamY: diamY,
                      adoptedSepYCm: sepY,
                      detalle,
                    },
                    target,
                  );
                  setSavedId(saved.id);
                  setSavedName(name);
                } catch (err: unknown) {
                  alert(
                    err instanceof Error ? err.message : "Error al guardar",
                  );
                }
              }}
              className="rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover active:translate-y-px dark:text-[#241a10]"
            >
              Guardar
            </button>
            <button
              onClick={() =>
                navigate("/slab", {
                  state: {
                    ...s,
                    loadedSaveId: savedId,
                    loadedSaveName: savedName,
                    adoptedDiamX: diamX,
                    adoptedSepX: sepX,
                    adoptedDiamY: diamY,
                    adoptedSepY: sepY,
                    detalle,
                  },
                })
              }
              className="rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-semibold text-text-muted transition-colors hover:bg-surface-alt hover:text-text active:translate-y-px"
            >
              ← Volver
            </button>
          </>
        }
      />

      <section className="bg-surface rounded-xl border border-border p-5">
        <h2 className="section-title mb-3">Datos</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-8 gap-3 text-sm">
          <div>
            <span className="text-xs text-text-muted">Lx (m)</span>
            <p className="font-semibold">{lx}</p>
          </div>
          <div>
            <span className="text-xs text-text-muted">Ly (m)</span>
            <p className="font-semibold">{ly}</p>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <span className="text-xs text-text-muted">Bordes</span>
            <p className="font-semibold">
              {[
                [edgeX0, "Izq"],
                [edgeXL, "Der"],
                [edgeY0, "Arr"],
                [edgeYL, "Aba"],
              ]
                .map(
                  ([e, s]) =>
                    `${s}: ${
                      e === "continuo"
                        ? "Cont."
                        : e === "simple"
                          ? "Art."
                          : "Libre"
                    }`,
                )
                .join(" · ")}
            </p>
          </div>
          <div>
            <span className="text-xs text-text-muted">D / L (kN/m²)</span>
            <p className="font-semibold">
              {D} / {L}
            </p>
          </div>
          <div>
            <span className="text-xs text-text-muted">f'c / fy (MPa)</span>
            <p className="font-semibold">
              {fc} / {fy}
            </p>
          </div>
          <div>
            <span className="text-xs text-text-muted">Rec. / h / d (cm)</span>
            <p className="font-semibold">
              {cover / 10} / {(result.h / 10).toFixed(1)} /{" "}
              {(result.d / 10).toFixed(1)}
            </p>
          </div>
        </div>
      </section>

      <SlabPlan
        lx={lx}
        ly={ly}
        edges={[edgeX0, edgeXL, edgeY0, edgeYL]}
        slabType={(() => {
          // Cantilever: find which edge is the single support
          if (supEdges === 1) {
            if (edgeX0 !== "free") return "cantilever-right";
            if (edgeXL !== "free") return "cantilever-left";
            if (edgeY0 !== "free") return "cantilever-bottom";
            return "cantilever-top";
          }
          if (isCrossed) return "crossed";
          return spanningAxis === "X" ? "oneway-x" : "oneway-y";
        })()}
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {EDGE_REACTIONS.map(({ label, sub, edge, value, dead, live }) => {
          // El adapter define la carga transferible; null = borde sin reacción D/L
          const edgeLoad = hasSlabDL(result)
            ? slabReactionToBeamLoad(result, edge, 0, 0)
            : null;
          const zeroReaction = hasSlabDL(result) && edgeLoad === null;
          return (
            <div
              key={edge}
              className="bg-surface rounded-xl border border-border p-3 flex flex-col"
            >
              <span className="text-xs text-text-muted">
                {label} (R<sub>{sub}</sub>)
              </span>
              <p className="text-sm font-bold">
                {value !== undefined ? value.toFixed(2) : "—"} kN/m
              </p>
              {hasSlabDL(result) && (
                <details className="mt-2">
                  <summary className="text-xs text-text-muted cursor-pointer">
                    Ver D/L
                  </summary>
                  <div className="text-xs mt-1">D: {dead!.toFixed(2)} kN/m</div>
                  <div className="text-xs">L: {live!.toFixed(2)} kN/m</div>
                </details>
              )}
              <button
                type="button"
                disabled={!savedId || !hasSlabDL(result) || zeroReaction}
                onClick={() => {
                  if (!savedId || !edgeLoad) return;
                  navigate("/concrete", {
                    state: {
                      slabImport: {
                        slabId: savedId,
                        savedName: savedName ?? "",
                        edge,
                        deadLoad: edgeLoad.deadLoad ?? 0,
                        liveLoad: edgeLoad.liveLoad ?? 0,
                      },
                    },
                  });
                }}
                className="mt-auto pt-2 px-0 py-1 text-xs text-primary hover:text-primary-hover transition-colors self-start disabled:text-text-muted disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Enviar a viga →
              </button>
              {!hasSlabDL(result) ? (
                <p className="mt-1 text-xs text-warning">
                  Recalcular primero — D/L no disponible
                </p>
              ) : zeroReaction ? (
                <p className="mt-1 text-xs text-warning">
                  Este borde no transfiere carga
                </p>
              ) : !savedId ? (
                <p className="mt-1 text-xs text-warning">
                  Guardar resultados primero
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      {(edgeX0 === "continuo" ||
        edgeXL === "continuo" ||
        edgeY0 === "continuo" ||
        edgeYL === "continuo") && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {result.supportX0 && (
            <SupportSection label="Izquierdo" dir={result.supportX0} />
          )}
          {result.supportXL && (
            <SupportSection label="Derecho" dir={result.supportXL} />
          )}
          {result.supportY0 && (
            <SupportSection label="Arriba" dir={result.supportY0} />
          )}
          {result.supportYL && (
            <SupportSection label="Abajo" dir={result.supportYL} />
          )}
        </div>
      )}

      <DirSection
        label="Dirección X"
        dir={spanningAxis === "Y" ? result.distX : result.x}
        principal={spanningAxis !== "Y"}
        diam={diamX}
        setDiam={setDiamX}
        sep={sepX}
        setSep={setSepX}
      />
      <DirSection
        label="Dirección Y"
        dir={spanningAxis === "X" ? result.distY : result.y}
        principal={spanningAxis !== "X"}
        diam={diamY}
        setDiam={setDiamY}
        sep={sepY}
        setSep={setSepY}
      />

      <details className="bg-surface rounded-xl border border-border p-5">
        <summary className="cursor-pointer section-title">
          Ver cuentas completas
        </summary>
        <pre className="mt-3 p-3 bg-surface-alt rounded-lg text-xs text-text-muted font-mono whitespace-pre-wrap overflow-x-auto">
          {postSteps(result.steps).join("\n")}
        </pre>
      </details>

      <LosaDetalle
        nombre={savedName}
        cover={cover}
        opciones={detalle}
        onOpciones={setDetalle}
        datos={{
          lx,
          ly,
          bordes: [edgeX0, edgeXL, edgeY0, edgeYL],
          h: result.h,
          fc,
          fy,
          x: direccion("X"),
          y: direccion("Y"),
          vecinas: vecinasDe(savedId),
        }}
      />

      <ComputoSection
        computo={computoLosa({
          lx,
          ly,
          hMm: result.h,
          diamX,
          sepXCm: sepX,
          diamY,
          sepYCm: sepY,
        })}
        note="Malla a cara vista, una barra más por borde."
      />
    </MainLayout>
  );
}
