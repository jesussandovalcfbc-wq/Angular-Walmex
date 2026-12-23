"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.gastosExternosActivos = gastosExternosActivos;
exports.normalizar = normalizar;
exports.rutaDesdeTienda = rutaDesdeTienda;
exports.obtenerGastosApp = obtenerGastosApp;
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const COPIA = path.join(__dirname, '..', '.wa123_cache', 'gastos_app.json');
const VIGENCIA_MS = 30_000;
const ESPERA_MS = 8_000;
let ultima = null;
let ultimoIntento = 0;
let ultimoIntentoOk = false;
let enCurso = null;
function gastosExternosActivos() {
    return Boolean(process.env.GASTOS_API_URL);
}
function normalizar(value) {
    return String(value || '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
}
function rutaDesdeTienda(value) {
    const raw = String(value || '').trim();
    const key = normalizar(raw).replace(/\s+/g, ' ');
    if (key === 'MEXICALI' || key === 'MXL' || key === 'MXL 1' || key === 'MXL1')
        return 'MXL 1';
    if (key === 'RUTA 2000' || key === 'RUTA2000' || key === '2000')
        return 'Ruta 2000';
    if (key === 'RUTAS PLAYAS' || key === 'RUTA PLAYAS' || key === 'PLAYAS')
        return 'Rutas Playas';
    if (key === 'ENS' || key === 'ENSENADA')
        return 'ENS';
    return raw;
}
function validar(cuerpo) {
    if (!Array.isArray(cuerpo?.gastos))
        throw new Error('Respuesta de gastos no válida.');
    for (const g of cuerpo.gastos) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(g?.fecha) || typeof g.tienda !== 'string'
            || typeof g.categoria !== 'string' || !Number.isFinite(g.monto)) {
            throw new Error('Un gasto llegó con datos no válidos.');
        }
    }
    return cuerpo.gastos;
}
async function leer() {
    try {
        const url = String(process.env.GASTOS_API_URL).replace(/\/+$/, '') + '/v1/walmex/gastos';
        const respuesta = await fetch(url, {
            headers: { Authorization: `Bearer ${process.env.GASTOS_API_CLAVE_WALMEX || ''}` },
            signal: AbortSignal.timeout(ESPERA_MS),
            redirect: 'error'
        });
        if (!respuesta.ok)
            throw new Error(`HTTP ${respuesta.status}`);
        ultima = { gastos: validar(await respuesta.json()), leidoEn: new Date().toISOString() };
        ultimoIntentoOk = true;
        try {
            fs.mkdirSync(path.dirname(COPIA), { recursive: true });
            fs.writeFileSync(COPIA, JSON.stringify(ultima));
        }
        catch (error) {
            console.warn('[Gastos] No se pudo guardar la copia local.', error);
        }
    }
    catch (error) {
        ultimoIntentoOk = false;
        console.error('[Gastos] La PC no respondió; se usa la última lectura.', error?.message);
        if (!ultima && fs.existsSync(COPIA)) {
            try {
                const copia = JSON.parse(fs.readFileSync(COPIA, 'utf-8'));
                ultima = { gastos: validar(copia), leidoEn: String(copia.leidoEn) };
            }
            catch { /* copia dañada: se trata como si no hubiera */ }
        }
    }
    finally {
        ultimoIntento = Date.now();
    }
}
/** Lee de nuevo si ya pasó la vigencia. Nunca lanza error: el tablero debe abrir. */
async function obtenerGastosApp() {
    if (Date.now() - ultimoIntento > VIGENCIA_MS) {
        enCurso ??= leer().finally(() => { enCurso = null; });
        await enCurso;
    }
    return { lectura: ultima, alDia: ultimoIntentoOk };
}
//# sourceMappingURL=gastos_app.js.map