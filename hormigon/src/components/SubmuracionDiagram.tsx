// Dibujos de la submuración anclada: corte del tabique con el diagrama de
// empujes, anclajes y losas; y diagramas de momento / corte vs profundidad.
// La profundidad crece hacia abajo; el suelo queda a la izquierda.
import type { Diagrama, FilaAnclaje } from "../lib/submuracion-calc";

const C = {
  text: "var(--color-text)",
  muted: "var(--color-text-muted)",
  border: "var(--color-border)",
  primary: "var(--color-primary)",
  brand: "var(--color-brand)",
  danger: "var(--color-danger)",
  success: "var(--color-success)",
  warning: "var(--color-warning)",
};

function fmt(n: number, d = 1) {
  return Number.isFinite(n) ? n.toFixed(d) : "—";
}

/** Corte: tabique, suelo, diagrama de presiones, filas de anclajes y losas. */
export function SubmuracionSketch({
  H,
  anclajes,
  losas,
  diag,
  modo,
  excavacion,
  activos,
  maxW = 380,
}: {
  H: number;
  anclajes: FilaAnclaje[];
  losas: number[];
  diag: Diagrama | null;
  modo: "provisorio" | "definitivo";
  /** Profundidad excavada a mostrar (por defecto H). */
  excavacion?: number;
  /** Cantidad de filas tensadas en la etapa (por defecto, todas las que están por encima del fondo). */
  activos?: number;
  maxW?: number;
}) {
  const W = 380,
    Ht = 360,
    top = 24,
    bot = 24;
  const sc = (Ht - top - bot) / Math.max(H, 0.1);
  const y = (z: number) => top + z * sc;
  const xWall = 210,
    tWall = 10;
  const pressW = 120;
  // Muestreo del diagrama
  let pMax = 0;
  const pts: [number, number][] = [];
  if (diag) {
    const zs = new Set<number>([0, H, ...diag.quiebres]);
    for (let i = 0; i <= 60; i++) zs.add((H * i) / 60);
    const zz = [...zs].filter((z) => z >= 0 && z <= H).sort((a, b) => a - b);
    for (const z of zz) {
      const pl = z > 0 ? diag.pIzq(z) : diag.p(z);
      const pr = z < H ? diag.p(z) : diag.pIzq(z);
      pts.push([z, pl]);
      if (Math.abs(pr - pl) > 1e-9) pts.push([z, pr]);
      pMax = Math.max(pMax, Math.abs(pl), Math.abs(pr));
    }
  }
  const px = (p: number) => xWall - (pMax > 0 ? (p / pMax) * pressW : 0);
  const exc = excavacion ?? H;
  const poly =
    pts.length > 1
      ? [
          `${xWall},${y(0)}`,
          ...pts.map(([z, p]) => `${px(p)},${y(z)}`),
          `${xWall},${y(H)}`,
        ].join(" ")
      : "";
  // Rótulos de presión en quiebres
  const rotulos: { z: number; p: number }[] = [];
  if (diag) {
    const zs = [0, ...diag.quiebres, H].sort((a, b) => a - b);
    for (const z of zs) {
      for (const p of [z > 0 ? diag.pIzq(z) : NaN, z < H ? diag.p(z) : NaN]) {
        if (!Number.isFinite(p)) continue;
        if (rotulos.some((r) => Math.abs(r.z - z) < 1e-6 && Math.abs(r.p - p) < 0.05)) continue;
        rotulos.push({ z, p });
      }
    }
  }
  return (
    <svg
      width="100%"
      viewBox={`0 0 ${W} ${Ht}`}
      className="mx-auto block"
      style={{ maxWidth: maxW }}
      role="img"
      aria-label={`Corte del tabique, estado ${modo}`}
    >
      {/* Terreno natural */}
      <line x1={10} y1={y(0)} x2={xWall} y2={y(0)} stroke={C.muted} strokeWidth={1.5} />
      {/* Excavación */}
      <line x1={xWall + tWall} y1={y(exc)} x2={W - 10} y2={y(exc)} stroke={C.muted} strokeWidth={1.5} strokeDasharray="5 3" />
      <text x={W - 12} y={y(exc) - 4} textAnchor="end" fontSize={10} fill={C.muted}>
        fondo {fmt(exc, 2)} m
      </text>
      {/* Diagrama de empujes */}
      {poly && (
        <polygon points={poly} fill={C.brand} fillOpacity={0.15} stroke={C.brand} strokeWidth={1.2} />
      )}
      {rotulos.map((r, i) => (
        <text
          key={i}
          x={px(r.p) - 3}
          y={Math.min(Math.max(y(r.z) + (r.z === 0 ? 10 : -3), 12), Ht - 4)}
          textAnchor="end"
          fontSize={9}
          fill={C.brand}
        >
          {fmt(r.p, 1)}
        </text>
      ))}
      {/* Tabique */}
      <rect x={xWall} y={y(0)} width={tWall} height={y(H) - y(0)} fill={C.border} stroke={C.text} strokeWidth={1} />
      {/* Anclajes (solo provisorio) */}
      {modo === "provisorio" &&
        anclajes.map((a, i) => {
          if (a.z > exc + 1e-9) return null;
          if (activos !== undefined && i >= activos) return null;
          const len = 150;
          const ang = (a.alpha * Math.PI) / 180;
          const x2 = xWall - len * Math.cos(ang);
          const y2 = y(a.z) + len * Math.sin(ang);
          return (
            <g key={i}>
              <line x1={xWall + tWall + 6} y1={y(a.z)} x2={x2} y2={y2} stroke={C.primary} strokeWidth={1.8} />
              <line x1={x2 + 40 * Math.cos(ang)} y1={y2 - 40 * Math.sin(ang)} x2={x2} y2={y2} stroke={C.primary} strokeWidth={5} strokeLinecap="round" />
              <rect x={xWall + tWall} y={y(a.z) - 6} width={5} height={12} fill={C.primary} />
              <text x={xWall + tWall + 10} y={y(a.z) + 4} fontSize={10} fill={C.primary}>
                F{i + 1} · {fmt(a.z, 2)} m · {fmt(a.alpha, 0)}°
              </text>
            </g>
          );
        })}
      {/* Losas (solo definitivo) */}
      {modo === "definitivo" &&
        losas.map((z, i) => (
          <g key={i}>
            <rect x={xWall + tWall} y={y(z) - 3} width={80} height={6} fill={C.success} fillOpacity={0.6} />
            <text x={xWall + tWall + 84} y={y(z) + 4} fontSize={10} fill={C.success}>
              L{i + 1} · {fmt(z, 2)} m
            </text>
          </g>
        ))}
      {/* Pie / base */}
      <rect x={xWall - 6} y={y(H)} width={tWall + 26} height={8} fill={C.muted} fillOpacity={0.5} />
      <text x={10} y={14} fontSize={10} fill={C.muted}>
        Empuje (kN/m²) — suelo
      </text>
    </svg>
  );
}

/** Diagrama de M o V en función de la profundidad (z hacia abajo). */
export function EsfuerzoDiagram({
  H,
  curvas,
  unidad,
  titulo,
  marcas = [],
  nota,
  maxW = 300,
}: {
  H: number;
  curvas: { z: number[]; v: number[]; color: string; fill?: boolean }[];
  unidad: string;
  titulo: string;
  marcas?: { z: number; label: string }[];
  nota?: string;
  maxW?: number;
}) {
  const W = 300,
    Ht = 360,
    top = 24,
    bot = 24,
    x0 = 165,
    half = 100;
  const sc = (Ht - top - bot) / Math.max(H, 0.1);
  const y = (z: number) => top + z * sc;
  let vMax = 1e-9;
  for (const c of curvas) for (const v of c.v) vMax = Math.max(vMax, Math.abs(v));
  const x = (v: number) => x0 + (v / vMax) * half;
  // Extremos para rotular
  const etiquetas: { z: number; v: number; color: string }[] = [];
  for (const c of curvas) {
    let iMax = -1,
      iMin = -1;
    c.v.forEach((v, i) => {
      if (iMax < 0 || v > c.v[iMax]) iMax = i;
      if (iMin < 0 || v < c.v[iMin]) iMin = i;
    });
    if (iMax >= 0 && c.v[iMax] > vMax * 0.02) etiquetas.push({ z: c.z[iMax], v: c.v[iMax], color: c.color });
    if (iMin >= 0 && c.v[iMin] < -vMax * 0.02) etiquetas.push({ z: c.z[iMin], v: c.v[iMin], color: c.color });
  }
  return (
    <svg width="100%" viewBox={`0 0 ${W} ${Ht}`} className="mx-auto block" style={{ maxWidth: maxW }} role="img" aria-label={titulo}>
      <text x={W / 2} y={14} textAnchor="middle" fontSize={11} fill={C.text} fontWeight={600}>
        {titulo}
      </text>
      <line x1={x0} y1={y(0)} x2={x0} y2={y(H)} stroke={C.muted} strokeWidth={1} />
      {marcas.map((m, i) => (
        <g key={i}>
          <line x1={x0 - 6} y1={y(m.z)} x2={x0 + 6} y2={y(m.z)} stroke={C.muted} />
          <text x={4} y={y(m.z) + 3} fontSize={9} fill={C.muted}>
            {m.label}
          </text>
        </g>
      ))}
      {curvas.map((c, k) => {
        const d = c.z.map((z, i) => `${i === 0 ? "M" : "L"}${x(c.v[i]).toFixed(1)},${y(z).toFixed(1)}`).join(" ");
        const last = c.z.length - 1;
        return (
          <g key={k}>
            {c.fill !== false && last > 0 && (
              <path d={`M${x0},${y(c.z[0])} ${d.replace(/^M/, "L")} L${x0},${y(c.z[last])} Z`} fill={c.color} fillOpacity={0.15} />
            )}
            <path d={d} fill="none" stroke={c.color} strokeWidth={1.6} />
          </g>
        );
      })}
      {etiquetas.map((e, i) => (
        <text
          key={i}
          x={x(e.v) + (e.v >= 0 ? 4 : -4)}
          y={Math.min(Math.max(y(e.z) + 3, 24), Ht - 6)}
          textAnchor={e.v >= 0 ? "start" : "end"}
          fontSize={10}
          fill={e.color}
          fontWeight={600}
        >
          {fmt(e.v, 1)}
        </text>
      ))}
      <text x={W - 4} y={Ht - 6} textAnchor="end" fontSize={9} fill={C.muted}>
        {unidad}
        {nota ? ` · ${nota}` : ""}
      </text>
    </svg>
  );
}
