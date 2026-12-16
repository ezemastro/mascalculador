import { useMemo } from "react";
import { DecimalInput } from "@mascalculador/shared";
import {
  detallarViga,
  resumenAcero,
  type BarraUbicada,
  type DetalleInput,
  type DetalleViga,
  type Posicion,
  type SeccionDetalle,
} from "../lib/viga-detalle";

const TXT = "var(--color-text)";
const MUTED = "var(--color-text-muted)";
const FONDO = "var(--color-surface-alt)";
const ACERO = "var(--color-primary)";

const num = (v: number, d = 2) =>
  v.toLocaleString("es-AR", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
const cm = (mm: number) =>
  (mm / 10).toLocaleString("es-AR", {
    maximumFractionDigits: 1,
    useGrouping: false,
  });

/** "Estribos tramo 1", "Estribos tramo 2" → "Estribos tramo 1, 2". */
function ubicaciones(lista: string[]): string {
  const grupos = new Map<string, string[]>();
  for (const u of lista) {
    const k = u.lastIndexOf(" ");
    const g = u.slice(0, k);
    grupos.set(g, [...(grupos.get(g) ?? []), u.slice(k + 1)]);
  }
  return [...grupos].map(([g, n]) => `${g} ${n.join(", ")}`).join(" · ");
}

/** Número de posición dentro de un círculo. */
function Marca({ x, y, n }: { x: number; y: number; n: number }) {
  return (
    <g>
      <circle
        cx={x}
        cy={y}
        r={9}
        fill="none"
        stroke={ACERO}
        strokeWidth={1.2}
      />
      <text
        x={x}
        y={y + 3.8}
        textAnchor="middle"
        fontSize={11}
        fontWeight={700}
        fill={ACERO}
      >
        {n}
      </text>
    </g>
  );
}

/** Alzado de la viga con las barras desplegadas arriba y abajo. */
function Alzado({ det, h }: { det: DetalleViga; h: number }) {
  const W = 1100;
  const M = 30;
  const esc = (W - 2 * M) / (det.x1 - det.x0);
  const X = (mm: number) => M + (mm - det.x0) * esc;
  const FILA = 36;

  const rotulo = (b: BarraUbicada) =>
    `${b.cant} Ø${b.diam}  L = ${num(b.largo / 1000)} m`;
  // Ubica cada barra en la primera fila donde no se pisa con otra.
  const enFilas = (barras: BarraUbicada[]) => {
    const ocupado: [number, number][][] = [];
    return barras.map((b) => {
      const a = X(b.x0);
      const z = X(b.x1);
      const ancho = rotulo(b).length * 6.4 + 26;
      const medio = Math.min(
        Math.max((a + z) / 2, M + ancho / 2),
        W - M - ancho / 2,
      );
      const ini = Math.min(a, medio - ancho / 2) - 6;
      const fin = Math.max(z, medio + ancho / 2) + 6;
      let fila = 0;
      while (ocupado[fila]?.some(([p, q]) => ini < q && fin > p)) fila++;
      (ocupado[fila] ??= []).push([ini, fin]);
      return { b, a, z, medio, ancho, fila };
    });
  };
  const sup = enFilas([
    ...det.barras.filter((b) => b.tipo === "apoyo"),
    ...det.barras.filter((b) => b.tipo === "percha"),
  ]);
  const inf = enFilas(det.barras.filter((b) => b.tipo === "inf"));
  const nSup = Math.max(0, ...sup.map((s) => s.fila + 1));
  const nInf = Math.max(0, ...inf.map((s) => s.fila + 1));

  const yViga = 14 + nSup * FILA + 8;
  const hViga = Math.min(Math.max(h * esc, 46), 110);
  const yInf = yViga + hViga + 42;
  const yCotas = yInf + nInf * FILA + 18;
  const H = yCotas + 44;

  const dibujar = (
    { b, a, z, medio, ancho }: (typeof sup)[number],
    y: number,
    dir: 1 | -1,
  ) => {
    const g = 11 * dir;
    return (
      <g key={`${b.tipo}-${b.pos}-${b.x0}`}>
        <path
          d={`${b.ganchoIzq ? `M${a},${y + g} L${a},${y}` : `M${a},${y}`} L${z},${y}${b.ganchoDer ? ` L${z},${y + g}` : ""}`}
          fill="none"
          stroke={ACERO}
          strokeWidth={2.2}
          strokeLinejoin="round"
        />
        <Marca x={medio - ancho / 2 + 10} y={y - 11} n={b.pos} />
        <text x={medio - ancho / 2 + 24} y={y - 7} fontSize={12} fill={TXT}>
          {rotulo(b)}
        </text>
      </g>
    );
  };

  const libres = det.ejes.map((e, j) => ({
    izq: X(e - det.anchos[j] / 2),
    der: X(e + det.anchos[j] / 2),
  }));

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full min-w-[640px] print:min-w-0"
      role="img"
      aria-label="Alzado de la viga con sus armaduras"
    >
      {sup.map((s) => dibujar(s, yViga - 14 - (nSup - 1 - s.fila) * FILA, 1))}

      {/* Apoyos */}
      {det.ejes.map((_, j) =>
        det.anchos[j] > 0 ? (
          <g key={`ap-${j}`}>
            <rect
              x={libres[j].izq}
              y={yViga + hViga}
              width={libres[j].der - libres[j].izq}
              height={22}
              fill={FONDO}
              stroke={MUTED}
            />
            <text
              x={(libres[j].izq + libres[j].der) / 2}
              y={yViga + hViga + 16}
              textAnchor="middle"
              fontSize={12}
              fontWeight={700}
              fill={TXT}
            >
              {j + 1}
            </text>
          </g>
        ) : null,
      )}
      <rect
        x={M}
        y={yViga}
        width={W - 2 * M}
        height={hViga}
        fill={FONDO}
        stroke={TXT}
        strokeWidth={1.3}
      />
      {det.estribos.map((e, i) => {
        if (!e) return null;
        const paso = e.cant > 1 ? (e.x1 - e.x0) / (e.cant - 1) : 0;
        return (
          <g key={`e-${i}`}>
            {Array.from({ length: e.cant }, (_, k) => (
              <line
                key={k}
                x1={X(e.x0 + k * paso)}
                x2={X(e.x0 + k * paso)}
                y1={yViga + 5}
                y2={yViga + hViga - 5}
                stroke={MUTED}
                strokeWidth={0.8}
              />
            ))}
          </g>
        );
      })}
      {det.estribos.map((e, i) => {
        if (!e) return null;
        const medio = (X(e.x0) + X(e.x1)) / 2;
        const t = `${e.cant} Ø${e.diam} c/${cm(e.sep)}`;
        const ancho = t.length * 6.6 + 24;
        return (
          <g key={`er-${i}`}>
            <Marca x={medio - ancho / 2 + 9} y={yViga + hViga + 14} n={e.pos} />
            <text
              x={medio - ancho / 2 + 23}
              y={yViga + hViga + 18}
              fontSize={12}
              fill={TXT}
            >
              {t}
            </text>
          </g>
        );
      })}

      {inf.map((s) => dibujar(s, yInf + 14 + s.fila * FILA, -1))}

      {/* Cotas: anchos de apoyo y luces libres (cm) */}
      <line
        x1={M}
        x2={W - M}
        y1={yCotas + 14}
        y2={yCotas + 14}
        stroke={MUTED}
        strokeWidth={0.8}
      />
      {[...new Set([M, ...libres.flatMap((l) => [l.izq, l.der]), W - M])].map(
        (x) => (
          <line
            key={x}
            x1={x}
            x2={x}
            y1={yCotas + 9}
            y2={yCotas + 19}
            stroke={MUTED}
          />
        ),
      )}
      {det.ejes.slice(1).map((e, i) => {
        const a = det.ejes[i] + det.anchos[i] / 2;
        const z = e - det.anchos[i + 1] / 2;
        return (
          <text
            key={`ln-${i}`}
            x={X((a + z) / 2)}
            y={yCotas + 9}
            textAnchor="middle"
            fontSize={12}
            fill={TXT}
          >
            {cm(z - a)}
          </text>
        );
      })}
      {det.ejes.map((e, j) =>
        det.anchos[j] > 0 ? (
          <text
            key={`c-${j}`}
            x={X(e)}
            y={yCotas + 31}
            textAnchor="middle"
            fontSize={11}
            fill={MUTED}
          >
            {cm(det.anchos[j])}
          </text>
        ) : null,
      )}
    </svg>
  );
}

/** Corte transversal con las barras en su lugar. */
function Corte({
  s,
  bw,
  h,
  rec,
}: {
  s: SeccionDetalle;
  bw: number;
  h: number;
  rec: number;
}) {
  const k = 120 / Math.max(h, bw * 0.9);
  const w = bw * k;
  const hh = h * k;
  const ox = (170 - w) / 2;
  const oy = 8;
  const de = s.estribo?.diam ?? 0;
  const interno = rec + de;

  // Barras de mayor a menor, repartidas por capas; las esquinas van primero
  // con la percha (arriba) o con la propia barra inferior.
  const puntos = (
    barras: number[],
    capas: number[],
    arriba: boolean,
  ): { x: number; y: number; r: number }[] => {
    const out: { x: number; y: number; r: number }[] = [];
    const dMax = Math.max(0, ...barras);
    let idx = 0;
    capas.forEach((n, c) => {
      const fila = barras.slice(idx, idx + n);
      idx += n;
      // En la primera capa superior, dos perchas a las esquinas.
      const orden =
        arriba && c === 0 && n > 2
          ? [fila[0], ...fila.slice(2), fila[1]]
          : fila;
      const prof = interno + c * (dMax + 25);
      orden.forEach((db, q) => {
        const x0 = interno + db / 2;
        const x =
          n === 1
            ? c === 0
              ? bw / 2
              : x0
            : x0 + (q * (bw - 2 * x0)) / (n - 1);
        const y = prof + db / 2;
        out.push({
          x: x * k,
          y: (arriba ? y : h - y) * k,
          r: Math.max((db / 2) * k, 1.6),
        });
      });
    });
    return out;
  };
  const sup = s.sup.flatMap((b) => Array<number>(b.cant).fill(b.diam));
  const inf = Array<number>(s.inf.cant).fill(s.inf.diam);
  const ramas = s.estribo ? Math.max(0, s.estribo.ramas - 2) : 0;
  const r0 = rec * k;

  return (
    <figure className="flex flex-col items-center gap-1 break-inside-avoid">
      <svg
        viewBox={`0 0 170 ${hh + 26}`}
        width={170}
        role="img"
        aria-label={`Corte ${s.titulo}`}
      >
        <g transform={`translate(${ox},${oy})`}>
          <rect
            width={w}
            height={hh}
            fill={FONDO}
            stroke={TXT}
            strokeWidth={1.3}
          />
          {s.estribo && (
            <rect
              x={r0}
              y={r0}
              width={w - 2 * r0}
              height={hh - 2 * r0}
              rx={4}
              fill="none"
              stroke={MUTED}
              strokeWidth={1.4}
            />
          )}
          {Array.from({ length: ramas }, (_, q) => {
            const x = r0 + ((q + 1) * (w - 2 * r0)) / (ramas + 1);
            return (
              <line
                key={q}
                x1={x}
                x2={x}
                y1={r0}
                y2={hh - r0}
                stroke={MUTED}
                strokeWidth={1.2}
              />
            );
          })}
          {[
            ...puntos(sup, s.supCapas, true),
            ...puntos(inf, s.inf.capas, false),
          ].map((p, q) => (
            <circle key={q} cx={p.x} cy={p.y} r={p.r} fill={ACERO} />
          ))}
          <text
            x={w / 2}
            y={hh + 14}
            textAnchor="middle"
            fontSize={11}
            fill={MUTED}
          >
            {cm(bw)}
          </text>
          <text x={w + 5} y={hh / 2 + 4} fontSize={11} fill={MUTED}>
            {cm(h)}
          </text>
        </g>
      </svg>
      <figcaption className="text-center text-xs text-text-muted">
        <strong className="block text-text">{s.titulo}</strong>
        Sup.:{" "}
        {s.sup
          .filter((b) => b.cant > 0)
          .map((b) => `${b.cant} Ø${b.diam}`)
          .join(" + ") || "—"}
        <br />
        Inf.: {s.inf.cant > 0 ? `${s.inf.cant} Ø${s.inf.diam}` : "—"}
        {s.estribo && (
          <>
            <br />
            Estr. Ø{s.estribo.diam} c/{cm(s.estribo.sep)}
          </>
        )}
      </figcaption>
    </figure>
  );
}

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
  const L = p.forma !== "recta";
  const U = p.forma === "U";
  return (
    <svg
      viewBox="0 0 170 40"
      width={170}
      role="img"
      aria-label={`Barra ${p.forma}, ${cm(p.a)} cm`}
    >
      <path
        d={`${L ? "M30,8 L30,24" : "M30,24"} L140,24${U ? " L140,8" : ""}`}
        {...linea}
      />
      <text x={85} y={37} textAnchor="middle" {...t}>
        {cm(p.a)}
      </text>
      {L && (
        <text x={26} y={19} textAnchor="end" {...t}>
          {cm(p.b)}
        </text>
      )}
      {U && (
        <text x={144} y={19} {...t}>
          {cm(p.b)}
        </text>
      )}
    </svg>
  );
}

export interface DetalleOpciones {
  /** Recubrimiento libre al estribo (mm); sin valor usa el de la viga, hasta 30. */
  rec?: number;
  /** Cantidad de vigas iguales. */
  iguales?: number;
}

/** Imprime solo el detallado y la planilla (ver index.css). */
function imprimirDetalle() {
  document.body.classList.add("printing-detalle");
  window.addEventListener(
    "afterprint",
    () => document.body.classList.remove("printing-detalle"),
    { once: true },
  );
  window.print();
}

/** Detallado de la viga: alzado, cortes y planilla de doblado. */
export default function VigaDetalle({
  nombre,
  datos,
  opciones,
  onOpciones,
}: {
  nombre: string | null;
  datos: Omit<DetalleInput, "rec">;
  opciones: DetalleOpciones;
  onOpciones: (o: DetalleOpciones) => void;
}) {
  // El recubrimiento de la viga es al eje de las barras (d = h − rec): si es
  // mayor a 3 cm no se usa como recubrimiento libre del estribo.
  const rec = opciones.rec ?? Math.min(datos.cover, 30);
  const iguales = opciones.iguales ?? 1;
  const det = useMemo(() => detallarViga({ ...datos, rec }), [datos, rec]);
  const resumen = useMemo(
    () => resumenAcero(det.posiciones, iguales),
    [det, iguales],
  );
  const kgPos = (p: Posicion) => {
    const r = resumen.find((q) => q.diam === p.diam);
    return r && r.metros > 0
      ? (r.kg / r.metros) * ((p.cant * iguales * p.largo) / 1000)
      : 0;
  };
  const th = "py-2 px-2 font-semibold";
  const td = "py-1.5 px-2 text-right tabular-nums";

  return (
    <div className="detalle-viga flex flex-col gap-6 print:block">
      <section className="bg-surface rounded-xl border border-border p-5 print:break-before-page print:mb-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="section-title">
            Detallado de la viga{nombre ? ` ${nombre}` : ""} — {cm(datos.bw)}×
            {cm(datos.h)} cm
          </h2>
          <button
            type="button"
            onClick={imprimirDetalle}
            className="rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-semibold text-text-muted transition-colors hover:bg-surface-alt hover:text-text"
          >
            Imprimir detalle y planilla
          </button>
        </div>
        <div className="flex flex-wrap gap-4 items-end mb-4">
          <label className="flex flex-col gap-1">
            <span className="text-xs text-text-muted">
              Recubrimiento al estribo (cm)
            </span>
            <DecimalInput
              value={rec / 10}
              onChange={(v) =>
                onOpciones({
                  ...opciones,
                  rec: Math.min(Math.max(v * 10, 10), datos.bw / 4),
                })
              }
              className="w-24"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-text-muted">Vigas iguales</span>
            <DecimalInput
              value={iguales}
              onChange={(v) =>
                onOpciones({
                  ...opciones,
                  iguales: Math.min(Math.max(Math.round(v), 1), 999),
                })
              }
              className="w-24"
            />
          </label>
        </div>

        {det.avisos.length > 0 && (
          <ul className="detalle-avisos mb-4 rounded-lg bg-warning/10 p-3 text-sm text-warning space-y-1">
            {det.avisos.map((a) => (
              <li key={a}>⚠ {a}</li>
            ))}
          </ul>
        )}

        <div className="overflow-x-auto">
          <Alzado det={det} h={datos.h} />
        </div>
        <p className="text-xs text-text-muted mt-1 mb-4">
          Medidas en cm, sin escala vertical. El número en círculo es la
          posición en la planilla de doblado.
        </p>
        <div className="flex flex-wrap gap-4">
          {det.secciones.map((s) => (
            <Corte key={s.titulo} s={s} bw={datos.bw} h={datos.h} rec={rec} />
          ))}
        </div>
      </section>

      <section className="bg-surface rounded-xl border border-border p-5 print:break-before-page">
        <h2 className="section-title mb-3">
          Planilla de doblado{nombre ? ` ${nombre}` : ""}
          {iguales > 1 ? ` — ${iguales} vigas iguales` : ""}
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse">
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
              {det.posiciones.map((p) => (
                <tr
                  key={p.pos}
                  className="border-b border-border/60 break-inside-avoid"
                >
                  <td className="py-1.5 px-2 font-bold text-primary">
                    {p.pos}
                  </td>
                  <td className="py-1.5 px-2">
                    {ubicaciones(p.ubicacion)}
                    {p.empalmes > 0 && (
                      <span className="block text-xs text-text-muted">
                        {p.empalmes} empalme{p.empalmes > 1 ? "s" : ""} de{" "}
                        {cm(p.lapso)} cm incluido{p.empalmes > 1 ? "s" : ""}
                      </span>
                    )}
                  </td>
                  <td className={td}>{p.diam}</td>
                  <td className="py-1.5 px-2">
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

        <h3 className="text-sm font-semibold mt-5 mb-2">
          Resumen por diámetro
        </h3>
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
                  <td className="py-1.5 px-2">{r.diam}</td>
                  <td className={td}>{num(r.metros)}</td>
                  <td className={td}>{num(r.kg, 1)}</td>
                  <td className={td}>{r.barras12}</td>
                </tr>
              ))}
              <tr className="font-bold text-primary">
                <td className="py-1.5 px-2">Total</td>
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
        <p className="text-xs text-text-muted mt-3">
          Medidas exteriores de la barra; el largo de corte descuenta los
          dobleces. Ganchos a 90° con cola de 12·Ø y diámetro de doblado 6·Ø;
          estribos con ganchos a 135°, cola de 10·Ø y diámetro de doblado 4·Ø.
          Barras superiores de apoyo hasta el momento nulo de la envolvente más
          el mayor entre d, 12·Ø y ln/16 (CIRSOC 201-05, cap. 12). Sin barras
          dobladas a 45°: el corte lo toman los estribos.
        </p>
      </section>
    </div>
  );
}
