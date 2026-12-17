/**
 * Códigos de Siesa del tipo, para el plano General del producto terminado
 * (guía de la API de planos Siesa, secciones 4 y 6.1).
 *
 * Se escriben tal como existen en Siesa: solo letras sin tilde y números, sin
 * espacios, y siempre como texto para no perder ceros a la izquierda. No se
 * pasan a mayúsculas: Siesa los compara tal cual.
 */
export const SIESA_CODE_PATTERN = /^[A-Za-z0-9]+$/;

export const SIESA_CODES = {
  siesaInventoryType: { label: 'Tipo de inventario', maxLength: 14 },
  siesaInventoryUnit: { label: 'Unidad de inventario', maxLength: 4 },
  siesaSerialConfig: { label: 'Configuración de serial', maxLength: 10 },
} as const;

export type SiesaCodeKey = keyof typeof SIESA_CODES;
export const SIESA_CODE_KEYS = Object.keys(SIESA_CODES) as SiesaCodeKey[];

export const siesaCodeMessage = (key: SiesaCodeKey): string =>
  `${SIESA_CODES[key].label}: solo letras sin tilde y números, sin espacios`;

export const siesaCodeLengthMessage = (key: SiesaCodeKey): string =>
  `${SIESA_CODES[key].label}: máximo ${SIESA_CODES[key].maxLength} caracteres`;

/** Sin espacios alrededor; vacío significa «sin código» y se guarda `NULL`. */
export const emptyToNull = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};
