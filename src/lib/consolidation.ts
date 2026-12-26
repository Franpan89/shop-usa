import 'server-only';
import prisma from '@/lib/prisma';
import { audit, type Db } from '@/lib/tenant';
import { cancelInvoice, createInvoice, reconcileClient } from '@/lib/accounting';
import { billableWeight, shippingCost } from '@/lib/domain/pricing';
import { fromCents, toCents } from '@/lib/domain/money';
import { movedWeight } from '@/lib/domain/reassign';
import { transferOrderCharges } from '@/lib/orderTransfer';

/** Cada cliente tiene como máximo un consolidado abierto; se crea al recibir su primer producto. */
export async function ensureOpenConsolidation(db: Db, tenantId: string, clientId: string) {
  const open = await db.consolidation.findFirst({ where: { clientId, status: 'OPEN' }, orderBy: { createdAt: 'desc' } });
  if (open) return open;
  return db.consolidation.create({ data: { tenantId, clientId } });
}

/**
 * Marca productos como RECIBIDOS e incorpora cada uno al consolidado abierto de su cliente.
 * Los productos nuevos NO reinician la fecha de inicio de la retención.
 */
export async function receiveIntoConsolidation(db: Db, tenantId: string, productIds: string[]) {
  const products = await db.product.findMany({ where: { id: { in: productIds } }, select: { id: true, clientId: true } });
  const byClient = new Map<string, string[]>();
  for (const p of products) {
    if (!byClient.has(p.clientId)) byClient.set(p.clientId, []);
    byClient.get(p.clientId)!.push(p.id);
  }
  const now = new Date();
  for (const [clientId, ids] of byClient) {
    const consolidation = await ensureOpenConsolidation(db, tenantId, clientId);
    await db.product.updateMany({
      where: { id: { in: ids } },
      data: { status: 'RECEIVED', receivedAt: now, consolidationId: consolidation.id },
    });
  }
}

export interface ConsolidationEstimate {
  billableWeight: number;
  pricePerLb: number | null;
  billingUnit: 'HALF_LB' | 'LB' | null;
  categoryName: string | null;
  cost: number | null;
}

/** Peso facturable y valor estimado del envío con la tarifa vigente del cliente. */
export function estimateShipping(
  realWeight: number,
  category: { name: string; pricePerLb: number; unit: 'HALF_LB' | 'LB' } | null | undefined,
): ConsolidationEstimate {
  if (!category) return { billableWeight: 0, pricePerLb: null, billingUnit: null, categoryName: null, cost: null };
  return {
    billableWeight: billableWeight(realWeight, category.unit),
    pricePerLb: category.pricePerLb,
    billingUnit: category.unit,
    categoryName: category.name,
    cost: shippingCost(realWeight, category.pricePerLb, category.unit),
  };
}

/**
 * Cierra el consolidado para despacho (3.19 / 7.2): congela peso real, peso facturable,
 * tarifa y valor del envío, y genera la factura de despacho en la cuenta del cliente.
 * Los productos que lleguen después pertenecerán a un consolidado nuevo.
 */
export async function closeConsolidationTx(db: Db, consolidationId: string, userName: string) {
  const consolidation = await db.consolidation.findUnique({
    where: { id: consolidationId },
    include: {
      client: { include: { shippingCategory: true } },
      products: { where: { status: { not: 'CANCELLED' } }, select: { id: true } },
    },
  });
  if (!consolidation) throw new Error('Consolidado no encontrado');
  if (consolidation.status === 'CLOSED') throw new Error('El consolidado ya está cerrado');
  if (consolidation.products.length === 0) throw new Error('El consolidado no tiene productos');
  if (!(consolidation.realWeight > 0)) throw new Error('Registra el peso del consolidado antes de cerrarlo');
  const category = consolidation.client.shippingCategory;
  if (!category) throw new Error(`${consolidation.client.name} no tiene una tarifa de envío asignada`);

  const estimate = estimateShipping(consolidation.realWeight, category);
  const cost = estimate.cost ?? 0;

  const updated = await db.consolidation.update({
    where: { id: consolidationId },
    data: {
      status: 'CLOSED',
      closedAt: new Date(),
      billableWeight: estimate.billableWeight,
      pricePerLb: category.pricePerLb,
      billingUnit: category.unit,
      shippingCategoryName: category.name,
      shippingCost: cost,
    },
  });

  await createInvoice(db, {
    tenantId: consolidation.tenantId,
    clientId: consolidation.clientId,
    type: 'SHIPPING',
    description: `Envío internacional — ${consolidation.realWeight.toFixed(2)} lb`,
    consolidationId,
    lines: [
      {
        kind: 'SHIPPING',
        description: `Envío ${category.name}: ${estimate.billableWeight} lb facturables × $${category.pricePerLb.toFixed(2)}/lb (peso real ${consolidation.realWeight.toFixed(2)} lb)`,
        amount: cost,
      },
    ],
  });
  await reconcileClient(db, consolidation.clientId);
  await audit(db, {
    userName,
    action: 'consolidation.close',
    entity: 'Consolidation',
    entityId: consolidationId,
    data: { realWeight: consolidation.realWeight, billable: estimate.billableWeight, cost },
  });
  return updated;
}

/**
 * Corrige el peso de un consolidado ya cerrado y ajusta su factura de envío (mismo número),
 * con la tarifa que quedó congelada al cerrar. Los pagos aplicados se reacomodan solos.
 */
async function rebillClosedConsolidation(db: Db, consolidationId: string, weight: number) {
  const c = await db.consolidation.findUniqueOrThrow({ where: { id: consolidationId }, include: { invoice: { select: { id: true } } } });
  if (c.pricePerLb == null || !c.billingUnit) throw new Error('El envío no tiene una tarifa registrada');
  const billable = billableWeight(weight, c.billingUnit);
  const cost = shippingCost(weight, c.pricePerLb, c.billingUnit);
  const description = `Envío ${c.shippingCategoryName}: ${billable} lb facturables × $${c.pricePerLb.toFixed(2)}/lb (peso real ${weight.toFixed(2)} lb)`;

  await db.consolidation.update({ where: { id: c.id }, data: { realWeight: weight, weightUpdatedAt: new Date(), billableWeight: billable, shippingCost: cost } });
  if (c.invoice) {
    await db.invoiceLine.deleteMany({ where: { invoiceId: c.invoice.id } });
    await db.invoice.update({
      where: { id: c.invoice.id },
      data: {
        total: cost,
        description: `Envío internacional — ${weight.toFixed(2)} lb`,
        lines: { create: [{ kind: 'SHIPPING', description, amount: cost }] },
      },
    });
  }
}

/**
 * Cambia de cliente productos que ya salieron (se registraron a nombre de otra persona).
 * Los cobros viajan con ellos: el envío (por peso) y, si vienen de un pedido, también su costo.
 */
export async function reassignProductsTx(db: Db, input: { productIds: string[]; clientId: string; weight?: number | null; userName: string }) {
  const ids = Array.from(new Set(input.productIds));
  const products = await db.product.findMany({
    where: { id: { in: ids } },
    include: { client: { select: { id: true, name: true, code: true, country: true } }, consolidation: { select: { id: true, status: true } } },
  });
  if (products.length === 0 || products.length !== ids.length) throw new Error('Producto no encontrado');

  const source = products[0].client;
  const target = await db.client.findUnique({ where: { id: input.clientId }, include: { shippingCategory: true } });
  if (!target || target.tenantId !== products[0].tenantId) throw new Error('Selecciona el cliente correcto');
  if (products.some((p) => p.clientId !== source.id)) throw new Error('Cambia los productos de un solo cliente a la vez');
  if (target.id === source.id) throw new Error(`Ya están a nombre de ${target.name}`);
  if (target.country !== source.country) throw new Error(`${target.name} es de ${target.country}; estos productos van a ${source.country}`);

  for (const p of products) {
    if (p.status !== 'IN_TRANSIT' && p.status !== 'READY_FOR_PICKUP') throw new Error(`"${p.name}" ya fue entregado o no está en camino`);
    if (p.consolidation?.status !== 'CLOSED') throw new Error(`"${p.name}" no pertenece a un envío cerrado`);
  }

  const sourceIds = Array.from(new Set(products.map((p) => p.consolidation!.id)));
  const sources = await db.consolidation.findMany({
    where: { id: { in: sourceIds } },
    include: { invoice: { select: { id: true } }, products: { select: { id: true, status: true } } },
  });
  const plans = sources.map((c) => {
    const totalItems = c.products.filter((p) => p.status !== 'CANCELLED').length;
    const movedItems = c.products.filter((p) => ids.includes(p.id)).length;
    return { c, movedItems, totalItems, emptied: movedItems >= totalItems };
  });
  if (plans.length > 1 && plans.some((p) => !p.emptied)) {
    throw new Error('Los productos son de envíos distintos: cámbialos un envío a la vez');
  }
  const weight = plans.reduce((sum, p) => sum + toCents(movedWeight({ totalWeight: p.c.realWeight, totalItems: p.totalItems, movedItems: p.movedItems, weight: input.weight })), 0);

  // El nuevo cliente suma al envío que ya tenga en las mismas cajas; si no tiene, se le abre uno ya cerrado.
  const pkgIds = Array.from(new Set(products.map((p) => p.pkgId).filter((id): id is string => !!id)));
  let destination = await db.consolidation.findFirst({
    where: { clientId: target.id, status: 'CLOSED', products: { some: { pkgId: { in: pkgIds } } } },
    include: { invoice: { select: { id: true } } },
    orderBy: { closedAt: 'desc' },
  });
  if (!destination) {
    const category = target.shippingCategory;
    if (!category) throw new Error(`${target.name} no tiene una tarifa de envío asignada; asígnala en su ficha`);
    const created = await db.consolidation.create({
      data: {
        tenantId: target.tenantId,
        clientId: target.id,
        status: 'CLOSED',
        closedAt: new Date(),
        pricePerLb: category.pricePerLb,
        billingUnit: category.unit,
        shippingCategoryName: category.name,
      },
    });
    await createInvoice(db, { tenantId: target.tenantId, clientId: target.id, type: 'SHIPPING', consolidationId: created.id, lines: [] });
    destination = { ...created, invoice: null };
  }

  for (const orderId of new Set(products.map((p) => p.orderId).filter((id): id is string => !!id))) {
    await transferOrderCharges(db, { orderId, productIds: ids, clientId: target.id });
  }
  await db.product.updateMany({ where: { id: { in: ids } }, data: { clientId: target.id, consolidationId: destination.id } });
  await rebillClosedConsolidation(db, destination.id, fromCents(toCents(destination.realWeight) + weight));

  for (const p of plans) {
    if (!p.emptied) {
      await rebillClosedConsolidation(db, p.c.id, fromCents(toCents(p.c.realWeight) - weight));
      continue;
    }
    if (p.c.invoice) {
      await db.invoice.update({ where: { id: p.c.invoice.id }, data: { consolidationId: null } });
      await cancelInvoice(db, p.c.invoice.id);
    }
    if (p.c.products.every((x) => ids.includes(x.id))) await db.consolidation.delete({ where: { id: p.c.id } });
    else await db.consolidation.update({ where: { id: p.c.id }, data: { realWeight: 0, billableWeight: 0, shippingCost: 0 } });
  }

  await reconcileClient(db, source.id);
  await reconcileClient(db, target.id);
  await audit(db, {
    userName: input.userName,
    action: 'product.reassign',
    entity: 'Client',
    entityId: target.id,
    data: { from: source.code, to: target.code, productIds: ids, weight: fromCents(weight) },
  });
  return { sourceId: source.id, targetId: target.id, targetName: target.name, pkgIds };
}

/**
 * Despachar / retener. Por defecto se despacha; al retener se registra la fecha de inicio,
 * que NO se reinicia cuando llegan productos nuevos (3.16).
 */
export async function applyDispatchDecision(consolidationId: string, decision: 'DISPATCH' | 'HOLD', actor: string) {
  const c = await prisma.consolidation.findUnique({ where: { id: consolidationId } });
  if (!c) throw new Error('Consolidado no encontrado');
  if (c.status === 'CLOSED') throw new Error('El consolidado ya fue cerrado para despacho');

  await prisma.consolidation.update({
    where: { id: consolidationId },
    data: {
      decision,
      decidedAt: new Date(),
      retentionStartedAt: decision === 'HOLD' ? (c.retentionStartedAt ?? new Date()) : c.retentionStartedAt,
    },
  });
  await audit(prisma, { userName: actor, action: `consolidation.${decision.toLowerCase()}`, entity: 'Consolidation', entityId: consolidationId });
}

