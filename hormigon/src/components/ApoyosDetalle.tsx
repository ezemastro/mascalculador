import { useMemo } from "react";
import { aEspacio } from "../lib/dibujo";
import { Espacio } from "../lib/dxf";
import {
  detallarApoyos,
  dibujarApoyo,
  type ApoyoInput,
} from "../lib/losa-detalle";
import { armarDxf, descargarDxf } from "../lib/planilla-dxf";
import DetalleMarco from "./DetalleMarco";
import DibujoSvg from "./DibujoSvg";
import PlanillaDoblado from "./PlanillaDoblado";

const NOTA =
  "Solo la armadura adicional de los apoyos; las barras levantadas y las de voladizos están en la planilla de cada losa. Las barras entran 1/3 de la mayor luz libre en cada losa y se atan a una repartición (por ejemplo Ø6 c/25) que no está incluida.";

/** Detallado de la armadura adicional de todos los apoyos de la obra. */
export default function ApoyosDetalle({
  apoyos,
  fallas,
}: {
  apoyos: ApoyoInput[];
  fallas: string[];
}) {
  const det = useMemo(() => detallarApoyos(apoyos), [apoyos]);
  const exportar = () => {
    const e = new Espacio();
    let dy = 0;
    for (const a of det.apoyos) {
      const d = dibujarApoyo(a, 5);
      const [, y0, , y1] = d.extension();
      aEspacio(d, e, dy - y1);
      dy -= y1 - y0 + 40;
    }
    descargarDxf(
      "Apoyos de losas",
      armarDxf(e, {
        titulo: "Apoyos de losas",
        plural: "juegos",
        iguales: 1,
        posiciones: det.posiciones,
        nota: NOTA,
      }),
    );
  };
  return (
    <DetalleMarco
      titulo="Detallado de la armadura de apoyo"
      avisos={[...fallas, ...det.avisos]}
      onExportar={exportar}
      planilla={
        <PlanillaDoblado
          titulo="— Apoyos de losas"
          plural="juegos"
          iguales={1}
          posiciones={det.posiciones}
          nota={NOTA}
        />
      }
    >
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2 print:grid-cols-1">
        {det.apoyos.map((a) => (
          <div
            key={a.input.nombre}
            className="overflow-x-auto break-inside-avoid"
          >
            <DibujoSvg dibujo={dibujarApoyo(a)} titulo={a.input.nombre} />
          </div>
        ))}
      </div>
      <p className="text-xs text-text-muted mt-2">
        Medidas en cm. En los apoyos de bordes superior e inferior, la losa de
        abajo en planta se dibuja a la izquierda.
      </p>
    </DetalleMarco>
  );
}
