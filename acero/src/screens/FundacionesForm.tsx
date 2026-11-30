import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { MainLayout, SavedBeams } from "@mascalculador/shared";
import ScreenHeader from "../components/ScreenHeader";
import FundacionInputs from "../components/FundacionInputs";
import {
  deleteSave,
  getSavedBeams,
  loadLastFundacionesForm,
  saveLastFundacionesForm,
} from "../lib/storage";
import {
  normalizarFundaciones,
  type FundacionesState,
} from "../lib/fundacion-calc";

/** Estado que viaja entre formulario, resultados e impresión. */
export interface FundacionesNavState extends FundacionesState {
  loadedSaveId?: string;
  loadedSaveName?: string;
}

export const MODULO_FUNDACIONES = "Fundaciones (muertos de hormigón)";

export default function FundacionesForm() {
  const location = useLocation();
  const navigate = useNavigate();
  const nav = location.state as FundacionesNavState | null;

  const [value, setValue] = useState<FundacionesState>(() =>
    normalizarFundaciones(nav ?? loadLastFundacionesForm()),
  );
  const [loadedSaveId, setLoadedSaveId] = useState<string | null>(
    nav?.loadedSaveId ?? null,
  );
  const [loadedSaveName, setLoadedSaveName] = useState<string | null>(
    nav?.loadedSaveName ?? null,
  );

  // Borrador: se guarda en cada cambio (no en el primer render, para no pisar
  // lo que llegó por navegación).
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      if (!nav) return;
    }
    saveLastFundacionesForm(value);
  }, [value, nav]);

  function handleLoad(
    data: Record<string, unknown>,
    save: { id: string; name: string },
  ) {
    setLoadedSaveId(save.id);
    setLoadedSaveName(save.name);
    setValue(normalizarFundaciones(data));
  }

  function handleNuevo() {
    setLoadedSaveId(null);
    setLoadedSaveName(null);
    setValue(normalizarFundaciones({ params: value.params }));
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const s: FundacionesNavState = {
      ...value,
      loadedSaveId: loadedSaveId ?? undefined,
      loadedSaveName: loadedSaveName ?? undefined,
    };
    navigate("/fundaciones-results", { state: s });
  }

  return (
    <MainLayout>
      <ScreenHeader
        title={MODULO_FUNDACIONES}
        subtitle={
          loadedSaveName
            ? `Editando: ${loadedSaveName}`
            : "Sulzberger, peso propio, bloque rígido y arrancamiento"
        }
        badge={
          loadedSaveName
            ? { label: loadedSaveName, tone: "saved" }
            : { label: "Sin guardar", tone: "unsaved" }
        }
        actions={
          <button
            type="button"
            onClick={handleNuevo}
            className="text-sm bg-surface-alt border border-border hover:bg-surface text-text-muted px-4 py-1.5 rounded-lg"
          >
            Nuevo
          </button>
        }
      />

      <SavedBeams
        app="steel"
        type="fundacion"
        listSaves={() => getSavedBeams("fundacion")}
        deleteSave={(id) => deleteSave(id)}
        onLoad={handleLoad}
        label="Fundaciones guardadas"
      />

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        <FundacionInputs value={value} onChange={setValue} />
        <button
          type="submit"
          className="bg-primary text-white font-semibold px-8 py-3 rounded-lg hover:bg-primary-hover transition-colors"
        >
          Calcular
        </button>
      </form>
    </MainLayout>
  );
}
