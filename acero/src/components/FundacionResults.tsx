import type { CartelResult } from "../lib/cartel-calc";
import {
  KN_POR_T,
  calcFundacionesCartel,
  stepsPesos,
  type CartelGeomState,
  type EstadoMetodo,
  type FundacionResult,
  type MetodoResult,
} from "../lib/fundacion-calc";

const ESTADO: Record<EstadoMetodo, { txt: string; cls: string }> = {
  ok: { txt: "✓ Verifica", cls: "text-success" },
  no: { txt: "✗ No verifica", cls: "text-danger" },
  "no-aplica": { txt: "No aplica", cls: "text-text-muted" },
  pendiente: { txt: "Pendiente", cls: "text-text-muted" },
};

function MetodoCard({ m }: { m: MetodoResult }) {
  const e = ESTADO[m.estado];
  const dim = m.estado === "pendiente" || m.estado === "no-aplica";
  return (
    <div
      className={`bg-surface rounded-xl border border-border p-4 ${dim ? "opacity-60" : ""}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs text-text-muted uppercase tracking-wider font-semibold">
          {m.nombre}
        </span>
        <span className={`text-sm font-bold ${e.cls}`}>{e.txt}</span>
      </div>
      {m.nota && <p className="mt-2 text-xs text-text-muted">{m.nota}</p>}

      {m.valores.length > 0 && (
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-2">
          {m.valores.map((v) => (
            <div key={v.label} className="bg-surface-alt rounded-lg p-2">
              <span className="text-xs text-text-muted">{v.label}</span>
              <p className="text-sm font-bold">{v.valor}</p>
            </div>
          ))}
        </div>
      )}

      {m.chequeos.length > 0 && (
        <table className="mt-3 w-full text-sm">
          <tbody>
            {m.chequeos.map((c) => (
              <tr key={c.label} className="border-t border-border">
                <td className="py-1.5 pr-2">{c.label}</td>
                <td className="py-1.5 pr-2 text-right whitespace-nowrap">
                  {c.valor} / {c.limite}
                </td>
                <td
                  className={`py-1.5 text-right font-bold whitespace-nowrap ${c.ok ? "text-success" : "text-danger"}`}
                >
                  {Number.isFinite(c.ratio) ? c.ratio.toFixed(2) : "—"}{" "}
                  {c.ok ? "✓" : "✗"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {m.steps.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-text-muted">
            Ver cuentas
          </summary>
          <pre className="mt-2 p-3 bg-surface-alt rounded-lg text-xs text-text-muted font-mono whitespace-pre-wrap overflow-x-auto">
            {m.steps.join("\n")}
          </pre>
        </details>
      )}
    </div>
  );
}

function FundacionBlock({ r }: { r: FundacionResult }) {
  const c = r.cargas;
  const f = r.input;
  const arrOk = !r.arrancamiento || r.arrancamiento.estado === "ok";
  const evaluado = r.metodos.some(
    (m) => m.estado === "ok" || m.estado === "no",
  );
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">{c.nombre}</h3>
        <span
          className={`text-sm font-bold ${r.verifica ? "text-success" : evaluado ? "text-danger" : "text-text-muted"}`}
        >
          {r.verifica
            ? r.arrancamiento
              ? "✓ Verifica (arrancamiento + al menos un método)"
              : "✓ Verifica (al menos un método)"
            : !arrOk
              ? "✗ No verifica al arrancamiento"
              : evaluado
                ? "✗ Ningún método verifica"
                : "Sin método aplicable"}
        </span>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        <Dato label="N servicio" kN={c.N_kN} u="kN" />
        <Dato label="V servicio" kN={c.V_kN} u="kN" />
        <Dato label="M terreno" kN={c.M_kNm} u="kN·m" />
        <Dato label="G bloque" t={r.pesos.Gb} />
        <Dato label="G suelo colab." t={r.pesos.Gs} />
        <Dato label="N total fondo" t={r.pesos.Nt} />
      </div>
      <p className="text-xs text-text-muted">
        Bloque {f.A} × {f.B} × {f.H} m (A en dirección del viento) · σ adm
        accidental = {r.sigmaAdmAcc.toFixed(2)} kg/cm²
      </p>
      {r.aviso && <p className="text-sm text-danger">{r.aviso}</p>}
      {r.arrancamiento && <MetodoCard m={r.arrancamiento} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {r.metodos.map((m) => (
          <MetodoCard key={m.id} m={m} />
        ))}
      </div>

      <details>
        <summary className="cursor-pointer text-xs text-text-muted">
          Cargas y pesos — cuentas
        </summary>
        <pre className="mt-2 p-3 bg-surface-alt rounded-lg text-xs text-text-muted font-mono whitespace-pre-wrap overflow-x-auto">
          {[...c.detalle, "", ...stepsPesos(f, c)].join("\n")}
        </pre>
      </details>
    </div>
  );
}

function Dato({
  label,
  kN,
  t,
  u = "kN",
}: {
  label: string;
  kN?: number;
  t?: number;
  u?: string;
}) {
  const vkN = kN ?? (t ?? 0) * KN_POR_T;
  const vt = t ?? (kN ?? 0) / KN_POR_T;
  const ut = u === "kN·m" ? "t·m" : "t";
  return (
    <div className="bg-surface-alt rounded-lg p-3">
      <span className="text-xs text-text-muted">{label}</span>
      <p className="text-sm font-bold">
        {vt.toFixed(2)} {ut}
      </p>
      <span className="text-xs text-text-muted">
        {vkN.toFixed(1)} {u}
      </span>
    </div>
  );
}

/** Sección de resultados "Fundación" para la pantalla de Carteles. */
export default function FundacionResults({
  state,
  result,
}: {
  state: CartelGeomState;
  result: CartelResult;
}) {
  const items = calcFundacionesCartel(state, result);
  return (
    <section className="bg-surface rounded-xl border border-border p-5">
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-text-muted uppercase tracking-wider">
          Fundación — muerto de hormigón (cargas de servicio)
        </h2>
      </div>
      <div className="flex flex-col gap-6">
        {items.map((r) => (
          <FundacionBlock key={r.cargas.id} r={r} />
        ))}
      </div>
    </section>
  );
}
