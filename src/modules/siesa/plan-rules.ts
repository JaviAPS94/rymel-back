/**
 * Reglas de la guía de la API de planos Siesa (sección 4) que comparten los
 * planos: referencia, códigos y textos.
 */
import { firstInvalidChar } from './general-finished-good';

export const REFERENCE_MAX = 40;
const CODE_PATTERN = /^[A-Za-z0-9]+$/;

const describeChar = (char: string): string =>
  char === '\n' || char === '\r'
    ? 'saltos de línea'
    : char === '\t'
      ? 'tabulaciones'
      : `el carácter «${char}»`;

/** Problema de un texto (obligatorio o no), o `null`. */
export const textProblem = (
  value: string | null,
  max: number,
  options: { required: boolean; missing?: string },
): string | null => {
  if (!value)
    return options.required ? (options.missing ?? 'Falta el dato') : null;
  if (value.length > max)
    return `Tiene ${value.length} caracteres y Siesa admite ${max}`;
  const invalid = firstInvalidChar(value);
  return invalid ? `No se puede enviar con ${describeChar(invalid)}` : null;
};

/** Problema de un código de Siesa (solo letras sin tilde y números), o `null`. */
export const codeProblem = (
  value: string | null,
  max: number,
): string | null => {
  if (!value) return 'Falta el código';
  if (!CODE_PATTERN.test(value))
    return 'Solo letras sin tilde y números, sin espacios';
  if (value.length > max)
    return `Tiene ${value.length} caracteres y Siesa admite ${max}`;
  return null;
};

/** Referencia SAP del elemento, sin espacios al borde, y su problema. */
export const referenceOf = (sapReference: string | null | undefined) => {
  const value = sapReference?.trim() || null;
  return {
    value,
    problem: textProblem(value, REFERENCE_MAX, {
      required: true,
      missing: 'El elemento no tiene referencia SAP: revísalo en la norma',
    }),
  };
};
