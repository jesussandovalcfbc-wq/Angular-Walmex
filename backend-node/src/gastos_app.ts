import * as fs from 'fs';
import * as path from 'path';

// Gastos que capturan los choferes, leídos del programa de la PC servidor.
// Solo se usa si existe GASTOS_API_URL; sin ella Walmex sigue leyendo la hoja
// REPORTE-GASTOSAPP del Excel.

export type GastoApp = { fecha: string; tienda: string; categoria: string; monto: number };
export type LecturaGastos = { gastos: GastoApp[]; leidoEn: string };

const COPIA = path.join(__dirname, '..', '.wa123_cache', 'gastos_app.json');
const VIGENCIA_MS = 30_000;
const ESPERA_MS = 8_000;

let ultima: LecturaGastos | null = null;
let ultimoIntento = 0;
let ultimoIntentoOk = false;
let enCurso: Promise<void> | null = null;

export function gastosExternosActivos(): boolean {
  return Boolean(process.env.GASTOS_API_URL);
}

export function normalizar(value: any): string {
  return String(value || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
}

export function rutaDesdeTienda(value: any): string {
  const raw = String(value || '').trim();
  const key = normalizar(raw).replace(/\s+/g, ' ');
  if (key === 'MEXICALI' || key === 'MXL' || key === 'MXL 1' || key === 'MXL1') return 'MXL 1';
  if (key === 'RUTA 2000' || key === 'RUTA2000' || key === '2000') return 'Ruta 2000';
  if (key === 'RUTAS PLAYAS' || key === 'RUTA PLAYAS' || key === 'PLAYAS') return 'Rutas Playas';
  if (key === 'ENS' || key === 'ENSENADA') return 'ENS';
  return raw;
}

function validar(cuerpo: any): GastoApp[] {
  if (!Array.isArray(cuerpo?.gastos)) throw new Error('Respuesta de gastos no válida.');
  for (const g of cuerpo.gastos) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(g?.fecha) || typeof g.tienda !== 'string'
      || typeof g.categoria !== 'string' || !Number.isFinite(g.monto)) {
      throw new Error('Un gasto llegó con datos no válidos.');
    }
  }
  return cuerpo.gastos;
}

async function leer(): Promise<void> {
  try {
    const url = String(process.env.GASTOS_API_URL).replace(/\/+$/, '') + '/v1/walmex/gastos';
    const respuesta = await fetch(url, {
      headers: { Authorization: `Bearer ${process.env.GASTOS_API_CLAVE_WALMEX || ''}` },
      signal: AbortSignal.timeout(ESPERA_MS),
      redirect: 'error'
    });
    if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
    ultima = { gastos: validar(await respuesta.json()), leidoEn: new Date().toISOString() };
    ultimoIntentoOk = true;
    try {
      fs.mkdirSync(path.dirname(COPIA), { recursive: true });
      fs.writeFileSync(COPIA, JSON.stringify(ultima));
    } catch (error) {
      console.warn('[Gastos] No se pudo guardar la copia local.', error);
    }
  } catch (error: any) {
    ultimoIntentoOk = false;
    console.error('[Gastos] La PC no respondió; se usa la última lectura.', error?.message);
    if (!ultima && fs.existsSync(COPIA)) {
      try {
        const copia = JSON.parse(fs.readFileSync(COPIA, 'utf-8'));
        ultima = { gastos: validar(copia), leidoEn: String(copia.leidoEn) };
      } catch { /* copia dañada: se trata como si no hubiera */ }
    }
  } finally {
    ultimoIntento = Date.now();
  }
}

/** Lee de nuevo si ya pasó la vigencia. Nunca lanza error: el tablero debe abrir. */
export async function obtenerGastosApp(): Promise<{ lectura: LecturaGastos | null; alDia: boolean }> {
  if (Date.now() - ultimoIntento > VIGENCIA_MS) {
    enCurso ??= leer().finally(() => { enCurso = null; });
    await enCurso;
  }
  return { lectura: ultima, alDia: ultimoIntentoOk };
}
