/**
 * Reglas de los campos de un elemento (change element-fields-admin, D3).
 *
 * `field.base` guarda un objeto `{ clave: definición }`; el orden de sus claves
 * es el orden en que el cliente muestra los inputs. La administración trabaja
 * con un arreglo ordenado y estas funciones convierten entre las dos formas.
 *
 * El vocabulario de validaciones es el que ya aplica `project-front` en
 * `commons/functions.ts` (`validateNumberField` / `validateStringField`): aquí
 * solo se garantiza que lo guardado tenga sentido.
 */

export const ELEMENT_FIELD_TYPES = ['number', 'string'] as const;
export type ElementFieldType = (typeof ELEMENT_FIELD_TYPES)[number];

/** La agrega el cliente a todo elemento (`ElementForm.tsx`). */
export const RESERVED_FIELD_KEYS = ['specification'];

export const FIELD_KEY_PATTERN = /^[a-z][a-zA-Z0-9]{0,49}$/;
export const LABEL_MAX = 100;
export const DESCRIPTION_MAX = 255;
export const DECIMALS_MAX = 10;
export const LENGTH_MAX = 255;
export const PATTERN_MAX = 200;
export const GROUP_MAX = 50;

export interface NumberValidations {
  positives?: boolean;
  negatives?: boolean;
  integer?: boolean;
  decimalsNumber?: number;
  range?: { min: number; max: number };
  group?: number[];
}

export interface StringValidations {
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  group?: string[];
}

export interface ElementFieldDefinition {
  key: string;
  label: string;
  type: ElementFieldType;
  value?: number | string;
  sapReference: boolean;
  descriptionInfo?: string;
  validations?: NumberValidations | StringValidations;
}

/** Un problema, con la ruta del atributo: `fields[2].validations.range`. */
export interface FieldProblem {
  path: string;
  message: string;
}

const FIELD_ATTRIBUTES = [
  'key',
  'label',
  'type',
  'value',
  'sapReference',
  'descriptionInfo',
  'validations',
];
const NUMBER_VALIDATIONS = [
  'positives',
  'negatives',
  'integer',
  'decimalsNumber',
  'range',
  'group',
];
const STRING_VALIDATIONS = ['minLength', 'maxLength', 'pattern', 'group'];

type Loose = Record<string, unknown>;

const isObject = (value: unknown): value is Loose =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isIntIn = (value: unknown, min: number, max: number): value is number =>
  Number.isInteger(value) &&
  (value as number) >= min &&
  (value as number) <= max;

/** Decimales de un número tal como se escribe (`1.25` → 2). */
export const decimalsOf = (value: number): number => {
  if (Number.isInteger(value)) return 0;
  const text = String(value);
  const exponent = /e-(\d+)$/.exec(text);
  if (exponent) {
    const mantissa = text.split('e')[0].split('.')[1] ?? '';
    return Number(exponent[1]) + mantissa.length;
  }
  return text.split('.')[1]?.length ?? 0;
};

/** Lo que un valor numérico no cumple de sus validaciones (sin `group`). */
const numberProblems = (value: number, rules: NumberValidations): string[] => {
  const problems: string[] = [];
  if (rules.positives && value <= 0) problems.push(`${value} no es positivo`);
  if (rules.negatives && value >= 0) problems.push(`${value} no es negativo`);
  if (rules.integer && !Number.isInteger(value)) {
    problems.push(`${value} no es entero`);
  }
  if (
    rules.decimalsNumber !== undefined &&
    decimalsOf(value) > rules.decimalsNumber
  ) {
    problems.push(`${value} tiene más de ${rules.decimalsNumber} decimales`);
  }
  if (rules.range && (value < rules.range.min || value > rules.range.max)) {
    problems.push(
      `${value} está fuera del rango ${rules.range.min} a ${rules.range.max}`,
    );
  }
  return problems;
};

/** Lo que un texto no cumple de sus validaciones (sin `group`). */
const stringProblems = (value: string, rules: StringValidations): string[] => {
  const problems: string[] = [];
  if (rules.minLength !== undefined && value.length < rules.minLength) {
    problems.push(`«${value}» tiene menos de ${rules.minLength} caracteres`);
  }
  if (rules.maxLength !== undefined && value.length > rules.maxLength) {
    problems.push(`«${value}» tiene más de ${rules.maxLength} caracteres`);
  }
  if (rules.pattern !== undefined && !new RegExp(rules.pattern).test(value)) {
    problems.push(`«${value}» no cumple el patrón`);
  }
  return problems;
};

const compiles = (pattern: string): boolean => {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
};

/**
 * Validaciones de un campo numérico. Devuelve las normalizadas (sin las
 * vacías) y anota los problemas en `problems`.
 */
const checkNumberValidations = (
  raw: Loose,
  path: string,
  problems: FieldProblem[],
): NumberValidations => {
  const out: NumberValidations = {};
  const at = (attribute: string) => `${path}.${attribute}`;

  for (const flag of ['positives', 'negatives', 'integer'] as const) {
    if (raw[flag] === undefined || raw[flag] === null) continue;
    if (typeof raw[flag] !== 'boolean') {
      problems.push({ path: at(flag), message: 'Debe ser verdadero o falso' });
    } else if (raw[flag]) {
      out[flag] = true;
    }
  }
  if (out.positives && out.negatives) {
    problems.push({
      path,
      message: 'Un número no puede ser positivo y negativo a la vez',
    });
  }

  if (raw.decimalsNumber !== undefined && raw.decimalsNumber !== null) {
    if (!isIntIn(raw.decimalsNumber, 0, DECIMALS_MAX)) {
      problems.push({
        path: at('decimalsNumber'),
        message: `Los decimales deben ser un entero de 0 a ${DECIMALS_MAX}`,
      });
    } else {
      out.decimalsNumber = raw.decimalsNumber;
    }
  }
  if (
    out.integer &&
    out.decimalsNumber !== undefined &&
    out.decimalsNumber > 0
  ) {
    problems.push({
      path,
      message: 'Un número entero no puede llevar decimales',
    });
  }

  if (raw.range !== undefined && raw.range !== null) {
    const range = raw.range;
    if (
      !isObject(range) ||
      !isFiniteNumber(range.min) ||
      !isFiniteNumber(range.max)
    ) {
      problems.push({
        path: at('range'),
        message: 'El rango necesita un mínimo y un máximo numéricos',
      });
    } else if (range.min > range.max) {
      problems.push({
        path: at('range'),
        message: 'El mínimo no puede ser mayor que el máximo',
      });
    } else {
      out.range = { min: range.min, max: range.max };
    }
  }

  if (raw.group !== undefined && raw.group !== null) {
    const group = raw.group;
    if (
      !Array.isArray(group) ||
      group.length === 0 ||
      group.length > GROUP_MAX ||
      !group.every(isFiniteNumber)
    ) {
      problems.push({
        path: at('group'),
        message: `Los valores permitidos deben ser de 1 a ${GROUP_MAX} números`,
      });
    } else if (new Set(group).size !== group.length) {
      problems.push({
        path: at('group'),
        message: 'Los valores permitidos no pueden repetirse',
      });
    } else {
      const wrong = group.flatMap((value) => numberProblems(value, out));
      if (wrong.length) {
        problems.push({ path: at('group'), message: wrong.join('; ') });
      } else {
        out.group = [...group];
      }
    }
  }
  return out;
};

const checkStringValidations = (
  raw: Loose,
  path: string,
  problems: FieldProblem[],
): StringValidations => {
  const out: StringValidations = {};
  const at = (attribute: string) => `${path}.${attribute}`;

  for (const bound of ['minLength', 'maxLength'] as const) {
    if (raw[bound] === undefined || raw[bound] === null) continue;
    if (!isIntIn(raw[bound], 0, LENGTH_MAX)) {
      problems.push({
        path: at(bound),
        message: `Debe ser un entero de 0 a ${LENGTH_MAX}`,
      });
    } else {
      out[bound] = raw[bound];
    }
  }
  if (
    out.minLength !== undefined &&
    out.maxLength !== undefined &&
    out.minLength > out.maxLength
  ) {
    problems.push({
      path: at('minLength'),
      message: 'El mínimo de caracteres no puede ser mayor que el máximo',
    });
  }

  if (raw.pattern !== undefined && raw.pattern !== null && raw.pattern !== '') {
    if (typeof raw.pattern !== 'string' || raw.pattern.length > PATTERN_MAX) {
      problems.push({
        path: at('pattern'),
        message: `El patrón debe ser un texto de hasta ${PATTERN_MAX} caracteres`,
      });
    } else if (!compiles(raw.pattern)) {
      problems.push({
        path: at('pattern'),
        message: 'El patrón no es una expresión regular válida',
      });
    } else {
      out.pattern = raw.pattern;
    }
  }

  if (raw.group !== undefined && raw.group !== null) {
    const group = raw.group;
    if (
      !Array.isArray(group) ||
      group.length === 0 ||
      group.length > GROUP_MAX ||
      !group.every((value) => typeof value === 'string' && value.length > 0)
    ) {
      problems.push({
        path: at('group'),
        message: `Los valores permitidos deben ser de 1 a ${GROUP_MAX} textos no vacíos`,
      });
    } else if (new Set(group).size !== group.length) {
      problems.push({
        path: at('group'),
        message: 'Los valores permitidos no pueden repetirse',
      });
    } else {
      const wrong = (group as string[]).flatMap((value) =>
        stringProblems(value, out),
      );
      if (wrong.length) {
        problems.push({ path: at('group'), message: wrong.join('; ') });
      } else {
        out.group = [...(group as string[])];
      }
    }
  }
  return out;
};

const checkField = (
  raw: unknown,
  index: number,
  problems: FieldProblem[],
): ElementFieldDefinition | null => {
  const path = `fields[${index}]`;
  if (!isObject(raw)) {
    problems.push({ path, message: 'Cada campo debe ser un objeto' });
    return null;
  }
  const before = problems.length;
  const at = (attribute: string) => `${path}.${attribute}`;

  const unknown = Object.keys(raw).filter(
    (attribute) => !FIELD_ATTRIBUTES.includes(attribute),
  );
  if (unknown.length) {
    problems.push({
      path,
      message: `Atributos no admitidos: ${unknown.join(', ')}`,
    });
  }

  const key = typeof raw.key === 'string' ? raw.key.trim() : raw.key;
  if (typeof key !== 'string' || !FIELD_KEY_PATTERN.test(key)) {
    problems.push({
      path: at('key'),
      message:
        'La clave empieza con minúscula y lleva solo letras y dígitos (hasta 50), p. ej. «primaryVoltage»',
    });
  } else if (RESERVED_FIELD_KEYS.includes(key)) {
    problems.push({
      path: at('key'),
      message: `«${key}» está reservada: el cliente la agrega a todo elemento`,
    });
  }

  const label = typeof raw.label === 'string' ? raw.label.trim() : '';
  if (!label || label.length > LABEL_MAX) {
    problems.push({
      path: at('label'),
      message: `La etiqueta es obligatoria, de hasta ${LABEL_MAX} caracteres`,
    });
  }

  const type = raw.type as ElementFieldType;
  if (!ELEMENT_FIELD_TYPES.includes(type)) {
    problems.push({
      path: at('type'),
      message: 'El tipo debe ser número o texto',
    });
  }

  if (
    raw.sapReference !== undefined &&
    raw.sapReference !== null &&
    typeof raw.sapReference !== 'boolean'
  ) {
    problems.push({
      path: at('sapReference'),
      message: 'Debe ser verdadero o falso',
    });
  }

  let descriptionInfo: string | undefined;
  if (raw.descriptionInfo !== undefined && raw.descriptionInfo !== null) {
    if (typeof raw.descriptionInfo !== 'string') {
      problems.push({ path: at('descriptionInfo'), message: 'Debe ser texto' });
    } else if (raw.descriptionInfo.trim().length > DESCRIPTION_MAX) {
      problems.push({
        path: at('descriptionInfo'),
        message: `La ayuda puede tener hasta ${DESCRIPTION_MAX} caracteres`,
      });
    } else {
      descriptionInfo = raw.descriptionInfo.trim() || undefined;
    }
  }

  let validations: NumberValidations | StringValidations = {};
  if (raw.validations !== undefined && raw.validations !== null) {
    const vpath = at('validations');
    if (!isObject(raw.validations)) {
      problems.push({
        path: vpath,
        message: 'Las validaciones deben ser un objeto',
      });
    } else if (ELEMENT_FIELD_TYPES.includes(type)) {
      const allowed =
        type === 'number' ? NUMBER_VALIDATIONS : STRING_VALIDATIONS;
      const foreign = Object.keys(raw.validations).filter(
        (attribute) => !allowed.includes(attribute),
      );
      if (foreign.length) {
        problems.push({
          path: vpath,
          message: `No aplican a un campo de ${type === 'number' ? 'número' : 'texto'}: ${foreign.join(', ')}`,
        });
      }
      validations =
        type === 'number'
          ? checkNumberValidations(raw.validations, vpath, problems)
          : checkStringValidations(raw.validations, vpath, problems);
    }
  }

  let value: number | string | undefined;
  if (raw.value !== undefined && raw.value !== null && raw.value !== '') {
    if (type === 'number' && !isFiniteNumber(raw.value)) {
      problems.push({
        path: at('value'),
        message: 'El valor por defecto debe ser un número',
      });
    } else if (type === 'string' && typeof raw.value !== 'string') {
      problems.push({
        path: at('value'),
        message: 'El valor por defecto debe ser texto',
      });
    } else if (problems.length === before) {
      const wrong =
        type === 'number'
          ? numberProblems(
              raw.value as number,
              validations as NumberValidations,
            )
          : stringProblems(
              raw.value as string,
              validations as StringValidations,
            );
      const group = (validations as { group?: unknown[] }).group;
      if (group && !group.includes(raw.value)) {
        wrong.push(`${String(raw.value)} no está entre los valores permitidos`);
      }
      if (wrong.length) {
        problems.push({
          path: at('value'),
          message: `El valor por defecto no cumple sus validaciones: ${wrong.join('; ')}`,
        });
      } else {
        value = raw.value as number | string;
      }
    }
  }

  if (problems.length > before) return null;
  return {
    key: key as string,
    label,
    type,
    ...(value === undefined ? {} : { value }),
    sapReference: raw.sapReference === true,
    ...(descriptionInfo === undefined ? {} : { descriptionInfo }),
    ...(Object.keys(validations).length ? { validations } : {}),
  };
};

/**
 * Valida y normaliza los campos de un conjunto. Si hay problemas, `fields`
 * no sirve para guardar.
 */
export const validateElementFields = (
  input: unknown,
): { fields: ElementFieldDefinition[]; problems: FieldProblem[] } => {
  const problems: FieldProblem[] = [];
  if (!Array.isArray(input)) {
    return {
      fields: [],
      problems: [{ path: 'fields', message: 'Los campos deben ser una lista' }],
    };
  }
  const fields: ElementFieldDefinition[] = [];
  const seen = new Map<string, number>();
  input.forEach((raw, index) => {
    const field = checkField(raw, index, problems);
    const key =
      isObject(raw) && typeof raw.key === 'string' ? raw.key.trim() : '';
    if (key && seen.has(key)) {
      problems.push({
        path: `fields[${index}].key`,
        message: `La clave «${key}» ya la usa el campo ${seen.get(key)! + 1}`,
      });
    } else if (key) {
      seen.set(key, index);
    }
    if (field) fields.push(field);
  });
  return { fields, problems };
};

/** Arreglo → objeto de `field.base`, en el mismo orden. */
export const toFieldBase = (
  fields: ElementFieldDefinition[],
): Record<string, Omit<ElementFieldDefinition, 'key'>> =>
  Object.fromEntries(
    fields.map(
      ({
        key,
        label,
        type,
        value,
        sapReference,
        validations,
        descriptionInfo,
      }) => [
        key,
        {
          label,
          type,
          ...(value === undefined ? {} : { value }),
          sapReference,
          ...(validations ? { validations } : {}),
          ...(descriptionInfo === undefined ? {} : { descriptionInfo }),
        },
      ],
    ),
  );

/**
 * `field.base` → arreglo, sin validar: lo guardado se muestra tal cual para
 * que el administrador lo corrija. Un JSON roto da una lista vacía.
 */
export const fromFieldBase = (
  base: string | null | undefined,
): ElementFieldDefinition[] => {
  if (!base) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(base);
  } catch {
    return [];
  }
  if (!isObject(parsed)) return [];
  return Object.entries(parsed).map(([key, definition]) => ({
    ...(isObject(definition) ? definition : {}),
    key,
  })) as ElementFieldDefinition[];
};
