/**
 * Valores que pone la API de planos cuando no se envían. Los que el tipo
 * puede fijar se configuran en el admin (change `siesa-fixed-values`).
 */

/**
 * Lo que la API pone sola y por eso ya no se envía (guía v1.1, secciones 4 y
 * 7; change `siesa-guia-v1-1`): la unidad de venta de Parámetros y el código
 * de la descripción técnica. Se muestran en la vista previa como «Lo pone la API».
 */
export const API_SALES_UNIT = 'UND';
/** Grupo impositivo que pone la API en el General de producto terminado (guía 6.1). */
export const API_TAX_GROUP = '0001';
export const API_TECHNICAL_DESCRIPTION_CODE = 'CV';
export const API_ORIGIN = 'Lo pone la API';

/**
 * Un valor del tipo que se puede dejar vacío para que lo ponga la API (change
 * `siesa-fixed-values`): con dato se envía y su origen es «Tipo».
 */
export const TYPE_ORIGIN = 'Tipo';
