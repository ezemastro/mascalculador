import { useMemo, useState } from "react";
import ScreenHeader from "../components/ScreenHeader";
import { useLocation, useNavigate, Link } from "react-router";
import { MainLayout, PrintButton } from "@mascalculador/shared";
import { designBase, designVigaCabezal } from "../lib/bases-calc";
import type { BaseInput } from "../lib/bases-calc";
import { saveBeam, updateSave } from "../lib/storage";
import type { BaseTensorAdopcion } from "../lib/storage";
import { pickObraIfNeeded } from "../components/ObraPicker";
import {
  computoBase,
  type ComputoBaseBeam,
  type ComputoBaseTensor,
} from "../lib/computo";
import {
  designTronco,
  type TroncoAdopcion,
  type TroncoBars,
} from "../lib/tronco-calc";
import ComputoSection from "../components/ComputoSection";
import BaseDetalle from "../components/BaseDetalle";
import type {
  DetalleBaseOpciones,
  VigaEquilibrioAdopcion,
} from "../lib/storage";
import type { VigaBase } from "../lib/base-detalle";
import { vigaEquilibrioComputo } from "../lib/computo-obra";
import {
  corteVigaEquilibrio,
  proponerVigaEquilibrio,
} from "../lib/viga-equilibrio";

// ---------------------------------------------------------------------------
// Location state contract (set by BasesForm on submit)
// ---------------------------------------------------------------------------

interface LocationState {
  input: BaseInput;
  /** Id del guardado cargado, si viene de uno existente */
  loadedSaveId?: string | null;
  loadedSaveName?: string | null;
  /** Adopción de armadura de la viga de fundación (plana en el state). */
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
  /** Adopción de la armadura de la zapata (direcciones X e Y). */
  diamX?: number;
  qtyX?: number;
  diamY?: number;
  qtyY?: number;
  /** Adopción de la sección/armadura del tensor (simple o X/Y). */
  tensorAdopt?: BaseTensorAdopcion;
  tensorAdoptX?: BaseTensorAdopcion;
  tensorAdoptY?: BaseTensorAdopcion;
  /** Adopción de las vigas de equilibrio (esquina). */
  equilibrioX?: VigaEquilibrioAdopcion;
  equilibrioY?: VigaEquilibrioAdopcion;
  /** Opciones del detallado de armaduras. */
  detalle?: DetalleBaseOpciones;
  /** Adopción manual del armado del tronco (pedestal). */
  troncoNEsq?: number;
  troncoNCarasX?: number;
  troncoNCarasY?: number;
  troncoDbEsq?: number;
  troncoDbCarasX?: number;
  troncoDbCarasY?: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function Badge({ ok }: { ok: boolean }) {
  return (
    <span
      className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
        ok ? "bg-success/10 text-success" : "bg-danger/10 text-danger"
      }`}
    >
      {ok ? "✓ OK" : "✗ FALLA"}
    </span>
  );
}

/** Título de sección: Cabezales usa el lenguaje de marca; Bases queda igual. */
function SectionHeading({ children }: { children: React.ReactNode }) {
  return <h2 className="section-title mb-4">{children}</h2>;
}

function DataCard({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: React.ReactNode;
}) {
  return (
    <div className="bg-surface-alt rounded-lg p-3">
      <span
        className="text-xs text-text-muted"
        dangerouslySetInnerHTML={{ __html: label }}
      />
      <p className="text-lg font-bold text-primary mt-0.5">{value}</p>
      {sub && <span className="text-xs text-text-muted">{sub}</span>}
    </div>
  );
}

/** Format a number for display */
function fmt(n: number, decimals = 2): string {
  return n.toFixed(decimals);
}

function aBar(diamMm: number): number {
  return (Math.PI * (diamMm / 10) ** 2) / 4; // cm²
}

/** Adopción de armadura: As nec + Ø + cantidad → As prov, separación vs máx. */
function SteelEditor({
  dir,
  asNec,
  spread,
  cover,
  diam,
  qty,
  onDiam,
  onQty,
}: {
  dir: "X" | "Y";
  asNec: number;
  spread: number;
  cover: number;
  diam: number;
  qty: number;
  onDiam: (d: number) => void;
  onQty: (q: number) => void;
}) {
  const asProv = qty * aBar(diam);
  const sep = qty > 1 ? (spread - 2 * cover) / (qty - 1) : Infinity;
  const sepMax = Math.min(25 * (diam / 10), 30);
  const okCantidad = asProv >= asNec;
  const okSep = sep <= sepMax;

  return (
    <div className="bg-surface-alt rounded-lg p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-text">
          As<sub>{dir}</sub> nec
        </span>
        <span className="text-lg font-bold text-primary">
          {fmt(asNec, 2)}{" "}
          <span className="text-xs font-normal text-text-muted">cm²</span>
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-text-muted">Ø (mm)</span>
          <select value={diam} onChange={(e) => onDiam(Number(e.target.value))}>
            {[8, 10, 12, 16, 20, 25].map((d) => (
              <option key={d} value={d}>
                Ø{d}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-text-muted">Cantidad</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onQty(Math.max(1, qty - 1))}
              className="w-8 h-8 rounded-lg bg-surface border border-border hover:bg-surface-alt text-text font-bold"
            >
              −
            </button>
            <input
              type="number"
              min={1}
              value={qty}
              onChange={(e) => onQty(Math.max(1, Number(e.target.value) || 1))}
              className="w-14 text-center"
            />
            <button
              type="button"
              onClick={() => onQty(qty + 1)}
              className="w-8 h-8 rounded-lg bg-surface border border-border hover:bg-surface-alt text-text font-bold"
            >
              +
            </button>
          </div>
        </label>
      </div>
      <div className="text-xs text-text-muted flex flex-col gap-1">
        <span>
          As prov = {qty} Ø{diam} = {fmt(asProv, 2)} cm²{" "}
          <Badge ok={okCantidad} />
        </span>
        <span>
          Separación s<sub>{dir.toLowerCase()}</sub> ={" "}
          {qty > 1 ? fmt(sep, 1) : "—"} cm ≤ máx {fmt(sepMax, 1)} cm{" "}
          <Badge ok={okSep} />
        </span>
      </div>
    </div>
  );
}

/** Armadura del tensor: lados de sección editables + Ø y cantidad → As prov, con cuantía 1–8%. */
function TensorEditor({
  label,
  asNec,
  sugSide,
  tu,
  fy,
  adopt,
  onAdopt,
}: {
  label: string;
  asNec: number;
  sugSide: number;
  tu: number; // kN — tracción de diseño
  fy: number; // MPa
  adopt?: BaseTensorAdopcion;
  onAdopt: (a: BaseTensorAdopcion) => void;
}) {
  const b = adopt?.b ?? sugSide;
  const h = adopt?.h ?? sugSide;
  const qty = adopt?.qty ?? 4;
  const diam = adopt?.diam ?? 12;
  const set = (patch: Partial<BaseTensorAdopcion>) =>
    onAdopt({ b, h, qty, diam, ...patch });
  const asProv = qty * aBar(diam);
  const rho = (asProv / (b * h)) * 100; // %
  const okAs = asProv >= asNec;
  const okRho = rho >= 1 && rho <= 8;
  const fy_kNcm2 = fy * 0.1;
  const pn = asProv * fy_kNcm2; // kN — resistencia nominal a tracción
  const phiPn = 0.9 * pn; // kN — resistencia de diseño
  const okPn = phiPn >= tu;
  const ok = okAs && okRho && okPn;

  return (
    <div className="bg-surface-alt rounded-lg p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-text">{label}</span>
        <span className="text-lg font-bold text-primary">
          As nec {fmt(asNec, 2)}{" "}
          <span className="text-xs font-normal text-text-muted">cm²</span>
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-text-muted">
            Lado b (cm){" "}
            <span className="text-text-muted/60">
              (sugerido {Math.round(sugSide)})
            </span>
          </span>
          <input
            type="number"
            step="1"
            min="1"
            value={b || ""}
            onChange={(e) =>
              set({
                b: e.target.value ? Math.max(1, Number(e.target.value)) : 1,
              })
            }
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-text-muted">Lado h (cm)</span>
          <input
            type="number"
            step="1"
            min="1"
            value={h || ""}
            onChange={(e) =>
              set({
                h: e.target.value ? Math.max(1, Number(e.target.value)) : 1,
              })
            }
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-text-muted">Ø (mm)</span>
          <select
            value={diam}
            onChange={(e) => set({ diam: Number(e.target.value) })}
          >
            {[8, 10, 12, 16, 20, 25].map((d) => (
              <option key={d} value={d}>
                Ø{d}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-text-muted">Cantidad</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => set({ qty: Math.max(2, qty - 1) })}
              className="w-8 h-8 rounded-lg bg-surface border border-border hover:bg-surface-alt text-text font-bold"
            >
              −
            </button>
            <input
              type="number"
              min={2}
              value={qty}
              onChange={(e) =>
                set({ qty: Math.max(2, Number(e.target.value) || 2) })
              }
              className="w-14 text-center"
            />
            <button
              type="button"
              onClick={() => set({ qty: qty + 1 })}
              className="w-8 h-8 rounded-lg bg-surface border border-border hover:bg-surface-alt text-text font-bold"
            >
              +
            </button>
          </div>
        </label>
      </div>
      <div
        className={`p-2 rounded-lg text-sm font-bold ${ok ? "bg-success/10 text-success" : "bg-danger/10 text-danger"}`}
      >
        As prov = {qty} Ø{diam} = {fmt(asProv, 2)} cm² {okAs ? "≥" : "<"} nec{" "}
        {fmt(asNec, 2)} · ρ = {fmt(rho, 2)}%
        {okRho ? " (1–8% ✓)" : " (fuera de 1–8% ✗)"}
      </div>
      <span className={`text-xs ${okPn ? "text-text-muted" : "text-danger"}`}>
        P<sub>n</sub> = As prov·f<sub>y</sub> = {fmt(asProv, 2)}·
        {fmt(fy_kNcm2, 1)} = {fmt(pn, 1)} kN · φP<sub>n</sub> = 0.90·P
        <sub>n</sub> = {fmt(phiPn, 1)} kN
        {okPn ? " ≥ " : " < "}T<sub>u</sub> = {fmt(tu, 1)} kN {okPn ? "✓" : "✗"}
      </span>
      <span
        className={`text-xs font-semibold ${ok ? "text-success" : "text-danger"}`}
      >
        {ok ? "✓ VERIFICA" : "✗ NO VERIFICA"}
      </span>
    </div>
  );
}

/** Armadura longitudinal de la viga de fundación: cantidad + Ø → As prov vs nec. */
function VigaBarEditor({
  label,
  asNec,
  qty,
  diam,
  onQty,
  onDiam,
}: {
  label: string;
  asNec: number;
  qty: number;
  diam: number;
  onQty: (q: number) => void;
  onDiam: (d: number) => void;
}) {
  const asProv = qty * aBar(diam);
  const ok = asProv >= asNec;
  return (
    <div className="bg-surface-alt rounded-lg p-4 flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-text">{label}</span>
        <span className="text-sm font-bold text-primary">
          As nec {fmt(asNec, 2)}{" "}
          <span className="text-xs font-normal text-text-muted">cm²</span>
        </span>
      </div>
      <div className="flex flex-wrap gap-3 items-end">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-text-muted">Cantidad</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onQty(Math.max(1, qty - 1))}
              className="w-8 h-8 rounded-lg bg-surface border border-border hover:bg-surface-alt text-text font-bold"
            >
              −
            </button>
            <input
              type="number"
              min={1}
              value={qty}
              onChange={(e) => onQty(Math.max(1, Number(e.target.value) || 1))}
              className="w-14 text-center"
            />
            <button
              type="button"
              onClick={() => onQty(qty + 1)}
              className="w-8 h-8 rounded-lg bg-surface border border-border hover:bg-surface-alt text-text font-bold"
            >
              +
            </button>
          </div>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-text-muted">Ø (mm)</span>
          <select value={diam} onChange={(e) => onDiam(Number(e.target.value))}>
            {[8, 10, 12, 16, 20, 25].map((d) => (
              <option key={d} value={d}>
                Ø{d}
              </option>
            ))}
          </select>
        </label>
        <span className="text-sm pb-2">
          As prov = <strong>{fmt(asProv, 2)} cm²</strong> <Badge ok={ok} />
        </span>
      </div>
      <span
        className={`text-xs font-semibold ${ok ? "text-success" : "text-danger"}`}
      >
        {ok ? "✓ VERIFICA" : "✗ NO VERIFICA"}
      </span>
    </div>
  );
}

/** Estribos de la viga de fundación: ramas + Ø + separación → Av/s vs requerido. */
function EstriboEditor({
  label,
  vu,
  phiVc,
  avsReq,
  avsMin,
  sMax,
  fy,
  d,
  legs,
  diam,
  sep,
  onLegs,
  onDiam,
  onSep,
}: {
  label: string;
  vu: number;
  phiVc: number;
  avsReq: number;
  avsMin: number;
  sMax: number;
  fy: number; // MPa
  d: number; // cm
  legs: number;
  diam: number;
  sep: number; // cm
  onLegs: (n: number) => void;
  onDiam: (d: number) => void;
  onSep: (s: number) => void;
}) {
  const avsProv = ((legs * aBar(diam)) / Math.max(1, sep)) * 100; // cm²/m
  const req = Math.max(avsReq, avsMin);
  const okAv = avsProv >= req;
  const okSep = sep <= sMax;
  const vsProv = ((legs * aBar(diam)) / Math.max(1, sep)) * fy * 0.1 * d; // kN
  return (
    <div className="bg-surface-alt rounded-lg p-4 flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-text">{label}</span>
        <span className="text-sm font-bold text-primary">
          V<sub>u</sub> {fmt(vu, 1)}{" "}
          <span className="text-xs font-normal text-text-muted">kN</span>
        </span>
      </div>
      <p className="text-xs text-text-muted">
        φV<sub>c</sub> = {fmt(phiVc, 1)} kN · A<sub>v</sub>/s req ={" "}
        {fmt(req, 2)} cm²/m · s<sub>máx</sub> = {fmt(sMax, 1)} cm
      </p>
      <div className="flex flex-wrap gap-3 items-end">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-text-muted">Ramas</span>
          <input
            type="number"
            min={2}
            value={legs}
            onChange={(e) => onLegs(Math.max(2, Number(e.target.value) || 2))}
            className="w-14 text-center"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-text-muted">Ø (mm)</span>
          <select value={diam} onChange={(e) => onDiam(Number(e.target.value))}>
            {[6, 8, 10, 12].map((d2) => (
              <option key={d2} value={d2}>
                Ø{d2}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-text-muted">Separación (cm)</span>
          <input
            type="number"
            min={1}
            max={60}
            value={sep}
            onChange={(e) => onSep(Math.max(1, Number(e.target.value) || 1))}
            className="w-16 text-center"
          />
        </label>
        <span className="text-sm pb-2">
          A<sub>v</sub>/s = <strong>{fmt(avsProv, 2)} cm²/m</strong>
        </span>
      </div>
      <div
        className={`p-2 rounded-lg text-sm font-bold ${okAv && okSep ? "bg-success/10 text-success" : "bg-danger/10 text-danger"}`}
      >
        {okAv && okSep ? "✓ Verifica corte" : "✗ No verifica corte"}
        {!okAv && ` — Av/s < ${fmt(req, 2)} cm²/m`}
        {!okSep && ` — s > s_máx (${fmt(sMax, 1)} cm)`}
        {" · "}V<sub>s</sub> colocado = {fmt(vsProv, 1)} kN
      </div>
    </div>
  );
}

/** Control de cantidad (+/- + input) para el editor del tronco. */
function TroncoQtyControl({
  label,
  value,
  on,
}: {
  label: string;
  value: number;
  on: (v: number) => void;
}) {
  return (
    <div className="flex items-center gap-1">
      <span className="text-xs text-text-muted">{label}</span>
      <button
        type="button"
        onClick={() => on(Math.max(0, value - 1))}
        className="w-7 h-7 rounded-lg bg-surface border border-border hover:bg-surface-alt text-text font-bold"
      >
        −
      </button>
      <input
        type="number"
        min={0}
        value={value}
        onChange={(e) => on(Math.max(0, Number(e.target.value) || 0))}
        className="w-12 text-center"
      />
      <button
        type="button"
        onClick={() => on(value + 1)}
        className="w-7 h-7 rounded-lg bg-surface border border-border hover:bg-surface-alt text-text font-bold"
      >
        +
      </button>
    </div>
  );
}

const TRONCO_DB = [8, 10, 12, 16, 20, 25];

/** Selector de diámetro (mm) para el editor del tronco. */
function TroncoDiamSelect({
  label,
  value,
  on,
}: {
  label: string;
  value: number;
  on: (v: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-text-muted">{label}</span>
      <select value={value} onChange={(e) => on(Number(e.target.value))}>
        {TRONCO_DB.map((d) => (
          <option key={d} value={d}>
            Ø{d}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Editor del armado longitudinal del tronco (pedestal): 6 campos con freeze a
 *  manual y botón "Automático" que vuelve al layout propuesto. */
function TroncoArmadoEditor({
  bars,
  onPatch,
}: {
  bars: TroncoBars;
  onPatch: (p: Partial<TroncoBars>) => void;
}) {
  return (
    <div className="bg-surface-alt rounded-lg p-4 flex flex-col gap-3">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-text">Esquinas</span>
          <div className="flex items-end gap-2">
            <TroncoQtyControl
              label="n"
              value={bars.nEsquinas}
              on={(v) => onPatch({ nEsquinas: v })}
            />
            <TroncoDiamSelect
              label="Ø (mm)"
              value={bars.dbEsquinas}
              on={(v) => onPatch({ dbEsquinas: v })}
            />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-text">Caras X</span>
          <div className="flex items-end gap-2">
            <TroncoQtyControl
              label="n"
              value={bars.nCarasX}
              on={(v) => onPatch({ nCarasX: v })}
            />
            <TroncoDiamSelect
              label="Ø (mm)"
              value={bars.dbCarasX}
              on={(v) => onPatch({ dbCarasX: v })}
            />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-text">Caras Y</span>
          <div className="flex items-end gap-2">
            <TroncoQtyControl
              label="n"
              value={bars.nCarasY}
              on={(v) => onPatch({ nCarasY: v })}
            />
            <TroncoDiamSelect
              label="Ø (mm)"
              value={bars.dbCarasY}
              on={(v) => onPatch({ dbCarasY: v })}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export default function BasesResults({
  variant = "base",
}: {
  variant?: "base" | "cabezal";
} = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [showTensorForm, setShowTensorForm] = useState(false);
  const isCabezal = variant === "cabezal";
  const formPath = isCabezal ? "/cabezales" : "/bases";

  const locState = location.state as LocationState | null;
  const input = locState?.input;

  // Identidad del guardado (arranca del router state, se actualiza al guardar)
  const [savedId, setSavedId] = useState<string | null>(
    locState?.loadedSaveId ?? null,
  );
  const [savedName, setSavedName] = useState<string | null>(
    locState?.loadedSaveName ?? null,
  );

  // Armadura adoptada (losas, dirección X e Y)
  const [diamX, setDiamX] = useState(locState?.diamX ?? 12);
  const [qtyX, setQtyX] = useState(locState?.qtyX ?? 8);
  const [diamY, setDiamY] = useState(locState?.diamY ?? 12);
  const [qtyY, setQtyY] = useState(locState?.qtyY ?? 8);

  // Armadura y estribos adoptados para la viga de fundación
  const [vigaSupQty, setVigaSupQty] = useState(locState?.vigaSupQty ?? 4);
  const [vigaSupDiam, setVigaSupDiam] = useState(locState?.vigaSupDiam ?? 12);
  const [vigaInfQty, setVigaInfQty] = useState(locState?.vigaInfQty ?? 3);
  const [vigaInfDiam, setVigaInfDiam] = useState(locState?.vigaInfDiam ?? 12);
  const [estVolLegs, setEstVolLegs] = useState(locState?.estVolLegs ?? 2);
  const [estVolDiam, setEstVolDiam] = useState(locState?.estVolDiam ?? 8);
  const [estVolSep, setEstVolSep] = useState(locState?.estVolSep ?? 10);
  const [estTramoLegs, setEstTramoLegs] = useState(locState?.estTramoLegs ?? 2);
  const [estTramoDiam, setEstTramoDiam] = useState(locState?.estTramoDiam ?? 8);
  const [estTramoSep, setEstTramoSep] = useState(locState?.estTramoSep ?? 15);

  // Datos del tensor (se completan acá si se eligió tensor)
  const [tensorH, setTensorH] = useState<number | undefined>(
    input?.H ?? undefined,
  );
  const [tensorHx, setTensorHx] = useState<number | undefined>(
    input?.Hx ?? undefined,
  );
  const [tensorHy, setTensorHy] = useState<number | undefined>(
    input?.Hy ?? undefined,
  );

  // Adopción de la sección/armadura del tensor (se persiste en el guardado)
  const [tensorAdopt, setTensorAdopt] = useState<
    BaseTensorAdopcion | undefined
  >(locState?.tensorAdopt);
  const [tensorAdoptX, setTensorAdoptX] = useState<
    BaseTensorAdopcion | undefined
  >(locState?.tensorAdoptX);
  const [tensorAdoptY, setTensorAdoptY] = useState<
    BaseTensorAdopcion | undefined
  >(locState?.tensorAdoptY);

  // Vigas de equilibrio: sin elección, vale la propuesta automática.
  const [equilibrioX, setEquilibrioX] = useState(locState?.equilibrioX);
  const [equilibrioY, setEquilibrioY] = useState(locState?.equilibrioY);
  const [detalle, setDetalle] = useState<DetalleBaseOpciones>(
    locState?.detalle ?? {},
  );

  // Adopción manual del armado del tronco (pedestal). Si todas son undefined →
  // automático (el diseño propone el layout). Cualquiera definida → manual.
  const [troncoNEsq, setTroncoNEsq] = useState<number | undefined>(
    locState?.troncoNEsq,
  );
  const [troncoNCarasX, setTroncoNCarasX] = useState<number | undefined>(
    locState?.troncoNCarasX,
  );
  const [troncoNCarasY, setTroncoNCarasY] = useState<number | undefined>(
    locState?.troncoNCarasY,
  );
  const [troncoDbEsq, setTroncoDbEsq] = useState<number | undefined>(
    locState?.troncoDbEsq,
  );
  const [troncoDbCarasX, setTroncoDbCarasX] = useState<number | undefined>(
    locState?.troncoDbCarasX,
  );
  const [troncoDbCarasY, setTroncoDbCarasY] = useState<number | undefined>(
    locState?.troncoDbCarasY,
  );

  // ─── Compute result (must be before any early return — rules of hooks) ───
  const fullInput = useMemo<BaseInput | null>(() => {
    if (!input) return null;
    return {
      ...input,
      H: tensorH,
      Hx: tensorHx,
      Hy: tensorHy,
    };
  }, [input, tensorH, tensorHx, tensorHy]);

  const { result, calcError } = useMemo(() => {
    if (!fullInput) return { result: null, calcError: null };
    try {
      // El módulo de cabezales dimensiona SOLO la viga de fundación: el
      // cabezal sobre pilotes se calcula en una etapa posterior.
      const result = isCabezal
        ? designVigaCabezal({
            PD: fullInput.PD,
            PL: fullInput.PL,
            cx: fullInput.cx,
            cy: fullInput.cy,
            fc: fullInput.fc,
            fy: fullInput.fy,
            Lx: fullInput.Lx ?? 0,
            Ly: fullInput.Ly ?? 0,
            dMed: fullInput.dMed ?? 0,
            Lcol: fullInput.Lcol ?? 0,
            bViga: fullInput.bViga,
            hViga: fullInput.hViga,
            cover: fullInput.cover,
          })
        : designBase(fullInput);
      return { result, calcError: null };
    } catch (e: unknown) {
      return {
        result: null,
        calcError: e instanceof Error ? e.message : String(e),
      };
    }
  }, [fullInput, isCabezal]);

  // ─── Tronco (pedestal) ───
  // Diseño automático (sin adopción) para conocer el layout propuesto; el
  // editado aplica la adopción manual.
  const troncoAdopt = useMemo<TroncoAdopcion | undefined>(
    () =>
      troncoNEsq !== undefined ||
      troncoNCarasX !== undefined ||
      troncoNCarasY !== undefined ||
      troncoDbEsq !== undefined ||
      troncoDbCarasX !== undefined ||
      troncoDbCarasY !== undefined
        ? {
            nEsquinas: troncoNEsq,
            nCarasX: troncoNCarasX,
            nCarasY: troncoNCarasY,
            dbEsquinas: troncoDbEsq,
            dbCarasX: troncoDbCarasX,
            dbCarasY: troncoDbCarasY,
          }
        : undefined,
    [
      troncoNEsq,
      troncoNCarasX,
      troncoNCarasY,
      troncoDbEsq,
      troncoDbCarasX,
      troncoDbCarasY,
    ],
  );
  const troncoAuto = useMemo(
    () =>
      fullInput && result && !isCabezal
        ? designTronco(fullInput, result)
        : null,
    [fullInput, result, isCabezal],
  );
  const tronco = useMemo(
    () =>
      fullInput && result && !isCabezal
        ? designTronco(fullInput, result, troncoAdopt)
        : null,
    [fullInput, result, isCabezal, troncoAdopt],
  );

  // ─── No data guard ───
  if (!input) {
    return (
      <MainLayout>
        <div className="flex flex-col items-center gap-4 py-12">
          <p className="text-text-muted">
            No hay resultados para mostrar. Complete el formulario de
            dimensionado primero.
          </p>
          <Link
            to={formPath}
            className="bg-primary text-white hover:bg-primary-hover px-4 py-1.5 rounded-lg"
          >
            Ir al formulario
          </Link>
        </div>
      </MainLayout>
    );
  }

  // ─── Error guard ───
  if (calcError || !result) {
    return (
      <MainLayout>
        <div className="bg-danger/10 border border-danger/20 rounded-xl p-6 text-center space-y-3">
          <h2 className="text-lg font-semibold text-danger">
            Error en el cálculo
          </h2>
          <p className="text-text-muted text-sm">{calcError}</p>
          <Link
            to={formPath}
            className="inline-block bg-primary text-white hover:bg-primary-hover px-4 py-1.5 rounded-lg"
          >
            Volver al formulario
          </Link>
        </div>
      </MainLayout>
    );
  }

  const isCentrada = input.type === "centrada" || input.type === "esquina";
  const isEsquina = input.type === "esquina";
  const isMedianera =
    input.type === "medianera" ||
    input.type === "medianera-x" ||
    input.type === "medianera-y";
  const isViga = isMedianera && input.subType === "viga-de-fundacion";
  const isTensor = input.subType === "tensor" && (isMedianera || isEsquina);
  const tensorPending = result.tensorPending;

  const typeLabel =
    input.type === "medianera-x"
      ? "Medianera X"
      : input.type === "medianera-y"
        ? "Medianera Y"
        : input.type === "esquina"
          ? "Esquina"
          : isCentrada
            ? "Centrada"
            : "Medianera";

  // As nec reales (máx entre flexión y mínima)
  const asxNec = Math.max(result.Asx, result.AsMin);
  const asyNec = Math.max(result.Asy, result.AsMin);
  const cover = input.cover ?? 7;

  // Rozamiento base-suelo — comparación con cargas de servicio (PD+PL) en
  // ambos lados; los valores vienen del motor (FricRf/FricTs*).
  const muFric = input.mu ?? 0.4;
  const nServFric = input.PD + input.PL;
  const rfFric = result.FricRf ?? nServFric * muFric;
  const tsFric = result.FricTs ?? 0;
  const tsFricX = result.FricTsX ?? 0;
  const tsFricY = result.FricTsY ?? 0;

  // Vigas de equilibrio de esquina: lo elegido o la propuesta automática.
  const equilibrio =
    isEsquina && input.subType === "viga-de-equilibrio"
      ? {
          X: equilibrioX ?? proponerVigaEquilibrio(input, result, "X"),
          Y: equilibrioY ?? proponerVigaEquilibrio(input, result, "Y"),
        }
      : null;

  // ─── Save handler ───
  async function handleSave() {
    const data: Record<string, unknown> = {
      input: fullInput,
      result,
      // Armadura adoptada de la zapata (Aª X / Aª Y)
      diamX,
      qtyX,
      diamY,
      qtyY,
      // Adopción de la viga de fundación elegida en pantalla
      vigaSupQty,
      vigaSupDiam,
      vigaInfQty,
      vigaInfDiam,
      estVolLegs,
      estVolDiam,
      estVolSep,
      estTramoLegs,
      estTramoDiam,
      estTramoSep,
      // Adopción de la sección/armadura del tensor
      tensorAdopt,
      tensorAdoptX,
      tensorAdoptY,
      // Vigas de equilibrio (sólo si se eligió a mano: la propuesta
      // automática se recalcula) y opciones del detallado
      equilibrioX,
      equilibrioY,
      detalle,
      // Adopción manual del armado del tronco (pedestal)
      troncoNEsq,
      troncoNCarasX,
      troncoNCarasY,
      troncoDbEsq,
      troncoDbCarasX,
      troncoDbCarasY,
    };
    // Si venimos de una base guardada, actualizamos la misma (mismo id/nombre)
    if (savedId) {
      updateSave(savedId, data);
      return;
    }
    const name = prompt("Nombre para guardar estos resultados:");
    if (!name) return;
    const target = await pickObraIfNeeded();
    if (target === null) return;
    try {
      const saved = saveBeam(
        name,
        isCabezal ? "cabezal" : "bases",
        data,
        target,
      );
      setSavedId(saved.id);
      setSavedName(name);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Error al guardar");
    }
  }

  return (
    <MainLayout>
      {/* ─── Header ─── */}
      <ScreenHeader
        title={
          isCabezal ? (
            <>
              Viga de fundación — {fmt(result.b_viga, 1)} ×{" "}
              {fmt(result.h_viga, 1)} cm
            </>
          ) : (
            <>
              Base {typeLabel} — {result.Lx} × {result.Ly} × {result.h} cm
            </>
          )
        }
        subtitle={
          <>
            <span>
              {isCabezal
                ? `f'c = ${input.fc} MPa · fy = ${input.fy} MPa`
                : `f'c = ${input.fc} MPa · fy = ${input.fy} MPa · σadm = ${input.qa} kN/m²`}
            </span>
            {isViga && (
              <span>
                · Viga de fundación (Lcol
                {isMedianera && input.type === "medianera-x"
                  ? ` = ${input.Lcol} cm`
                  : ` = ${input.Lcol ?? "—"} cm`}
                )
              </span>
            )}
            {isTensor &&
              (tensorPending ? (
                <span>· Tensor: completar datos ↓</span>
              ) : (
                <span>· Tensor</span>
              ))}
          </>
        }
        badge={
          savedName
            ? { label: savedName, tone: "saved" }
            : { label: "Sin guardar", tone: "unsaved" }
        }
        actions={
          <>
            {isCabezal && <PrintButton />}
            <button
              type="button"
              onClick={handleSave}
              className="rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover active:translate-y-px dark:text-[#241a10]"
            >
              Guardar resultados
            </button>
            <button
              type="button"
              onClick={() =>
                navigate(formPath, {
                  state: {
                    ...(fullInput as unknown as Record<string, unknown>),
                    diamX,
                    qtyX,
                    diamY,
                    qtyY,
                    vigaSupQty,
                    vigaSupDiam,
                    vigaInfQty,
                    vigaInfDiam,
                    estVolLegs,
                    estVolDiam,
                    estVolSep,
                    estTramoLegs,
                    estTramoDiam,
                    estTramoSep,
                    tensorAdopt,
                    tensorAdoptX,
                    tensorAdoptY,
                    equilibrioX,
                    equilibrioY,
                    detalle,
                    troncoNEsq,
                    troncoNCarasX,
                    troncoNCarasY,
                    troncoDbEsq,
                    troncoDbCarasX,
                    troncoDbCarasY,
                    loadedSaveId: savedId,
                    loadedSaveName: savedName,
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
      {/* ─── Resumen (datos + resultados) — sólo bases ─── */}
      {!isCabezal && (
        <section className="bg-surface rounded-xl border border-border p-5">
          <SectionHeading>Resumen</SectionHeading>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <DataCard
              label="P<sub>u</sub>"
              value={`${fmt(result.Pu, 1)}`}
              sub="kN"
            />
            <DataCard
              label="q<sub>u</sub>"
              value={`${fmt(result.qu, 6)}`}
              sub="kN/cm²"
            />
            <DataCard
              label="Voladizo k<sub>x</sub>"
              value={`${fmt(result.kx, 1)}`}
              sub="cm"
            />
            <DataCard
              label="Voladizo k<sub>y</sub>"
              value={`${fmt(result.ky, 1)}`}
              sub="cm"
            />
          </div>
        </section>
      )}

      {/* ─── Tronco de columna (pedestal) ─── */}
      {!isCabezal &&
        (() => {
          if (!tronco) {
            return (
              <section className="bg-surface rounded-xl border border-border p-5">
                <SectionHeading>Tronco de columna</SectionHeading>
                <p className="text-sm text-danger">
                  D<sub>f</sub> debe ser mayor que la altura de la base para
                  dimensionar el tronco (l<sub>u</sub> ≤ 0).
                </p>
              </section>
            );
          }
          const sFinal = tronco.shear
            ? tronco.shear.sFinalCm
            : tronco.design.sStirrup;
          const avsReq = tronco.shear
            ? Math.max(tronco.shear.avsReqX, tronco.shear.avsReqY)
            : 0;
          // Freeze a manual: al editar un campo, fija los seis desde la
          // propuesta automática (o la manual previa) + la edición.
          const freeze = (patch: Partial<TroncoBars>) => {
            const auto = troncoAuto?.bars;
            const hasManual =
              troncoNEsq !== undefined ||
              troncoNCarasX !== undefined ||
              troncoNCarasY !== undefined ||
              troncoDbEsq !== undefined ||
              troncoDbCarasX !== undefined ||
              troncoDbCarasY !== undefined;
            const base = hasManual
              ? {
                  nEsquinas: troncoNEsq ?? 4,
                  nCarasX: troncoNCarasX ?? 0,
                  nCarasY: troncoNCarasY ?? 0,
                  dbEsquinas: troncoDbEsq ?? 12,
                  dbCarasX: troncoDbCarasX ?? 12,
                  dbCarasY: troncoDbCarasY ?? 12,
                }
              : {
                  nEsquinas: auto?.nEsquinas ?? 4,
                  nCarasX: auto?.nCarasX ?? 0,
                  nCarasY: auto?.nCarasY ?? 0,
                  dbEsquinas: auto?.dbEsquinas ?? 12,
                  dbCarasX: auto?.dbCarasX ?? 12,
                  dbCarasY: auto?.dbCarasY ?? 12,
                };
            const merged = { ...base, ...patch };
            setTroncoNEsq(merged.nEsquinas);
            setTroncoNCarasX(merged.nCarasX);
            setTroncoNCarasY(merged.nCarasY);
            setTroncoDbEsq(merged.dbEsquinas);
            setTroncoDbCarasX(merged.dbCarasX);
            setTroncoDbCarasY(merged.dbCarasY);
          };
          const clearManual = () => {
            setTroncoNEsq(undefined);
            setTroncoNCarasX(undefined);
            setTroncoNCarasY(undefined);
            setTroncoDbEsq(undefined);
            setTroncoDbCarasX(undefined);
            setTroncoDbCarasY(undefined);
          };
          const isManual = troncoAdopt !== undefined;
          return (
            <section className="bg-surface rounded-xl border border-border p-5">
              <SectionHeading>Tronco de columna</SectionHeading>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <DataCard
                  label="b<sub>x</sub>"
                  value={`${tronco.bxCm}`}
                  sub="cm"
                />
                <DataCard
                  label="b<sub>y</sub>"
                  value={`${tronco.byCm}`}
                  sub="cm"
                />
                <DataCard
                  label="l<sub>u</sub>"
                  value={`${fmt(tronco.luM, 2)}`}
                  sub="m"
                />
                <DataCard
                  label="N"
                  value={`${fmt(tronco.columnN, 1)}`}
                  sub="kN"
                />
                <DataCard
                  label="M<sub>x</sub> (pie)"
                  value={`${fmt(tronco.columnMx, 1)}`}
                  sub="kN·m"
                />
                <DataCard
                  label="M<sub>y</sub> (pie)"
                  value={`${fmt(tronco.columnMy, 1)}`}
                  sub="kN·m"
                />
              </div>
              <p className="text-xs text-text-muted mt-2">
                Momento superior = 0 (sólo en el pie). M<sub>x</sub>/M
                <sub>y</sub> son momentos de diseño (últimos).
              </p>

              {/* Diseño resumido */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 mt-3">
                <DataCard
                  label="Tipo"
                  value={
                    tronco.design.columnType === "SHORT" ? "Corta" : "Esbelta"
                  }
                />
                <DataCard
                  label="A<sub>st</sub>"
                  value={`${fmt(tronco.design.Ast, 2)}`}
                  sub="cm²"
                />
                <DataCard
                  label="ρ"
                  value={`${(tronco.design.rho * 100).toFixed(2)}`}
                  sub="%"
                />
                <DataCard
                  label="Barras"
                  value={`${tronco.design.barLayout.totalBars} Ø${tronco.design.dbLong}`}
                />
                <DataCard
                  label="Estribos"
                  value={`Ø${tronco.design.phiStirrup} c/${fmt(sFinal, 1)}`}
                  sub="cm"
                />
                <div className="bg-surface-alt rounded-lg p-3 flex items-center justify-center">
                  <Badge ok={tronco.design.passes} />
                </div>
              </div>

              {/* Armado (editable) */}
              <div className="flex items-center justify-between mt-4 mb-2">
                <span className="text-sm font-semibold text-text">
                  Armado del tronco {isManual ? "(manual)" : "(automático)"}
                </span>
                {isManual && (
                  <button
                    type="button"
                    onClick={clearManual}
                    className="text-xs bg-surface-alt border border-border hover:bg-surface text-text-muted px-3 py-1.5 rounded-lg"
                  >
                    Automático
                  </button>
                )}
              </div>
              <TroncoArmadoEditor bars={tronco.bars} onPatch={freeze} />

              {/* Corte (tensor) */}
              {tronco.shear && (
                <div className="mt-4">
                  <span className="text-sm font-semibold text-text">
                    Verificación a corte (tensor)
                  </span>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 mt-2">
                    <DataCard
                      label="V<sub>x</sub>"
                      value={`${fmt(tronco.shear.vx, 1)}`}
                      sub="kN"
                    />
                    <DataCard
                      label="V<sub>y</sub>"
                      value={`${fmt(tronco.shear.vy, 1)}`}
                      sub="kN"
                    />
                    <DataCard
                      label="φV<sub>c,x</sub>"
                      value={`${fmt(tronco.shear.phiVcX, 1)}`}
                      sub="kN"
                    />
                    <DataCard
                      label="φV<sub>c,y</sub>"
                      value={`${fmt(tronco.shear.phiVcY, 1)}`}
                      sub="kN"
                    />
                    <DataCard
                      label="A<sub>v</sub>/s req"
                      value={`${fmt(avsReq, 2)}`}
                      sub="cm²/m"
                    />
                    <DataCard
                      label="A<sub>v</sub>/s prov"
                      value={`${fmt(tronco.shear.avsProv, 2)}`}
                      sub="cm²/m"
                    />
                    <DataCard
                      label="s final"
                      value={`${fmt(tronco.shear.sFinalCm, 1)}`}
                      sub="cm"
                    />
                    <div className="bg-surface-alt rounded-lg p-3 flex items-center justify-center">
                      <Badge ok={tronco.shear.ok} />
                    </div>
                  </div>
                </div>
              )}

              {/* Ver cuentas */}
              <details className="no-print mt-4">
                <summary className="cursor-pointer text-xs font-semibold text-text-muted uppercase tracking-wider hover:text-text">
                  Ver cuentas del tronco
                </summary>
                <pre className="mt-3 p-3 bg-surface-alt rounded-lg text-xs text-text-muted font-mono whitespace-pre-wrap overflow-x-auto max-h-[32rem] overflow-y-auto">
                  {[
                    ...tronco.design.steps,
                    ...(tronco.shear?.steps ?? []),
                  ].join("\n")}
                </pre>
              </details>
            </section>
          );
        })()}

      {/* ─── Esquina — sistema de equilibrio ─── */}
      {isEsquina && input.subType === "viga-de-equilibrio" && (
        <section className="bg-surface rounded-xl border border-border p-5">
          <SectionHeading>Esquina — vigas de equilibrio</SectionHeading>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            <DataCard
              label="e<sub>x</sub>"
              value={`${fmt(result.eX ?? 0, 1)}`}
              sub="cm"
            />
            <DataCard
              label="e<sub>y</sub>"
              value={`${fmt(result.eY ?? 0, 1)}`}
              sub="cm"
            />
            <DataCard
              label="R<sub>ux</sub>"
              value={`${fmt(result.Rux ?? 0, 1)}`}
              sub="kN"
            />
            <DataCard
              label="R<sub>uy</sub>"
              value={`${fmt(result.Ruy ?? 0, 1)}`}
              sub="kN"
            />
            <DataCard
              label="Viga X"
              value={`${fmt(result.b_vigaX ?? 0, 1)}×${fmt(result.h_vigaX ?? 0, 1)} cm`}
              sub={`As sup ${fmt(result.As_supX ?? 0, 2)} · As inf ${fmt(result.As_infX ?? 0, 2)} cm²`}
            />
            <DataCard
              label="Viga Y"
              value={`${fmt(result.b_vigaY ?? 0, 1)}×${fmt(result.h_vigaY ?? 0, 1)} cm`}
              sub={`As sup ${fmt(result.As_supY ?? 0, 2)} · As inf ${fmt(result.As_infY ?? 0, 2)} cm²`}
            />
          </div>
          {equilibrio &&
            (["X", "Y"] as const).map((eje) => {
              const a = equilibrio[eje];
              const manual = eje === "X" ? equilibrioX : equilibrioY;
              const set = eje === "X" ? setEquilibrioX : setEquilibrioY;
              const q = corteVigaEquilibrio(input, result, eje);
              const as = (c: "sup" | "inf") =>
                (c === "sup"
                  ? eje === "X"
                    ? result.As_supX
                    : result.As_supY
                  : eje === "X"
                    ? result.As_infX
                    : result.As_infY) ?? 0;
              return (
                <div key={eje} className="mt-5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-semibold text-text">
                      Armadura de la viga {eje}{" "}
                      {manual ? "(manual)" : "(automática)"}
                    </span>
                    {manual && (
                      <button
                        type="button"
                        onClick={() => set(undefined)}
                        className="text-xs bg-surface-alt border border-border hover:bg-surface text-text-muted px-3 py-1.5 rounded-lg"
                      >
                        Automático
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {(["sup", "inf"] as const).map((c) => (
                      <VigaBarEditor
                        key={c}
                        label={
                          c === "sup"
                            ? "Armadura superior"
                            : "Armadura inferior"
                        }
                        asNec={as(c)}
                        qty={a[c].qty}
                        diam={a[c].diam}
                        onQty={(qty) => set({ ...a, [c]: { ...a[c], qty } })}
                        onDiam={(diam) => set({ ...a, [c]: { ...a[c], diam } })}
                      />
                    ))}
                    {(["vol", "tramo"] as const).map((z) => (
                      <EstriboEditor
                        key={z}
                        label={
                          z === "vol"
                            ? "Estribos — dentro de la base"
                            : "Estribos — tramo"
                        }
                        vu={z === "vol" ? q.vuVol : q.vuTramo}
                        phiVc={q.phiVc}
                        avsReq={z === "vol" ? q.avsReqVol : q.avsReqTramo}
                        avsMin={q.avsMin}
                        sMax={q.sMax}
                        fy={input.fy}
                        d={q.d}
                        legs={a[z].legs}
                        diam={a[z].diam}
                        sep={a[z].sep}
                        onLegs={(legs) => set({ ...a, [z]: { ...a[z], legs } })}
                        onDiam={(diam) => set({ ...a, [z]: { ...a[z], diam } })}
                        onSep={(sep) => set({ ...a, [z]: { ...a[z], sep } })}
                      />
                    ))}
                  </div>
                  {!q.seccionOK && (
                    <p className="text-sm font-semibold text-danger mt-2">
                      ✗ El corte de la viga {eje} supera la capacidad máxima de
                      la sección: aumentá el ancho o la altura.
                    </p>
                  )}
                </div>
              );
            })}
        </section>
      )}

      {/* ─── Verificaciones + armadura de la zapata — sólo bases ─── */}
      {!isCabezal && (
        <>
          <section className="bg-surface rounded-xl border border-border p-5">
            <SectionHeading>Verificaciones</SectionHeading>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <DataCard
                label="Punzonado V<sub>u</sub>"
                value={`${fmt(result.Vu_punch, 1)} kN`}
                sub={
                  <span>
                    φV<sub>c</sub> = {fmt(result.phiVc_punch, 1)} kN{" "}
                    <Badge ok={result.punchOK} />
                  </span>
                }
              />
              <DataCard
                label="Corte X V<sub>ux</sub>"
                value={`${fmt(result.Vux, 1)} kN`}
                sub={
                  <span>
                    φV<sub>c</sub> = {fmt(result.phiVc_beam_x, 1)} kN{" "}
                    <Badge ok={result.Vux <= result.phiVc_beam_x} />
                  </span>
                }
              />
              <DataCard
                label="Corte Y V<sub>uy</sub>"
                value={`${fmt(result.Vuy, 1)} kN`}
                sub={
                  <span>
                    φV<sub>c</sub> = {fmt(result.phiVc_beam_y, 1)} kN{" "}
                    <Badge ok={result.Vuy <= result.phiVc_beam_y} />
                  </span>
                }
              />
              {isTensor && !tensorPending && (
                <DataCard
                  label="Rozamiento (deslizamiento)"
                  value={
                    isEsquina
                      ? `Tracción Ts,x = ${fmt(tsFricX, 1)} · Ts,y = ${fmt(
                          tsFricY,
                          1,
                        )} kN`
                      : `Tracción Ts = ${fmt(tsFric, 1)} kN`
                  }
                  sub={
                    <span>
                      Roce disponible = {fmt(rfFric, 1)} kN{" "}
                      <Badge ok={result.FrictionOK} />
                    </span>
                  }
                />
              )}
            </div>
          </section>

          {/* ─── Armadura (adopción) ─── */}
          <section className="bg-surface rounded-xl border border-border p-5">
            <SectionHeading>Armadura</SectionHeading>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <SteelEditor
                dir="X"
                asNec={asxNec}
                spread={result.Ly}
                cover={cover}
                diam={diamX}
                qty={qtyX}
                onDiam={setDiamX}
                onQty={setQtyX}
              />
              <SteelEditor
                dir="Y"
                asNec={asyNec}
                spread={result.Lx}
                cover={cover}
                diam={diamY}
                qty={qtyY}
                onDiam={setDiamY}
                onQty={setQtyY}
              />
            </div>
            <p className="text-xs text-text-muted mt-3">
              As mín = {fmt(result.AsMin, 2)} cm² · Dirección X: As nec sobre L
              <sub>x</sub> = {fmt(asxNec, 2)} cm² · Dirección Y: As nec sobre L
              <sub>y</sub> = {fmt(asyNec, 2)} cm²
            </p>
          </section>
        </>
      )}

      {/* ─── Tensores (si se eligió) ─── */}
      {isTensor && (
        <section className="bg-surface rounded-xl border border-border p-5">
          <SectionHeading>Dimensionado de tensores</SectionHeading>
          {tensorPending && (
            <button
              type="button"
              onClick={() => setShowTensorForm(!showTensorForm)}
              className="text-xs bg-surface-alt border border-border hover:bg-surface text-text-muted px-3 py-1.5 rounded-lg mb-3"
            >
              {showTensorForm
                ? "Ocultar datos del tensor ▲"
                : "Completar datos del tensor ▼"}
            </button>
          )}

          {(!tensorPending || showTensorForm) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-4">
              {isEsquina ? (
                <div className="flex flex-col gap-3">
                  <span className="text-xs font-semibold text-text uppercase tracking-wider">
                    Tensor X
                  </span>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-text-muted">
                      H<sub>x</sub> (cm) — altura centro tensor a fondo de base
                    </span>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      value={tensorHx ?? ""}
                      onChange={(e) =>
                        setTensorHx(
                          e.target.value ? Number(e.target.value) : undefined,
                        )
                      }
                    />
                  </label>
                  {!tensorPending ? (
                    <div className="text-sm bg-surface-alt rounded-lg p-3">
                      T<sub>ux</sub> = {fmt(result.Tux ?? 0, 1)} kN →{" "}
                      <span className="font-semibold text-primary">
                        Ast nec = {fmt(result.As_tensorX ?? 0, 2)} cm²
                      </span>
                    </div>
                  ) : (
                    <p className="text-xs text-text-muted">
                      Completá H<sub>x</sub> para calcular la armadura.
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <span className="text-xs font-semibold text-text uppercase tracking-wider">
                    Tensor
                  </span>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-text-muted">
                      H (cm) — altura centro tensor a fondo de base
                    </span>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      value={tensorH ?? ""}
                      onChange={(e) =>
                        setTensorH(
                          e.target.value ? Number(e.target.value) : undefined,
                        )
                      }
                    />
                  </label>
                  {!tensorPending ? (
                    <div className="text-sm bg-surface-alt rounded-lg p-3">
                      T<sub>u</sub> = {fmt(result.Tu, 1)} kN →{" "}
                      <span className="font-semibold text-primary">
                        Ast nec = {fmt(result.As_tensor, 2)} cm²
                      </span>
                    </div>
                  ) : (
                    <p className="text-xs text-text-muted">
                      Completá H para calcular la armadura.
                    </p>
                  )}
                </div>
              )}

              {isEsquina && (
                <div className="flex flex-col gap-3">
                  <span className="text-xs font-semibold text-text uppercase tracking-wider">
                    Tensor Y
                  </span>
                  <label className="flex flex-col gap-1">
                    <span className="text-xs text-text-muted">
                      H<sub>y</sub> (cm) — altura centro tensor a fondo de base
                    </span>
                    <input
                      type="number"
                      step="1"
                      min="1"
                      value={tensorHy ?? ""}
                      onChange={(e) =>
                        setTensorHy(
                          e.target.value ? Number(e.target.value) : undefined,
                        )
                      }
                    />
                  </label>
                  {!tensorPending ? (
                    <div className="text-sm bg-surface-alt rounded-lg p-3 mt-8">
                      T<sub>uy</sub> = {fmt(result.Tuy ?? 0, 1)} kN →{" "}
                      <span className="font-semibold text-primary">
                        Ast nec = {fmt(result.As_tensorY ?? 0, 2)} cm²
                      </span>
                    </div>
                  ) : (
                    <p className="text-xs text-text-muted">
                      Completá H<sub>y</sub> para calcular la armadura.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
          {!tensorPending && (
            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
              {isEsquina ? (
                <>
                  <TensorEditor
                    label="Tensor X"
                    asNec={result.As_tensorX ?? 0}
                    sugSide={Math.round(result.h_tensorX ?? 20)}
                    tu={result.Tux ?? 0}
                    fy={input.fy}
                    adopt={tensorAdoptX}
                    onAdopt={setTensorAdoptX}
                  />
                  <TensorEditor
                    label="Tensor Y"
                    asNec={result.As_tensorY ?? 0}
                    sugSide={Math.round(result.h_tensorY ?? 20)}
                    tu={result.Tuy ?? 0}
                    fy={input.fy}
                    adopt={tensorAdoptY}
                    onAdopt={setTensorAdoptY}
                  />
                </>
              ) : (
                <TensorEditor
                  label="Tensor"
                  asNec={result.As_tensor ?? 0}
                  sugSide={Math.round(result.h_tensor ?? 20)}
                  tu={result.Tu}
                  fy={input.fy}
                  adopt={tensorAdopt}
                  onAdopt={setTensorAdopt}
                />
              )}
            </div>
          )}
        </section>
      )}

      {/* ─── Medianera — viga de fundación ─── */}
      {isViga && (
        <section className="bg-surface rounded-xl border border-border p-5">
          <SectionHeading>Viga de fundación</SectionHeading>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <DataCard
              label="P<sub>u</sub>"
              value={`${fmt(result.Pu, 1)}`}
              sub="kN"
            />
            <DataCard
              label="Excentricidad (e)"
              value={`${fmt(result.e, 1)}`}
              sub="cm"
            />
            <DataCard
              label="M<sub>u</sub>"
              value={`${fmt(result.Mu, 1)}`}
              sub="kN·cm"
            />
            <DataCard
              label="R<sub>u</sub>"
              value={`${fmt(result.Ru, 1)}`}
              sub="kN"
            />
            <DataCard
              label="Sección viga"
              value={`${fmt(result.b_viga, 1)} × ${fmt(result.h_viga, 1)}`}
              sub="cm (b × h)"
            />
            <DataCard
              label="Altura útil viga (d)"
              value={`${fmt(result.d_viga, 1)}`}
              sub="cm"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
            <VigaBarEditor
              label="Armadura superior"
              asNec={result.As_sup}
              qty={vigaSupQty}
              diam={vigaSupDiam}
              onQty={setVigaSupQty}
              onDiam={setVigaSupDiam}
            />
            <VigaBarEditor
              label="Armadura inferior"
              asNec={result.As_inf}
              qty={vigaInfQty}
              diam={vigaInfDiam}
              onQty={setVigaInfQty}
              onDiam={setVigaInfDiam}
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
            <EstriboEditor
              label="Estribos — zona voladizo"
              vu={result.vigVuVol}
              phiVc={result.vigPhiVc}
              avsReq={result.vigAvsReqVol}
              avsMin={result.vigAvsMin}
              sMax={result.vigSmax}
              fy={input.fy}
              d={result.d_viga}
              legs={estVolLegs}
              diam={estVolDiam}
              sep={estVolSep}
              onLegs={setEstVolLegs}
              onDiam={setEstVolDiam}
              onSep={setEstVolSep}
            />
            <EstriboEditor
              label="Estribos — zona tramo"
              vu={result.vigVuTramo}
              phiVc={result.vigPhiVc}
              avsReq={result.vigAvsReqTramo}
              avsMin={result.vigAvsMin}
              sMax={result.vigSmax}
              fy={input.fy}
              d={result.d_viga}
              legs={estTramoLegs}
              diam={estTramoDiam}
              sep={estTramoSep}
              onLegs={setEstTramoLegs}
              onDiam={setEstTramoDiam}
              onSep={setEstTramoSep}
            />
          </div>
        </section>
      )}

      {/* ─── Ver cuentas ─── */}
      <section className="no-print bg-surface rounded-xl border border-border p-5">
        <details className="mt-1">
          <summary className="cursor-pointer text-xs font-semibold text-text-muted uppercase tracking-wider hover:text-text">
            Ver cuentas
          </summary>
          <pre className="mt-3 p-3 bg-surface-alt rounded-lg text-xs text-text-muted font-mono whitespace-pre-wrap overflow-x-auto max-h-[32rem] overflow-y-auto">
            {result.steps.join("\n")}
          </pre>
        </details>
      </section>

      {/* ─── Warnings ─── */}
      {result.warnings.length > 0 && (
        <section className="bg-warning/5 border border-warning/30 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-warning uppercase tracking-wider mb-3">
            Advertencias
          </h2>
          <ul className="space-y-1">
            {result.warnings.map((w, i) => (
              <li
                key={i}
                className="text-sm text-text-muted flex items-start gap-2"
              >
                <span className="text-warning font-bold shrink-0">⚠</span>
                {w}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ─── Errors ─── */}
      {result.errors.length > 0 && (
        <section className="bg-danger/5 border border-danger/30 rounded-xl p-5">
          <h2 className="text-sm font-semibold text-danger uppercase tracking-wider mb-3">
            Errores
          </h2>
          <ul className="space-y-1">
            {result.errors.map((e, i) => (
              <li
                key={i}
                className="text-sm text-text-muted flex items-start gap-2"
              >
                <span className="text-danger font-bold shrink-0">✗</span>
                {e}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* ─── Detallado de armaduras ─── */}
      {(() => {
        const mm = (v: number | undefined) => (v ?? 0) * 10;
        const bordeX =
          isEsquina ||
          input.type === "medianera-y" ||
          input.type === "medianera";
        const bordeY = isEsquina || input.type === "medianera-x";
        const barras = (q: { qty: number; diam: number }) => ({
          cant: q.qty,
          diam: q.diam,
        });
        const estribo = (q: { legs: number; diam: number; sep: number }) => ({
          ramas: q.legs,
          diam: q.diam,
          sep: q.sep * 10,
        });
        const uso = (req: number, q: { qty: number; diam: number }) =>
          req / Math.max(q.qty * aBar(q.diam), 1e-6);
        const vigas: Omit<VigaBase, "vecina">[] = [];
        if (equilibrio)
          for (const eje of ["X", "Y"] as const) {
            const a = equilibrio[eje];
            const enX = eje === "X";
            vigas.push({
              clase: "viga",
              eje,
              b: mm(enX ? result.b_vigaX : result.b_vigaY),
              h: mm(enX ? result.h_vigaX : result.h_vigaY),
              z0: 0,
              luz: mm(enX ? input.LcolX : input.LcolY),
              sup: barras(a.sup),
              inf: barras(a.inf),
              estVol: estribo(a.vol),
              estTramo: estribo(a.tramo),
              uso: uso((enX ? result.As_supX : result.As_supY) ?? 0, a.sup),
              xMax: mm(corteVigaEquilibrio(input, result, eje).xMax),
            });
          }
        if (isViga) {
          const enX = bordeX;
          const ancho = enX ? result.Ly : result.Lx;
          const sup = { qty: vigaSupQty, diam: vigaSupDiam };
          vigas.push({
            clase: "viga",
            eje: enX ? "X" : "Y",
            b: mm(result.b_viga),
            h: mm(result.h_viga),
            z0: 0,
            luz: mm(input.Lcol),
            sup: barras(sup),
            inf: barras({ qty: vigaInfQty, diam: vigaInfDiam }),
            estVol: estribo({
              legs: estVolLegs,
              diam: estVolDiam,
              sep: estVolSep,
            }),
            estTramo: estribo({
              legs: estTramoLegs,
              diam: estTramoDiam,
              sep: estTramoSep,
            }),
            uso: uso(result.As_sup, sup),
            xMax: mm(
              Math.min(
                result.Pu / (result.qu * ancho),
                enX ? result.Lx : result.Ly,
              ),
            ),
          });
        }
        const previos: string[] = [];
        if (isTensor && tensorPending)
          previos.push(
            "Faltan datos del tensor: no está en el dibujo ni en la planilla.",
          );
        if (isTensor && !tensorPending) {
          const tensor = (
            eje: "X" | "Y",
            luz: number | undefined,
            H: number | undefined,
            req: number,
            lado: number,
            adopt: BaseTensorAdopcion | undefined,
          ) => {
            const b = adopt?.b ?? Math.round(lado);
            const h = adopt?.h ?? Math.round(lado);
            const q = { qty: adopt?.qty ?? 4, diam: adopt?.diam ?? 12 };
            if (!(luz && H)) {
              previos.push(
                `Tensor ${eje}: falta la luz entre columnas; no está en el dibujo ni en la planilla.`,
              );
              return;
            }
            vigas.push({
              clase: "tensor",
              eje,
              b: mm(b),
              h: mm(h),
              z0: mm(H - h / 2),
              luz: mm(luz),
              sup: { cant: Math.floor(q.qty / 2), diam: q.diam },
              inf: { cant: Math.ceil(q.qty / 2), diam: q.diam },
              estVol: null,
              estTramo: { ramas: 2, diam: 6, sep: 200 },
              uso: uso(req, q),
              // Tracción constante: ancla desde la cara interior del tronco.
              xMax: mm(
                eje === "X"
                  ? (tronco?.bxCm ?? input.cx)
                  : (tronco?.byCm ?? input.cy),
              ),
            });
          };
          if (isEsquina) {
            tensor(
              "X",
              input.LcolX,
              tensorHx,
              result.As_tensorX,
              result.h_tensorX,
              tensorAdoptX,
            );
            tensor(
              "Y",
              input.LcolY,
              tensorHy,
              result.As_tensorY,
              result.h_tensorY,
              tensorAdoptY,
            );
          } else
            tensor(
              bordeX ? "X" : "Y",
              input.Lcol,
              tensorH,
              result.As_tensor,
              result.h_tensor,
              tensorAdopt,
            );
        }
        return (
          <BaseDetalle
            nombre={savedName}
            avisosPrevios={previos}
            opciones={detalle}
            onOpciones={setDetalle}
            datos={{
              bordeX,
              bordeY,
              // En el módulo de cabezales, Lx es el borde más alejado
              // del cabezal medido desde la medianera.
              ...(isCabezal && {
                soloViga: {
                  x0: Math.max(0, mm((input.dMed ?? 0) - result.Lx / 2)),
                },
              }),
              Lx: mm(isCabezal ? (input.dMed ?? 0) + result.Lx / 2 : result.Lx),
              Ly: mm(result.Ly),
              h: mm(isCabezal ? result.h_viga : result.h),
              talon: mm(
                isCabezal ? result.h_viga : Math.min(result.heel, result.h),
              ),
              cx: mm(input.cx),
              cy: mm(input.cy),
              Df: mm(tronco ? result.h + tronco.luM * 100 : input.Df),
              cover: mm(cover),
              fc: input.fc,
              fy: input.fy,
              parrilla: {
                X: {
                  cant: isCabezal ? 0 : qtyX,
                  diam: diamX,
                  uso: uso(asxNec, { qty: qtyX, diam: diamX }),
                },
                Y: {
                  cant: isCabezal ? 0 : qtyY,
                  diam: diamY,
                  uso: uso(asyNec, { qty: qtyY, diam: diamY }),
                },
              },
              tronco: tronco && {
                bx: mm(tronco.bxCm),
                by: mm(tronco.byCm),
                ...tronco.bars,
                phiEstribo: tronco.design.phiStirrup,
                sEstribo: mm(tronco.columnComputo.sStirrupCm),
                Pu: tronco.columnN,
                MuX: tronco.columnMx,
                MuY: tronco.columnMy,
              },
              vigas,
            }}
          />
        );
      })()}

      {/* ─── Cómputo de materiales — sólo bases ─── */}
      {!isCabezal &&
        (() => {
          // Viga(s): armadura adoptada (sup/inf + estribos por zona
          // voladizo/tramo).
          const vigas: ComputoBaseBeam[] = isEsquina
            ? input.subType === "viga-de-equilibrio"
              ? (["X", "Y"] as const).map((eje) =>
                  vigaEquilibrioComputo(input, result, eje, equilibrio?.[eje]),
                )
              : []
            : isViga
              ? (() => {
                  const L = input.Lcol ?? 0;
                  // Voladizo = dimensión de la zapata a lo largo de la viga.
                  const volRaw =
                    input.type === "medianera-x" ? result.Ly : result.Lx;
                  const clamp = (x: number) => Math.max(0, Math.min(x, L));
                  return [
                    {
                      bCm: result.b_viga,
                      hCm: result.h_viga,
                      lengthCm: L,
                      sup: { qty: vigaSupQty, diam: vigaSupDiam },
                      inf: { qty: vigaInfQty, diam: vigaInfDiam },
                      stirrupVol: {
                        diam: estVolDiam,
                        sepCm: estVolSep,
                        legs: estVolLegs,
                        coverCm: cover,
                      },
                      stirrupTramo: {
                        diam: estTramoDiam,
                        sepCm: estTramoSep,
                        legs: estTramoLegs,
                        coverCm: cover,
                      },
                      volLengthCm: clamp(volRaw ?? 0),
                      tramoLengthCm: clamp(L - (volRaw ?? 0)),
                    },
                  ];
                })()
              : [];

          // Tensores: medianera → uno; esquina → X e Y. Adoptados o sugeridos
          // (cuadrado sugerido + 4Ø12). Se saltean los que no tengan largo/sección.
          const tensores: ComputoBaseTensor[] = [];
          if (isTensor) {
            const pushTensor = (
              len: number | undefined,
              adopt: BaseTensorAdopcion | undefined,
              sugSide: number | undefined,
            ) => {
              const L = len ?? 0;
              const side = Math.round(sugSide ?? 0);
              const b = adopt?.b ?? side;
              const h = adopt?.h ?? side;
              if (!(L > 0) || !(b > 0) || !(h > 0)) return;
              tensores.push({
                bCm: b,
                hCm: h,
                lengthCm: L,
                bars: adopt
                  ? { qty: adopt.qty ?? 4, diam: adopt.diam ?? 12 }
                  : { qty: 4, diam: 12 },
              });
            };
            if (isMedianera) {
              pushTensor(input.Lcol, tensorAdopt, result.h_tensor);
            } else if (isEsquina) {
              pushTensor(input.LcolX, tensorAdoptX, result.h_tensorX);
              pushTensor(input.LcolY, tensorAdoptY, result.h_tensorY);
            }
          }

          return (
            <ComputoSection
              computo={computoBase({
                lxCm: result.Lx,
                lyCm: result.Ly,
                hCm: result.h,
                heelCm: result.heel,
                kxCm: result.kx,
                kyCm: result.ky,
                paletaType: input.type,
                diamX,
                qtyX,
                diamY,
                qtyY,
                vigas,
                tensores,
                tronco: tronco?.columnComputo,
              })}
              note="El cómputo incluye la malla adoptada de la zapata, el tronco de columna (hormigón + acero), la viga de fundación (armadura superior, inferior/perchas y estribos) o las de equilibrio y el tensor (barras longitudinales + estribos Ø6 c/20)."
            />
          );
        })()}
    </MainLayout>
  );
}
