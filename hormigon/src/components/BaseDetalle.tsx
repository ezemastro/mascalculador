import { useMemo } from "react";
import { DecimalInput, type DetalleBaseOpciones } from "@mascalculador/shared";
import {
  detallarBase,
  dibujarBaseCorte,
  dibujarBasePlanta,
  dibujarVigaBase,
  dibujarVigaBaseSeccion,
  nombreViga,
  NOTA_BASE,
  NOTA_VIGA_CABEZAL,
  REC_BASE,
  REC_TRONCO,
  type BaseDetalleInput,
  type VigaBase,
} from "../lib/base-detalle";
import { dibujarColumnaSeccion } from "../lib/columna-detalle";
import { exportarDetalle } from "../lib/exportar-detalle";
import { cm } from "../lib/viga-dibujo";
import Campo from "./Campo";
import DetalleMarco from "./DetalleMarco";
import DibujoSvg from "./DibujoSvg";
import PlanillaDoblado from "./PlanillaDoblado";

const acotar = (v: number, min: number, max: number) =>
  Math.min(Math.max(v, min), max);

/** Detallado de una base: planta, cortes, vigas o tensores y planilla. */
export default function BaseDetalle({
  nombre,
  datos,
  avisosPrevios,
  opciones,
  onOpciones,
}: {
  nombre: string | null;
  datos: Omit<BaseDetalleInput, "rec" | "recTronco" | "empalme" | "vigas"> & {
    vigas: Omit<VigaBase, "vecina">[];
  };
  avisosPrevios: string[];
  opciones: DetalleBaseOpciones;
  onOpciones: (o: DetalleBaseOpciones) => void;
}) {
  const iguales = opciones.iguales ?? 1;
  const vecina = (eje: "X" | "Y") =>
    (eje === "X" ? opciones.vecinaX : opciones.vecinaY) ??
    (eje === "X" ? datos.cx : datos.cy);
  const clave = JSON.stringify({
    ...datos,
    vigas: datos.vigas.map((v) => ({ ...v, vecina: vecina(v.eje) })),
    rec: opciones.rec ?? REC_BASE,
    recTronco: opciones.recTronco ?? REC_TRONCO,
    empalme: opciones.empalme ?? "compresion",
  } satisfies BaseDetalleInput);
  const p = useMemo(() => JSON.parse(clave) as BaseDetalleInput, [clave]);
  const det = useMemo(() => detallarBase(p), [p]);
  const solo = !!p.soloViga;
  const elemento = solo ? "Viga de fundación" : "Base";
  const plural = solo ? "vigas" : "bases";
  const nota = solo ? NOTA_VIGA_CABEZAL : NOTA_BASE;
  const titulo = `${elemento}${nombre ? ` ${nombre}` : ""} - ${solo ? `${cm(p.vigas[0].b)}x${cm(p.vigas[0].h)}` : `${cm(p.Lx)}x${cm(p.Ly)}x${cm(p.h)}`} cm`;

  /** Todos los dibujos; con `dxf`, los textos van al tamaño de AutoCAD. */
  const dibujos = useMemo(() => {
    const armar = (dxf: boolean) => {
      const varias = det.vigas.length > 1;
      const [t, ts] = dxf ? [7, 5] : [undefined, undefined];
      return {
        planta: dibujarBasePlanta(p, det, dxf ? titulo : "PLANTA", t),
        cortes: [
          dibujarBaseCorte(p, det, "X", t),
          dibujarBaseCorte(p, det, "Y", t),
        ],
        vigas: det.vigas.map((u) => ({
          alzado: dibujarVigaBase(p, u, nombreViga(u.v, varias), t),
          seccion: dibujarVigaBaseSeccion(p, u, nombreViga(u.v, varias), ts),
        })),
        tronco: det.tronco
          ? dibujarColumnaSeccion(
              det.tronco.p,
              det.tronco.det,
              ts,
              "CORTE TRONCO",
            )
          : null,
      };
    };
    return { pantalla: armar(false), dxf: () => armar(true) };
  }, [p, det, titulo]);
  const D = dibujos.pantalla;

  const cambiar = (o: Partial<DetalleBaseOpciones>) =>
    onOpciones({ ...opciones, ...o });
  const avisos = [
    ...avisosPrevios,
    ...p.vigas
      .filter(
        (v) =>
          (v.eje === "X" ? opciones.vecinaX : opciones.vecinaY) === undefined,
      )
      .map(
        (v) =>
          `Se supuso una columna vecina de ${cm(v.vecina)} cm en la dirección ${v.eje}. Poné el ancho real: cambia el largo de las barras.`,
      ),
    ...det.avisos,
  ];

  function exportar() {
    const x = dibujos.dxf();
    exportarDetalle(
      `${elemento} ${nombre ?? ""}`,
      [
        ...(solo ? [] : [x.planta, ...x.cortes]),
        ...(x.tronco ? [x.tronco] : []),
        ...x.vigas.flatMap((v) => [v.alzado, v.seccion]),
      ],
      { titulo, plural, iguales, posiciones: det.posiciones, nota },
    );
  }

  return (
    <DetalleMarco
      titulo={`Detallado de la ${solo ? "viga" : "base"}${nombre ? ` ${nombre}` : ""}`}
      avisos={avisos}
      onExportar={exportar}
      opciones={
        <>
          <Campo label="Recubrimiento (cm)">
            <DecimalInput
              value={p.rec / 10}
              onChange={(v) => cambiar({ rec: acotar(v * 10, 30, 100) })}
              className="w-24"
            />
          </Campo>
          {!solo && (
            <>
              <Campo label="Recubr. del tronco (cm)">
                <DecimalInput
                  value={p.recTronco / 10}
                  onChange={(v) =>
                    cambiar({ recTronco: acotar(v * 10, 20, 80) })
                  }
                  className="w-24"
                />
              </Campo>
              <Campo label="Empalme con la columna">
                <select
                  value={p.empalme}
                  onChange={(e) =>
                    cambiar({
                      empalme: e.target.value as DetalleBaseOpciones["empalme"],
                    })
                  }
                >
                  <option value="compresion">Compresión</option>
                  <option value="traccion">Tracción, Clase B</option>
                </select>
              </Campo>
            </>
          )}
          {p.vigas.map((v) => (
            <Campo key={v.eje} label={`Columna vecina en ${v.eje} (cm)`}>
              <DecimalInput
                value={v.vecina / 10}
                onChange={(n) =>
                  cambiar({
                    [v.eje === "X" ? "vecinaX" : "vecinaY"]: acotar(
                      n * 10,
                      100,
                      3000,
                    ),
                  })
                }
                className="w-24"
              />
            </Campo>
          ))}
          <Campo label={solo ? "Vigas iguales" : "Bases iguales"}>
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
          plural={plural}
          iguales={iguales}
          posiciones={det.posiciones}
          nota={nota}
        />
      }
    >
      {!solo && (
        <div className="grid gap-6 items-center sm:grid-cols-2 print:grid-cols-2">
          <DibujoSvg
            dibujo={D.planta}
            titulo="Planta de la base"
            className="mx-auto w-full max-h-[560px] print:max-h-[9.5cm]"
          />
          {D.tronco && (
            <DibujoSvg
              dibujo={D.tronco}
              titulo="Corte del tronco"
              className="mx-auto w-full max-h-[380px] print:max-h-[7cm]"
            />
          )}
          {D.cortes.map((c, i) => (
            <DibujoSvg
              key={i}
              dibujo={c}
              titulo={`Corte ${i ? "Y" : "X"} de la base`}
              className="mx-auto w-full max-h-[560px] print:max-h-[9.5cm]"
            />
          ))}
        </div>
      )}
      {D.vigas.map((v, i) => (
        <div
          key={i}
          className={`mt-8 flex flex-col gap-4 break-inside-avoid ${i === 0 && !solo ? "print:break-before-page" : ""}`}
        >
          <div className="overflow-x-auto">
            <DibujoSvg
              dibujo={v.alzado}
              titulo="Alzado de la viga o tensor"
              className="mx-auto w-full min-w-[640px] max-h-[520px] print:min-w-0 print:max-h-[6.4cm]"
            />
          </div>
          <DibujoSvg
            dibujo={v.seccion}
            titulo="Corte de la viga o tensor"
            className="mx-auto w-full max-h-[300px] print:max-h-[4cm]"
          />
        </div>
      ))}
      <p className="text-xs text-text-muted mt-2">
        Medidas en cm. El número en círculo es la posición en la planilla.
        {solo
          ? " El cabezal se dibuja solo como referencia, con la altura de la viga."
          : " Debajo de cada corte está la barra de la parrilla suelta, con sus ganchos si los necesita."}
        {!solo &&
          p.vigas.some((v) => v.clase === "viga") &&
          " Las vigas se dibujan con el fondo al nivel del fondo de la base."}
      </p>
    </DetalleMarco>
  );
}
