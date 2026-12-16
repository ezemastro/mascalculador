import { useMemo } from "react";
import { aEspacio } from "../lib/dibujo";
import { Espacio } from "../lib/dxf";
import {
  detallarApoyos,
  dibujarApoyo,
  dibujarApoyoPlanta,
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
      for (const d of [dibujarApoyoPlanta(a, 10), dibujarApoyo(a, 5)]) {
        const [, y0, , y1] = d.extension();
        aEspacio(d, e, dy - y1);
        dy -= y1 - y0 + 60;
      }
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
            className="flex flex-col gap-4 overflow-x-auto break-inside-avoid"
          >
            <DibujoSvg
              dibujo={dibujarApoyoPlanta(a)}
              titulo={`Planta ${a.input.nombre}`}
              className="mx-auto w-full min-w-[480px] max-h-[640px] print:min-w-0 print:max-h-[13cm]"
            />
            <DibujoSvg
              dibujo={dibujarApoyo(a)}
              titulo={`Corte ${a.input.nombre}`}
              className="mx-auto w-full min-w-[480px] max-h-[360px] print:min-w-0 print:max-h-[7cm]"
            />
          </div>
        ))}
      </div>
      <p className="text-xs text-text-muted mt-2">
        Medidas en cm. En planta, la barra con número es la adicional del apoyo;
        las otras son las que cada losa levanta, rebatidas, y están en la
        planilla de esa losa. En los cortes de apoyos entre una losa de arriba y
        una de abajo, la de abajo está a la izquierda.
      </p>
    </DetalleMarco>
  );
}
