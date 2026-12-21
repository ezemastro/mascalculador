import { useMemo } from "react";
import { kgPerM } from "../lib/computo";
import { resumenAcero, type Posicion } from "../lib/viga-detalle";
import { cm, num, ubicaciones } from "../lib/viga-dibujo";

const TXT = "var(--color-text)";

/** Croquis de la forma con sus medidas exteriores en cm. */
function Croquis({ p }: { p: Posicion }) {
  const linea = {
    fill: "none",
    stroke: TXT,
    strokeWidth: 1.8,
    strokeLinejoin: "round" as const,
  };
  const t = { fontSize: 11, fill: TXT };
  if (p.forma === "estribo")
    return (
      <svg
        viewBox="0 0 170 66"
        width={170}
        role="img"
        aria-label={`Estribo ${cm(p.a)} por ${cm(p.b)} cm`}
      >
        <rect x={62} y={5} width={40} height={44} rx={3} {...linea} />
        <path d="M64,5 L75,15 M62,8 L73,18" {...linea} strokeWidth={1.4} />
        <text x={82} y={62} textAnchor="middle" {...t}>
          {cm(p.a)}
        </text>
        <text x={108} y={31} {...t}>
          {cm(p.b)}
        </text>
      </svg>
    );
  if (p.forma === "gancho")
    return (
      <svg
        viewBox="0 0 170 60"
        width={170}
        role="img"
        aria-label={`Rama con ganchos, ${cm(p.b)} cm`}
      >
        <path d="M92,15 Q82,2 82,14 L82,46 Q82,58 92,45" {...linea} />
        <text x={100} y={34} {...t}>
          {cm(p.b)}
        </text>
      </svg>
    );
  if (p.forma === "levantada" && p.tramos) {
    const [t0, c0, m, c1, t1] = p.tramos;
    const ini = t0 > 0 ? "M6,14 L42,14 L56,28" : "M24,28";
    const fin = t1 > 0 ? "L114,28 L128,14 L164,14" : "L146,28";
    const medio = ((t0 > 0 ? 56 : 24) + (t1 > 0 ? 114 : 146)) / 2;
    return (
      <svg
        viewBox="0 0 170 42"
        width={170}
        role="img"
        aria-label={`Barra levantada, ${cm(p.a)} cm`}
      >
        <path d={`${ini} ${fin}`} {...linea} />
        <text x={medio} y={40} textAnchor="middle" {...t}>
          {cm(m)}
        </text>
        {t0 > 0 && (
          <>
            <text x={24} y={10} textAnchor="middle" {...t}>
              {cm(t0)}
            </text>
            <text x={44} y={30} textAnchor="end" {...t}>
              {cm(c0)}
            </text>
          </>
        )}
        {t1 > 0 && (
          <>
            <text x={146} y={10} textAnchor="middle" {...t}>
              {cm(t1)}
            </text>
            <text x={126} y={30} {...t}>
              {cm(c1)}
            </text>
          </>
        )}
      </svg>
    );
  }
  // Mismo sentido que en el alzado: inferiores con ganchos hacia arriba,
  // superiores hacia abajo, y cada gancho en su extremo.
  const y = p.haciaArriba ? 24 : 16;
  const yg = p.haciaArriba ? 8 : 32;
  return (
    <svg
      viewBox="0 0 170 40"
      width={170}
      role="img"
      aria-label={`Barra ${p.forma}, ${cm(p.a)} cm`}
    >
      <path
        d={`${p.ganchoIzq ? `M30,${yg} L30,${y}` : `M30,${y}`} L140,${y}${p.ganchoDer ? ` L140,${yg}` : ""}`}
        {...linea}
      />
      <text x={85} y={p.haciaArriba ? 37 : 11} textAnchor="middle" {...t}>
        {cm(p.a)}
      </text>
      {p.ganchoIzq && (
        <text x={26} y={p.haciaArriba ? 19 : 28} textAnchor="end" {...t}>
          {cm(p.b)}
        </text>
      )}
      {p.ganchoDer && (
        <text x={144} y={p.haciaArriba ? 19 : 28} {...t}>
          {cm(p.b)}
        </text>
      )}
    </svg>
  );
}

/** Planilla de doblado con croquis, pesos y resumen por diámetro. */
export default function PlanillaDoblado({
  titulo,
  plural,
  iguales,
  posiciones,
  nota,
}: {
  titulo: string;
  plural: string;
  iguales: number;
  posiciones: Posicion[];
  nota: string;
}) {
  const resumen = useMemo(
    () => resumenAcero(posiciones, iguales),
    [posiciones, iguales],
  );
  const kgPos = (p: Posicion) =>
    kgPerM(p.diam) * ((p.cant * iguales * p.largo) / 1000);
  const th = "py-2 px-2 font-semibold";
  const td = "py-1.5 px-2 print:py-0.5 text-right tabular-nums";

  return (
    <section className="bg-surface rounded-xl border border-border p-5 print:break-before-page">
      <h2 className="section-title mb-3">
        Planilla de doblado {titulo}
        {iguales > 1 ? ` — ${iguales} ${plural} iguales` : ""}
      </h2>
      <div className="overflow-x-auto">
        <table
          className={`w-full text-sm border-collapse ${posiciones.length > 11 ? "print:text-xs print:[&_svg]:w-[140px]" : ""}`}
        >
          <thead>
            <tr className="border-b border-border text-xs text-text-muted">
              <th className={`${th} text-left`}>Pos.</th>
              <th className={`${th} text-left`}>Ubicación</th>
              <th className={`${th} text-right`}>Ø (mm)</th>
              <th className={`${th} text-center`}>Forma (cm)</th>
              <th className={`${th} text-right`}>Cantidad</th>
              <th className={`${th} text-right`}>Largo de corte (m)</th>
              <th className={`${th} text-right`}>Largo total (m)</th>
              <th className={`${th} text-right`}>Peso (kg)</th>
            </tr>
          </thead>
          <tbody>
            {posiciones.map((p) => (
              <tr
                key={p.pos}
                className="border-b border-border/60 break-inside-avoid"
              >
                <td className="py-1.5 px-2 print:py-0.5 font-bold text-primary">
                  {p.pos}
                </td>
                <td className="py-1.5 px-2 print:py-0.5">
                  {ubicaciones(p.ubicacion)}
                  {p.empalmes > 0 && (
                    <span className="block text-xs text-text-muted">
                      {p.empalmes} empalme{p.empalmes > 1 ? "s" : ""} de{" "}
                      {cm(p.lapso)} cm incluido{p.empalmes > 1 ? "s" : ""}
                    </span>
                  )}
                </td>
                <td className={td}>{p.diam}</td>
                <td className="py-1.5 px-2 print:py-0.5">
                  <div className="flex justify-center">
                    <Croquis p={p} />
                  </div>
                </td>
                <td className={td}>{p.cant * iguales}</td>
                <td className={td}>{num(p.largo / 1000)}</td>
                <td className={td}>
                  {num((p.cant * iguales * p.largo) / 1000)}
                </td>
                <td className={td}>{num(kgPos(p), 1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="text-sm font-semibold mt-5 mb-2">Resumen por diámetro</h3>
      <div className="overflow-x-auto">
        <table className="w-full max-w-xl text-sm border-collapse">
          <thead>
            <tr className="border-b border-border text-xs text-text-muted">
              <th className={`${th} text-left`}>Ø (mm)</th>
              <th className={`${th} text-right`}>Largo total (m)</th>
              <th className={`${th} text-right`}>Peso (kg)</th>
              <th className={`${th} text-right`}>Barras de 12 m</th>
            </tr>
          </thead>
          <tbody>
            {resumen.map((r) => (
              <tr key={r.diam} className="border-b border-border/60">
                <td className="py-1.5 px-2 print:py-0.5">{r.diam}</td>
                <td className={td}>{num(r.metros)}</td>
                <td className={td}>{num(r.kg, 1)}</td>
                <td className={td}>{r.barras12}</td>
              </tr>
            ))}
            <tr className="font-bold text-primary">
              <td className="py-1.5 px-2 print:py-0.5">Total</td>
              <td className={td} />
              <td className={td}>
                {num(
                  resumen.reduce((a, r) => a + r.kg, 0),
                  1,
                )}
              </td>
              <td className={td} />
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-xs text-text-muted mt-3">{nota}</p>
    </section>
  );
}
