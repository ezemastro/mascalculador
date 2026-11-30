import type { ReactNode } from "react";
import { DecimalInput } from "@mascalculador/shared";
import {
  SUELOS_C,
  nuevaBase,
  type BaseFundacion,
  type FundacionesState,
  type ParamsFundacion,
} from "../lib/fundacion-calc";

function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-text-muted">{label}</span>
      {children}
    </label>
  );
}

const CARGAS: (keyof BaseFundacion)[] = ["N_kN", "V_kN", "M_kNm"];

function BaseCard({
  base,
  onChange,
  onRemove,
}: {
  base: BaseFundacion;
  onChange: (b: BaseFundacion) => void;
  onRemove?: () => void;
}) {
  const set =
    <K extends keyof BaseFundacion>(k: K) =>
    (v: BaseFundacion[K]) =>
      // Si se tocan las cargas, el detalle de origen (cartel) deja de valer.
      onChange({
        ...base,
        [k]: v,
        ...(CARGAS.includes(k) ? { detalle: undefined } : {}),
      });

  return (
    <div className="rounded-lg border border-border p-4">
      <div className="flex items-center gap-3 mb-3">
        <input
          type="text"
          value={base.nombre}
          onChange={(e) => set("nombre")(e.target.value)}
          className="flex-1 min-w-0 max-w-md w-full font-semibold"
          aria-label="Nombre de la base"
        />
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="text-xs text-text-muted hover:text-danger"
          >
            Quitar
          </button>
        )}
      </div>
      <span className="text-xs text-text-muted uppercase tracking-wider font-semibold block mb-2">
        Solicitaciones de servicio (sin mayorar)
      </span>
      <div className="grid grid-cols-3 gap-3 mb-1">
        <Field label="N (kN) ↓ — negativo = tracción">
          <DecimalInput value={base.N_kN} onChange={set("N_kN")} />
        </Field>
        <Field label="V (kN)">
          <DecimalInput value={base.V_kN} onChange={set("V_kN")} />
        </Field>
        <Field label="M a nivel de terreno (kN·m)">
          <DecimalInput value={base.M_kNm} onChange={set("M_kNm")} />
        </Field>
      </div>
      {base.detalle && (
        <p className="text-xs text-text-muted mb-1">
          Cargas tomadas del cartel. Si las cambiás, quedan como cargas a mano.
        </p>
      )}
      <span className="text-xs text-text-muted uppercase tracking-wider font-semibold block mt-3 mb-2">
        Bloque
      </span>
      <div className="grid grid-cols-3 gap-3">
        <Field label="A — lado en dirección de V (m)">
          <DecimalInput value={base.A} onChange={set("A")} />
        </Field>
        <Field label="B — lado perpendicular (m)">
          <DecimalInput value={base.B} onChange={set("B")} />
        </Field>
        <Field label="H — profundidad (m)">
          <DecimalInput value={base.H} onChange={set("H")} />
        </Field>
      </div>
    </div>
  );
}

/** Formulario del módulo Fundaciones: bases (cargas + bloque) y suelo. */
export default function FundacionInputs({
  value,
  onChange,
}: {
  value: FundacionesState;
  onChange: (s: FundacionesState) => void;
}) {
  const p = value.params;
  const setP =
    <K extends keyof ParamsFundacion>(k: K) =>
    (v: ParamsFundacion[K]) =>
      onChange({ ...value, params: { ...p, [k]: v } });

  const setBase = (i: number) => (b: BaseFundacion) =>
    onChange({
      ...value,
      bases: value.bases.map((x, j) => (j === i ? b : x)),
    });

  const Cb = p.cbAuto ? 1.2 * p.Ct : p.Cb;

  return (
    <>
      <section className="bg-surface rounded-xl border border-border p-5">
        <h2 className="text-sm font-semibold text-text-muted uppercase tracking-wider mb-1">
          Bases
        </h2>
        {value.origen && (
          <p className="text-xs text-text-muted mb-3">{value.origen}</p>
        )}
        <div className="flex flex-col gap-3 mt-3">
          {value.bases.map((b, i) => (
            <BaseCard
              key={b.id}
              base={b}
              onChange={setBase(i)}
              onRemove={
                value.bases.length > 1
                  ? () =>
                      onChange({
                        ...value,
                        bases: value.bases.filter((_, j) => j !== i),
                      })
                  : undefined
              }
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() =>
            onChange({
              ...value,
              bases: [...value.bases, nuevaBase(value.bases.length + 1)],
            })
          }
          className="mt-3 text-sm bg-surface-alt border border-border hover:bg-surface text-text-muted px-4 py-1.5 rounded-lg"
        >
          + Agregar base
        </button>
      </section>

      <section className="bg-surface rounded-xl border border-border p-5">
        <h2 className="text-sm font-semibold text-text-muted uppercase tracking-wider mb-4">
          Suelo y hormigón
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="σ adm permanente (kg/cm²)">
            <DecimalInput value={p.sigmaAdm} onChange={setP("sigmaAdm")} />
          </Field>
          <Field label="Incremento accidental (%)">
            <DecimalInput
              value={Math.round(p.incrAcc * 1000) / 10}
              onChange={(v) => setP("incrAcc")(v / 100)}
            />
          </Field>
          <Field label="γ suelo (t/m³)">
            <DecimalInput value={p.gammaS} onChange={setP("gammaS")} />
          </Field>
          <Field label="γ hormigón (t/m³)">
            <DecimalInput value={p.gammaH} onChange={setP("gammaH")} />
          </Field>
          <Field label="Ángulo tierra gravante (°)">
            <DecimalInput
              value={p.anguloTierra}
              onChange={setP("anguloTierra")}
            />
          </Field>
          <Field label="Ángulo de arrancamiento (°)">
            <DecimalInput
              value={p.anguloArranque}
              onChange={setP("anguloArranque")}
            />
          </Field>
          <Field label="μ fricción fondo">
            <DecimalInput value={p.mu} onChange={setP("mu")} />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2">
            <input
              type="checkbox"
              checked={p.napa}
              onChange={(e) => setP("napa")(e.target.checked)}
              className="rounded"
            />
            <span className="text-sm text-text">Napa alta (subpresión)</span>
          </label>
        </div>

        <div className="border-t border-border mt-4 pt-4">
          <span className="text-xs text-text-muted uppercase tracking-wider font-semibold block mb-3">
            Coeficientes de compresibilidad (Sulzberger)
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="Sugerir Ct por tipo de suelo">
              <select
                value=""
                onChange={(e) => {
                  const s = SUELOS_C[Number(e.target.value)];
                  if (s) setP("Ct")((s.min + s.max) / 2);
                }}
              >
                <option value="">—</option>
                {SUELOS_C.map((s, i) => (
                  <option key={s.nombre} value={i}>
                    {s.nombre} ({s.min}–{s.max})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Ct lateral a prof. H (kg/cm³)">
              <DecimalInput value={p.Ct} onChange={setP("Ct")} />
            </Field>
            <Field label="Cb fondo (kg/cm³)">
              {p.cbAuto ? (
                <input type="text" value={Cb.toFixed(2)} disabled />
              ) : (
                <DecimalInput value={p.Cb} onChange={setP("Cb")} />
              )}
            </Field>
            <label className="flex items-center gap-2 self-end pb-2">
              <input
                type="checkbox"
                checked={p.cbAuto}
                onChange={(e) =>
                  onChange({
                    ...value,
                    params: {
                      ...p,
                      cbAuto: e.target.checked,
                      Cb: e.target.checked ? p.Cb : Cb,
                    },
                  })
                }
                className="rounded"
              />
              <span className="text-sm text-text">Cb = 1.2·Ct</span>
            </label>
          </div>
        </div>
      </section>
    </>
  );
}
