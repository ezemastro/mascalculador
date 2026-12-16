import type { Capa, Dibujo } from "../lib/dibujo";

const TRAZO: Record<Capa, { color: string; ancho: number }> = {
  hormigon: { color: "var(--color-text)", ancho: 1.2 },
  armadura: { color: "var(--color-primary)", ancho: 2 },
  estribos: { color: "var(--color-text-muted)", ancho: 1.4 },
  textos: { color: "var(--color-text)", ancho: 1 },
  cotas: { color: "var(--color-text-muted)", ancho: 0.8 },
};
const ANCLA = { izq: "start", centro: "middle", der: "end" } as const;
/** Alto de mayúscula de la tipografía respecto del tamaño de letra. */
const MAYUSCULA = 0.72;

/** Muestra en pantalla un dibujo técnico (cm, y hacia arriba). */
export default function DibujoSvg({
  dibujo,
  titulo,
  className = "w-full min-w-[640px] print:min-w-0",
}: {
  dibujo: Dibujo;
  titulo: string;
  className?: string;
}) {
  const [x0, y0, x1, y1] = dibujo.extension();
  const m = (x1 - x0) * 0.015;
  return (
    <svg
      viewBox={`${x0 - m} ${-y1 - m} ${x1 - x0 + 2 * m} ${y1 - y0 + 2 * m}`}
      className={className}
      role="img"
      aria-label={titulo}
    >
      {dibujo.trazos.map((q, i) => {
        const { color, ancho } = TRAZO[q.capa];
        if (q.t === "texto")
          return (
            <text
              key={i}
              x={q.x}
              y={-q.y}
              fontSize={q.alto / MAYUSCULA}
              textAnchor={ANCLA[q.al]}
              fill={color}
              transform={
                q.giro ? `rotate(${-q.giro} ${q.x} ${-q.y})` : undefined
              }
            >
              {q.s}
            </text>
          );
        const trazo = {
          stroke: color,
          strokeWidth: ancho,
          vectorEffect: "non-scaling-stroke" as const,
          strokeLinejoin: "round" as const,
        };
        if (q.t === "circulo")
          return (
            <circle
              key={i}
              cx={q.x}
              cy={-q.y}
              r={q.r}
              fill={q.lleno ? color : "none"}
              {...trazo}
            />
          );
        return (
          <path
            key={i}
            d={`M${q.pts.map(([x, y]) => `${x},${-y}`).join(" L")}${q.cerrada ? " Z" : ""}`}
            fill="none"
            {...trazo}
          />
        );
      })}
    </svg>
  );
}
