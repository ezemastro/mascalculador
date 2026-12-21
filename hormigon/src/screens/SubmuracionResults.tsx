// Resultados de la submuración anclada: etapas del provisorio, estado
// definitivo, envolvente de momentos y cortes, y tiro de los anclajes.
import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { MainLayout, PrintButton } from "@mascalculador/shared";
import MuroDetalle from "../components/MuroDetalle";
import { datosSubmuracion } from "../lib/muro-detalle";
import ScreenHeader from "../components/ScreenHeader";
import { EsfuerzoDiagram, SubmuracionSketch } from "../components/SubmuracionDiagram";
import { saveBeam, updateSave } from "../lib/storage";
import { pickObraIfNeeded } from "../components/ObraPicker";
import {
  armarDiagrama,
  calcularSubmuracion,
  KN_PER_T,
  type Etapa,
  type SubmuracionInput,
} from "../lib/submuracion-calc";
import { disenarSubmuracion, type Verif } from "../lib/submuracion-diseno";
import { normalizarDiseno, normalizarBulbo } from "../lib/submuracion-form";
import { calcularBulbos, CORDONES, SUELOS, type ResultadoSistema } from "../lib/submuracion-bulbo";
import { computarSubmuracion, COLA_TESADO } from "../lib/submuracion-computo";
import ComputoSection from "../components/ComputoSection";

interface LocationState {
  input: SubmuracionInput;
  loadedSaveId?: string | null;
  loadedSaveName?: string | null;
}

function fmt(n: number, d = 1): string {
  return Number.isFinite(n) ? n.toFixed(d) : "—";
}

function Card({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-5 shadow-sm">
      <h2 className="section-title mb-4">{title}</h2>
      {children}
    </section>
  );
}

function FilaVerif({ v }: { v: Verif }) {
  return (
    <tr className="border-b border-border/60">
      <td className="py-1.5 pr-3">{v.titulo}</td>
      <td className="py-1.5 pr-3 text-xs text-text-muted">{v.detalle}</td>
      <td className="py-1.5 pr-3">{v.ratio > 0 ? v.ratio.toFixed(2) : "—"}</td>
      <td className={`py-1.5 pr-3 font-semibold ${v.ok ? "text-success" : "text-danger"}`}>{v.ok ? "Verifica" : "No verifica"}</td>
    </tr>
  );
}

function Dato({ label, value, sub }: { label: React.ReactNode; value: string; sub?: React.ReactNode }) {
  return (
    <div className="rounded-lg bg-surface-alt p-3">
      <span className="text-xs text-text-muted">{label}</span>
      <p className="mt-0.5 text-lg font-bold text-primary">{value}</p>
      {sub && <span className="text-xs text-text-muted">{sub}</span>}
    </div>
  );
}

const TIPO: Record<string, string> = {
  anclaje: "Anclaje",
  fondo: "Fondo de excavación",
  losa: "Losa",
  base: "Pie / zapata",
};

export default function SubmuracionResults() {
  const location = useLocation();
  const navigate = useNavigate();
  const loc = location.state as LocationState | null;
  const [input, setInput] = useState(loc?.input ?? null);
  const [savedId, setSavedId] = useState<string | null>(loc?.loadedSaveId ?? null);
  const [savedName, setSavedName] = useState<string | null>(loc?.loadedSaveName ?? null);
  const [etapaSel, setEtapaSel] = useState<string>("env");

  const { r, error } = useMemo(() => {
    if (!input) return { r: null, error: null };
    try {
      return { r: calcularSubmuracion(input), error: null };
    } catch (e: unknown) {
      return { r: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [input]);
  const dis = useMemo(
    () => (input && r ? disenarSubmuracion(input, r, normalizarDiseno(input.diseno)) : null),
    [input, r],
  );
  const [verPasos, setVerPasos] = useState(false);
  const bulbos = useMemo(
    () => (input && r ? calcularBulbos(input, r, normalizarBulbo(input.bulbo)) : null),
    [input, r],
  );
  const [verPasosB, setVerPasosB] = useState(false);
  const comp = useMemo(
    () =>
      input && r && dis && bulbos
        ? computarSubmuracion(input, r, normalizarDiseno(input.diseno), dis, normalizarBulbo(input.bulbo), bulbos)
        : null,
    [input, r, dis, bulbos],
  );

  if (!input || !r) {
    return (
      <MainLayout>
        <div className="flex flex-col items-center gap-4 py-12 text-center">
          <p className="text-text-muted">{error ?? "No hay resultados para mostrar. Completá el formulario primero."}</p>
          <Link to="/submuracion" className="rounded-lg bg-primary px-4 py-1.5 text-white hover:bg-primary-hover">
            Ir al formulario
          </Link>
        </div>
      </MainLayout>
    );
  }

  const H = input.H;
  const etapa: Etapa | null = r.etapas.find((e) => e.id === etapaSel) ?? null;
  const marcas = [
    ...input.anclajes.map((a, i) => ({ z: a.z, label: `F${i + 1}` })),
    ...(etapa?.estado === "definitivo" ? input.losas.map((z, i) => ({ z, label: `L${i + 1}` })) : []),
  ];
  const diagProv = armarDiagrama(input.empProv, 1, input.qProv, input.napaProv, H);
  const diagDef = armarDiagrama(
    input.empDef.length ? input.empDef : input.empProv,
    input.factorDef > 0 ? input.factorDef : 1,
    input.qDef,
    input.napaDef,
    H,
  );

  function handleSave() {
    const data = { input } as Record<string, unknown>;
    if (savedId) {
      updateSave(savedId, data);
      return;
    }
    const name = prompt("Nombre para guardar esta submuración:");
    if (!name) return;
    void (async () => {
      const target = await pickObraIfNeeded();
      if (target === null) return;
      try {
        const saved = saveBeam(name, "submuracion", data, target);
        setSavedId(saved.id);
        setSavedName(name);
      } catch (err: unknown) {
        alert(err instanceof Error ? err.message : "Error al guardar");
      }
    })();
  }

  const tabs = [{ id: "env", label: "Envolvente" }, ...r.etapas.map((e) => ({ id: e.id, label: e.estado === "definitivo" ? "Definitivo" : e.id.endsWith("s") ? `Etapa ${e.id.slice(1, -1)} sin pie` : e.id.endsWith("c") ? `Etapa ${e.id.slice(1, -1)} con pie` : `Etapa ${e.id.slice(1)}` }))];

  return (
    <MainLayout>
      <div className="flex flex-col gap-6">
        <ScreenHeader
          title={<>Submuración anclada — H {fmt(H, 2)} m, {input.anclajes.length} filas de anclajes</>}
          subtitle={<>Momentos y cortes mayorados (γ = {fmt(input.gammaF, 2)}) · reacciones y tiros en servicio</>}
          badge={savedName ? { label: savedName, tone: "saved" } : { label: "Sin guardar", tone: "unsaved" }}
          actions={
            <>
              <PrintButton />
              <button
                type="button"
                onClick={handleSave}
                className="rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover active:translate-y-px dark:text-[#241a10]"
              >
                Guardar
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate("/submuracion", {
                    state: { input, loadedSaveId: savedId, loadedSaveName: savedName },
                  })
                }
                className="rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-semibold text-text-muted transition-colors hover:bg-surface-alt hover:text-text active:translate-y-px"
              >
                ← Volver
              </button>
            </>
          }
        />

        <section className="hidden rounded-xl border border-border bg-surface p-5 print:block">
          <h2 className="section-title mb-3">Datos</h2>
          <div className="grid grid-cols-2 gap-x-8 gap-y-1 text-xs text-text">
            <p>
              Fondo de excavación H = {fmt(H, 2)} m · sobreexcavación {fmt(input.sobreexc, 2)} m · fondo de etapas{" "}
              {input.apoyoFondoEtapas ? "apoyado en el suelo" : "libre"} · γ = {fmt(input.gammaF, 2)}
            </p>
            <p>
              Anclajes:{" "}
              {input.anclajes
                .map((a, i) => `F${i + 1} z ${fmt(a.z, 2)} m, s ${fmt(a.s, 2)} m, ${fmt(a.alpha, 0)}°`)
                .join(" · ")}
            </p>
            <p>
              Empuje provisorio (z m → p kN/m²):{" "}
              {input.empProv.map((p) => `${fmt(p.z, 2)}→${fmt(p.p)}`).join(", ")} · sobrecarga {fmt(input.qProv)} kN/m²
              · napa {input.napaProv === null ? "no" : `${fmt(input.napaProv, 2)} m`}
            </p>
            <p>
              Empuje definitivo:{" "}
              {input.empDef.length
                ? input.empDef.map((p) => `${fmt(p.z, 2)}→${fmt(p.p)}`).join(", ")
                : "igual al provisorio"}{" "}
              × {fmt(input.factorDef, 2)} · sobrecarga {fmt(input.qDef)} kN/m² · napa{" "}
              {input.napaDef === null ? "no" : `${fmt(input.napaDef, 2)} m`} · losas en{" "}
              {input.losas.map((z) => fmt(z, 2)).join(" / ")} m
            </p>
            {(() => {
              const D = normalizarDiseno(input.diseno);
              const B = normalizarBulbo(input.bulbo);
              return (
                <>
                  <p>
                    Tabique e = {fmt(D.e * 100, 0)} cm, rec. {fmt(D.rec, 0)} mm · f&apos;c {fmt(D.fc, 0)} MPa · fy{" "}
                    {fmt(D.fy, 0)} MPa · placa {fmt(D.placa, 0)}×{fmt(D.placa, 0)} cm · faja {fmt(D.fajaH, 2)} m ·
                    carga vertical {fmt(D.Nsup)} kN/m
                  </p>
                  <p>
                    Zapata B = {fmt(D.B, 2)} m × h {fmt(D.Hz, 2)} m · σ adm {fmt(D.sigmaAdm, 2)} kg/cm² · μ {fmt(D.mu, 2)} ·
                    FS desl. {fmt(D.FSdesl, 2)} · largo del tramo {fmt(D.largo, 2)} m
                  </p>
                  <p>
                    Bulbo: perforación Ø {fmt(B.Dd * 100, 0)} cm · FS {fmt(B.FS, 2)} · φ {fmt(B.phi, 0)}° · margen{" "}
                    {fmt(B.margen, 2)} m · cordón {CORDONES[B.cordon].nombre}, {fmt(B.cargaCordon, 1)} t
                  </p>
                  <p>
                    Estratos:{" "}
                    {B.estratos
                      .map(
                        (e) =>
                          `hasta ${fmt(e.hasta, 1)} m ${SUELOS[e.tipo].nombre} N ${e.N} (qs ${fmt(e.qsIGU, 0)}/${fmt(e.qsIRS, 0)} kPa, α ${fmt(e.aIGU, 2)}/${fmt(e.aIRS, 2)})`,
                      )
                      .join(" · ")}
                  </p>
                </>
              );
            })()}
          </div>
        </section>

        {r.avisos.length > 0 && (
          <div className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm text-text">
            <ul className="list-disc space-y-1 pl-5">
              {r.avisos.map((a, i) => (
                <li key={i}>{a}</li>
              ))}
            </ul>
          </div>
        )}

        <Card title="Tiro de los anclajes">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-text-muted">
                  <th className="py-2 pr-3 font-medium">Fila</th>
                  <th className="py-2 pr-3 font-medium">z (m)</th>
                  <th className="py-2 pr-3 font-medium">Reacción máx. (kN/m)</th>
                  <th className="py-2 pr-3 font-medium">Separación (m)</th>
                  <th className="py-2 pr-3 font-medium">Inclinación</th>
                  <th className="py-2 pr-3 font-medium">Tiro (kN)</th>
                  <th className="py-2 pr-3 font-medium">Tiro (t)</th>
                  <th className="py-2 pr-3 font-medium">Adoptado</th>
                  <th className="py-2 pr-3 font-medium">Etapa que manda</th>
                </tr>
              </thead>
              <tbody>
                {r.tiros.map((t) => (
                  <tr key={t.fila} className="border-b border-border/60">
                    <td className="py-2 pr-3 font-semibold">F{t.fila}</td>
                    <td className="py-2 pr-3">{fmt(t.z, 2)}</td>
                    <td className="py-2 pr-3">{fmt(t.R)}</td>
                    <td className="py-2 pr-3">{fmt(t.s, 2)}</td>
                    <td className="py-2 pr-3">{fmt(t.alpha, 0)}°</td>
                    <td className="py-2 pr-3">{fmt(t.T)}</td>
                    <td className="py-2 pr-3">{fmt(t.Tt, 2)}</td>
                    <td className="py-2 pr-3 font-bold text-primary">{t.Tadopt} t</td>
                    <td className="py-2 pr-3 text-xs text-text-muted">{t.etapa}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-text-muted">
            Tiro = reacción × separación ÷ cos α, en servicio (1 t ≈ {KN_PER_T} kN), con la mayor reacción de cada fila
            entre todas las etapas del provisorio. La componente vertical del tiro (T·sen α) baja como carga sobre el
            tabique y la zapata: {r.tiros.map((t) => `F${t.fila} ${fmt(t.Vcomp)} kN`).join(" · ")}.
          </p>
        </Card>

        <Card title="Resumen de solicitaciones (mayoradas)">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Dato
              label="M máx. cara excavación"
              value={`${fmt(r.MposMax.v)} kN·m/m`}
              sub={`z = ${fmt(r.MposMax.z, 2)} m · ${r.MposMax.etapa}`}
            />
            <Dato
              label="M máx. cara suelo"
              value={`${fmt(Math.abs(r.MnegMax.v))} kN·m/m`}
              sub={`z = ${fmt(r.MnegMax.z, 2)} m · ${r.MnegMax.etapa}`}
            />
            <Dato label="Corte máximo" value={`${fmt(r.VMax.v)} kN/m`} sub={`z = ${fmt(r.VMax.z, 2)} m · ${r.VMax.etapa}`} />
            <Dato
              label="Reacción en el pie (servicio)"
              value={`${fmt(Math.max(r.baseProv, r.baseDef))} kN/m`}
              sub={`provisorio ${fmt(r.baseProv)} · definitivo ${fmt(r.baseDef)}`}
            />
          </div>
          <p className="mt-3 text-xs text-text-muted">
            La cara excavación es la cara interior del tabique (tramos entre apoyos); la cara suelo es la que queda contra
            el terreno (sobre los anclajes y las losas).
          </p>
        </Card>

        <Card title="Diagramas">
          <div className="print:hidden">
          <div className="mb-4 flex flex-wrap gap-2">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setEtapaSel(t.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  etapaSel === t.id ? "bg-primary text-white dark:text-[#241a10]" : "border border-border text-text-muted hover:bg-surface-alt"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {etapa ? (
            <>
              <p className="mb-3 text-sm text-text">{etapa.nombre}</p>
              {etapa.aviso && <p className="mb-3 text-xs text-warning">{etapa.aviso}</p>}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <SubmuracionSketch
                  H={H}
                  anclajes={input.anclajes}
                  losas={input.losas}
                  diag={etapa.estado === "definitivo" ? diagDef : diagProv}
                  modo={etapa.estado}
                  excavacion={etapa.L}
                  activos={etapa.apoyos.filter((a) => a.tipo === "anclaje").length}
                  maxW={300}
                />
                <EsfuerzoDiagram
                  H={H}
                  titulo="Momento (kN·m/m)"
                  unidad="mayorado"
                  nota="+ cara excavación / − cara suelo"
                  marcas={marcas}
                  curvas={[{ z: etapa.z, v: etapa.M, color: "var(--color-primary)" }]}
                />
                <EsfuerzoDiagram
                  H={H}
                  titulo="Corte (kN/m)"
                  unidad="mayorado"
                  marcas={marcas}
                  curvas={[{ z: etapa.z, v: etapa.V, color: "var(--color-brand)" }]}
                />
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full max-w-xl text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs text-text-muted">
                      <th className="py-2 pr-3 font-medium">Apoyo</th>
                      <th className="py-2 pr-3 font-medium">z (m)</th>
                      <th className="py-2 pr-3 font-medium">Reacción servicio (kN/m)</th>
                      <th className="py-2 pr-3 font-medium">Mayorada (kN/m)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {etapa.apoyos.map((a, i) => (
                      <tr key={i} className="border-b border-border/60">
                        <td className="py-1.5 pr-3">
                          {TIPO[a.tipo]}
                          {a.tipo === "anclaje" ? ` F${a.idx + 1}` : a.tipo === "losa" ? ` L${a.idx + 1}` : ""}
                        </td>
                        <td className="py-1.5 pr-3">{fmt(a.z, 2)}</td>
                        <td className={`py-1.5 pr-3 ${a.R < 0 ? "text-danger" : ""}`}>{fmt(a.R)}</td>
                        <td className="py-1.5 pr-3">{fmt(a.R * input.gammaF)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <>
              <p className="mb-3 text-sm text-text">
                Envolvente de todas las etapas del provisorio y del estado definitivo.
              </p>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <EsfuerzoDiagram
                  H={H}
                  titulo="Envolvente de momentos (kN·m/m)"
                  unidad="mayorado"
                  nota="+ cara excavación / − cara suelo"
                  marcas={input.anclajes.map((a, i) => ({ z: a.z, label: `F${i + 1}` }))}
                  curvas={[
                    { z: r.envolvente.z, v: r.envolvente.Mpos, color: "var(--color-primary)" },
                    { z: r.envolvente.z, v: r.envolvente.Mneg, color: "var(--color-danger)" },
                  ]}
                  maxW={340}
                />
                <EsfuerzoDiagram
                  H={H}
                  titulo="Envolvente de corte |V| (kN/m)"
                  unidad="mayorado"
                  marcas={input.anclajes.map((a, i) => ({ z: a.z, label: `F${i + 1}` }))}
                  curvas={[{ z: r.envolvente.z, v: r.envolvente.V, color: "var(--color-brand)" }]}
                  maxW={340}
                />
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs text-text-muted">
                      <th className="py-2 pr-3 font-medium">Etapa</th>
                      <th className="py-2 pr-3 font-medium">M+ (kN·m/m)</th>
                      <th className="py-2 pr-3 font-medium">M− (kN·m/m)</th>
                      <th className="py-2 pr-3 font-medium">|V| máx (kN/m)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.etapas.map((e) => (
                      <tr key={e.id} className="border-b border-border/60">
                        <td className="py-1.5 pr-3">{e.nombre}</td>
                        <td className="py-1.5 pr-3">
                          {fmt(e.Mpos)} <span className="text-xs text-text-muted">@ {fmt(e.zMpos, 2)} m</span>
                        </td>
                        <td className="py-1.5 pr-3">
                          {fmt(e.Mneg)} <span className="text-xs text-text-muted">@ {fmt(e.zMneg, 2)} m</span>
                        </td>
                        <td className="py-1.5 pr-3">{fmt(Math.abs(e.Vmax))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          </div>
          <div className="hidden print:block">
            {r.etapas.map((e) => (
              <div key={e.id} className="mb-4 break-inside-avoid">
                <p className="mb-2 text-sm font-semibold text-text">{e.nombre}</p>
                <div className="grid grid-cols-3 gap-2">
                  <SubmuracionSketch
                    H={H}
                    anclajes={input.anclajes}
                    losas={input.losas}
                    diag={e.estado === "definitivo" ? diagDef : diagProv}
                    modo={e.estado}
                    excavacion={e.L}
                    activos={e.apoyos.filter((a) => a.tipo === "anclaje").length}
                    maxW={240}
                  />
                  <EsfuerzoDiagram
                    H={H}
                    titulo="Momento (kN·m/m)"
                    unidad="mayorado"
                    marcas={input.anclajes.map((a, i) => ({ z: a.z, label: `F${i + 1}` }))}
                    curvas={[{ z: e.z, v: e.M, color: "var(--color-primary)" }]}
                    maxW={240}
                  />
                  <EsfuerzoDiagram
                    H={H}
                    titulo="Corte (kN/m)"
                    unidad="mayorado"
                    marcas={input.anclajes.map((a, i) => ({ z: a.z, label: `F${i + 1}` }))}
                    curvas={[{ z: e.z, v: e.V, color: "var(--color-brand)" }]}
                    maxW={240}
                  />
                </div>
                <p className="mt-1 text-xs text-text-muted">
                  Reacciones (servicio, kN/m):{" "}
                  {e.apoyos
                    .map(
                      (a) =>
                        `${a.tipo === "anclaje" ? `F${a.idx + 1}` : a.tipo === "losa" ? `L${a.idx + 1}` : a.tipo === "fondo" ? "fondo" : "pie"} ${fmt(a.R)}`,
                    )
                    .join(" · ")}
                </p>
              </div>
            ))}
            <div className="break-inside-avoid">
              <p className="mb-2 text-sm font-semibold text-text">Envolvente de todas las etapas</p>
              <div className="grid grid-cols-2 gap-2">
                <EsfuerzoDiagram
                  H={H}
                  titulo="Envolvente de momentos (kN·m/m)"
                  unidad="mayorado"
                  nota="+ cara excavación / − cara suelo"
                  marcas={input.anclajes.map((a, i) => ({ z: a.z, label: `F${i + 1}` }))}
                  curvas={[
                    { z: r.envolvente.z, v: r.envolvente.Mpos, color: "var(--color-primary)" },
                    { z: r.envolvente.z, v: r.envolvente.Mneg, color: "var(--color-danger)" },
                  ]}
                  maxW={300}
                />
                <EsfuerzoDiagram
                  H={H}
                  titulo="Envolvente de corte |V| (kN/m)"
                  unidad="mayorado"
                  marcas={input.anclajes.map((a, i) => ({ z: a.z, label: `F${i + 1}` }))}
                  curvas={[{ z: r.envolvente.z, v: r.envolvente.V, color: "var(--color-brand)" }]}
                  maxW={300}
                />
              </div>
            </div>
          </div>
        </Card>

        <Card title="Reacciones del estado definitivo sobre las losas (servicio)">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {r.losas.map((l) => (
              <Dato key={l.idx} label={`Losa L${l.idx + 1} · z = ${fmt(l.z, 2)} m`} value={`${fmt(l.R)} kN/m`} sub="empuje que toma la losa" />
            ))}
            <Dato label={`Pie · z = ${fmt(H, 2)} m`} value={`${fmt(r.baseDef)} kN/m`} />
          </div>
        </Card>

        {dis && (
          <Card title="Dimensionado de hormigón armado">
            {dis.avisos.length > 0 && (
              <div className="mb-4 rounded-lg border border-danger/40 bg-danger/10 p-3 text-sm text-text">
                <ul className="list-disc space-y-1 pl-5">
                  {dis.avisos.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              </div>
            )}
            <h3 className="mb-2 text-sm font-semibold text-text">Armadura del tabique (e = {fmt(normalizarDiseno(input.diseno).e * 100, 0)} cm, d = {fmt(dis.d)} cm)</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Dato
                label="Vertical cara excavación"
                value={`Ø${dis.caraExc.barras.diam} c/${dis.caraExc.barras.sep}`}
                sub={`Mu ${fmt(dis.caraExc.Mu)} kN·m/m · As ${fmt(dis.caraExc.AsReq, 2)} → ${fmt(dis.caraExc.barras.asProv, 2)} cm²/m`}
              />
              <Dato
                label="Vertical cara suelo"
                value={`Ø${dis.caraSuelo.barras.diam} c/${dis.caraSuelo.barras.sep}`}
                sub={`Mu ${fmt(dis.caraSuelo.Mu)} kN·m/m · As ${fmt(dis.caraSuelo.AsReq, 2)} → ${fmt(dis.caraSuelo.barras.asProv, 2)} cm²/m`}
              />
              <Dato
                label="Horizontal (cada cara)"
                value={`Ø${dis.horizontal.diam} c/${dis.horizontal.sep}`}
                sub="mínimo de retracción, fuera de las fajas"
              />
              <Dato
                label="Zapata — transversal inferior"
                value={`Ø${dis.zapata.barras.diam} c/${dis.zapata.barras.sep}`}
                sub={`vuelo ${fmt(dis.zapata.vuelo, 2)} m · Mu ${fmt(dis.zapata.Mu)} kN·m/m`}
              />
            </div>
            <p className="mt-2 text-xs text-text-muted">
              La armadura vertical cubre el momento máximo de toda la envolvente (provisorio y definitivo). Se puede
              reducir por tramos; por ahora se informa la máxima corrida.
            </p>

            <h3 className="mb-2 mt-5 text-sm font-semibold text-text">Fajas horizontales en las filas de anclajes</h3>
            <div className="overflow-x-auto">
              <table className="w-full max-w-2xl text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-text-muted">
                    <th className="py-2 pr-3 font-medium">Fila</th>
                    <th className="py-2 pr-3 font-medium">z (m)</th>
                    <th className="py-2 pr-3 font-medium">Mu = γ·R·s²/10 (kN·m)</th>
                    <th className="py-2 pr-3 font-medium">As por cara (cm²)</th>
                    <th className="py-2 pr-3 font-medium">Barras por cara</th>
                  </tr>
                </thead>
                <tbody>
                  {dis.fajas.map((f) => (
                    <tr key={f.fila} className="border-b border-border/60">
                      <td className="py-1.5 pr-3 font-semibold">F{f.fila}</td>
                      <td className="py-1.5 pr-3">{fmt(f.z, 2)}</td>
                      <td className="py-1.5 pr-3">{fmt(f.Mu)}</td>
                      <td className="py-1.5 pr-3">{fmt(f.AsReq, 2)}</td>
                      <td className="py-1.5 pr-3 font-bold text-primary">
                        {f.nBarras} Ø{f.diam}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-text-muted">
              El tabique lleva el tiro de cada fila de un anclaje al otro como una viga horizontal continua de luz s, en una
              faja de {fmt(normalizarDiseno(input.diseno).fajaH, 2)} m de alto centrada en la fila. Va en las dos caras: la
              cara suelo sobre las placas y la cara excavación entre anclajes.
            </p>

            <h3 className="mb-2 mt-5 text-sm font-semibold text-text">Verificaciones</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-text-muted">
                    <th className="py-2 pr-3 font-medium">Verificación</th>
                    <th className="py-2 pr-3 font-medium">Detalle</th>
                    <th className="py-2 pr-3 font-medium">Demanda / capacidad</th>
                    <th className="py-2 pr-3 font-medium">Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {dis.verificaciones.map((v, i) => (
                    <FilaVerif key={i} v={v} />
                  ))}
                </tbody>
              </table>
            </div>

            <button
              type="button"
              onClick={() => setVerPasos((x) => !x)}
              className="mt-4 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-text-muted hover:bg-surface-alt print:hidden"
            >
              {verPasos ? "Ocultar memoria de cálculo" : "Ver memoria de cálculo"}
            </button>
            <div
              className={`mt-3 overflow-x-auto whitespace-pre-wrap rounded-lg bg-surface-alt p-3 font-mono text-xs leading-relaxed text-text ${verPasos ? "" : "hidden print:block"}`}
            >
              {dis.pasos.join("\n")}
            </div>
          </Card>
        )}

        {bulbos && (
          <Card title="Bulbo de los anclajes — IGU e IRS (Bustamante y Doix)">
            {bulbos.avisos.length > 0 && (
              <div className="mb-4 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-text">
                <ul className="list-disc space-y-1 pl-5">
                  {bulbos.avisos.map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-xs text-text-muted">
                    <th className="py-2 pr-3 font-medium" rowSpan={2}>Fila</th>
                    <th className="py-2 pr-3 font-medium" rowSpan={2}>Tiro adoptado</th>
                    <th className="py-2 pr-3 font-medium" rowSpan={2}>Cordones</th>
                    <th className="py-2 pr-3 font-medium" rowSpan={2}>Largo libre (m)</th>
                    <th className="border-l border-border py-2 pl-3 pr-3 text-center font-semibold" colSpan={3}>IGU</th>
                    <th className="border-l border-border py-2 pl-3 pr-3 text-center font-semibold" colSpan={3}>IRS</th>
                  </tr>
                  <tr className="border-b border-border text-left text-xs text-text-muted">
                    {["IGU", "IRS"].map((k) => (
                      <SubCols key={k} />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {bulbos.filas.map((f) => (
                    <tr key={f.fila} className="border-b border-border/60">
                      <td className="py-1.5 pr-3 font-semibold">F{f.fila}</td>
                      <td className="py-1.5 pr-3">{f.Tt} t</td>
                      <td className="py-1.5 pr-3">
                        {f.toron} {normalizarBulbo(input.bulbo).cordon}
                      </td>
                      <td className="py-1.5 pr-3">{fmt(f.libre, 1)}</td>
                      <CeldasSistema R={f.IGU} />
                      <CeldasSistema R={f.IRS} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-text-muted">
              Capacidad límite del bulbo = Σ π·Ds·qs·largo, con Ds = α·Dd (α según el suelo y el sistema de inyección). El
              bulbo se alarga hasta que su capacidad iguala FS × tiro adoptado y se redondea a 0.5 m. El largo libre deja
              el bulbo detrás de la cuña activa (45° + φ/2 desde el pie) más el margen cargado. El alcance es
              la distancia horizontal desde el tabique hasta el extremo del anclaje: sirve para ver cuánto se mete bajo el
              vecino.
            </p>
            <button
              type="button"
              onClick={() => setVerPasosB((x) => !x)}
              className="mt-4 rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-text-muted hover:bg-surface-alt print:hidden"
            >
              {verPasosB ? "Ocultar memoria del bulbo" : "Ver memoria del bulbo"}
            </button>
            <div
              className={`mt-3 overflow-x-auto whitespace-pre-wrap rounded-lg bg-surface-alt p-3 font-mono text-xs leading-relaxed text-text ${verPasosB ? "" : "hidden print:block"}`}
            >
              {bulbos.pasos.join("\n")}
            </div>
          </Card>
        )}

        {dis && (
          <MuroDetalle
            nombre={savedName}
            datos={datosSubmuracion(input, r, normalizarDiseno(input.diseno), dis, input.detalle ?? {})}
            opciones={input.detalle ?? {}}
            onOpciones={(detalle) => setInput((q) => (q ? { ...q, detalle } : q))}
          />
        )}

        {comp && (
          <>
            <ComputoSection
              computo={comp.computo}
              title={`Cómputo de materiales — tramo de ${fmt(comp.L, 2)} m`}
              note="Verticales de ambas caras de largo H + altura de zapata; horizontales mínimas de ambas caras; fajas de las filas en las dos caras; zapata: transversales y longitudinales de reparto Ø10 c/20."
            />
            <Card title={`Cómputo de anclajes — tramo de ${fmt(comp.L, 2)} m`}>
              <div className="overflow-x-auto">
                <table className="w-full max-w-3xl text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-xs text-text-muted">
                      <th className="py-2 pr-3 font-medium">Fila</th>
                      <th className="py-2 pr-3 font-medium">Cantidad</th>
                      <th className="py-2 pr-3 font-medium">Cordones c/u</th>
                      <th className="py-2 pr-3 font-medium">Largo IGU (m)</th>
                      <th className="py-2 pr-3 font-medium">Largo IRS (m)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comp.anclajes.map((a) => (
                      <tr key={a.fila} className="border-b border-border/60">
                        <td className="py-1.5 pr-3 font-semibold">F{a.fila}</td>
                        <td className="py-1.5 pr-3">{a.cantidad}</td>
                        <td className="py-1.5 pr-3">
                          {a.cordones} {comp.tipoCordon}
                        </td>
                        <td className="py-1.5 pr-3">{fmt(a.largoIGU, 1)}</td>
                        <td className="py-1.5 pr-3">{fmt(a.largoIRS, 1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Dato label="Anclajes (placas)" value={`${comp.totAnclajes}`} sub="cantidad total en el tramo" />
                <Dato
                  label="Perforación"
                  value={`IGU ${fmt(comp.perfIGU, 0)} m`}
                  sub={`IRS ${fmt(comp.perfIRS, 0)} m`}
                />
                <Dato
                  label={`Cordón ${comp.tipoCordon}`}
                  value={`IGU ${fmt(comp.cordonIGU, 0)} m`}
                  sub={`IRS ${fmt(comp.cordonIRS, 0)} m · incluye ${fmt(COLA_TESADO, 1)} m de cola por cordón para tesar`}
                />
              </div>
              <p className="mt-3 text-xs text-text-muted">
                Cantidad por fila = largo del tramo ÷ separación, redondeado hacia arriba. Largo de cada anclaje = libre +
                bulbo, según el sistema de inyección.
              </p>
            </Card>
          </>
        )}



      </div>
    </MainLayout>
  );
}

function SubCols() {
  return (
    <>
      <th className="border-l border-border py-2 pl-3 pr-3 font-medium">Bulbo (m)</th>
      <th className="py-2 pr-3 font-medium">Total (m)</th>
      <th className="py-2 pr-3 font-medium">FS · alcance</th>
    </>
  );
}

function CeldasSistema({ R }: { R: ResultadoSistema }) {
  return (
    <>
      <td className={`border-l border-border py-1.5 pl-3 pr-3 font-bold ${R.ok ? "text-primary" : "text-danger"}`}>
        {R.ok ? fmt(R.Ls, 1) : "> 40"}
      </td>
      <td className="py-1.5 pr-3">{fmt(R.Ltotal, 1)}</td>
      <td className="py-1.5 pr-3 text-xs text-text-muted">
        FS {fmt(R.FSreal, 2)} · {fmt(R.xFin, 1)} m
      </td>
    </>
  );
}
