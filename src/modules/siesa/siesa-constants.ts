/**
 * Valores fijos de los planos mientras no se configuran desde el admin
 * (change `siesa-item-plans`, D7). Están en un solo lugar a propósito.
 */

/**
 * Lo que la API pone sola y por eso ya no se envía (guía v1.1, secciones 4 y
 * 7; change `siesa-guia-v1-1`): la unidad de venta de Parámetros y el código
 * de la descripción técnica. Se muestran en la vista previa como «Lo pone la API».
 */
export const API_SALES_UNIT = 'UND';
export const API_TECHNICAL_DESCRIPTION_CODE = 'CV';
export const API_ORIGIN = 'Lo pone la API';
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
