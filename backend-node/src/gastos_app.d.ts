export type GastoApp = {
    fecha: string;
    tienda: string;
    categoria: string;
    monto: number;
};
export type LecturaGastos = {
    gastos: GastoApp[];
    leidoEn: string;
};
export declare function gastosExternosActivos(): boolean;
export declare function normalizar(value: any): string;
export declare function rutaDesdeTienda(value: any): string;
/** Lee de nuevo si ya pasó la vigencia. Nunca lanza error: el tablero debe abrir. */
export declare function obtenerGastosApp(): Promise<{
    lectura: LecturaGastos | null;
    alDia: boolean;
}>;
//# sourceMappingURL=gastos_app.d.ts.map