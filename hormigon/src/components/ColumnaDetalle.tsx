import { useMemo, type ReactNode } from "react";
import { DecimalInput } from "@mascalculador/shared";
import { aEspacio } from "../lib/dibujo";
import {
  detallarColumna,
  dibujarColumnaAlzado,
  dibujarColumnaSeccion,
  H_VIGA_DEF,
  NOTA_COLUMNA,
  REC_COLUMNA,
  type ColumnaDetalleInput,
  type DetalleColumnaOpciones,
  type TipoEmpalme,
} from "../lib/columna-detalle";
import { armarDxf, descargarDxf } from "../lib/planilla-dxf";
import { cm } from "../lib/viga-dibujo";
import DetalleMarco from "./DetalleMarco";
import DibujoSvg from "./DibujoSvg";
import PlanillaDoblado from "./PlanillaDoblado";

function Campo({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs text-text-muted">{label}</span>
      {children}
    </label>
  );
}

const acotar = (v: number, min: number, max: number) =>
  Math.min(Math.max(v, min), max);

/** Detallado de una columna: alzado, corte y planilla de doblado. */
export default function ColumnaDetalle({
  nombre,
  datos,
  opciones,
  onOpciones,
}: {
  nombre: string | null;
  datos: Omit<
    ColumnaDetalleInput,
    "rec" | "hViga" | "ultimoPiso" | "vigas4" | "empalme"
  >;
  opciones: DetalleColumnaOpciones;
  onOpciones: (o: DetalleColumnaOpciones) => void;
}) {
  const iguales = opciones.iguales ?? 1;
  const p: ColumnaDetalleInput = {
    ...datos,
    rec: opciones.rec ?? REC_COLUMNA,
    hViga: opciones.hViga ?? H_VIGA_DEF,
    ultimoPiso: opciones.ultimoPiso ?? false,
    vigas4: opciones.vigas4 ?? false,
    empalme: opciones.empalme ?? "auto",
  };
  const clave = JSON.stringify(p);
  const titulo = `Columna${nombre ? ` ${nombre}` : ""} - ${cm(p.cx)}x${cm(p.cy)} cm`;
  const { det, alzado, seccion } = useMemo(() => {
    const q = JSON.parse(clave) as ColumnaDetalleInput;
    const det = detallarColumna(q);
    return {
      det,
      alzado: dibujarColumnaAlzado(q, det, "ALZADO"),
      seccion: dibujarColumnaSeccion(q, det),
    };
  }, [clave]);
  const avisos =
    opciones.hViga === undefined
      ? [
          `Se supuso una viga de ${cm(H_VIGA_DEF)} cm arriba de la columna. Poné la altura real: cambia el largo de las barras.`,
          ...det.avisos,
        ]
      : det.avisos;
  const cambiar = (o: Partial<DetalleColumnaOpciones>) =>
    onOpciones({ ...opciones, ...o });

  function exportar() {
    const a = dibujarColumnaAlzado(p, det, titulo, 10);
    const s = dibujarColumnaSeccion(p, det, 5);
    const e = aEspacio(a);
    aEspacio(s, e, a.extension()[1] - s.extension()[3] - 40);
    descargarDxf(
      `Columna ${nombre ?? ""}`,
      armarDxf(e, {
        titulo,
        plural: "columnas",
        iguales,
        posiciones: det.posiciones,
        nota: NOTA_COLUMNA,
      }),
    );
  }

  return (
    <DetalleMarco
      titulo={`Detallado de la columna${nombre ? ` ${nombre}` : ""}`}
      avisos={avisos}
      onExportar={exportar}
      opciones={
        <>
          <Campo label="Viga o losa de arriba (cm)">
            <DecimalInput
              value={p.hViga / 10}
              onChange={(v) => cambiar({ hViga: acotar(v * 10, 80, 2000) })}
              className="w-24"
            />
          </Campo>
          <Campo label="Arriba">
            <select
              value={p.ultimoPiso ? "ultimo" : "sigue"}
              onChange={(e) =>
                cambiar({ ultimoPiso: e.target.value === "ultimo" })
              }
            >
              <option value="sigue">Sigue la columna</option>
              <option value="ultimo">Último piso</option>
            </select>
          </Campo>
          <Campo label="Empalme">
            <select
              value={p.empalme}
              onChange={(e) =>
                cambiar({ empalme: e.target.value as TipoEmpalme })
              }
            >
              <option value="auto">
                Automático ({det.traccion ? "tracción" : "compresión"})
              </option>
              <option value="compresion">Compresión</option>
              <option value="traccion">Tracción, Clase B</option>
            </select>
          </Campo>
          <Campo label="Vigas en el nudo">
            <select
              value={p.vigas4 ? "4" : "menos"}
              onChange={(e) => cambiar({ vigas4: e.target.value === "4" })}
            >
              <option value="menos">Menos de 4 lados</option>
              <option value="4">En los 4 lados</option>
            </select>
          </Campo>
          <Campo label="Recubrimiento (cm)">
            <DecimalInput
              value={p.rec / 10}
              onChange={(v) => cambiar({ rec: acotar(v * 10, 15, 70) })}
              className="w-24"
            />
          </Campo>
          <Campo label="Columnas iguales">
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
          plural="columnas"
          iguales={iguales}
          posiciones={det.posiciones}
          nota={NOTA_COLUMNA}
        />
      }
    >
      <div className="grid gap-6 items-center sm:grid-cols-[3fr_2fr] print:grid-cols-[3fr_2fr]">
        <DibujoSvg
          dibujo={alzado}
          titulo="Alzado de la columna"
          className="mx-auto w-full max-h-[900px] print:max-h-[17cm]"
        />
        <DibujoSvg
          dibujo={seccion}
          titulo="Corte de la columna"
          className="mx-auto w-full max-h-[460px] print:max-h-[12cm]"
        />
      </div>
      <p className="text-xs text-text-muted mt-2">
        Medidas en cm. En el alzado, las líneas finas son las esperas que vienen
        de abajo
        {p.ultimoPiso ? "" : " y las barras de la columna que sigue"}; a la
        derecha, cada barra suelta. El número en círculo es la posición en la
        planilla.
      </p>
    </DetalleMarco>
  );
}
