/**
 * Valores fijos de los planos mientras no se configuran desde el admin
 * (change `siesa-item-plans`, D7). Están en un solo lugar a propósito.
 */

/** Parámetros (guía 10.4): unidad de venta del producto terminado. */
export const PARAMETERS_SALES_UNIT = 'UND';
/** Parámetros (guía 10.4, catálogo 9.3): bodega de asignación de planta distribución. */
export const PARAMETERS_WAREHOUSE = 'RCAL';

/**
 * Descripciones técnicas (guía 10.6): obligatorios que Rymel todavía no tiene.
 * Van con los valores del ejemplo de la guía y se muestran como provisionales
 * hasta definir de dónde salen (change `siesa-item-plans`, D9).
 */
export const TECHNICAL_PROVISIONAL_VALUES = {
  'Liquido aislante': 'VEGETAL',
  Familia: '9.24',
  'Descripción Familia': '3-(150-400]-15-PS',
  'Unid/Equivalente': '3',
  Derivaciones: '0, ± 2,5%, ± 5%',
} as const;

/** Código de la descripción técnica: CV, Datos Básicos Convencionales (guía 6.4). */
export const TECHNICAL_DESCRIPTION_CODE = 'CV';
