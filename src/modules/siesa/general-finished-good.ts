/**
 * Armado y validación del plano General de producto terminado a partir de un
 * elemento y su diseño (spec `siesa-item-registration`: «Datos», «Límites» y
 * «Lo que falta»; design D7). Funciones puras.
 */
import { API_TAX_GROUP } from './siesa-constants';
import {
  GENERAL_FIELD_LABELS,
  GeneralFinishedGoodPayload,
} from './siesa-responses';

export type GeneralField = keyof GeneralFinishedGoodPayload;
/** `API`: no se envía y la API pone su valor (guía v1.2, sección 7). */
export type FieldOrigin = 'NORMA' | 'DISEÑO' | 'TIPO' | 'API';

/** Lo que pone la API cuando el tipo no tiene unidad de inventario (guía v1.2, 4 y 7). */
export const API_DEFAULT_UNIT = 'UND';

export interface GeneralFieldPreview {
  field: GeneralField;
  label: string;
  value: string | null;
  origin: FieldOrigin;
  /** Qué impide enviar este campo y cómo resolverlo. */
  problem: string | null;
}

/** Lo mínimo que hace falta del elemento, su tipo y el diseño. */
export interface GeneralSource {
  designCode: string | null;
  reference: string | null;
  description: string | null;
  typeName: string | null;
  siesaInventoryType: string | null;
  siesaInventoryUnit: string | null;
  siesaSerialConfig: string | null;
  siesaOrderUnit: string | null;
  siesaTaxGroup: string | null;
}

export const GENERAL_MAX_LENGTH: Record<GeneralField, number> = {
  referencia: 40,
  descripcion: 40,
  descripcionCorta: 20,
  tipoInventario: 14,
  unidadInventario: 4,
  unidadOrden: 4,
  configSerial: 10,
  grupoImpositivo: 4,
};

/** Códigos de diseño anteriores a las reglas de código (D7): no son un indicativo real. */
const PROVISIONAL_DESIGN_CODE = /^DESIGN_\d+$/;

/** Caracteres de Windows-1252 por encima de U+00FF (0x80–0x9F). */
const CP1252_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');

/** Primer carácter que no se puede escribir en el plano, o `null`. */
export const firstInvalidChar = (text: string): string | null => {
  for (const char of text) {
    const code = char.codePointAt(0)!;
    const control =
      code < 0x20 || code === 0x7f || (code >= 0x80 && code <= 0x9f);
    const latin1 = code <= 0xff;
    if (control || (!latin1 && !CP1252_EXTRA.has(char))) return char;
  }
  return null;
};

const clean = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

const describeChar = (char: string): string =>
  char === '\n' || char === '\r'
    ? 'saltos de línea'
    : char === '\t'
      ? 'tabulaciones'
      : `el carácter «${char}»`;

/** Los seis campos del General con su origen y lo que falta en cada uno. */
export const generalFields = (source: GeneralSource): GeneralFieldPreview[] => {
  const typeName = source.typeName ?? 'del elemento';
  const fromType = (label: string) =>
    `Configura el ${label.toLowerCase()} del tipo ${typeName} en el admin`;

  type Row = {
    field: GeneralField;
    value: string | null;
    origin: FieldOrigin;
    missing: string;
  };
  /** Opcional (guía v1.2): con dato en el tipo se envía; si no, la API pone `apiValue`. */
  const optional = (
    field: GeneralField,
    value: string | null,
    apiValue: string,
  ): Row =>
    clean(value)
      ? { field, value: clean(value), origin: 'TIPO', missing: '' }
      : { field, value: apiValue, origin: 'API', missing: '' };
  const inventoryUnit = clean(source.siesaInventoryUnit) ?? API_DEFAULT_UNIT;

  const rows: Row[] = [
    {
      field: 'referencia',
      value: clean(source.reference),
      origin: 'NORMA',
      missing: 'El elemento no tiene referencia SAP: revísalo en la norma',
    },
    {
      field: 'descripcion',
      value: clean(source.description),
      origin: 'NORMA',
      missing:
        'El elemento no tiene descripción: guárdalo en la norma para calcularla',
    },
    {
      field: 'descripcionCorta',
      value: clean(source.designCode),
      origin: 'DISEÑO',
      missing: 'El diseño no tiene código de diseño: guárdalo para generarlo',
    },
    {
      field: 'tipoInventario',
      value: clean(source.siesaInventoryType),
      origin: 'TIPO',
      missing: fromType('tipo de inventario'),
    },
    // Guía v1.2: opcionales. Si el tipo los tiene, se envían (la API respeta
    // lo enviado); si no, no se envían y la API pone su valor.
    optional('unidadInventario', source.siesaInventoryUnit, API_DEFAULT_UNIT),
    // La API pone la unidad de inventario (guía 6.1).
    optional('unidadOrden', source.siesaOrderUnit, inventoryUnit),
    {
      field: 'configSerial',
      value: clean(source.siesaSerialConfig),
      origin: 'TIPO',
      missing: fromType('configuración de serial'),
    },
    optional('grupoImpositivo', source.siesaTaxGroup, API_TAX_GROUP),
  ];

  return rows.map(({ field, value, origin, missing }) => {
    const max = GENERAL_MAX_LENGTH[field];
    const invalid = value ? firstInvalidChar(value) : null;
    let problem: string | null = null;
    if (!value) problem = missing;
    else if (
      field === 'descripcionCorta' &&
      PROVISIONAL_DESIGN_CODE.test(value)
    ) {
      problem =
        'El diseño tiene un código provisional: genera su código de diseño';
    } else if (value.length > max) {
      problem = `Tiene ${value.length} caracteres y Siesa admite ${max}`;
    } else if (invalid) {
      problem = `No se puede enviar con ${describeChar(invalid)}`;
    }
    return {
      field,
      label: GENERAL_FIELD_LABELS[field],
      value,
      origin,
      problem,
    };
  });
};

/**
 * El General listo para enviar, o `null` si algún campo tiene un problema.
 * Los campos que pone la API (`origin: 'API'`) no se envían.
 */
export const generalPayload = (
  fields: GeneralFieldPreview[],
): GeneralFinishedGoodPayload | null => {
  if (fields.some((field) => field.problem || !field.value)) return null;
  return Object.fromEntries(
    fields
      .filter((field) => field.origin !== 'API')
      .map((field) => [field.field, field.value]),
  ) as unknown as GeneralFinishedGoodPayload;
};
