import { useMemo, type ReactNode } from "react";
import { DecimalInput } from "@mascalculador/shared";
import { aEspacio } from "../lib/dibujo";
import {
  APOYO_DEF,
  detallarLosa,
  dibujarLosa,
  recLosa,
  NOTA_LOSA,
  type DetalleLosaOpciones,
  type LosaDetalleInput,
} from "../lib/losa-detalle";
import { armarDxf, descargarDxf } from "../lib/planilla-dxf";
import { cm } from "../lib/viga-dibujo";
import DetalleMarco from "./DetalleMarco";
import DibujoSvg from "./DibujoSvg";
import PlanillaDoblado from "./PlanillaDoblado";

function Opcion({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
}): ReactNode {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-text-muted">{label}</span>
      <DecimalInput value={value} onChange={onChange} className="w-24" />
    </label>
  );
}

/** Detallado de una losa: planta, cortes y planilla de doblado. */
export default function LosaDetalle({
  nombre,
  datos,
  cover,
  opciones,
  onOpciones,
}: {
  nombre: string | null;
  datos: Omit<LosaDetalleInput, "rec" | "apoyo">;
  cover: number;
  opciones: DetalleLosaOpciones;
  onOpciones: (o: DetalleLosaOpciones) => void;
}) {
  const rec = recLosa(opciones, cover);
  const apoyo = opciones.apoyo ?? APOYO_DEF;
  const iguales = opciones.iguales ?? 1;
  const titulo = `Losa${nombre ? ` ${nombre}` : ""} - ${datos.lx.toLocaleString("es-AR")}x${datos.ly.toLocaleString("es-AR")} m - h = ${cm(datos.h)} cm`;
  const p = useMemo(() => ({ ...datos, rec, apoyo }), [datos, rec, apoyo]);
  const det = useMemo(() => detallarLosa(p), [p]);
  const dibujo = useMemo(() => dibujarLosa(p, det, titulo), [p, det, titulo]);
  const acotar = (v: number, min: number, max: number) =>
    Math.min(Math.max(v, min), max);

  return (
    <DetalleMarco
      titulo={`Detallado de la losa${nombre ? ` ${nombre}` : ""}`}
      avisos={det.avisos}
      onExportar={() =>
        descargarDxf(
          `Losa ${nombre ?? ""}`,
          armarDxf(aEspacio(dibujarLosa(p, det, titulo, 10)), {
            titulo,
            plural: "losas",
            iguales,
            posiciones: det.posiciones,
            nota: NOTA_LOSA,
          }),
        )
      }
      opciones={
        <>
          <Opcion
            label="Recubrimiento (cm)"
            value={rec / 10}
            onChange={(v) =>
              onOpciones({
                ...opciones,
                rec: acotar(v * 10, 10, datos.h / 4),
              })
            }
          />
          <Opcion
            label="Ancho de apoyos (cm)"
            value={apoyo / 10}
            onChange={(v) =>
              onOpciones({ ...opciones, apoyo: acotar(v * 10, 80, 800) })
            }
          />
          <Opcion
            label="Losas iguales"
            value={iguales}
            onChange={(v) =>
              onOpciones({
                ...opciones,
                iguales: acotar(Math.round(v), 1, 999),
              })
            }
          />
        </>
      }
      planilla={
        <PlanillaDoblado
          titulo={nombre ?? ""}
          plural="losas"
          iguales={iguales}
          posiciones={det.posiciones}
          nota={NOTA_LOSA}
        />
      }
    >
      <div className="overflow-x-auto">
        <DibujoSvg
          dibujo={dibujo}
          titulo="Planta y cortes de la losa"
          className="mx-auto w-full min-w-[640px] max-h-[1100px] print:min-w-0 print:max-h-[20cm]"
        />
      </div>
      <p className="text-xs text-text-muted mt-2">
        Medidas en cm. En la planta las barras están rebatidas: las de Y se leen
        desde la derecha. El número en círculo es la posición en la planilla. La
        armadura adicional de los apoyos está en «Apoyos losas».
      </p>
    </DetalleMarco>
  );
}
