/**
 * Reglas compartidas por tipos y subtipos: formato del código, normalización
 * para comparar y detección de violaciones de índice único de SQL Server.
 */

/**
 * Código de tipo o subtipo. Sin guiones: el guion separa los segmentos de
 * `element.sap_refence`, donde va escrito el código del subtipo. El admin
 * repite esta regla en `project-admin/src/utils/catalogCode.ts`.
 */
export const CATALOG_CODE_PATTERN = /^[A-Z0-9]{1,10}$/;
export const CATALOG_CODE_MESSAGE =
  'El código debe tener de 1 a 10 caracteres, solo letras A–Z y dígitos';

/** Lo que se guarda: sin espacios alrededor y en mayúsculas. */
export const normalizeCode = (value: unknown): unknown =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

export const trimString = (value: unknown): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Para comparar nombres: sin mayúsculas, tildes ni espacios sobrantes. */
export const comparableName = (name: string): string =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

/** 2601 (índice único) y 2627 (restricción UNIQUE) de SQL Server. */
export const isUniqueViolation = (error: unknown): boolean => {
  const candidates = [
    error,
    (error as { driverError?: unknown })?.driverError,
    (error as { originalError?: { info?: unknown } })?.originalError?.info,
  ];
  return candidates.some((candidate) => {
    const number = (candidate as { number?: number } | undefined)?.number;
    return number === 2601 || number === 2627;
  });
};
