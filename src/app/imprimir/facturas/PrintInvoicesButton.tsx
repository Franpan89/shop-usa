'use client';

/** Abre el diálogo de impresión del navegador: ahí también se elige "Guardar como PDF" (el nombre sugerido es el título de la página). */
export default function PrintInvoicesButton() {
  return (
    <button type="button" className="btn" onClick={() => window.print()}>
      🖨️ Imprimir / Guardar PDF
    </button>
  );
}
