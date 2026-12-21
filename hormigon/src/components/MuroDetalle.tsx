import { useMemo } from "react";
import { DecimalInput, type DetalleMuroOpciones } from "@mascalculador/shared";
import {
  detallarMuro,
  dibujarMuroCorte,
  dibujarMuroPlanta,
  dibujarMuroTramo,
  NOTA_MURO,
  type MuroDetalleInput,
} from "../lib/muro-detalle";
import { exportarDetalle } from "../lib/exportar-detalle";
import { cm } from "../lib/viga-dibujo";
import Campo from "./Campo";
import DetalleMarco from "./DetalleMarco";
import DibujoSvg from "./DibujoSvg";
import PlanillaDoblado from "./PlanillaDoblado";

const acotar = (v: number, min: number, max: number) =>
  Math.min(Math.max(v, min), max);

/** Detallado de un muro o submuración: corte típico, tramo y planilla. */
export default function MuroDetalle({
  nombre,
  datos,
  opciones,
  onOpciones,
}: {
  nombre: string | null;
  datos: MuroDetalleInput;
  opciones: DetalleMuroOpciones;
  onOpciones: (o: DetalleMuroOpciones) => void;
}) {
  const clave = JSON.stringify(datos);
  const { p, det, corte, tramo, planta } = useMemo(() => {
    const p = JSON.parse(clave) as MuroDetalleInput;
    const det = detallarMuro(p);
    return {
      p,
      det,
      corte: dibujarMuroCorte(p, det, "CORTE TÍPICO"),
      tramo: dibujarMuroTramo(p, det),
      planta: dibujarMuroPlanta(p, det),
    };
  }, [clave]);
  const tipo = p.submuracion ? "Submuración" : "Muro";
  const metros = (p.largo / 1000).toLocaleString("es-AR");
  const titulo = `${tipo}${nombre ? ` ${nombre}` : ""} - tramo de ${metros} m`;
  const cambiar = (o: Partial<DetalleMuroOpciones>) =>
    onOpciones({ ...opciones, ...o });
  const avisos =
    opciones.largo === undefined && !p.submuracion
      ? [
          `La planilla está armada para ${metros} m de largo. Poné el largo real: cambian las cantidades.`,
          ...det.avisos,
        ]
      : det.avisos;

  return (
    <DetalleMarco
      titulo={`Detallado ${p.submuracion ? "de la submuración" : "del muro"}${nombre ? ` ${nombre}` : ""}`}
      avisos={avisos}
      onExportar={() =>
        exportarDetalle(
          `${tipo} ${nombre ?? ""}`,
          [
            dibujarMuroCorte(p, det, titulo, 7),
            dibujarMuroTramo(p, det, 7),
            dibujarMuroPlanta(p, det, 3),
          ],
          {
            titulo,
            plural: "tramos",
            iguales: 1,
            posiciones: det.posiciones,
            nota: NOTA_MURO,
          },
        )
      }
      opciones={
        <>
          <Campo label="Largo total (m)">
            <DecimalInput
              value={p.largo / 1000}
              onChange={(v) => cambiar({ largo: acotar(v * 1000, 1000, 5e5) })}
              className="w-24"
            />
          </Campo>
          {p.submuracion && (
            <>
              <Campo label="Ancho de batache (cm, 0 = corrido)">
                <DecimalInput
                  value={p.batache / 10}
                  onChange={(v) =>
                    cambiar({ batache: v > 0 ? acotar(v * 10, 500, 12000) : 0 })
                  }
                  className="w-24"
                />
              </Campo>
              <Campo label="Barras verticales">
                <select
                  value={opciones.porEtapas === false ? "corridas" : "etapas"}
                  onChange={(e) =>
                    cambiar({ porEtapas: e.target.value === "etapas" })
                  }
                >
                  <option value="etapas">Empalmadas en cada etapa</option>
                  <option value="corridas">Corridas en toda la altura</option>
                </select>
              </Campo>
            </>
          )}
        </>
      }
      planilla={
        <PlanillaDoblado
          titulo={`${nombre ?? ""} — ${metros} m de largo`}
          plural="tramos"
          iguales={1}
          posiciones={det.posiciones}
          nota={NOTA_MURO}
        />
      }
    >
      <div className="grid gap-6 items-center sm:grid-cols-[2fr_1fr] print:grid-cols-[2fr_1fr]">
        <DibujoSvg
          dibujo={corte}
          titulo="Corte típico"
          className="mx-auto w-full max-h-[900px] print:max-h-[14cm]"
        />
        <DibujoSvg
          dibujo={tramo}
          titulo="Tramo visto de frente"
          className="mx-auto w-full max-h-[900px] print:max-h-[14cm]"
        />
      </div>
      <DibujoSvg
        dibujo={planta}
        titulo="Corte horizontal del tabique"
        className="mx-auto mt-6 w-full max-w-[720px] print:max-h-[5cm]"
      />
      <p className="text-xs text-text-muted mt-2">
        Medidas en cm. Dibujo ilustrativo de un tramo: la separación y los
        largos valen para todo el muro
        {p.submuracion
          ? `, y las barras de cada faja de anclajes van en las dos caras`
          : ""}
        . Recubrimiento: {cm(p.rec)} cm en el tabique y {cm(p.recZ)} cm en la
        zapata. El número en círculo es la posición en la planilla.
      </p>
    </DetalleMarco>
  );
}
