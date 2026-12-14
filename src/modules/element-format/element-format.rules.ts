/**
 * Reglas puras de los textos del elemento (referencia SAP y descripción):
 * armado, foto de segmentos y validación al activar. No tocan la base, para
 * poder probarlas sin repositorios.
 */
import { ElementFormatSource } from './enums/element-format-source.enum';
import { ElementFormatKind } from './enums/element-format-kind.enum';
import { DesignCodeSapSegmentName } from '../design-code-rules/enums/design-code-sap-segment-name.enum';

/** Lo agrega `project-front` a los valores de todos los elementos. */
export const SPECIFICATION_KEY = 'specification';
export const ALLOWED_SEPARATORS = ['-', '_', '.', '/'];
/** La descripción admite además el espacio, que es su separador por defecto. */
export const DESCRIPTION_SEPARATORS = [' ', ...ALLOWED_SEPARATORS];
/** Límite del ERP para la descripción (design D4). */
export const DESCRIPTION_MAX_LENGTH = 40;
/** Valor de `specification` de un elemento estándar. */
export const STANDARD_SPECIFICATION = 'ST';

export const separatorsOf = (kind: ElementFormatKind): string[] =>
  kind === ElementFormatKind.DESCRIPTION
    ? DESCRIPTION_SEPARATORS
    : ALLOWED_SEPARATORS;

export const maxLengthOf = (kind: ElementFormatKind): number | null =>
  kind === ElementFormatKind.DESCRIPTION ? DESCRIPTION_MAX_LENGTH : null;

export const KIND_LABELS: Record<ElementFormatKind, string> = {
  [ElementFormatKind.SAP_REFERENCE]: 'la referencia SAP',
  [ElementFormatKind.DESCRIPTION]: 'la descripción',
};

/** Lo que necesita el código de diseño, y la única fuente que sabe leer. */
export const DESIGN_ROLE_SOURCE: Record<
  DesignCodeSapSegmentName,
  ElementFormatSource
> = {
  [DesignCodeSapSegmentName.FASE]: ElementFormatSource.ELEMENT_FIELD,
  [DesignCodeSapSegmentName.POTENCIA]: ElementFormatSource.ELEMENT_FIELD,
  [DesignCodeSapSegmentName.TENSION_PRIMARIA]:
    ElementFormatSource.ELEMENT_FIELD,
  [DesignCodeSapSegmentName.TENSION_SECUNDARIA]:
    ElementFormatSource.ELEMENT_FIELD,
  [DesignCodeSapSegmentName.SUFIJO_FINAL]: ElementFormatSource.SUBTYPE_CODE,
  [DesignCodeSapSegmentName.PAIS_CODE]: ElementFormatSource.COUNTRY_ISO,
};

export const ROLE_LABELS: Record<DesignCodeSapSegmentName, string> = {
  [DesignCodeSapSegmentName.FASE]: 'Fase',
  [DesignCodeSapSegmentName.POTENCIA]: 'Potencia',
  [DesignCodeSapSegmentName.TENSION_PRIMARIA]: 'Tensión primaria',
  [DesignCodeSapSegmentName.TENSION_SECUNDARIA]: 'Tensión secundaria',
  [DesignCodeSapSegmentName.SUFIJO_FINAL]: 'Código de subtipo',
  [DesignCodeSapSegmentName.PAIS_CODE]: 'País',
};

export const SOURCE_LABELS: Record<ElementFormatSource, string> = {
  [ElementFormatSource.ELEMENT_FIELD]: 'Campo del elemento',
  [ElementFormatSource.SUBTYPE_CODE]: 'Subtipo',
  [ElementFormatSource.TYPE_CODE]: 'Tipo',
  [ElementFormatSource.NORM_NAME]: 'Norma',
  [ElementFormatSource.COUNTRY_ISO]: 'País',
  [ElementFormatSource.LITERAL]: 'Texto fijo',
  [ElementFormatSource.SPECIFICATION_KIND]: 'Estándar / especial',
};

export interface SegmentDefinition {
  source: ElementFormatSource;
  fieldKey?: string | null;
  literal?: string | null;
  role?: DesignCodeSapSegmentName | null;
  prefix?: string | null;
  suffix?: string | null;
  separatorBefore?: string | null;
  standardText?: string | null;
}

export interface BuildContext {
  /** `key → value` de los valores del elemento. */
  values: Record<string, string>;
  subTypeCode: string;
  typeCode: string;
  normName: string;
  countryIso: string;
  /** `key → label` de `field.base`, para nombrar los segmentos. */
  fieldLabels?: Record<string, string>;
  /**
   * El elemento es especial. Si no se indica, se deduce de `specification`
   * (cualquier valor distinto de `ST`).
   */
  special?: boolean;
  /**
   * Letra del ítem especial del elemento. Solo se usa si el elemento es
   * especial y no trae `specification`.
   */
  specialLetter?: string;
}

export interface BuiltSegment {
  position: number;
  source: ElementFormatSource;
  fieldKey: string | null;
  role: DesignCodeSapSegmentName | null;
  label: string;
  /** El valor con prefijo y sufijo; en la referencia SAP, el valor tal cual. */
  value: string;
  missing: boolean;
  /** Lo que lo une con el segmento anterior (vacío en el primero). */
  joiner: string;
}

export interface BuildResult {
  reference: string;
  segments: BuiltSegment[];
  /** Problemas que impiden guardar la referencia calculada. */
  errors: string[];
}

/** Lo que se guarda en `element.sap_reference_segments`. */
export interface SnapshotSegment {
  position: number;
  source: ElementFormatSource;
  fieldKey: string | null;
  role: DesignCodeSapSegmentName | null;
  value: string;
}

const text = (value: unknown): string =>
  value === null || value === undefined ? '' : String(value).trim();

/** `[{ key, value }]` del elemento a `key → value` sin espacios alrededor. */
export const valuesToMap = (
  values: { key?: string; value?: unknown }[] | undefined,
): Record<string, string> => {
  const map: Record<string, string> = {};
  for (const item of values ?? []) {
    if (item?.key) map[item.key] = text(item.value);
  }
  return map;
};

/**
 * Forma comparable de los valores de un elemento: solo `key → value`, en orden.
 * Sirve para saber si un elemento cambió al guardar la norma.
 */
export const canonicalValues = (
  values: { key?: string; value?: unknown }[] | undefined,
): string =>
  JSON.stringify(
    Object.entries(valuesToMap(values)).sort(([a], [b]) => a.localeCompare(b)),
  );

export const segmentLabel = (
  segment: SegmentDefinition,
  fieldLabels: Record<string, string> = {},
): string => {
  if (segment.source === ElementFormatSource.ELEMENT_FIELD) {
    if (segment.fieldKey === SPECIFICATION_KEY) return 'Especificación';
    return fieldLabels[segment.fieldKey ?? ''] ?? segment.fieldKey ?? 'Campo';
  }
  if (segment.source === ElementFormatSource.LITERAL) return 'Texto fijo';
  return SOURCE_LABELS[segment.source];
};

/** Estándar o especial: `specification` manda, y si falta, la marca explícita. */
export const isSpecial = (ctx: BuildContext): boolean => {
  const specification = text(ctx.values[SPECIFICATION_KEY]);
  if (specification) return specification !== STANDARD_SPECIFICATION;
  return Boolean(ctx.special);
};

/**
 * Texto de «Estándar / especial»: el texto de estándar del segmento, o la
 * letra del ítem especial, que es la misma con la que termina la referencia
 * SAP. La letra sale de `specification` y, si falta, del ítem especial.
 */
const specificationKindText = (
  segment: SegmentDefinition,
  ctx: BuildContext,
): string => {
  if (!isSpecial(ctx)) return text(segment.standardText);
  return text(ctx.values[SPECIFICATION_KEY]) || text(ctx.specialLetter);
};

const valueOf = (segment: SegmentDefinition, ctx: BuildContext): string => {
  switch (segment.source) {
    case ElementFormatSource.ELEMENT_FIELD:
      return text(ctx.values[segment.fieldKey ?? '']);
    case ElementFormatSource.SUBTYPE_CODE:
      return text(ctx.subTypeCode);
    case ElementFormatSource.TYPE_CODE:
      return text(ctx.typeCode);
    case ElementFormatSource.NORM_NAME:
      return text(ctx.normName);
    case ElementFormatSource.COUNTRY_ISO:
      return text(ctx.countryIso);
    case ElementFormatSource.LITERAL:
      return text(segment.literal);
    case ElementFormatSource.SPECIFICATION_KIND:
      return specificationKindText(segment, ctx);
  }
};

/**
 * Une los segmentos en orden. Un valor vacío deja el hueco y se informa.
 *
 * - Referencia SAP: el valor tal cual, unido con el separador, y ningún valor
 *   puede contener el separador (el texto se parte).
 * - Descripción: `prefix + valor + suffix`, unido con `separatorBefore` si lo
 *   tiene, y un valor puede contener el separador.
 */
export const buildText = (
  kind: ElementFormatKind,
  separator: string,
  definitions: SegmentDefinition[],
  ctx: BuildContext,
): BuildResult => {
  const description = kind === ElementFormatKind.DESCRIPTION;
  const errors: string[] = [];
  const segments = definitions.map((definition, position) => {
    const raw = valueOf(definition, ctx);
    const label = segmentLabel(definition, ctx.fieldLabels);
    if (!raw) {
      errors.push(`Falta el valor de «${label}»`);
    } else if (!description && raw.includes(separator)) {
      errors.push(`«${label}» no puede contener «${separator}» (${raw})`);
    }
    const value =
      description && raw
        ? `${definition.prefix ?? ''}${raw}${definition.suffix ?? ''}`
        : raw;
    const joiner =
      position === 0
        ? ''
        : description
          ? (definition.separatorBefore ?? separator)
          : separator;
    return {
      position,
      source: definition.source,
      fieldKey: definition.fieldKey ?? null,
      role: definition.role ?? null,
      label,
      value,
      missing: !raw,
      joiner,
    };
  });
  return {
    reference: segments.map((s) => `${s.joiner}${s.value}`).join(''),
    segments,
    errors,
  };
};

/** La referencia SAP: `buildText` de la clase `SAP_REFERENCE`. */
export const buildReference = (
  separator: string,
  definitions: SegmentDefinition[],
  ctx: BuildContext,
): BuildResult =>
  buildText(ElementFormatKind.SAP_REFERENCE, separator, definitions, ctx);

/**
 * Piezas que una clase no admite (design D2). Se comprueban al guardar el
 * borrador (400) y al activar (409).
 */
export const kindViolations = (
  kind: ElementFormatKind,
  definitions: SegmentDefinition[],
): string[] => {
  const problems: string[] = [];
  if (kind === ElementFormatKind.SAP_REFERENCE) {
    definitions.forEach((definition, index) => {
      const n = index + 1;
      if (definition.source === ElementFormatSource.SPECIFICATION_KIND) {
        problems.push(
          `Segmento ${n}: la referencia SAP no admite la fuente «${SOURCE_LABELS[ElementFormatSource.SPECIFICATION_KIND]}»`,
        );
      } else if (
        definition.prefix ||
        definition.suffix ||
        (definition.separatorBefore !== null &&
          definition.separatorBefore !== undefined)
      ) {
        problems.push(
          `Segmento ${n}: la referencia SAP no admite prefijo, sufijo ni unión propia`,
        );
      }
    });
    return problems;
  }

  let kinds = 0;
  definitions.forEach((definition, index) => {
    const n = index + 1;
    if (definition.role) {
      problems.push(`Segmento ${n}: la descripción no lleva roles`);
    }
    if (
      definition.separatorBefore !== null &&
      definition.separatorBefore !== undefined &&
      definition.separatorBefore !== '' &&
      !DESCRIPTION_SEPARATORS.includes(definition.separatorBefore)
    ) {
      problems.push(
        `Segmento ${n}: la unión debe ser el separador, nada o uno de ${DESCRIPTION_SEPARATORS.map((s) => (s === ' ' ? 'espacio' : s)).join(' ')}`,
      );
    }
    if (definition.source === ElementFormatSource.SPECIFICATION_KIND) {
      kinds += 1;
      if (!definition.standardText?.trim()) {
        problems.push(`Segmento ${n}: escribe el texto de estándar`);
      }
    }
  });
  if (kinds > 1) {
    problems.push('«Estándar / especial» puede estar en un solo segmento');
  }
  return problems;
};

export const snapshotOf = (result: BuildResult): SnapshotSegment[] =>
  result.segments.map(({ position, source, fieldKey, role, value }) => ({
    position,
    source,
    fieldKey,
    role,
    value,
  }));

export interface ActivationSubType {
  name: string;
  code: string;
  designTypeId: number | null;
  fieldKeys: Set<string>;
}

export interface ActivationContext {
  typeCode: string;
  /** Subtipos activos del tipo. */
  subTypes: ActivationSubType[];
}

/**
 * Todo lo que impide activar un borrador, junto (decisión D4). Una lista vacía
 * quiere decir que se puede activar.
 */
export const activationProblems = (
  separator: string,
  definitions: SegmentDefinition[],
  ctx: ActivationContext,
  kind: ElementFormatKind = ElementFormatKind.SAP_REFERENCE,
): string[] => {
  const problems: string[] = [];
  const sapReference = kind === ElementFormatKind.SAP_REFERENCE;

  if (definitions.length === 0) {
    problems.push('La estructura no tiene segmentos');
  }
  problems.push(...kindViolations(kind, definitions));

  const separators = separatorsOf(kind);
  if (!separators.includes(separator)) {
    problems.push(
      `El separador debe ser uno de ${separators.map((s) => (s === ' ' ? 'espacio' : s)).join(' ')}`,
    );
  } else if (sapReference) {
    const clashing = [
      ...(ctx.typeCode?.includes(separator) ? [`tipo ${ctx.typeCode}`] : []),
      ...ctx.subTypes
        .filter((subType) => subType.code?.includes(separator))
        .map((subType) => `subtipo ${subType.code}`),
    ];
    if (clashing.length) {
      problems.push(
        `El separador «${separator}» aparece en códigos: ${clashing.join(', ')}`,
      );
    }
  }

  const seenRoles = new Set<string>();
  definitions.forEach((definition, index) => {
    const n = index + 1;
    if (definition.source === ElementFormatSource.ELEMENT_FIELD) {
      const key = definition.fieldKey?.trim();
      if (!key) {
        problems.push(`Segmento ${n}: elige el campo del elemento`);
      } else if (key !== SPECIFICATION_KEY) {
        const lacking = ctx.subTypes.filter(
          (subType) => !subType.fieldKeys.has(key),
        );
        if (lacking.length) {
          problems.push(
            `Segmento ${n}: la clave «${key}» no existe en el campo de ${lacking.length} subtipo(s): ` +
              lacking.map((subType) => subType.code).join(', '),
          );
        }
      }
    }
    if (definition.source === ElementFormatSource.LITERAL) {
      const literal = definition.literal?.trim();
      if (!literal) {
        problems.push(`Segmento ${n}: el texto fijo está vacío`);
      } else if (sapReference && literal.includes(separator)) {
        problems.push(
          `Segmento ${n}: el texto fijo no puede contener «${separator}»`,
        );
      }
    }
    if (sapReference && definition.role) {
      if (seenRoles.has(definition.role)) {
        problems.push(
          `Segmento ${n}: el rol ${ROLE_LABELS[definition.role]} ya está en otro segmento`,
        );
      }
      seenRoles.add(definition.role);
      const expected = DESIGN_ROLE_SOURCE[definition.role];
      if (expected && definition.source !== expected) {
        problems.push(
          `Segmento ${n}: el rol ${ROLE_LABELS[definition.role]} debe tomar su valor de «${SOURCE_LABELS[expected]}»`,
        );
      }
    }
  });

  const needsDesignRoles =
    sapReference && ctx.subTypes.some((subType) => subType.designTypeId);
  if (needsDesignRoles) {
    for (const role of Object.keys(
      DESIGN_ROLE_SOURCE,
    ) as DesignCodeSapSegmentName[]) {
      if (!seenRoles.has(role)) {
        problems.push(
          `Falta el rol ${ROLE_LABELS[role]}, necesario para el código de diseño`,
        );
      }
    }
  }

  return problems;
};

/** Claves de `field.base` (un JSON `{ key: { label, … } }`) con su etiqueta. */
export const fieldBaseLabels = (
  base: string | null | undefined,
): Record<string, string> => {
  if (!base) return {};
  try {
    const parsed = JSON.parse(base) as Record<string, { label?: string }>;
    return Object.fromEntries(
      Object.entries(parsed).map(([key, value]) => [key, value?.label ?? key]),
    );
  } catch {
    return {};
  }
};
