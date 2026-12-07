/** Reglas de la factura de envío de un despacho. Ejecutar con: npm test */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  defaultInvoiceValues,
  dispatchPkgRefs,
  idLine,
  invoiceAmount,
  invoiceCoverage,
  invoiceFileName,
  invoiceToFormValues,
  joinAddress,
  normalizeInvoiceFields,
  warehouseFor,
} from './invoices';

const shipper = {
  name: 'MARCO IVAN DELGADO PORTILLA',
  idKind: 'PASSPORT' as const,
  idNumber: 'X1234567',
  address: '2121 S HIAWASSEE RD',
  city: 'ORLANDO',
  state: 'FL',
  phone: '863-934-4871',
};
const consignee = {
  name: 'BLANCA ESTELA PORTILLA LOPEZ',
  idKind: 'CEDULA' as const,
  idNumber: '0912345678',
  country: 'Ecuador',
  province: 'AZUAY',
  city: 'CUENCA',
  declaredAddress: 'MIGUEL CORDER DAVILA Y AV. SOLANO',
  deliveryAddress: 'OTRA CALLE 123',
  phone: '0983257045',
};

describe('bodega de la factura (fija por país de destino)', () => {
  it('Ecuador siempre sale de Serviexpress Logistics, Doral', () => {
    const w = warehouseFor('Ecuador');
    assert.ok(w);
    assert.equal(w.name, 'Serviexpress Logistics');
    assert.deepEqual(w.lines, ['Dirección: 2141 NW 73th Ave', 'Doral, FL 33122', 'Tel.: 305-300-6642']);
  });

  it('no distingue mayúsculas, tildes ni espacios', () => {
    assert.equal(warehouseFor(' ECUADOR ')?.name, 'Serviexpress Logistics');
    assert.equal(warehouseFor('ecuádor')?.name, 'Serviexpress Logistics');
  });

  it('un país sin bodega configurada devuelve null (no inventa una)', () => {
    assert.equal(warehouseFor('Panamá'), null);
    assert.equal(warehouseFor(''), null);
  });
});

describe('valores precargados desde el sistema', () => {
  it('toma todos los datos del remitente y del beneficiario, y contenido, valor y unidades de la guía', () => {
    const v = defaultInvoiceValues({ shipper, consignee, contents: 'PRENDAS DE VESTIR, CALZADO, SUPLEMENTO', declaredValue: 240, itemCount: 5 });
    assert.equal(v.shipperName, 'MARCO IVAN DELGADO PORTILLA');
    assert.equal(v.shipperId, 'Pasaporte X1234567');
    assert.equal(v.shipperAddress, '2121 S HIAWASSEE RD, ORLANDO, FL');
    assert.equal(v.shipperPhone, '863-934-4871');
    assert.equal(v.consigneeName, 'BLANCA ESTELA PORTILLA LOPEZ');
    assert.equal(v.consigneeId, 'Cédula 0912345678');
    assert.equal(v.consigneePhone, '0983257045');
    assert.equal(v.contents, 'PRENDAS DE VESTIR, CALZADO, SUPLEMENTO');
    assert.equal(v.declaredValue, '240');
    assert.equal(v.itemCount, '5');
    assert.equal(v.notes, '');
  });

  it('la dirección del beneficiario es la declarada a aduana (no la de entrega) con ciudad, provincia y país', () => {
    const v = defaultInvoiceValues({ shipper, consignee, contents: 'ROPA', declaredValue: 10, itemCount: 1 });
    assert.equal(v.consigneeAddress, 'MIGUEL CORDER DAVILA Y AV. SOLANO, CUENCA, AZUAY, ECUADOR');
  });

  it('sin dirección declarada usa la de entrega', () => {
    const v = defaultInvoiceValues({ shipper, consignee: { ...consignee, declaredAddress: null }, contents: 'ROPA', declaredValue: 10, itemCount: 1 });
    assert.match(v.consigneeAddress, /^OTRA CALLE 123, /);
  });

  it('lo que no existe queda vacío, sin guiones ni "null"', () => {
    const v = defaultInvoiceValues({ shipper: null, consignee: null, contents: null, declaredValue: null, itemCount: 0 });
    assert.equal(v.shipperName, '');
    assert.equal(v.consigneeAddress, '');
    assert.equal(v.contents, '');
    assert.equal(v.declaredValue, '');
    assert.equal(v.itemCount, '1');
  });

  it('la dirección no repite partes ni deja comas sueltas', () => {
    assert.equal(joinAddress(['ORLANDO', ' ', null, 'orlando', 'FL']), 'ORLANDO, FL');
    assert.equal(joinAddress([null, undefined, '']), '');
    assert.equal(idLine('RUC', ' '), '');
    assert.equal(idLine('RUC', '1790012345001'), 'RUC 1790012345001');
  });
});

describe('validación de la factura', () => {
  const base = {
    shipperName: ' Marco  Ivan Delgado ',
    consigneeName: 'Blanca Portilla',
    contents: 'Prendas de vestir, calzado',
    declaredValue: '240',
    itemCount: '5',
  };

  it('acepta los datos mínimos, limpia espacios y respeta mayúsculas y minúsculas', () => {
    const r = normalizeInvoiceFields(base);
    assert.ok(r.ok);
    assert.equal(r.value.shipperName, 'Marco Ivan Delgado');
    assert.equal(r.value.contents, 'Prendas de vestir, calzado');
    assert.equal(r.value.declaredValue, 240);
    assert.equal(r.value.itemCount, 5);
    assert.equal(r.value.shipperAddress, null);
    assert.equal(r.value.notes, null);
  });

  it('acepta coma decimal y redondea el valor a centavos', () => {
    const r = normalizeInvoiceFields({ ...base, declaredValue: '99,999' });
    assert.ok(r.ok);
    assert.equal(r.value.declaredValue, 100);
  });

  it('exige nombres, contenido y un valor mayor a cero', () => {
    assert.equal(normalizeInvoiceFields({ ...base, shipperName: '  ' }).ok, false);
    assert.equal(normalizeInvoiceFields({ ...base, consigneeName: '' }).ok, false);
    assert.equal(normalizeInvoiceFields({ ...base, contents: '' }).ok, false);
    assert.equal(normalizeInvoiceFields({ ...base, declaredValue: '0' }).ok, false);
    assert.equal(normalizeInvoiceFields({ ...base, declaredValue: 'abc' }).ok, false);
    assert.equal(normalizeInvoiceFields({ ...base, declaredValue: 100000 }).ok, false);
  });

  it('las unidades físicas son un entero de 1 a 999', () => {
    assert.equal(normalizeInvoiceFields({ ...base, itemCount: '0' }).ok, false);
    assert.equal(normalizeInvoiceFields({ ...base, itemCount: '2.5' }).ok, false);
    assert.equal(normalizeInvoiceFields({ ...base, itemCount: '1000' }).ok, false);
    assert.equal(normalizeInvoiceFields({ ...base, itemCount: '999' }).ok, true);
  });

  it('rechaza textos demasiado largos con un mensaje claro', () => {
    const r = normalizeInvoiceFields({ ...base, consigneeAddress: 'x'.repeat(251) });
    assert.equal(r.ok, false);
    assert.match(r.ok ? '' : r.error, /dirección del beneficiario/i);
  });

  it('lo guardado vuelve al formulario tal cual', () => {
    const r = normalizeInvoiceFields({ ...base, consigneePhone: '0983257045', notes: 'Frágil' });
    assert.ok(r.ok);
    const v = invoiceToFormValues(r.value);
    assert.equal(v.consigneePhone, '0983257045');
    assert.equal(v.notes, 'Frágil');
    assert.equal(v.shipperAddress, '');
    assert.equal(v.declaredValue, '240');
  });
});

describe('nombre del archivo y valor impreso', () => {
  it('guía + PKG: IFLWH00102-PKG381', () => {
    assert.equal(invoiceFileName('IFLWH00102', 'PKG381'), 'IFLWH00102-PKG381');
  });

  it('sin PKG usa solo la guía; no deja caracteres raros', () => {
    assert.equal(invoiceFileName('IFLWH00102', null), 'IFLWH00102');
    assert.equal(invoiceFileName('IFLWH00102', 'JM 001/2'), 'IFLWH00102-JM0012');
  });

  it('el valor se imprime como "$ 240" o "$ 240.50"', () => {
    assert.equal(invoiceAmount(240), '$ 240');
    assert.equal(invoiceAmount(240.5), '$ 240.50');
    assert.equal(invoiceAmount(0.99), '$ 0.99');
  });
});

describe('guías del despacho y cobertura de facturas', () => {
  it('cada PKG del despacho se identifica como PKG{n}', () => {
    assert.deepEqual(dispatchPkgRefs([381, 382]), ['PKG381', 'PKG382']);
  });

  it('cuenta las facturas hechas y lista las que faltan en orden', () => {
    const c = invoiceCoverage(['a', 'b', 'c', 'd'], ['c', 'a', 'z']);
    assert.deepEqual(c, { total: 4, done: 2, missing: ['b', 'd'] });
    assert.deepEqual(invoiceCoverage([], []), { total: 0, done: 0, missing: [] });
  });
});
