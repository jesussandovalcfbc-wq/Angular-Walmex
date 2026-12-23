import { type GastoApp } from './gastos_app';
export declare function invalidateDashboardCache(): void;
export declare function cargarGasolina(): Promise<any>;
export declare function cargarNomina(): Promise<any>;
export declare function cargarDatos(cacheKey?: string): Promise<any>;
/**
 * Devuelve el tablero con los gastos de la app sumados. No modifica `base`, así
 * que se puede llamar en cada consulta sin acumular importes.
 */
export declare function agregarGastosApp(base: any, gastos: GastoApp[]): any;
//# sourceMappingURL=data_processing.d.ts.map