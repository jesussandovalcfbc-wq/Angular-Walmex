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
exports.invalidateDashboardCache = invalidateDashboardCache;
exports.cargarGasolina = cargarGasolina;
exports.cargarNomina = cargarNomina;
exports.cargarDatos = cargarDatos;
exports.agregarGastosApp = agregarGastosApp;
const XLSX = __importStar(require("xlsx"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const sharepoint_1 = require("./sharepoint");
const gastos_app_1 = require("./gastos_app");
const CACHE_DIR = path.join(__dirname, '..', '.wa123_cache');
// El caché sin los gastos de la app se guarda aparte: así nunca se mezcla con
// uno que ya los traía del Excel (se contarían dos veces).
const SUFIJO_CACHE = (0, gastos_app_1.gastosExternosActivos)() ? '_sin_gastosapp' : '';
const CACHE_LATEST = path.join(CACHE_DIR, `data_latest${SUFIJO_CACHE}.json`);
// Desde esta fecha los gastos vienen de la app de choferes; antes, de la hoja Gastos.
const CORTE_GASTOS_APP = new Date(2026, 5, 29);
function invalidateDashboardCache() {
    try {
        if (fs.existsSync(CACHE_LATEST))
            fs.unlinkSync(CACHE_LATEST);
    }
    catch (error) {
        console.warn('No se pudo eliminar el caché principal del dashboard.', error);
    }
}
const VEHICULOS_GASOLINA = ['FORD / TRANSIT 250 / 2020', 'FORD / TRANSIT / 2019'];
const GASOLINA_SHARED_LINK = "https://pacificafarms-my.sharepoint.com/:x:/g/personal/anahi_mora_cfbc_co/IQANE_rjNbe-T5n5XZuwt3FwAa9dla1RGnbl1oC9PGuNO-o?e=E2QPxr";
const NOMINA_SHARED_LINK = "https://pacificafarms-my.sharepoint.com/:x:/g/personal/anahi_mora_cfbc_co/IQAQCb79SzHtRrTQR71pSNQcAT7r1BbxaVtGuiSy1lUzZOY?e=hxAq81&download=1";
function parseExcelDate(v) {
    if (v instanceof Date)
        return v;
    let d = null;
    if (typeof v === 'number' && v > 0) {
        d = new Date((v - 25569) * 86400 * 1000 + new Date().getTimezoneOffset() * 60000);
    }
    else if (typeof v === 'string') {
        const match = v.trim().match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::\d{2})?)?/);
        if (match) {
            const p1 = Number(match[1]);
            const p2 = Number(match[2]);
            let year = Number(match[3]);
            if (year < 100)
                year += 2000;
            if (p1 <= 31 && p2 <= 12) {
                d = new Date(year, p2 - 1, p1);
            }
        }
        if (!d) {
            const parsed = new Date(v);
            if (!isNaN(parsed.getTime()))
                d = parsed;
        }
    }
    if (d && !isNaN(d.getTime())) {
        // Las fechas numéricas de Excel ya representan el día correcto. La
        // heurística solo aplica a textos ISO que SharePoint haya intercambiado
        // (ej. 10/8 parseado como 8 de octubre); aplicarla a seriales también
        // convertía fechas reales de septiembre en agosto y rompía las semanas.
        if (typeof v !== 'number' && d.getFullYear() === 2026 && d.getDate() === 8 && d.getMonth() >= 8 && d.getMonth() <= 11) {
            d = new Date(d.getFullYear(), 7, d.getMonth() + 1, d.getHours(), d.getMinutes());
        }
        return d;
    }
    return null;
}
function sv(val) {
    if (val == null || val === '')
        return 0.0;
    const num = parseFloat(val);
    return isNaN(num) ? 0.0 : num;
}
function getISOWeekInfo(d) {
    const date = new Date(d.getTime());
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() + 3 - (date.getDay() + 6) % 7);
    const week1 = new Date(date.getFullYear(), 0, 4);
    const week = 1 + Math.round(((date.getTime() - week1.getTime()) / 86400000 - 3 + (week1.getDay() + 6) % 7) / 7);
    return { year: date.getFullYear(), week };
}
function formatDateStr(d) {
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
}
function formatDateYMD(d) {
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yyyy = d.getFullYear();
    return `${yyyy}/${mm}/${dd}`;
}
async function cargarGasolina() {
    try {
        const buffer = await (0, sharepoint_1.downloadViaGraphSharedLink)(GASOLINA_SHARED_LINK);
        const wb = XLSX.read(buffer, {
            type: 'buffer',
            dense: true,
            cellHTML: false,
            cellText: false,
            cellStyles: false,
            cellNF: false,
        });
        const sheetName = wb.SheetNames.find(s => s.toLowerCase() === 'base datos') || wb.SheetNames[0];
        if (!sheetName)
            throw new Error('El archivo de gasolina no contiene hojas.');
        const ws = wb.Sheets[sheetName];
        if (!ws)
            throw new Error(`No se pudo leer la hoja ${sheetName}.`);
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, blankrows: false });
        const COL_FECHA = 5, COL_TOTAL = 11, COL_VEH = 17;
        const resultado = {};
        VEHICULOS_GASOLINA.forEach(v => resultado[v] = {});
        const semanasSet = new Set();
        for (let i = 3; i < rows.length; i++) {
            const row = rows[i];
            if (!row || row.length <= Math.max(COL_FECHA, COL_TOTAL))
                continue;
            // Búsqueda inteligente: buscar en toda la fila si contiene el nombre del vehículo
            let vehiculo = '';
            for (let c = 0; c < row.length; c++) {
                const val = String(row[c] || '').trim();
                if (VEHICULOS_GASOLINA.includes(val)) {
                    vehiculo = val;
                    break;
                }
            }
            if (!vehiculo)
                continue;
            const date = parseExcelDate(row[COL_FECHA]);
            if (!date)
                continue;
            const total = sv(row[COL_TOTAL]);
            const iso = getISOWeekInfo(date);
            const sem = iso.year * 100 + iso.week;
            resultado[vehiculo][sem] = (resultado[vehiculo][sem] || 0) + total;
            semanasSet.add(sem);
        }
        return {
            gasolina_por_vehiculo: resultado,
            gasolina_semanas: Array.from(semanasSet).sort((a, b) => a - b),
            vehiculos_gasolina: VEHICULOS_GASOLINA
        };
    }
    catch (e) {
        console.error("Error cargarGasolina", e);
        return { gasolina_por_vehiculo: {}, gasolina_semanas: [], vehiculos_gasolina: VEHICULOS_GASOLINA };
    }
}
async function cargarNomina() {
    try {
        const buffer = await (0, sharepoint_1.downloadViaGraphSharedLink)(NOMINA_SHARED_LINK);
        const wb = XLSX.read(buffer, {
            type: 'buffer',
            sheetRows: 48,
            cellHTML: false,
            cellText: false,
            cellStyles: false,
            cellNF: false,
        });
        const resultado = {};
        const semanasSet = new Set();
        for (const sname of wb.SheetNames) {
            const clean = sname.trim().toUpperCase();
            if (clean.startsWith('WK')) {
                const match = clean.match(/\d+/);
                if (match) {
                    const numStr = match[0];
                    if (numStr.length >= 4) {
                        const yy = parseInt(numStr.substring(0, 2), 10);
                        const ww = parseInt(numStr.substring(2, 4), 10);
                        const yyyy = yy < 100 ? 2000 + yy : yy;
                        const semKey = yyyy * 100 + ww;
                        const ws = wb.Sheets[sname];
                        if (!ws)
                            continue;
                        const cellRef = XLSX.utils.encode_cell({ r: 47, c: 5 });
                        const cell = ws[cellRef];
                        const val = cell ? sv(cell.v) : 0;
                        resultado[semKey] = val;
                        semanasSet.add(semKey);
                    }
                }
            }
        }
        return {
            nomina_data: resultado,
            nomina_semanas: Array.from(semanasSet).sort((a, b) => a - b)
        };
    }
    catch (e) {
        console.error("Error cargarNomina", e);
        return { nomina_data: {}, nomina_semanas: [] };
    }
}
async function cargarDatos(cacheKey = "") {
    if (!fs.existsSync(CACHE_DIR))
        fs.mkdirSync(CACHE_DIR, { recursive: true });
    let sourceLastModified = "";
    const withSourceMeta = (data) => {
        if (sourceLastModified)
            data._source_last_modified = sourceLastModified;
        return data;
    };
    // Ask SharePoint for the current file version before trusting a local cache.
    // Previously data_latest.json was returned immediately, so it could remain
    // stale forever even after Analisis Walmart.xlsx had changed.
    if (!cacheKey) {
        try {
            const meta = await (0, sharepoint_1.getSharepointFileMeta)();
            cacheKey = meta.cacheKey || "";
            sourceLastModified = meta.lastModified || "";
        }
        catch (e) {
            console.warn("No se pudo validar la versión en SharePoint; se intentará usar el último caché local.", e);
        }
    }
    if (cacheKey) {
        const p = path.join(CACHE_DIR, `data_${cacheKey}${SUFIJO_CACHE}.json`);
        if (fs.existsSync(p)) {
            try {
                const d = JSON.parse(fs.readFileSync(p, 'utf-8'));
                if (d.resumen_diario)
                    return withSourceMeta(d);
            }
            catch (e) { }
        }
    }
    if (fs.existsSync(CACHE_LATEST)) {
        try {
            const d = JSON.parse(fs.readFileSync(CACHE_LATEST, 'utf-8'));
            if (d.resumen_diario && (!cacheKey || d._source_cache_key === cacheKey))
                return withSourceMeta(d);
        }
        catch (e) { }
    }
    // If SharePoint metadata was unavailable, allow the latest valid cache as a
    // temporary fallback. Otherwise, only the cache matching the current remote
    // version is accepted.
    if (!cacheKey && fs.existsSync(CACHE_LATEST)) {
        try {
            const d = JSON.parse(fs.readFileSync(CACHE_LATEST, 'utf-8'));
            if (d.resumen_diario)
                return withSourceMeta(d);
        }
        catch (e) { }
    }
    const { localPath, cacheKey: downloadedCacheKey } = await (0, sharepoint_1.downloadExcelSharepoint)();
    cacheKey = cacheKey || downloadedCacheKey;
    const dataCacheFile = path.join(CACHE_DIR, `data_${cacheKey}${SUFIJO_CACHE}.json`);
    if (fs.existsSync(dataCacheFile)) {
        try {
            const d = JSON.parse(fs.readFileSync(dataCacheFile, 'utf-8'));
            fs.writeFileSync(CACHE_LATEST, JSON.stringify(d));
            return withSourceMeta(d);
        }
        catch (e) { }
    }
    const wb = XLSX.readFile(localPath, {
        dense: true,
        cellHTML: false,
        cellText: false,
        cellStyles: false,
        cellNF: false,
    });
    // Keep only the sheets used by the dashboard before converting any of them
    // to row arrays. Workbooks often contain historical/helper sheets that are
    // expensive to keep alive during the aggregation step.
    const sheetsUsed = new Set(['data', 'detalle', 'gastos', 'reporte-gastosapp']);
    for (const sheetName of wb.SheetNames) {
        if (!sheetsUsed.has(sheetName.trim().toLowerCase()))
            delete wb.Sheets[sheetName];
    }
    let ws = wb.Sheets['Data'];
    if (!ws)
        throw new Error("No sheet 'Data'");
    let rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, blankrows: false });
    const headers = (rows[0] || []).map(h => String(h || '').trim());
    const col = (name) => {
        const idx = headers.indexOf(name);
        return idx;
    };
    const idxProd = col('Desc Art 1');
    const idxTienda = col('Nombre Tienda/Club');
    const idxNumTienda = col('Num de Tienda');
    const idxSemana = col('SEM');
    const idxFecha = col('Diario');
    const idxVentas = col('Cnt POS');
    const idxEmbarque = col('Cntd Embarque');
    const idxMerma = col('Cant VC Tienda');
    const findCol = (names) => {
        for (const n of names) {
            const i = headers.indexOf(n);
            if (i !== -1)
                return i;
        }
        return -1;
    };
    const idxVentaCfbc = findCol(['Venta CFBC / Costo (Facturado)', 'Venta CFBC/Costo (Facturado)', 'Venta CFBC', 'CFBC']);
    const idxVentaWmx = findCol(['Venta WMX / Precio Costo (Vendido)', 'Venta WMX/Precio Costo (Vendido)', 'Venta WMX', 'WMX']);
    const idxRetailVc = findCol(['Costo VC Tienda', 'Suma de Retail VC Tienda', 'Retail VC Tienda', 'Suma Retail VC Tienda', 'Retail VC', 'Suma de Retail VC', 'Suma de Retail VC Tienda ']);
    const idxInventario = findCol(['Cantidad Actual en Existentes de la tienda', 'Cantidad Actual en Existentes', 'Cantidad Actual', 'Inventario Actual', 'Existentes']);
    const idxVentaPos = findCol(['Venta POS']);
    const idxField1 = findCol(['Field1']);
    const dias = ['Sab', 'Dom', 'Lun', 'Mar', 'Mie', 'Jue', 'Vie'];
    const ctdNombres = { 'Sab': 'Cnt Sab', 'Dom': 'Ctd Dom', 'Lun': 'Ctd Lun', 'Mar': 'Ctd Mar', 'Mie': 'Ctd Mie', 'Jue': 'Ctd Jue', 'Vie': 'Ctd Vie' };
    const idxCtd = {}, idxVtas = {};
    for (const d of dias) {
        idxCtd[d] = findCol([ctdNombres[d]]);
        idxVtas[d] = findCol([`Ventas ${d}`]);
    }
    const records = [];
    const mermasDiarias = [];
    for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row || !row[idxProd] || !row[idxTienda] || !row[idxSemana])
            continue;
        const p = String(row[idxProd]).trim();
        const t = String(row[idxTienda]).trim();
        const semNum = parseInt(row[idxSemana], 10);
        if (!p || !t || isNaN(semNum))
            continue;
        const rawF = row[idxFecha];
        let anio = null, fecha = '', fechaYmd = '';
        const dateObj = parseExcelDate(rawF);
        if (dateObj) {
            anio = dateObj.getFullYear();
            // El año debe ser el de la semana, no el del calendario: del 1 al 3 de
            // enero de 2027 todavía es la semana 53 de 2026.
            if (semNum >= 52 && dateObj.getMonth() === 0)
                anio--;
            else if (semNum === 1 && dateObj.getMonth() === 11)
                anio++;
            fecha = formatDateStr(dateObj);
            fechaYmd = formatDateYMD(dateObj);
        }
        else if (rawF) {
            fecha = String(rawF).trim();
            fechaYmd = fecha;
        }
        const rec = {
            producto: p, tienda: t, _semana_num: semNum, _anio: anio,
            semana: anio ? anio * 100 + semNum : semNum,
            fecha, fecha_ymd: fechaYmd,
            ventas_u: sv(row[idxVentas]),
            embarque_u: sv(row[idxEmbarque]),
            merma_u: sv(row[idxMerma]),
            venta_cfbc: idxVentaCfbc >= 0 ? sv(row[idxVentaCfbc]) : 0,
            venta_wmx: idxVentaWmx >= 0 ? sv(row[idxVentaWmx]) : 0,
            venta_pos: idxVentaPos >= 0 ? sv(row[idxVentaPos]) : 0,
            field1: idxField1 >= 0 ? sv(row[idxField1]) : 0,
            retail_vc: idxRetailVc >= 0 ? sv(row[idxRetailVc]) : 0,
            inventario: idxInventario >= 0 ? sv(row[idxInventario]) : 0,
        };
        for (const d of dias) {
            rec[`ctd_${d.toLowerCase()}`] = idxCtd[d] >= 0 ? sv(row[idxCtd[d]]) : 0;
            rec[`vtas_${d.toLowerCase()}`] = idxVtas[d] >= 0 ? sv(row[idxVtas[d]]) : 0;
        }
        records.push(rec);
        if (rec.merma_u > 0) {
            mermasDiarias.push({
                fecha: rec.fecha,
                fecha_ymd: rec.fecha_ymd,
                serie: row[idxNumTienda] ? String(row[idxNumTienda]).trim() : '',
                tienda: rec.tienda,
                producto: rec.producto,
                merma_u: rec.merma_u,
                retail_vc: rec.retail_vc
            });
        }
    }
    // The source worksheet and its row matrix are no longer needed after the
    // compact records are built. Release both before creating the aggregates.
    rows.length = 0;
    delete wb.Sheets['Data'];
    ws = undefined;
    const semanas = Array.from(new Set(records.map(r => r.semana))).sort((a, b) => a - b);
    const tiendas = Array.from(new Set(records.map(r => r.tienda))).sort();
    const productos = Array.from(new Set(records.map(r => r.producto))).sort();
    const PRODUCTO_GASTO = {
        'BQT ALSTROEMERI 8T': 15.00,
        'BQT GIRASOL 6T': 10.00,
        'BQT LILI ASIATIC 6T': 15.00,
        'BQT MINI CLAVEL 8T': 15.00,
        'BQT MIXTO 12T': 23.00,
        'BQT MIXTO 15T': 23.00,
        'BQT MIXTO 18 T': 10.00,
        'BQT MIXTO 9T': 15.00,
        'BQT ROSAS 12T': 20.00,
        'BQT ROSAS 12T BAJA': 20.00,
        'BQT ROSAS 6T': 15.00,
        'BQT SNAPDRAGON 8T': 10.00,
        'BQT ROSAS 6T BAJA': 10.00
    };
    const TIENDA_RUTA = {
        'SC LOMAS DE SANTA FE': 'Rutas Playas',
        'SC ENSENADA CENTRO': 'ENS',
        'SC ENSENADA': 'ENS',
        'SC ROSARITO': 'Rutas Playas',
        'SC PLAYAS DE TIJUANA': 'Rutas Playas',
        'SC MACROPLAZA INSURGENTES': 'Ruta 2000',
        'SC DIAZ ORDAZ': 'Ruta 2000',
        'SC TIJUANA HIPODROMO': 'Ruta 2000',
        'SC PACIFICO': 'Rutas Playas',
        'SC TIJUANA 2000': 'Ruta 2000',
        'SC MEXICALI NOVENA': 'MXL 1',
        'SC PLAZA SAN PEDRO': 'MXL 1',
        'SC GALERIAS DEL VALLE': 'MXL 1',
        'SC MEXICALI': 'MXL 1',
        'SC TECATE GARITA': 'Ruta 2000',
        'SC NUEVO MEXICALI': 'MXL 1'
    };
    const gastoData = {};
    const byStp = {};
    const fechaPorSemana = {};
    const totalesTienda = {};
    const rawSemana = {};
    const totalesProdTienda = {};
    const resumenDiario = {};
    const weekStartsToSemana = {};
    for (const r of records) {
        const sem = r.semana, t = r.tienda, p = r.producto;
        if (!byStp[sem])
            byStp[sem] = {};
        if (!byStp[sem][t])
            byStp[sem][t] = {};
        if (!byStp[sem][t][p])
            byStp[sem][t][p] = { ventas_u: 0, embarque_u: 0, merma_u: 0, venta_cfbc: 0, venta_wmx: 0, retail_vc: 0, inventario: 0 };
        const b = byStp[sem][t][p];
        b.ventas_u += r.ventas_u;
        b.embarque_u += r.embarque_u;
        b.merma_u += r.merma_u;
        b.venta_cfbc += r.venta_cfbc;
        b.venta_wmx += r.venta_wmx;
        b.retail_vc += r.retail_vc;
        b.inventario += r.inventario;
        for (const d of dias) {
            const kl = d.toLowerCase();
            b[`ctd_${kl}`] = (b[`ctd_${kl}`] || 0) + r[`ctd_${kl}`];
            b[`vtas_${kl}`] = (b[`vtas_${kl}`] || 0) + r[`vtas_${kl}`];
        }
        if (r.fecha)
            fechaPorSemana[sem] = r.fecha;
        if (r.fecha && r.semana) {
            const dtParts = r.fecha.split('/');
            if (dtParts.length === 3) {
                const dateObj = new Date(parseInt(dtParts[2]), parseInt(dtParts[1]) - 1, parseInt(dtParts[0]));
                if (!isNaN(dateObj.getTime())) {
                    const wStart = new Date(dateObj);
                    wStart.setDate(wStart.getDate() - wStart.getDay());
                    weekStartsToSemana[formatDateYMD(wStart)] = r.semana;
                }
            }
        }
        if (!totalesTienda[t])
            totalesTienda[t] = { embarque_u: 0, venta_cfbc: 0, venta_wmx: 0, merma_u: 0, retail_vc: 0, inventario: 0, ventas_u: 0 };
        const tt = totalesTienda[t];
        tt.embarque_u += r.embarque_u;
        tt.venta_cfbc += r.venta_cfbc;
        tt.venta_wmx += r.venta_wmx;
        tt.merma_u += r.merma_u;
        tt.retail_vc += r.retail_vc;
        tt.inventario += r.inventario;
        tt.ventas_u += r.ventas_u;
        if (!rawSemana[t])
            rawSemana[t] = {};
        if (!rawSemana[t][sem])
            rawSemana[t][sem] = { embarque_u: 0, venta_cfbc: 0, venta_wmx: 0, merma_u: 0, retail_vc: 0, inventario: 0, ventas_u: 0 };
        const rs = rawSemana[t][sem];
        rs.embarque_u += r.embarque_u;
        rs.venta_cfbc += r.venta_cfbc;
        rs.venta_wmx += r.venta_wmx;
        rs.merma_u += r.merma_u;
        rs.retail_vc += r.retail_vc;
        rs.inventario += r.inventario;
        rs.ventas_u += r.ventas_u;
        if (!totalesProdTienda[t])
            totalesProdTienda[t] = {};
        if (!totalesProdTienda[t][p])
            totalesProdTienda[t][p] = { embarque_u: 0, venta_cfbc: 0, venta_wmx: 0, merma_u: 0, retail_vc: 0, inventario: 0, ventas_u: 0 };
        const tp = totalesProdTienda[t][p];
        tp.embarque_u += r.embarque_u;
        tp.venta_cfbc += r.venta_cfbc;
        tp.venta_wmx += r.venta_wmx;
        tp.merma_u += r.merma_u;
        tp.retail_vc += r.retail_vc;
        tp.inventario += r.inventario;
        tp.ventas_u += r.ventas_u;
        for (const d of dias) {
            const kl = d.toLowerCase();
            tp[`ctd_${kl}`] = (tp[`ctd_${kl}`] || 0) + r[`ctd_${kl}`];
            tp[`vtas_${kl}`] = (tp[`vtas_${kl}`] || 0) + r[`vtas_${kl}`];
        }
        if (r.fecha_ymd) {
            if (!resumenDiario[t])
                resumenDiario[t] = {};
            if (!resumenDiario[t][sem])
                resumenDiario[t][sem] = {};
            if (!resumenDiario[t][sem][p])
                resumenDiario[t][sem][p] = {};
            if (!resumenDiario[t][sem][p][r.fecha_ymd])
                resumenDiario[t][sem][p][r.fecha_ymd] = { embarque: 0, ventas: 0, merma: 0, venta_pos: 0, venta_cfbc: 0, field1: 0, inventario: 0 };
            const rd = resumenDiario[t][sem][p][r.fecha_ymd];
            rd.embarque += r.embarque_u;
            rd.ventas += r.ventas_u;
            rd.merma += r.merma_u;
            rd.venta_pos += r.venta_pos;
            rd.venta_cfbc += r.venta_cfbc;
            rd.field1 += r.field1;
            rd.inventario += r.inventario;
        }
        const ruta = TIENDA_RUTA[t];
        const gasto = PRODUCTO_GASTO[p] || 0;
        if (ruta && gasto > 0) {
            if (!gastoData[ruta])
                gastoData[ruta] = {};
            if (!gastoData[ruta][sem])
                gastoData[ruta][sem] = {};
            gastoData[ruta][sem][p] = (gastoData[ruta][sem][p] || 0) + r.embarque_u;
        }
    }
    // Records are only an intermediate row representation. Release them before
    // building the larger derived tables below.
    records.length = 0;
    // The SEM column in the source workbook follows ISO week numbering.  Use
    // that canonical value when assigning records from REPORTE-GASTOSAPP.  The
    // previous implementation inferred the week only from a Sunday-start map;
    // because that map is built from many store rows, a duplicated or delayed
    // date could overwrite the correct week (which made week 33 disappear).
    const semanaDesdeFecha = (dateObj) => {
        const iso = getISOWeekInfo(dateObj);
        const isoKey = iso.year * 100 + iso.week;
        if (semanas.includes(isoKey))
            return isoKey;
        // Keep a fallback for historical/non-ISO rows that may still exist in the
        // workbook.
        const wStart = new Date(dateObj);
        wStart.setDate(wStart.getDate() - wStart.getDay());
        return weekStartsToSemana[formatDateYMD(wStart)] || null;
    };
    const data = {};
    for (const t of tiendas) {
        data[t] = {};
        for (const s of semanas) {
            const idx = semanas.indexOf(s);
            const last12 = semanas.slice(Math.max(0, idx - 11), idx + 1);
            const last3 = semanas.slice(Math.max(0, idx - 2), idx + 1);
            const prodData = {};
            for (const p of productos) {
                let v12 = 0, v3 = 0, emb3 = 0, m3 = 0, cfbc3 = 0, retail3 = 0, wmx3 = 0;
                for (const sem of last12)
                    v12 += (byStp[sem]?.[t]?.[p]?.ventas_u || 0);
                for (const sem of last3) {
                    const b = byStp[sem]?.[t]?.[p] || {};
                    v3 += (b.ventas_u || 0);
                    emb3 += (b.embarque_u || 0);
                    m3 += (b.merma_u || 0);
                    cfbc3 += (b.venta_cfbc || 0);
                    retail3 += (b.retail_vc || 0);
                    wmx3 += (b.venta_wmx || 0);
                }
                const avg = v3 / 3;
                const mermaRatio = emb3 > 0 ? m3 / emb3 : 0;
                const proj = mermaRatio < 1 ? avg / (1 - mermaRatio) : avg;
                prodData[p] = {
                    v12: Math.round(v12), v3: Math.round(v3), n12: Math.min(Number(s) % 100, 12),
                    emb: Math.round(emb3), m3: Math.round(m3), avg: Math.round(avg * 10) / 10,
                    proj: Math.round(proj), pct_merma: emb3 > 0 ? Math.round((m3 / emb3) * 100) : 0,
                    cfbc: Math.round(cfbc3), retail: Math.round(retail3), wmx: Math.round(wmx3)
                };
            }
            data[t][s] = prodData;
        }
    }
    const inventarioPorTienda = {};
    for (const t of tiendas) {
        let totalInv = 0;
        const prods = {};
        for (const p of productos) {
            const inv = totalesProdTienda[t]?.[p]?.inventario || 0;
            totalInv += inv;
            if (inv > 0)
                prods[p] = Math.round(inv);
        }
        inventarioPorTienda[t] = { total: Math.round(totalInv), productos: prods };
    }
    const inventarioPorProducto = {};
    for (const p of productos) {
        let totalInv = 0;
        const ts = {};
        for (const t of tiendas) {
            const inv = totalesProdTienda[t]?.[p]?.inventario || 0;
            totalInv += inv;
            if (inv > 0)
                ts[t] = Math.round(inv);
        }
        inventarioPorProducto[p] = { total: Math.round(totalInv), tiendas: ts };
    }
    const rawProdSemana = {};
    for (const t of tiendas) {
        rawProdSemana[t] = {};
        for (const s of semanas) {
            rawProdSemana[t][s] = {};
            for (const p of productos) {
                const d = byStp[s]?.[t]?.[p] || {};
                const keys = ['ventas_u', 'venta_cfbc', 'venta_wmx', 'merma_u', 'retail_vc', 'embarque_u', 'inventario', 'ctd_sab', 'ctd_dom', 'ctd_lun', 'ctd_mar', 'ctd_mie', 'ctd_jue', 'ctd_vie'];
                if (keys.some(k => d[k] > 0)) {
                    const r = {};
                    keys.forEach(k => r[k] = Math.round(d[k] || 0));
                    ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab'].forEach(d_str => {
                        r[`vtas_${d_str}`] = Math.round(d[`vtas_${d_str}`] || 0);
                    });
                    rawProdSemana[t][s][p] = r;
                }
            }
        }
    }
    let wsDetalle = null;
    let wsGastos = null;
    let wsReporteGastosApp = null;
    for (const sheetName of wb.SheetNames) {
        if (sheetName.trim().toLowerCase() === 'detalle')
            wsDetalle = wb.Sheets[sheetName];
        if (sheetName.trim().toLowerCase() === 'gastos')
            wsGastos = wb.Sheets[sheetName];
        if (sheetName.trim().toLowerCase() === 'reporte-gastosapp')
            wsReporteGastosApp = wb.Sheets[sheetName];
    }
    const detalleInventario = { fechas: [], fechas_por_semana: {}, fecha_to_semana: {}, data: {} };
    const detalleCuartoFrio = { fechas: [], data: {} };
    if (wsDetalle) {
        const detRows = XLSX.utils.sheet_to_json(wsDetalle, { header: 1, raw: true, blankrows: false });
        const detHeaders = (detRows[0] || []).map(h => String(h || '').trim().toLowerCase());
        const idxTienda = detHeaders.indexOf('tienda');
        const idxFecha = detHeaders.indexOf('fecha');
        const idxProducto = detHeaders.indexOf('producto');
        const idxInventario = detHeaders.indexOf('inventario');
        if (idxTienda >= 0 && idxFecha >= 0 && idxProducto >= 0 && idxInventario >= 0) {
            const detData = {};
            const fechasSet = new Set();
            const fechaToSemana = {};
            const fechasPorSemana = {};
            for (let i = 1; i < detRows.length; i++) {
                const row = detRows[i];
                if (!row)
                    continue;
                const td = String(row[idxTienda] || '').trim();
                const pd2 = String(row[idxProducto] || '').trim();
                const invV = sv(row[idxInventario]);
                const fechaRaw = row[idxFecha];
                let fechaStr = '';
                let dateObj = parseExcelDate(fechaRaw);
                if (dateObj) {
                    fechaStr = formatDateStr(dateObj);
                }
                else if (fechaRaw) {
                    fechaStr = String(fechaRaw).trim();
                    dateObj = parseExcelDate(fechaStr);
                }
                if (td && pd2 && fechaStr) {
                    fechasSet.add(fechaStr);
                    if (!detData[td])
                        detData[td] = {};
                    if (!detData[td][pd2])
                        detData[td][pd2] = {};
                    detData[td][pd2][fechaStr] = (detData[td][pd2][fechaStr] || 0) + invV;
                    if (dateObj && !fechaToSemana[fechaStr]) {
                        const wStart = new Date(dateObj);
                        wStart.setDate(wStart.getDate() - wStart.getDay());
                        const wStartStr = formatDateYMD(wStart);
                        const sem = weekStartsToSemana[wStartStr];
                        if (sem) {
                            fechaToSemana[fechaStr] = sem;
                            if (!fechasPorSemana[sem])
                                fechasPorSemana[sem] = [];
                            if (!fechasPorSemana[sem].includes(fechaStr))
                                fechasPorSemana[sem].push(fechaStr);
                        }
                    }
                }
            }
            detalleInventario.fechas = Array.from(fechasSet).sort();
            detalleInventario.fechas_por_semana = fechasPorSemana;
            detalleInventario.fecha_to_semana = fechaToSemana;
            detalleInventario.data = detData;
        }
        // --- Extracción para Cuarto Frío ---
        const idxTiendaCF = 10; // K
        const idxFechaCF = 11; // L
        const idxProductoCF = 13; // N
        const idxExistenciaCF = 14; // O
        if (idxTiendaCF >= 0 && idxFechaCF >= 0 && idxProductoCF >= 0 && idxExistenciaCF >= 0) {
            const cfData = {};
            const cfFechasSet = new Set();
            for (let i = 1; i < detRows.length; i++) {
                const row = detRows[i];
                if (!row)
                    continue;
                const td = String(row[idxTiendaCF] || '').trim();
                const pd2 = String(row[idxProductoCF] || '').trim();
                const existV = sv(row[idxExistenciaCF]);
                const fechaRaw = row[idxFechaCF];
                let fechaStr = '';
                let dateObj = parseExcelDate(fechaRaw);
                if (dateObj) {
                    fechaStr = formatDateStr(dateObj);
                }
                else if (fechaRaw) {
                    fechaStr = String(fechaRaw).trim();
                    dateObj = parseExcelDate(fechaStr);
                }
                if (td && pd2 && fechaStr) {
                    cfFechasSet.add(fechaStr);
                    if (!cfData[td])
                        cfData[td] = {};
                    if (!cfData[td][pd2])
                        cfData[td][pd2] = {};
                    cfData[td][pd2][fechaStr] = (cfData[td][pd2][fechaStr] || 0) + existV;
                }
            }
            detalleCuartoFrio.fechas = Array.from(cfFechasSet).sort();
            detalleCuartoFrio.data = cfData;
        }
        detRows.length = 0;
        // --- Fin Extracción Cuarto Frío ---
    }
    const gastosOtros = {};
    const gastosTipos = [];
    const gastosSc = [];
    const corteReporteGastosApp = CORTE_GASTOS_APP;
    const agregarGasto = (ruta, concepto, semKey, monto) => {
        if (!ruta || !concepto || !semKey || monto <= 0)
            return;
        if (!gastosSc.includes(ruta))
            gastosSc.push(ruta);
        if (!gastosTipos.includes(concepto))
            gastosTipos.push(concepto);
        if (!gastosOtros[ruta])
            gastosOtros[ruta] = {};
        if (!gastosOtros[ruta][concepto])
            gastosOtros[ruta][concepto] = {};
        gastosOtros[ruta][concepto][semKey] = (gastosOtros[ruta][concepto][semKey] || 0) + monto;
    };
    if (wsGastos) {
        const gasRows = XLSX.utils.sheet_to_json(wsGastos, { header: 1, raw: true, blankrows: false });
        const gasHeaders = (gasRows[0] || []).map(h => String(h || '').trim());
        const gastoCols = [];
        for (let i = 2; i < gasHeaders.length; i++) {
            if (gasHeaders[i])
                gastoCols.push({ idx: i, h: gasHeaders[i] });
        }
        const _conceptoGasto = (tipo, detSc) => {
            const tl = tipo.toLowerCase();
            if (tl === 'viaje / caseta')
                return 'VIATICOS_CASETAS';
            if (tl === 'gasolina / diésel')
                return 'GASOLINA';
            if (tl.includes('merma'))
                return 'MERMA_BODEGA';
            if (tl.includes('renta'))
                return 'RENTA_BODEGA';
            if (tl.includes('nomina') || tl.includes('nómina'))
                return 'NOMINA_BODEGA';
            if (tl.includes('empaque'))
                return 'EMPAQUE_INSUMOS';
            return tipo.toUpperCase();
        };
        for (let i = 1; i < gasRows.length; i++) {
            const row = gasRows[i];
            if (!row)
                continue;
            const dtObj = parseExcelDate(row[0]);
            // La hoja anterior conserva únicamente el histórico hasta junio de 2026.
            if (dtObj && dtObj >= corteReporteGastosApp)
                continue;
            let semKey = null;
            if (dtObj) {
                semKey = semanaDesdeFecha(dtObj);
            }
            if (!semKey)
                continue;
            const sc = String(row[1] || '').trim();
            const scUpper = sc.toUpperCase();
            let finalSc = scUpper.startsWith('SC') ? scUpper : 'NA';
            let scDetalle = scUpper;
            if (scUpper.includes('TIJUANA') || scUpper.includes('PLAYAS') || scUpper.includes('PACIFICO') || scUpper.includes('ENSENADA') || scUpper.includes('TECATE') || scUpper.includes('ROSARITO') || scUpper.includes('LOMAS DE SANTA FE') || scUpper.includes('DIAZ ORDAZ')) {
                finalSc = 'TIJUANA';
            }
            else if (scUpper.includes('MEXICALI') || scUpper.includes('SAN PEDRO') || scUpper.includes('GALERIAS')) {
                finalSc = 'MEXICALI';
            }
            else if (!scUpper.startsWith('SC') && scUpper !== '') {
                finalSc = scUpper;
            }
            for (const gc of gastoCols) {
                const monto = sv(row[gc.idx]);
                if (monto > 0) {
                    const concepto = _conceptoGasto(gc.h || '', scDetalle);
                    agregarGasto(finalSc, concepto, semKey, monto);
                }
            }
        }
        gasRows.length = 0;
    }
    // Desde el 29 de junio de 2026, Otros Gastos se obtiene de REPORTE-GASTOSAPP.
    // Columnas utilizadas: Tienda, Fecha del Gasto, Categoria y Monto.
    // Si están activos los gastos externos se agregan después, en agregarGastosApp.
    if (wsReporteGastosApp && !(0, gastos_app_1.gastosExternosActivos)()) {
        const appRows = XLSX.utils.sheet_to_json(wsReporteGastosApp, { header: 1, raw: true, blankrows: false });
        const parseFechaGastoApp = (value) => {
            if (typeof value === 'number') {
                const excelDate = new Date(Math.round((value - 25569) * 86400 * 1000));
                if (isNaN(excelDate.getTime()))
                    return null;
                const day = excelDate.getUTCDate();
                const month = excelDate.getUTCMonth() + 1;
                const year = excelDate.getUTCFullYear();
                // IMPORTANTE: SharePoint / PowerAutomate invierte el mes y el día (formato US MM/DD/YYYY)
                // para todos los días <= 12 (ej. 10/7/2026 lo toma como Oct 7).
                // Intercambiamos el mes y el día para restaurar la fecha correcta (DD/MM/YYYY).
                const corrected = new Date(year, day - 1, month);
                return corrected;
            }
            if (typeof value === 'string') {
                const match = value.trim().match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
                if (match) {
                    const day = Number(match[1]);
                    const month = Number(match[2]);
                    const year = Number(match[3]);
                    const parsed = new Date(year, month - 1, day);
                    if (parsed.getFullYear() === year && parsed.getMonth() === month - 1 && parsed.getDate() === day)
                        return parsed;
                    return null;
                }
            }
            return parseExcelDate(value);
        };
        const appHeaders = (appRows[0] || []).map(gastos_app_1.normalizar);
        const idxAppTienda = appHeaders.indexOf('TIENDA');
        const idxAppFechaGasto = appHeaders.indexOf('FECHA DEL GASTO');
        const idxAppCategoria = appHeaders.indexOf('CATEGORIA');
        const idxAppMonto = appHeaders.indexOf('MONTO');
        if (idxAppTienda >= 0 && idxAppFechaGasto >= 0 && idxAppCategoria >= 0 && idxAppMonto >= 0) {
            for (let i = 1; i < appRows.length; i++) {
                const row = appRows[i];
                if (!row)
                    continue;
                const fechaGasto = parseFechaGastoApp(row[idxAppFechaGasto]);
                // Ignorar registros de junio aunque se hayan capturado durante julio.
                if (!fechaGasto || fechaGasto < corteReporteGastosApp)
                    continue;
                const monto = sv(row[idxAppMonto]);
                if (monto <= 0)
                    continue;
                const ruta = (0, gastos_app_1.rutaDesdeTienda)(row[idxAppTienda]);
                const categoria = (0, gastos_app_1.normalizar)(row[idxAppCategoria]);
                if (!ruta || !categoria)
                    continue;
                const semKey = semanaDesdeFecha(fechaGasto);
                if (!semKey)
                    continue;
                agregarGasto(ruta, categoria, semKey, monto);
            }
        }
        else {
            console.warn('REPORTE-GASTOSAPP no contiene las columnas requeridas: Tienda, Fecha del Gasto, Categoria y Monto.');
        }
        appRows.length = 0;
    }
    // Drop the remaining worksheet objects before serializing the result. The
    // workbook is only an intermediate parser structure and must not coexist
    // with the complete dashboard payload during JSON.stringify.
    wsDetalle = null;
    wsGastos = null;
    wsReporteGastosApp = null;
    for (const sheetName of wb.SheetNames)
        delete wb.Sheets[sheetName];
    wb.SheetNames.length = 0;
    const resultDict = {
        _source_cache_key: cacheKey,
        _source_last_modified: sourceLastModified,
        semanas, tiendas, productos,
        fecha_por_semana: fechaPorSemana,
        semana_to_week_starts: weekStartsToSemana,
        data,
        totales_tienda: totalesTienda,
        raw_semana: rawSemana,
        raw_prod_semana: rawProdSemana,
        totales_prod_tienda: totalesProdTienda,
        resumen_diario: resumenDiario,
        resumen_has_field1: idxField1 >= 0,
        mermas_diarias: mermasDiarias,
        inventario_por_tienda: inventarioPorTienda,
        inventario_por_producto: inventarioPorProducto,
        detalle_inventario: detalleInventario,
        detalle_cuartofrio: detalleCuartoFrio,
        producto_gasto: PRODUCTO_GASTO,
        tienda_ruta: TIENDA_RUTA,
        gasto_data: gastoData,
        gastos_otros: gastosOtros,
        gastos_tipos: gastosTipos,
        gastos_sc: gastosSc
    };
    try {
        const serialized = JSON.stringify(resultDict);
        fs.writeFileSync(dataCacheFile, serialized);
        fs.writeFileSync(CACHE_LATEST, serialized);
    }
    catch (e) { }
    return resultDict;
}
/**
 * Devuelve el tablero con los gastos de la app sumados. No modifica `base`, así
 * que se puede llamar en cada consulta sin acumular importes.
 */
function agregarGastosApp(base, gastos) {
    const otros = structuredClone(base.gastos_otros || {});
    const tipos = [...(base.gastos_tipos || [])];
    const rutas = [...(base.gastos_sc || [])];
    const semanas = new Set((base.semanas || []).map(Number));
    for (const g of gastos) {
        const [anio, mes, dia] = g.fecha.split('-').map(Number);
        const fecha = new Date(anio, mes - 1, dia);
        if (fecha < CORTE_GASTOS_APP || !(g.monto > 0))
            continue;
        const ruta = (0, gastos_app_1.rutaDesdeTienda)(g.tienda);
        const categoria = (0, gastos_app_1.normalizar)(g.categoria);
        if (!ruta || !categoria)
            continue;
        const iso = getISOWeekInfo(fecha);
        let semana = iso.year * 100 + iso.week;
        if (!semanas.has(semana)) {
            const inicio = new Date(fecha);
            inicio.setDate(inicio.getDate() - inicio.getDay());
            semana = base.semana_to_week_starts?.[formatDateYMD(inicio)];
            if (!semana)
                continue; // aún no hay ventas de esa semana en el tablero
        }
        if (!rutas.includes(ruta))
            rutas.push(ruta);
        if (!tipos.includes(categoria))
            tipos.push(categoria);
        const porTipo = ((otros[ruta] ??= {})[categoria] ??= {});
        porTipo[semana] = (porTipo[semana] || 0) + g.monto;
    }
    return { ...base, gastos_otros: otros, gastos_tipos: tipos, gastos_sc: rutas };
}
//# sourceMappingURL=data_processing.js.map