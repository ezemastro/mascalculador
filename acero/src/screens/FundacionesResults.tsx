import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { MainLayout } from "@mascalculador/shared";
import ScreenHeader from "../components/ScreenHeader";
import { pickObraIfNeeded } from "../components/ObraPicker";
import FundacionResults from "../components/FundacionResults";
import { saveBeam, updateSave } from "../lib/storage";
import { calcFundaciones } from "../lib/fundacion-calc";
import {
  MODULO_FUNDACIONES,
  type FundacionesNavState,
} from "./FundacionesForm";

export default function FundacionesResults() {
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as FundacionesNavState | null;

  const [savedId, setSavedId] = useState<string | null>(
    state?.loadedSaveId ?? null,
  );
  const [savedName, setSavedName] = useState<string | null>(
    state?.loadedSaveName ?? null,
  );

  if (!state) {
    return (
      <MainLayout>
        <div className="flex flex-col items-center gap-4 py-12">
          <p className="text-text-muted">No hay datos.</p>
          <button
            onClick={() => navigate("/fundaciones")}
            className="bg-primary text-white font-semibold px-8 py-3 rounded-lg hover:bg-primary-hover transition-colors"
          >
            Volver
          </button>
        </div>
      </MainLayout>
    );
  }

  const results = calcFundaciones(state);
  const nOk = results.filter((r) => r.verifica).length;
  const saveData: Record<string, unknown> = {
    params: state.params,
    bases: state.bases,
    origen: state.origen,
  };
  const nav = {
    ...state,
    loadedSaveId: savedId ?? undefined,
    loadedSaveName: savedName ?? undefined,
  };

  async function handleSave() {
    if (savedId) {
      updateSave(savedId, saveData);
      return;
    }
    const name = prompt("Nombre para guardar esta fundación:");
    if (!name) return;
    const target = await pickObraIfNeeded();
    if (target === null) return;
    try {
      const saved = saveBeam(name, "fundacion", saveData, target);
      setSavedId(saved.id);
      setSavedName(name);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Error al guardar");
    }
  }

  return (
    <MainLayout>
      <ScreenHeader
        title={MODULO_FUNDACIONES}
        subtitle={`${results.length} base${results.length === 1 ? "" : "s"} · ${nOk} verifica${nOk === 1 ? "" : "n"}${state.origen ? ` · ${state.origen}` : ""}`}
        badge={
          savedName
            ? { label: savedName, tone: "saved" }
            : { label: "Resultado", tone: "neutral" }
        }
        actions={
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate("/fundaciones", { state: nav })}
              className="text-sm bg-surface-alt border border-border hover:bg-surface text-text-muted px-4 py-1.5 rounded-lg"
            >
              ← Volver
            </button>
            <button
              onClick={handleSave}
              className="text-sm bg-surface-alt border border-border hover:bg-surface text-text-muted px-4 py-1.5 rounded-lg"
            >
              {savedId ? "💾 Guardar corrección" : "💾 Guardar"}
            </button>
            <button
              onClick={() => navigate("/fundaciones-print", { state: nav })}
              className="text-sm bg-primary text-white hover:bg-primary-hover px-4 py-1.5 rounded-lg"
            >
              🖨 Imprimir
            </button>
          </div>
        }
      />

      <p className="text-xs text-text-muted -mt-2">
        Cargas de servicio. Criterio: cada base verifica si al menos un método
        aplicable verifica; con tracción, además debe verificar al
        arrancamiento.
      </p>

      <FundacionResults results={results} />
    </MainLayout>
  );
}
