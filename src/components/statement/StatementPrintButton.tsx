'use client';

/** El navegador guarda el documento como PDF desde el diálogo de impresión ("Guardar como PDF"). */
export default function StatementPrintButton({ className = 'btn btn-secondary' }: { className?: string }) {
  return (
    <button type="button" className={`${className} no-print`} onClick={() => window.print()}>
      🖨️ Imprimir / guardar PDF
    </button>
  );
}
