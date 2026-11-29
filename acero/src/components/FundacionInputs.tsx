import type { ReactNode } from "react";
import { DecimalInput } from "@mascalculador/shared";
import { SUELOS_C, type FundacionInput } from "../lib/fundacion-calc";

function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-text-muted">{label}</span>
      {children}
    </label>
  );
}

/** Sección del formulario de Carteles: datos del muerto de hormigón y del suelo. */
export default function FundacionInputs({
  value,
  onChange,
  conPuntal,
}: {
  value: FundacionInput;
  onChange: (f: FundacionInput) => void;
  conPuntal: boolean;
}) {
  const set =
    <K extends keyof FundacionInput>(k: K) =>
    (v: FundacionInput[K]) =>
      onChange({ ...value, [k]: v });

  const Cb = value.cbAuto ? 1.2 * value.Ct : value.Cb;

  return (
    <section className="bg-surface rounded-xl border border-border p-5">
      <h2 className="text-sm font-semibold text-text-muted uppercase tracking-wider mb-4">
        Fundación — muerto de hormigón
      </h2>

      {/* Cargas */}
      <label className="flex items-center gap-2 mb-3">
        <input
          type="checkbox"
          checked={value.cargasManual}
          onChange={(e) => set("cargasManual")(e.target.checked)}
          className="rounded"
        />
        <span className="text-sm text-text">
          Cargar solicitaciones a mano{" "}
          <span className="text-text-muted">
            (si no, se toman del cartel, en servicio)
          </span>
        </span>
      </label>
      {value.cargasManual && (
        <div className="grid grid-cols-3 gap-3 ml-6 mb-4">
          <Field label="N servicio (kN) ↓">
            <DecimalInput value={value.N_kN} onChange={set("N_kN")} />
          </Field>
          <Field label="V servicio (kN)">
            <DecimalInput value={value.V_kN} onChange={set("V_kN")} />
          </Field>
          <Field label="M a nivel de terreno (kN·m)">
            <DecimalInput value={value.M_kNm} onChange={set("M_kNm")} />
          </Field>
        </div>
      )}

      {/* Geometría */}
      <div className="border-t border-border pt-4">
        <span className="text-xs text-text-muted uppercase tracking-wider font-semibold block mb-3">
          {conPuntal ? "Bloque de la columna (base A)" : "Bloque"}
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="A — lado en dirección del viento (m)">
            <DecimalInput value={value.A} onChange={set("A")} />
          </Field>
          <Field label="B — lado perpendicular (m)">
            <DecimalInput value={value.B} onChange={set("B")} />
          </Field>
          <Field label="H — profundidad (m)">
            <DecimalInput value={value.H} onChange={set("H")} />
          </Field>
          <Field label="γ hormigón (t/m³)">
            <DecimalInput value={value.gammaH} onChange={set("gammaH")} />
          </Field>
        </div>
      </div>

      {/* Base del puntal */}
      {conPuntal && (
        <div className="border-t border-border mt-4 pt-4">
          <span className="text-xs text-text-muted uppercase tracking-wider font-semibold block mb-3">
            Bloque del puntal (base B — arrancamiento)
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Field label="A — lado en dirección del viento (m)">
              <DecimalInput value={value.AP} onChange={set("AP")} />
            </Field>
            <Field label="B — lado perpendicular (m)">
              <DecimalInput value={value.BP} onChange={set("BP")} />
            </Field>
            <Field label="H — profundidad (m)">
              <DecimalInput value={value.HP} onChange={set("HP")} />
            </Field>
            <Field label="Ángulo de arrancamiento (°)">
              <DecimalInput
                value={value.anguloArranque}
                onChange={set("anguloArranque")}
              />
            </Field>
          </div>
        </div>
      )}

      {/* Suelo */}
      <div className="border-t border-border mt-4 pt-4">
        <span className="text-xs text-text-muted uppercase tracking-wider font-semibold block mb-3">
          Suelo
        </span>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="σ adm permanente (kg/cm²)">
            <DecimalInput value={value.sigmaAdm} onChange={set("sigmaAdm")} />
          </Field>
          <Field label="Incremento accidental (%)">
            <DecimalInput
              value={Math.round(value.incrAcc * 1000) / 10}
              onChange={(v) => set("incrAcc")(v / 100)}
            />
          </Field>
          <Field label="γ suelo (t/m³)">
            <DecimalInput value={value.gammaS} onChange={set("gammaS")} />
          </Field>
          <Field label="Ángulo tierra gravante (°)">
            <DecimalInput
              value={value.anguloTierra}
              onChange={set("anguloTierra")}
            />
          </Field>
          <Field label="μ fricción fondo">
            <DecimalInput value={value.mu} onChange={set("mu")} />
          </Field>
          <label className="flex items-center gap-2 self-end pb-2">
            <input
              type="checkbox"
              checked={value.napa}
              onChange={(e) => set("napa")(e.target.checked)}
              className="rounded"
            />
            <span className="text-sm text-text">Napa alta (subpresión)</span>
          </label>
        </div>
      </div>

      {/* Compresibilidad */}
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
                if (s) set("Ct")((s.min + s.max) / 2);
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
            <DecimalInput value={value.Ct} onChange={set("Ct")} />
          </Field>
          <Field label="Cb fondo (kg/cm³)">
            {value.cbAuto ? (
              <input type="text" value={Cb.toFixed(2)} disabled />
            ) : (
              <DecimalInput value={value.Cb} onChange={set("Cb")} />
            )}
          </Field>
          <label className="flex items-center gap-2 self-end pb-2">
            <input
              type="checkbox"
              checked={value.cbAuto}
              onChange={(e) =>
                onChange({
                  ...value,
                  cbAuto: e.target.checked,
                  Cb: e.target.checked ? value.Cb : Cb,
                })
              }
              className="rounded"
            />
            <span className="text-sm text-text">Cb = 1.2·Ct</span>
          </label>
        </div>
      </div>
    </section>
  );
}
