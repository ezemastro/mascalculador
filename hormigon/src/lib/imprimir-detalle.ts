/** Imprime solo el detallado y la planilla (ver index.css). */
export function imprimirDetalle() {
  document.body.classList.add("printing-detalle");
  window.addEventListener(
    "afterprint",
    () => document.body.classList.remove("printing-detalle"),
    { once: true },
  );
  window.print();
}
