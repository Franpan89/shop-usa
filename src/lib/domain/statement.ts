/**
 * Reglas puras del estado de cuenta detallado. Todo en centavos enteros.
 */

/**
 * Reparte `total` centavos entre las partes en proporción a `weights` (método del mayor resto).
 * La suma de lo repartido es SIEMPRE `total`: así el tax por producto cuadra con el tax del pedido
 * al centavo, sin el descuadre de redondear cada línea por separado.
 */
export function splitCents(total: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const sum = weights.reduce((s, w) => s + Math.max(0, w), 0);
  if (!(sum > 0) || !(total > 0)) {
    // Sin base de reparto: todo a la primera línea para no perder centavos.
    return weights.map((_, i) => (i === 0 ? Math.max(0, total) : 0));
  }
  const raw = weights.map((w) => (total * Math.max(0, w)) / sum);
  const parts = raw.map((r) => Math.floor(r));
  let rest = total - parts.reduce((s, p) => s + p, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; rest > 0 && k < order.length; k++, rest--) parts[order[k].i] += 1;
  return parts;
}

export interface ProductMoneyInput {
  /** centavos (precio unitario × cantidad) */
  subtotal: number;
  /** los productos cancelados no cargan tax */
  cancelled?: boolean;
}

export interface ProductMoneyRow {
  subtotal: number;
  tax: number;
  total: number;
}

/** Subtotal + tax de cada producto; el tax del pedido se reparte proporcional al subtotal. */
export function productMoneyRows(products: ProductMoneyInput[], orderTaxCents: number): ProductMoneyRow[] {
  const weights = products.map((p) => (p.cancelled ? 0 : p.subtotal));
  const taxes = splitCents(orderTaxCents, weights);
  return products.map((p, i) => {
    const tax = p.cancelled ? 0 : taxes[i];
    return { subtotal: p.subtotal, tax, total: p.subtotal + tax };
  });
}
