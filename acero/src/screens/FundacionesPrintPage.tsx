import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { listSaves, type SavedBeam } from "../lib/storage";
import FundacionPrint from "../components/FundacionPrint";
import { normalizarFundaciones } from "../lib/fundacion-calc";
import {
  MODULO_FUNDACIONES,
  type FundacionesNavState,
} from "./FundacionesForm";

const PRINT_CSS = `@media print {
  @page { size: A4; margin: 12mm; }
  body { font-size: 9px; color: #000; }
  .no-print { display: none !important; }
  table { page-break-inside: avoid; font-size: 9px; }
  h1 { font-size: 14px; }
  h2 { font-size: 12px; }
  h3 { font-size: 10px; }
}`;

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function Memoria({
  state,
  nombre,
}: {
  state: FundacionesNavState;
  nombre?: string;
}) {
  return (
    <div className="max-w-4xl mx-auto print:max-w-none text-[10px] print:text-[9px]">
      <div className="border-b-4 border-black pb-3 mb-4">
        <h1 className="text-lg font-bold">MEMORIA DE CÁLCULO</h1>
        <p className="text-sm text-gray-600">
          {MODULO_FUNDACIONES} — cargas de servicio
        </p>
        {nombre && (
          <p className="text-sm">
            Elemento: <strong>{nombre}</strong>
          </p>
        )}
        {state.origen && <p className="text-sm">{state.origen}</p>}
        <p className="text-sm">
          Fecha: <strong>{todayISO()}</strong>
        </p>
      </div>
      <FundacionPrint numero={1} state={state} />
    </div>
  );
}

function SavedPrintout() {
  const [selected, setSelected] = useState<SavedBeam | null>(null);
  const saves = listSaves().filter((s) => s.type === "fundacion");
  const state = useMemo(
    () => (selected ? normalizarFundaciones(selected.data) : null),
    [selected],
  );

  return (
    <div className="min-h-screen bg-white text-black p-4 print:p-0">
      <style>{PRINT_CSS}</style>
      <div className="no-print max-w-4xl mx-auto">
        <h1 className="text-2xl font-bold mb-4">
          Imprimir planilla — Fundaciones
        </h1>
        {saves.length === 0 && (
          <p className="text-gray-500">
            No hay fundaciones guardadas. Guardá una desde el módulo
            Fundaciones.
          </p>
        )}
        <div className="grid gap-2 mb-6">
          {saves.map((s) => (
            <button
              key={s.id}
              onClick={() => setSelected(s)}
              className={`text-left p-3 rounded border ${selected?.id === s.id ? "border-blue-500 bg-blue-50" : "border-gray-200"}`}
            >
              <span className="font-semibold">{s.name}</span>
              <span className="text-gray-500 ml-2">— Fundación — {s.date}</span>
            </button>
          ))}
        </div>
        {selected && (
          <button
            onClick={() => window.print()}
            className="bg-blue-600 text-white px-6 py-3 rounded-lg font-bold text-lg hover:bg-blue-700 mb-6"
          >
            Imprimir
          </button>
        )}
      </div>
      {state && selected && <Memoria state={state} nombre={selected.name} />}
    </div>
  );
}

export default function FundacionesPrintPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const nav = location.state as FundacionesNavState | null;

  useEffect(() => {
    if (nav) {
      const t = setTimeout(() => window.print(), 200);
      return () => clearTimeout(t);
    }
  }, [nav]);

  if (!nav) return <SavedPrintout />;

  return (
    <div className="min-h-screen bg-white text-black p-4 print:p-0">
      <style>{PRINT_CSS}</style>
      <div className="no-print max-w-4xl mx-auto mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Imprimir planilla — Fundaciones</h1>
        <div className="flex gap-3">
          <button
            onClick={() => navigate(-1)}
            className="text-sm bg-gray-200 text-gray-700 px-4 py-2 rounded-lg hover:bg-gray-300"
          >
            ← Volver
          </button>
          <button
            onClick={() => window.print()}
            className="bg-blue-600 text-white px-6 py-3 rounded-lg font-bold text-lg hover:bg-blue-700"
          >
            Imprimir
          </button>
        </div>
      </div>
      <Memoria state={normalizarFundaciones(nav)} nombre={nav.loadedSaveName} />
    </div>
  );
}
