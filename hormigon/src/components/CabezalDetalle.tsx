import { useMemo } from "react";
import {
  DecimalInput,
  type DetalleCabezalOpciones,
} from "@mascalculador/shared";
import {
  datosCabezal,
  detallarCabezal,
  dibujarCabezalCorte,
  dibujarCabezalPlanta,
  dibujarCabezalTransversal,
  NOTA_CABEZAL,
} from "../lib/cabezal-detalle";
import { exportarDetalle } from "../lib/exportar-detalle";
import type { PileCapResult } from "../lib/pilecap-calc";
import { cm } from "../lib/viga-dibujo";
import Campo from "./Campo";
import DetalleMarco from "./DetalleMarco";
import DibujoSvg from "./DibujoSvg";
import PlanillaDoblado from "./PlanillaDoblado";

const acotar = (v: number, min: number, max: number) =>
  Math.min(Math.max(v, min), max);

/** Detallado de un cabezal sobre pilotes: planta, cortes y planilla. */
export default function CabezalDetalle({
  nombre,
  result,
  opciones,
  onOpciones,
}: {
  nombre: string | null;
  result: PileCapResult;
  opciones: DetalleCabezalOpciones;
  onOpciones: (o: DetalleCabezalOpciones) => void;
}) {
  const { p, det, planta, corte, transversal } = useMemo(() => {
    const p = datosCabezal(result, { rec: opciones.rec });
    const det = detallarCabezal(p);
    return {
      p,
      det,
      planta: dibujarCabezalPlanta(p, det, "PLANTA"),
      corte: dibujarCabezalCorte(p, det),
      transversal: dibujarCabezalTransversal(p, det),
    };
  }, [result, opciones.rec]);
  const iguales = opciones.iguales ?? 1;
  const medidas =
    p.tipo === "triangulo"
      ? `triangular, lado ${cm(p.L1)}`
      : `${cm(p.L1)}x${cm(p.L2)}`;
  const titulo = `Cabezal${nombre ? ` ${nombre}` : ""} - ${medidas}, h ${cm(p.h)} cm`;
  const cambiar = (o: Partial<DetalleCabezalOpciones>) =>
    onOpciones({ ...opciones, ...o });

  return (
    <DetalleMarco
      titulo={`Detallado del cabezal${nombre ? ` ${nombre}` : ""}`}
      avisos={det.avisos}
      onExportar={() =>
        exportarDetalle(
          `Cabezal ${nombre ?? ""}`,
          [
            dibujarCabezalPlanta(p, det, titulo, 7),
            dibujarCabezalCorte(p, det, 7),
            dibujarCabezalTransversal(p, det, 7),
          ],
          {
            titulo,
            plural: "cabezales",
            iguales,
            posiciones: det.posiciones,
            nota: NOTA_CABEZAL,
          },
        )
      }
      opciones={
        <>
          <Campo label="Recubrimiento lateral y superior (cm)">
            <DecimalInput
              value={p.rec / 10}
              onChange={(v) => cambiar({ rec: acotar(v * 10, 30, 100) })}
              className="w-24"
            />
          </Campo>
          <Campo label="Cabezales iguales">
            <DecimalInput
              value={iguales}
              onChange={(v) =>
                cambiar({ iguales: acotar(Math.round(v), 1, 999) })
              }
              className="w-24"
            />
          </Campo>
        </>
      }
      planilla={
        <PlanillaDoblado
          titulo={nombre ?? ""}
          plural="cabezales"
          iguales={iguales}
          posiciones={det.posiciones}
          nota={NOTA_CABEZAL}
        />
      }
    >
      <DibujoSvg
        dibujo={planta}
        titulo="Planta del cabezal"
        className="mx-auto w-full max-h-[620px] print:max-h-[10cm]"
      />
      <div className="mt-6 grid gap-6 items-center sm:grid-cols-[3fr_2fr] print:grid-cols-[3fr_2fr]">
        <DibujoSvg
          dibujo={corte}
          titulo="Corte por los pilotes"
          className="mx-auto w-full max-h-[520px] print:max-h-[9cm]"
        />
        <DibujoSvg
          dibujo={transversal}
          titulo="Corte transversal"
          className="mx-auto w-full max-h-[380px] print:max-h-[7cm]"
        />
      </div>
      <p className="text-xs text-text-muted mt-2">
        Medidas en cm. En la planta se dibujan todos los tirantes de la primera
        capa y solo algunas barras de la malla. El número en círculo es la
        posición en la planilla.
      </p>
    </DetalleMarco>
  );
}
