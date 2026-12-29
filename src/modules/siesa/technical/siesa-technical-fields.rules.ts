/**
 * Validación de la lista de campos de la descripción técnica de un tipo
 * (change `siesa-technical-fields`). Función pura: el servicio solo añade lo
 * que depende de la base (campos del elemento del tipo).
 */
import { textProblem } from '../plan-rules';
import { TechnicalFieldSource } from './siesa-technical-field.entity';

export const TECHNICAL_FIELDS_MAX = 100;
export const NAME_MAX = 100;
/** Guía 6.4: el código del campo admite 50 y el dato 60. */
export const SIESA_FIELD_MAX = 50;
export const VALUE_MAX = 60;

const SOURCES = Object.values(TechnicalFieldSource);
const WITH_FIELD = [
  TechnicalFieldSource.SAP_SEGMENT,
  TechnicalFieldSource.ELEMENT_FIELD,
];

export interface TechnicalFieldInput {
  name: string;
  siesaField: string;
  required: boolean;
  source: TechnicalFieldSource;
  fieldKey: string | null;
  fixedValue: string | null;
  /** Solo con `FIXED`; en otro origen se guarda en falso. */
  provisional: boolean;
}

export interface TechnicalFieldProblem {
  path: string;
  message: string;
}

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;

export const validateTechnicalFields = (
  input: unknown,
): { fields: TechnicalFieldInput[]; problems: TechnicalFieldProblem[] } => {
  const problems: TechnicalFieldProblem[] = [];
  if (!Array.isArray(input)) {
    return {
      fields: [],
      problems: [{ path: 'fields', message: 'Los campos deben ser una lista' }],
    };
  }
  if (input.length > TECHNICAL_FIELDS_MAX) {
    problems.push({
      path: 'fields',
      message: `Máximo ${TECHNICAL_FIELDS_MAX} campos por tipo`,
    });
  }
  const fields: TechnicalFieldInput[] = [];
  const seen = new Map<string, number>();

  input.forEach((raw: Record<string, unknown> | null, index) => {
    const at = (key: string) => `fields[${index}].${key}`;
    const before = problems.length;
    if (!raw || typeof raw !== 'object') {
      problems.push({ path: `fields[${index}]`, message: 'Campo no válido' });
      return;
    }
    const name = text(raw.name);
    if (!name)
      problems.push({ path: at('name'), message: 'El nombre es obligatorio' });
    else if (name.length > NAME_MAX)
      problems.push({
        path: at('name'),
        message: `El nombre admite máximo ${NAME_MAX} caracteres`,
      });

    const siesaField = text(raw.siesaField);
    const fieldProblem = textProblem(siesaField, SIESA_FIELD_MAX, {
      required: true,
      missing: 'El nombre en Siesa es obligatorio',
    });
    if (fieldProblem)
      problems.push({
        path: at('siesaField'),
        message: `Nombre en Siesa: ${fieldProblem.charAt(0).toLowerCase()}${fieldProblem.slice(1)}`,
      });
    else if (siesaField) {
      const key = siesaField.toLocaleLowerCase('es');
      const first = seen.get(key);
      if (first !== undefined)
        problems.push({
          path: at('siesaField'),
          message: `«${siesaField}» ya está en la fila ${first + 1}: cada campo se envía una sola vez`,
        });
      else seen.set(key, index);
    }

    if (raw.required !== undefined && typeof raw.required !== 'boolean')
      problems.push({
        path: at('required'),
        message: 'Obligatorio debe ser verdadero o falso',
      });

    const source = raw.source as TechnicalFieldSource;
    if (!SOURCES.includes(source)) {
      problems.push({ path: at('source'), message: 'Origen no válido' });
    }
    const fieldKey = WITH_FIELD.includes(source) ? text(raw.fieldKey) : null;
    if (WITH_FIELD.includes(source) && !fieldKey)
      problems.push({
        path: at('fieldKey'),
        message: 'Elige el campo del elemento',
      });
    const fixedValue =
      source === TechnicalFieldSource.FIXED ? text(raw.fixedValue) : null;
    if (source === TechnicalFieldSource.FIXED) {
      const valueProblem = textProblem(fixedValue, VALUE_MAX, {
        required: true,
        missing: 'El valor fijo es obligatorio',
      });
      if (valueProblem)
        problems.push({ path: at('fixedValue'), message: valueProblem });
    }

    if (raw.provisional !== undefined && typeof raw.provisional !== 'boolean')
      problems.push({
        path: at('provisional'),
        message: 'Provisional debe ser verdadero o falso',
      });

    if (problems.length === before)
      fields.push({
        name: name!,
        siesaField: siesaField!,
        required: raw.required === true,
        source,
        fieldKey,
        fixedValue,
        provisional:
          source === TechnicalFieldSource.FIXED && raw.provisional === true,
      });
  });
  return { fields, problems };
};
