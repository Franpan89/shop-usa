'use client';

import { useSyncExternalStore } from 'react';

const pad = (n: number) => String(n).padStart(2, '0');

function format(d: Date, utc: boolean) {
  const day = utc ? d.getUTCDate() : d.getDate();
  const month = (utc ? d.getUTCMonth() : d.getMonth()) + 1;
  const year = utc ? d.getUTCFullYear() : d.getFullYear();
  const h = utc ? d.getUTCHours() : d.getHours();
  const m = utc ? d.getUTCMinutes() : d.getMinutes();
  const s = utc ? d.getUTCSeconds() : d.getSeconds();
  return `${pad(day)}/${pad(month)}/${year} ${pad(h)}:${pad(m)}:${pad(s)}`;
}

const subscribe = () => () => {};

/** Fecha de emisión en la hora de quien mira el documento (el servidor no sabe su zona horaria). */
export default function IssuedAt({ iso }: { iso: string }) {
  const text = useSyncExternalStore(
    subscribe,
    () => format(new Date(iso), false),
    () => format(new Date(iso), true),
  );
  return <span>{text}</span>;
}
