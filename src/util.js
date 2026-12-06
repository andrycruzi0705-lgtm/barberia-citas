'use strict';

const ZONA = process.env.APP_TZ || 'America/Mexico_City';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio',
  'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Fecha de hoy (AAAA-MM-DD) y hora actual (HH:MM) en la zona horaria de la barbería,
// sin depender de la zona del servidor (Render usa UTC).
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: ZONA });
const ahoraHHMM = () => new Date().toLocaleTimeString('en-GB',
  { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function esFecha(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const f = new Date(Date.UTC(y, m - 1, d));
  return f.getUTCFullYear() === y && f.getUTCMonth() === m - 1 && f.getUTCDate() === d;
}

const esHora = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(s);
const hhmm = (h) => String(h).slice(0, 5);

function fechaLarga(fecha, hora) {
  const [, m, d] = fecha.split('-').map(Number);
  const [hh, mm] = hhmm(hora).split(':').map(Number);
  const h12 = hh % 12 || 12;
  return `${d} de ${MESES[m - 1]} a las ${h12}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'am' : 'pm'}`;
}

function entero(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}

function numero(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Texto recortado; devuelve null si no es texto o queda vacío
function texto(v, max) {
  if (typeof v !== 'string') return null;
  const t = v.trim().slice(0, max);
  return t || null;
}

function correo(v) {
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase();
  return t.length <= 120 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? t : null;
}

module.exports = {
  UUID, hoy, ahoraHHMM, esFecha, esHora, hhmm, fechaLarga, entero, numero, texto, correo,
};
