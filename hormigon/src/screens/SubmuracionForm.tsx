// Módulo "Submuración anclada": formulario de datos. El cálculo vive en
// submuracion-calc.ts; acá se cargan la geometría, las filas de anclajes, las
// losas del estado definitivo y los diagramas de empuje (tabla de puntos con
// atajos triangular / trapezoidal / rectangular).
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { MainLayout, SavedBeams } from "@mascalculador/shared";
import {
  saveBeam,
  updateSave,
  getSavedBeams,
  deleteSave,
  key,
} from "../lib/storage";
import { pickObraIfNeeded } from "../components/ObraPicker";
import ScreenHeader from "../components/ScreenHeader";
import { SubmuracionSketch } from "../components/SubmuracionDiagram";
import {
  armarDiagrama,
  diagramaRectangular,
  diagramaTrapezoidal,
  diagramaTriangular,
  validarSubmuracion,
  type PuntoEmpuje,
  type SubmuracionInput,
} from "../lib/submuracion-calc";
import { SUBMURACION_INICIAL, normalizarSubmuracion, normalizarDiseno, normalizarBulbo } from "../lib/submuracion-form";
import {
  CORDONES,
  SUELOS,
  estratoInicial,
  qsSugerido,
  validarBulbo,
  type BulboInput,
  type Estrato,
  type TipoCordon,
  type TipoSuelo,
} from "../lib/submuracion-bulbo";
import { validarDiseno, type DisenoSubmuracion } from "../lib/submuracion-diseno";

const LAST_KEY = key("concrete", "last_submuracion_form");

function loadLast(): SubmuracionInput | null {
  try {
    const raw = localStorage.getItem(LAST_KEY);
    return raw ? (JSON.parse(raw) as SubmuracionInput) : null;
  } catch {
    return null;
  }
}
function saveLast(s: SubmuracionInput) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

// ─── UI helpers ──────────────────────────────────────────────────────────────

function Section({ title, hint, children }: { title: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface shadow-sm">
      <div className="flex flex-wrap items-center gap-2.5 border-b border-border px-5 py-3">
        <span className="h-4 w-1 rounded-full bg-brand" />
        <h2 className="font-display text-sm font-semibold text-text">{title}</h2>
        {hint ? <span className="ml-auto text-[11px] text-text-muted">{hint}</span> : null}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

function Field({ label, hint, children }: { label: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-xs font-medium text-text-muted">{label}</span>
      {children}
      {hint ? <span className="text-[11px] leading-snug text-text-muted/80">{hint}</span> : null}
    </label>
  );
}

/** Input numérico que acepta coma decimal y permite el 0 y el campo vacío
 *  mientras se escribe. */
function NumInput({
  value,
  onChange,
  step = "0.01",
  allowEmpty = false,
  placeholder,
}: {
  value: number | null;
  onChange: (v: number | null) => void;
  step?: string;
  allowEmpty?: boolean;
  placeholder?: string;
}) {
  const [txt, setTxt] = useState(value === null ? "" : String(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setTxt(value === null ? "" : String(value));
  }, [value]);
  return (
    <input
      type="text"
      inputMode="decimal"
      step={step}
      placeholder={placeholder}
      value={txt}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        setTxt(value === null ? "" : String(value));
      }}
      onChange={(e) => {
        const t = e.target.value.replace(",", ".");
        setTxt(t);
        if (t.trim() === "") {
          onChange(allowEmpty ? null : 0);
          return;
        }
        const n = Number(t);
        if (Number.isFinite(n)) onChange(n);
      }}
    />
  );
}

const btnSec =
  "rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-text-muted transition-colors hover:bg-surface-alt hover:text-text active:translate-y-px";
const btnDel = "rounded-md px-2 py-1 text-xs text-danger hover:bg-danger/10";

/** Tabla editable de puntos (z, p) con atajos para llenarla. */
function TablaEmpuje({
  H,
  puntos,
  onChange,
}: {
  H: number;
  puntos: PuntoEmpuje[];
  onChange: (p: PuntoEmpuje[]) => void;
}) {
  const [K, setK] = useState(0.33);
  const [gamma, setGamma] = useState(18);
  const [pTrap, setPTrap] = useState(20);
  const [pRect, setPRect] = useState(20);
  const set = (i: number, campo: keyof PuntoEmpuje, v: number) =>
    onChange(puntos.map((p, j) => (j === i ? { ...p, [campo]: v } : p)));
  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-x-auto">
        <table className="w-full max-w-md text-sm">
          <thead>
            <tr className="text-left text-xs text-text-muted">
              <th className="pb-1 pr-2 font-medium">#</th>
              <th className="pb-1 pr-2 font-medium">Profundidad z (m)</th>
              <th className="pb-1 pr-2 font-medium">Presión p (kN/m²)</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {puntos.map((p, i) => (
              <tr key={i}>
                <td className="pr-2 text-xs text-text-muted">{i + 1}</td>
                <td className="py-1 pr-2">
                  <NumInput value={p.z} onChange={(v) => set(i, "z", v ?? 0)} />
                </td>
                <td className="py-1 pr-2">
                  <NumInput value={p.p} onChange={(v) => set(i, "p", v ?? 0)} />
                </td>
                <td>
                  <button type="button" className={btnDel} onClick={() => onChange(puntos.filter((_, j) => j !== i))}>
                    Quitar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          type="button"
          className={`${btnSec} mt-2`}
          onClick={() => {
            const last = puntos[puntos.length - 1];
            onChange([...puntos, { z: last ? Math.min(H, last.z) : 0, p: last ? last.p : 0 }]);
          }}
        >
          + Agregar punto
        </button>
        <p className="mt-2 text-[11px] leading-snug text-text-muted/80">
          Copiá los puntos del estudio de suelos, de arriba hacia abajo. Para un escalón repetí la profundidad con
          la nueva presión (ej.: 4.25 → 17 y 4.25 → 8.5). Entre puntos la presión varía en línea recta. No incluyas acá
          la sobrecarga ni el agua: se cargan aparte.
        </p>
      </div>
      <div className="rounded-lg bg-surface-alt p-3">
        <p className="mb-2 text-xs font-semibold text-text-muted">Atajos para llenar la tabla (reemplazan los puntos)</p>
        <div className="grid grid-cols-1 gap-3 2xl:grid-cols-3">
          <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface p-3">
            <Field label="K">
              <NumInput value={K} onChange={(v) => setK(v ?? 0)} />
            </Field>
            <Field label="γ (kN/m³)">
              <NumInput value={gamma} onChange={(v) => setGamma(v ?? 0)} />
            </Field>
            <button type="button" className={btnSec} onClick={() => onChange(diagramaTriangular(H, K, gamma))}>
              Triangular
            </button>
          </div>
          <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface p-3">
            <Field label="p máx (kN/m²)">
              <NumInput value={pTrap} onChange={(v) => setPTrap(v ?? 0)} />
            </Field>
            <button type="button" className={btnSec} onClick={() => onChange(diagramaTrapezoidal(H, pTrap))}>
              Trapezoidal
            </button>
          </div>
          <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface p-3">
            <Field label="p (kN/m²)">
              <NumInput value={pRect} onChange={(v) => setPRect(v ?? 0)} />
            </Field>
            <button type="button" className={btnSec} onClick={() => onChange(diagramaRectangular(H, pRect))}>
              Rectangular
            </button>
          </div>
        </div>
        <p className="mt-2 text-[11px] leading-snug text-text-muted/80">
          Triangular: p = K·γ·z (Rankine). Trapezoidal: crece hasta p máx en el primer cuarto de la altura y sigue
          constante. Rectangular: presión constante en toda la altura.
        </p>
      </div>
    </div>
  );
}

// ─── Pantalla ────────────────────────────────────────────────────────────────

export default function SubmuracionForm() {
  const location = useLocation();
  const navigate = useNavigate();
  const locState = location.state as
    | (Record<string, unknown> & { loadedSaveId?: string | null; loadedSaveName?: string | null })
    | null;

  const [state, setState] = useState<SubmuracionInput>(() =>
    locState ? normalizarSubmuracion(locState) : (loadLast() ?? SUBMURACION_INICIAL),
  );
  const [loadedSaveId, setLoadedSaveId] = useState<string | null>(locState?.loadedSaveId ?? null);
  const [loadedSaveName, setLoadedSaveName] = useState<string | null>(locState?.loadedSaveName ?? null);
  const [defIgual, setDefIgual] = useState(state.empDef.length === 0);

  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    saveLast(state);
  }, [state]);

  const dis = normalizarDiseno(state.diseno);
  const updD = <K extends keyof DisenoSubmuracion>(k: K, v: DisenoSubmuracion[K]) =>
    setState((prev) => ({ ...prev, diseno: { ...normalizarDiseno(prev.diseno), [k]: v } }));

  const bul = normalizarBulbo(state.bulbo);
  const updB = <K extends keyof BulboInput>(k: K, v: BulboInput[K]) =>
    setState((prev) => ({ ...prev, bulbo: { ...normalizarBulbo(prev.bulbo), [k]: v } }));
  const updE = (i: number, cambio: Partial<Estrato>) =>
    updB(
      "estratos",
      bul.estratos.map((e, j) => (j === i ? { ...e, ...cambio } : e)),
    );

  const upd = <K extends keyof SubmuracionInput>(k: K, v: SubmuracionInput[K]) =>
    setState((prev) => ({ ...prev, [k]: v }));

  const diagProv = useMemo(
    () => (state.H > 0 ? armarDiagrama(state.empProv, 1, state.qProv, state.napaProv, state.H) : null),
    [state.H, state.empProv, state.qProv, state.napaProv],
  );
  const diagDef = useMemo(
    () =>
      state.H > 0
        ? armarDiagrama(
            defIgual ? state.empProv : state.empDef,
            state.factorDef > 0 ? state.factorDef : 1,
            state.qDef,
            state.napaDef,
            state.H,
          )
        : null,
    [state.H, state.empProv, state.empDef, state.factorDef, state.qDef, state.napaDef, defIgual],
  );

  function datos(): SubmuracionInput {
    return { ...state, empDef: defIgual ? [] : state.empDef };
  }

  async function handleSave() {
    const data: Record<string, unknown> = { input: datos() };
    if (loadedSaveId) {
      updateSave(loadedSaveId, data);
      return;
    }
    const name = prompt("Nombre de la submuración:");
    if (!name) return;
    const target = await pickObraIfNeeded();
    if (target === null) return;
    try {
      const saved = saveBeam(name, "submuracion", data, target);
      setLoadedSaveId(saved.id);
      setLoadedSaveName(name);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Error al guardar");
    }
  }

  function handleLoad(data: Record<string, unknown>, save: { id: string; name: string }) {
    const s = normalizarSubmuracion(data);
    setState(s);
    setDefIgual(s.empDef.length === 0);
    setLoadedSaveId(save.id);
    setLoadedSaveName(save.name);
  }

  function handleNew() {
    setState(SUBMURACION_INICIAL);
    setDefIgual(false);
    setLoadedSaveId(null);
    setLoadedSaveName(null);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const input = datos();
    const err =
      validarSubmuracion(input) ?? validarDiseno(normalizarDiseno(input.diseno)) ?? validarBulbo(normalizarBulbo(input.bulbo));
    if (err) {
      alert(err);
      return;
    }
    navigate("/submuracion-results", {
      state: { input, loadedSaveId: loadedSaveId ?? undefined, loadedSaveName: loadedSaveName ?? undefined },
    });
  }

  return (
    <MainLayout>
      <div className="flex flex-col gap-6">
        <ScreenHeader
          title="Submuración anclada"
          subtitle="Tabique anclado por etapas: estado provisorio (anclajes) y definitivo (losas) — tiro de anclajes"
          badge={loadedSaveName ? { label: loadedSaveName, tone: "saved" } : { label: "Sin guardar", tone: "unsaved" }}
          actions={
            <>
              <button
                type="button"
                onClick={handleSave}
                className="rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover active:translate-y-px dark:text-[#241a10]"
              >
                Guardar
              </button>
              <button
                type="button"
                onClick={handleNew}
                className="rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-semibold text-text-muted transition-colors hover:bg-surface-alt hover:text-text active:translate-y-px"
              >
                + Nueva
              </button>
            </>
          }
        />

        <SavedBeams
          app="concrete"
          type="submuracion"
          listSaves={() => getSavedBeams("submuracion")}
          deleteSave={(id) => deleteSave(id)}
          onLoad={handleLoad}
          label="Submuraciones guardadas"
        />

        <form
          id="submuracion-form"
          onSubmit={handleSubmit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              (e.target as HTMLElement).blur?.();
            }
          }}
          className="flex flex-col gap-5"
        >
          <Section title="Geometría y etapas" hint="profundidades en m, medidas desde el coronamiento hacia abajo">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="H — fondo de excavación (m)" hint="apoyo del pie del tabique en la zapata">
                <NumInput value={state.H} onChange={(v) => upd("H", v ?? 0)} />
              </Field>
              <Field label="Sobreexcavación (m)" hint="cuánto se excava debajo de la fila siguiente antes de tensarla">
                <NumInput value={state.sobreexc} onChange={(v) => upd("sobreexc", v ?? 0)} />
              </Field>
              <Field
                label="Fondo de las etapas intermedias"
                hint="si el pie del batache apoya en el suelo en el fondo de cada excavación"
              >
                <select
                  value={state.apoyoFondoEtapas ? "si" : "no"}
                  onChange={(e) => upd("apoyoFondoEtapas", e.target.value === "si")}
                >
                  <option value="si">Apoya en el suelo</option>
                  <option value="no">Libre (ménsula)</option>
                </select>
              </Field>
              <Field label="γ — mayoración del empuje" hint="momentos y cortes del tabique (CIRSOC: 1.6)">
                <NumInput value={state.gammaF} onChange={(v) => upd("gammaF", v ?? 0)} />
              </Field>
            </div>
          </Section>

          <Section title="Filas de anclajes (estado provisorio)" hint="anclaje con placa directa sobre el tabique">
            <div className="overflow-x-auto">
              <table className="w-full max-w-xl text-sm">
                <thead>
                  <tr className="text-left text-xs text-text-muted">
                    <th className="pb-1 pr-2 font-medium">Fila</th>
                    <th className="pb-1 pr-2 font-medium">Profundidad z (m)</th>
                    <th className="pb-1 pr-2 font-medium">Separación horiz. (m)</th>
                    <th className="pb-1 pr-2 font-medium">Inclinación (°)</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {state.anclajes.map((a, i) => (
                    <tr key={i}>
                      <td className="pr-2 text-xs text-text-muted">F{i + 1}</td>
                      {(["z", "s", "alpha"] as const).map((k) => (
                        <td key={k} className="py-1 pr-2">
                          <NumInput
                            value={a[k]}
                            onChange={(v) =>
                              upd(
                                "anclajes",
                                state.anclajes.map((x, j) => (j === i ? { ...x, [k]: v ?? 0 } : x)),
                              )
                            }
                          />
                        </td>
                      ))}
                      <td>
                        <button
                          type="button"
                          className={btnDel}
                          onClick={() => upd("anclajes", state.anclajes.filter((_, j) => j !== i))}
                        >
                          Quitar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {state.anclajes.length < 6 && (
                <button
                  type="button"
                  className={`${btnSec} mt-2`}
                  onClick={() => {
                    const last = state.anclajes[state.anclajes.length - 1];
                    upd("anclajes", [
                      ...state.anclajes,
                      last ? { ...last, z: Math.min(state.H - 0.5, last.z + 2.5) } : { z: 1.5, s: 2, alpha: 15 },
                    ]);
                  }}
                >
                  + Agregar fila
                </button>
              )}
              <p className="mt-2 text-[11px] leading-snug text-text-muted/80">
                Ordenadas de arriba hacia abajo. La inclinación se mide desde la horizontal, hacia abajo.
              </p>
            </div>
          </Section>

          <Section title="Apoyos del estado definitivo" hint="losas de los subsuelos (los anclajes se destensan)">
            <div className="flex flex-wrap items-end gap-3">
              {state.losas.map((z, i) => (
                <div key={i} className="flex items-end gap-1">
                  <Field label={`Losa ${i + 1} — z (m)`}>
                    <NumInput
                      value={z}
                      onChange={(v) => upd("losas", state.losas.map((x, j) => (j === i ? (v ?? 0) : x)))}
                    />
                  </Field>
                  <button
                    type="button"
                    className={btnDel}
                    onClick={() => upd("losas", state.losas.filter((_, j) => j !== i))}
                  >
                    Quitar
                  </button>
                </div>
              ))}
              {state.losas.length < 5 && (
                <button
                  type="button"
                  className={btnSec}
                  onClick={() => upd("losas", [...state.losas, Math.min(state.H, (state.losas.at(-1) ?? 0) + 3)])}
                >
                  + Agregar losa
                </button>
              )}
            </div>
            <p className="mt-2 text-[11px] leading-snug text-text-muted/80">
              Incluí la losa de planta baja (o la viga de coronamiento) y la platea o losa de fondo. El pie del tabique
              en z = H se agrega solo como apoyo.
            </p>
          </Section>

          <Section title="Tabique y zapata (dimensionado)" hint="hormigón armado — CIRSOC 201">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Espesor del tabique (m)">
                <NumInput value={dis.e} onChange={(v) => updD("e", v ?? 0)} />
              </Field>
              <Field label="Recubrimiento (mm)">
                <NumInput value={dis.rec} onChange={(v) => updD("rec", v ?? 0)} />
              </Field>
              <Field label="f'c (MPa)">
                <NumInput value={dis.fc} onChange={(v) => updD("fc", v ?? 0)} />
              </Field>
              <Field label="fy (MPa)">
                <NumInput value={dis.fy} onChange={(v) => updD("fy", v ?? 0)} />
              </Field>
              <Field label="Placa de anclaje — lado (cm)" hint="placa cuadrada apoyada sobre el tabique">
                <NumInput value={dis.placa} onChange={(v) => updD("placa", v ?? 0)} />
              </Field>
              <Field label="Faja horizontal en cada fila (m)" hint="altura de tabique que reparte el tiro entre anclajes">
                <NumInput value={dis.fajaH} onChange={(v) => updD("fajaH", v ?? 0)} />
              </Field>
              <Field label="Carga vertical sobre el tabique (kN/m)" hint="servicio — medianera vecina que se submura (0 si no hay)">
                <NumInput value={dis.Nsup} onChange={(v) => updD("Nsup", v ?? 0)} />
              </Field>
              <Field label="Largo del tramo (m)" hint="para el cómputo de materiales y de anclajes">
                <NumInput value={dis.largo} onChange={(v) => updD("largo", v ?? 0)} />
              </Field>
              <Field label="Zapata — ancho B (m)" hint="desde la medianera hacia la excavación">
                <NumInput value={dis.B} onChange={(v) => updD("B", v ?? 0)} />
              </Field>
              <Field label="Zapata — altura (m)">
                <NumInput value={dis.Hz} onChange={(v) => updD("Hz", v ?? 0)} />
              </Field>
              <Field label="σ admisible (kg/cm²)">
                <NumInput value={dis.sigmaAdm} onChange={(v) => updD("sigmaAdm", v ?? 0)} />
              </Field>
              <Field label="Fricción zapata-suelo μ" hint="≈ tg φ (0.40 a 0.55)">
                <NumInput value={dis.mu} onChange={(v) => updD("mu", v ?? 0)} />
              </Field>
              <Field label="FS al deslizamiento">
                <NumInput value={dis.FSdesl} onChange={(v) => updD("FSdesl", v ?? 0)} />
              </Field>
              <Field label="Pie en el definitivo" hint="si la platea o el contrapiso llegan contra la zapata, toman el empuje del pie">
                <select value={dis.pieTrabadoDef ? "si" : "no"} onChange={(e) => updD("pieTrabadoDef", e.target.value === "si")}>
                  <option value="si">Trabado por platea / contrapiso</option>
                  <option value="no">Solo fricción de la zapata</option>
                </select>
              </Field>
            </div>
          </Section>

          <Section title="Bulbo de los anclajes (IGU e IRS)" hint="método de Bustamante y Doix — se calculan los dos sistemas">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Diámetro de perforación (m)">
                <NumInput value={bul.Dd} onChange={(v) => updB("Dd", v ?? 0)} />
              </Field>
              <Field label="FS del bulbo" hint="sobre el tiro adoptado">
                <NumInput value={bul.FS} onChange={(v) => updB("FS", v ?? 0)} />
              </Field>
              <Field label="φ para la cuña activa (°)" hint="define dónde puede empezar el bulbo">
                <NumInput value={bul.phi} onChange={(v) => updB("phi", v ?? 0)} />
              </Field>
              <Field label="Largo libre mínimo (m)">
                <NumInput value={bul.libreMin} onChange={(v) => updB("libreMin", v ?? 0)} />
              </Field>
              <Field label="Bulbo mínimo (m)">
                <NumInput value={bul.bulboMin} onChange={(v) => updB("bulboMin", v ?? 0)} />
              </Field>
              <Field label="Margen detrás de la cuña (m)" hint="0 = el bulbo arranca en la cuña">
                <NumInput value={bul.margen} onChange={(v) => updB("margen", v ?? 0)} />
              </Field>
              <Field label="Cordón">
                <select
                  value={bul.cordon}
                  onChange={(e) => {
                    const c = e.target.value as TipoCordon;
                    setState((prev) => ({
                      ...prev,
                      bulbo: { ...normalizarBulbo(prev.bulbo), cordon: c, cargaCordon: CORDONES[c].cargaDef },
                    }));
                  }}
                >
                  {(Object.keys(CORDONES) as TipoCordon[]).map((k) => (
                    <option key={k} value={k}>
                      {CORDONES[k].nombre}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Carga máx. por cordón (t)" hint="servicio">
                <NumInput value={bul.cargaCordon} onChange={(v) => updB("cargaCordon", v ?? 0)} />
              </Field>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-text-muted">
                    <th className="pb-1 pr-2 font-medium">Estrato</th>
                    <th className="pb-1 pr-2 font-medium">Hasta z (m)</th>
                    <th className="pb-1 pr-2 font-medium">Suelo</th>
                    <th className="pb-1 pr-2 font-medium">SPT N</th>
                    <th className="pb-1 pr-2 font-medium">qs IGU (kPa)</th>
                    <th className="pb-1 pr-2 font-medium">qs IRS (kPa)</th>
                    <th className="pb-1 pr-2 font-medium">α IGU</th>
                    <th className="pb-1 pr-2 font-medium">α IRS</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {bul.estratos.map((e, i) => (
                    <tr key={i}>
                      <td className="pr-2 text-xs text-text-muted">
                        {i === 0 ? "0" : bul.estratos[i - 1].hasta} →
                      </td>
                      <td className="py-1 pr-2">
                        <NumInput value={e.hasta} onChange={(v) => updE(i, { hasta: v ?? 0 })} />
                      </td>
                      <td className="py-1 pr-2">
                        <select
                          value={e.tipo}
                          onChange={(ev) => {
                            const tipo = ev.target.value as TipoSuelo;
                            updE(i, { tipo, aIGU: SUELOS[tipo].aIGU, aIRS: SUELOS[tipo].aIRS });
                          }}
                        >
                          {(Object.keys(SUELOS) as TipoSuelo[]).map((k) => (
                            <option key={k} value={k}>
                              {SUELOS[k].nombre}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1 pr-2">
                        <NumInput value={e.N} onChange={(v) => updE(i, { N: v ?? 0 })} />
                      </td>
                      <td className="py-1 pr-2">
                        <NumInput value={e.qsIGU} onChange={(v) => updE(i, { qsIGU: v ?? 0 })} />
                      </td>
                      <td className="py-1 pr-2">
                        <NumInput value={e.qsIRS} onChange={(v) => updE(i, { qsIRS: v ?? 0 })} />
                      </td>
                      <td className="py-1 pr-2">
                        <NumInput value={e.aIGU} onChange={(v) => updE(i, { aIGU: v ?? 0 })} />
                      </td>
                      <td className="py-1 pr-2">
                        <NumInput value={e.aIRS} onChange={(v) => updE(i, { aIRS: v ?? 0 })} />
                      </td>
                      <td className="whitespace-nowrap">
                        <button
                          type="button"
                          className={btnSec}
                          title="Llena qs con el valor orientativo del ábaco según suelo y SPT"
                          onClick={() =>
                            updE(i, { qsIGU: qsSugerido(e.tipo, e.N, "IGU"), qsIRS: qsSugerido(e.tipo, e.N, "IRS") })
                          }
                        >
                          Sugerir qs
                        </button>
                        <button
                          type="button"
                          className={btnDel}
                          onClick={() => updB("estratos", bul.estratos.filter((_, j) => j !== i))}
                        >
                          Quitar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button
                type="button"
                className={`${btnSec} mt-2`}
                onClick={() => {
                  const last = bul.estratos[bul.estratos.length - 1];
                  updB("estratos", [
                    ...bul.estratos,
                    last ? { ...last, hasta: last.hasta + 5 } : estratoInicial(30, "limo", 15),
                  ]);
                }}
              >
                + Agregar estrato
              </button>
              <p className="mt-2 text-[11px] leading-snug text-text-muted/80">
                Estratos medidos desde el coronamiento, como en el estudio de suelos; el último se extiende hacia abajo.
                qs es la fricción lateral límite bulbo-suelo de cada sistema: usá la del estudio de suelos si la da. El
                botón &quot;Sugerir qs&quot; pone un valor orientativo según el SPT (limos y arcillas con IGU: qs = 1/(0.55/N + 0.02)
                t/m²; IRS ≈ 1.6 × IGU). α es el ensanche del bulbo (Ds = α·Dd): sale de la tabla de Bustamante según el
                suelo; con hélice continua suele tomarse α = 1. IGU: inyección
                global única · IRS: inyección repetitiva y selectiva (tubo manguito).
              </p>
            </div>
          </Section>

          <Section title="Empuje — estado provisorio" hint="valores de servicio del estudio de suelos">
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_380px]">
              <div className="flex flex-col gap-4">
                <TablaEmpuje H={state.H} puntos={state.empProv} onChange={(p) => upd("empProv", p)} />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Sobrecarga lateral (kN/m²)" hint="uniforme en toda la altura, ya multiplicada por K (ej.: vecino 2 pisos × Ka)">
                    <NumInput value={state.qProv} onChange={(v) => upd("qProv", v ?? 0)} />
                  </Field>
                  <Field label="Napa — profundidad (m)" hint="vacío = sin agua (napa deprimida)">
                    <NumInput value={state.napaProv} allowEmpty placeholder="sin agua" onChange={(v) => upd("napaProv", v)} />
                  </Field>
                </div>
              </div>
              <SubmuracionSketch
                H={state.H}
                anclajes={state.anclajes}
                losas={state.losas}
                diag={diagProv}
                modo="provisorio"
              />
            </div>
          </Section>

          <Section title="Empuje — estado definitivo" hint="muro trabado por las losas">
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1fr_380px]">
              <div className="flex flex-col gap-4">
                <Field label="Diagrama del definitivo">
                  <select value={defIgual ? "igual" : "propio"} onChange={(e) => {
                      const igual = e.target.value === "igual";
                      setDefIgual(igual);
                      if (!igual && state.empDef.length === 0) upd("empDef", state.empProv);
                    }}
                  >
                    <option value="propio">Diagrama propio</option>
                    <option value="igual">Igual al provisorio</option>
                  </select>
                </Field>
                {!defIgual && (
                  <TablaEmpuje H={state.H} puntos={state.empDef} onChange={(p) => upd("empDef", p)} />
                )}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <Field label="Factor sobre el diagrama" hint="1 = sin cambio (ej.: 1.2 para pasar a reposo)">
                    <NumInput value={state.factorDef} onChange={(v) => upd("factorDef", v ?? 1)} />
                  </Field>
                  <Field label="Sobrecarga lateral (kN/m²)" hint="no se multiplica por el factor">
                    <NumInput value={state.qDef} onChange={(v) => upd("qDef", v ?? 0)} />
                  </Field>
                  <Field label="Napa — profundidad (m)" hint="vacío = sin agua">
                    <NumInput value={state.napaDef} allowEmpty placeholder="sin agua" onChange={(v) => upd("napaDef", v)} />
                  </Field>
                </div>
              </div>
              <SubmuracionSketch
                H={state.H}
                anclajes={state.anclajes}
                losas={state.losas}
                diag={diagDef}
                modo="definitivo"
              />
            </div>
          </Section>

          <div className="self-center">
            <button
              type="submit"
              form="submuracion-form"
              className="rounded-xl bg-primary px-8 py-3 font-display text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover active:translate-y-px dark:text-[#241a10]"
            >
              Calcular submuración
            </button>
          </div>
        </form>
      </div>
    </MainLayout>
  );
}
