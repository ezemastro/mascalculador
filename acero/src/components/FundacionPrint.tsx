import type { CartelResult } from "../lib/cartel-calc";
import {
  KN_POR_T,
  calcFundacionesCartel,
  normalizarFundacion,
  stepsPesos,
  type CartelGeomState,
  type EstadoMetodo,
  type FundacionResult,
  type MetodoResult,
} from "../lib/fundacion-calc";

const ESTADO_TXT: Record<EstadoMetodo, string> = {
  ok: "✓ VERIFICA",
  no: "✗ NO VERIFICA",
  "no-aplica": "NO APLICA",
  pendiente: "PENDIENTE",
};

const td = "p-1 border";
const th = "font-bold p-1 border";

function MetodoTabla({ m }: { m: MetodoResult }) {
  return (
    <div className="mb-3">
      <h4 className="font-bold text-xs mb-1">
        {m.nombre} — {ESTADO_TXT[m.estado]}
      </h4>
      {m.nota && <p className="text-[9px] text-gray-600 mb-1">{m.nota}</p>}
      {m.chequeos.length > 0 && (
        <table className="w-full text-xs mb-1 border border-black">
          <thead>
            <tr className="bg-gray-100">
              <th className={`${th} text-left`}>Verificación</th>
              <th className={`${th} text-right`}>Valor</th>
              <th className={`${th} text-right`}>Límite</th>
              <th className={`${th} text-right w-20`}>Ratio</th>
            </tr>
          </thead>
          <tbody>
            {m.chequeos.map((c) => (
              <tr key={c.label}>
                <td className={td}>{c.label}</td>
                <td className={`${td} text-right font-mono`}>{c.valor}</td>
                <td className={`${td} text-right font-mono`}>{c.limite}</td>
                <td className={`${td} text-right font-mono font-bold`}>
                  {Number.isFinite(c.ratio) ? c.ratio.toFixed(2) : "—"}{" "}
                  {c.ok ? "✓" : "✗"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {m.steps.length > 0 && (
        <pre className="p-2 border border-gray-400 text-[8px] font-mono whitespace-pre-wrap">
          {m.steps.join("\n")}
        </pre>
      )}
    </div>
  );
}

function FundacionItem({ r }: { r: FundacionResult }) {
  const f = r.input;
  const c = r.cargas;
  return (
    <div className="mb-4">
      <h3 className="font-bold text-xs mb-1">{c.nombre}</h3>
      <table className="w-full text-xs mb-2 border border-black">
        <tbody>
          <tr>
            <td className={`${th} w-36`}>Bloque A × B × H</td>
            <td className={td}>
              {f.A} × {f.B} × {f.H} m (A en dirección del viento)
            </td>
            <td className={`${th} w-36`}>N servicio</td>
            <td className={`${td} font-mono`}>
              {(c.N_kN / KN_POR_T).toFixed(2)} t ({c.N_kN.toFixed(1)} kN)
            </td>
          </tr>
          <tr>
            <td className={th}>G bloque / G suelo</td>
            <td className={`${td} font-mono`}>
              {r.pesos.Gb.toFixed(2)} t / {r.pesos.Gs.toFixed(2)} t
            </td>
            <td className={th}>V servicio</td>
            <td className={`${td} font-mono`}>
              {(c.V_kN / KN_POR_T).toFixed(2)} t ({c.V_kN.toFixed(1)} kN)
            </td>
          </tr>
          <tr>
            <td className={th}>N total fondo</td>
            <td className={`${td} font-mono`}>{r.pesos.Nt.toFixed(2)} t</td>
            <td className={th}>M a nivel terreno</td>
            <td className={`${td} font-mono`}>
              {(c.M_kNm / KN_POR_T).toFixed(2)} t·m ({c.M_kNm.toFixed(1)} kN·m)
            </td>
          </tr>
        </tbody>
      </table>
      <pre className="p-2 border border-gray-400 text-[8px] font-mono whitespace-pre-wrap mb-2">
        {[...c.detalle, "", ...stepsPesos(f, c)].join("\n")}
      </pre>

      {r.arrancamiento && <MetodoTabla m={r.arrancamiento} />}
      {r.metodos.map((m) => (
        <MetodoTabla key={m.id} m={m} />
      ))}

      <div
        className={`mb-2 p-2 border-2 rounded text-center font-bold text-sm ${
          r.verifica
            ? "bg-green-100 text-green-800 border-green-300"
            : "bg-red-100 text-red-800 border-red-300"
        }`}
      >
        {c.nombre}:{" "}
        {r.verifica
          ? r.arrancamiento
            ? "✓ VERIFICA (arrancamiento + al menos un método)"
            : "✓ VERIFICA (al menos un método)"
          : "✗ NO VERIFICA"}
      </div>
    </div>
  );
}

/** Sección "Fundación" de la memoria impresa del cartel. */
export default function FundacionPrint({
  numero,
  state,
  result,
}: {
  numero: number;
  state: CartelGeomState;
  result: CartelResult;
}) {
  const f = normalizarFundacion(state.fundacion);
  const items = calcFundacionesCartel(state, result);
  const Cb = f.cbAuto ? 1.2 * f.Ct : f.Cb;
  return (
    <>
      <h2 className="font-bold text-sm mb-1">
        {numero}. FUNDACIÓN — MUERTO DE HORMIGÓN (cargas de servicio)
      </h2>
      <table className="w-full text-xs mb-2 border border-black">
        <tbody>
          <tr>
            <td className={`${th} w-36`}>σ adm permanente</td>
            <td className={`${td} font-mono`}>
              {f.sigmaAdm.toFixed(2)} kg/cm² (+{(f.incrAcc * 100).toFixed(0)}%
              accidental = {(f.sigmaAdm * (1 + f.incrAcc)).toFixed(2)})
            </td>
            <td className={`${th} w-36`}>γ hormigón / γ suelo</td>
            <td className={`${td} font-mono`}>
              {f.gammaH} / {f.gammaS} t/m³
              {f.napa ? " (napa alta: sumergidos)" : ""}
            </td>
          </tr>
          <tr>
            <td className={th}>Ct / Cb</td>
            <td className={`${td} font-mono`}>
              {f.Ct.toFixed(2)} / {Cb.toFixed(2)} kg/cm³
            </td>
            <td className={th}>μ / tierra gravante</td>
            <td className={`${td} font-mono`}>
              {f.mu} / {f.anguloTierra}°
            </td>
          </tr>
        </tbody>
      </table>
      <p className="text-[9px] text-gray-600 mb-2">
        Criterio: la fundación verifica si al menos un método aplicable
        verifica; con tracción, además debe verificar al arrancamiento.
      </p>
      {items.map((r) => (
        <FundacionItem key={r.cargas.id} r={r} />
      ))}
    </>
  );
}
