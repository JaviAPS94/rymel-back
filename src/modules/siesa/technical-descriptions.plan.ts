import { Injectable } from '@nestjs/common';
import { Design } from '../design/entities/design.entity';
import { Element } from '../element/entities/element.entity';
import { BuiltPlan, PlanBuilder, PlanRow } from './siesa-plan.types';
import { codeProblem, referenceOf, textProblem } from './plan-rules';
import {
  API_ORIGIN,
  API_TECHNICAL_DESCRIPTION_CODE,
  TYPE_ORIGIN,
} from './siesa-constants';
import {
  SiesaTechnicalField,
  TechnicalFieldSource,
} from './technical/siesa-technical-field.entity';
import { SiesaTechnicalFieldsService } from './technical/siesa-technical-fields.service';
import {
  SIESA_FIELD_MAX,
  VALUE_MAX,
} from './technical/siesa-technical-fields.rules';

interface Segment {
  source?: string;
  fieldKey?: string | null;
  value?: unknown;
}

const parse = <T>(json: string | null | undefined, fallback: T): T => {
  try {
    return (json ? JSON.parse(json) : fallback) ?? fallback;
  } catch {
    return fallback;
  }
};

const text = (value: unknown): string | null => {
  const result =
    value === null || value === undefined ? '' : String(value).trim();
  return result === '' ? null : result;
};

/**
 * Descripciones técnicas de producto terminado (guía v1.2, 6.4, 9.5 y 10.6).
 * Qué campos se envían, con qué nombre de Siesa, en qué orden y de dónde
 * sale cada dato se configura por tipo en el admin (change
 * `siesa-technical-fields`). El código de descripción CV lo pone la API.
 */
@Injectable()
export class TechnicalDescriptionsPlan implements PlanBuilder {
  readonly key = 'DESC_TECNICAS' as const;
  readonly slug = 'descripciones-tecnicas';
  readonly label = 'Descripciones técnicas';
  readonly apiPath = '/api/producto-terminado/descripciones-tecnicas';
  readonly fieldLabels = {
    referencia: 'Referencia SAP',
    codigoDescripcion: 'Código de descripción',
    campos: 'Campos de la descripción técnica',
  };

  constructor(private readonly technical: SiesaTechnicalFieldsService) {}

  async build(_design: Design, element: Element): Promise<BuiltPlan> {
    const reference = referenceOf(element.sapReference);
    const type = element.subType?.type;
    // Vacío en el tipo: no se envía y la API pone CV (change `siesa-fixed-values`).
    const descriptionCode = type?.siesaDescriptionCode?.trim() || null;
    const rows: PlanRow[] = [
      {
        key: 'referencia',
        label: 'Referencia SAP',
        value: reference.value,
        origin: 'Referencia SAP',
        problem: reference.problem,
        provisional: false,
      },
      descriptionCode
        ? {
            key: 'codigoDescripcion',
            label: this.fieldLabels.codigoDescripcion,
            value: descriptionCode,
            origin: TYPE_ORIGIN,
            problem: codeProblem(descriptionCode, 10),
            provisional: false,
          }
        : {
            key: 'codigoDescripcion',
            label: this.fieldLabels.codigoDescripcion,
            value: API_TECHNICAL_DESCRIPTION_CODE,
            origin: API_ORIGIN,
            problem: null,
            provisional: false,
          },
    ];
    if (!type) {
      return {
        rows,
        problems: ['El elemento no tiene tipo'],
        body: null,
        reference: reference.value,
      };
    }
    const fields = await this.technical.fieldsOf(type.id);
    if (fields.length === 0) {
      return {
        rows,
        problems: [
          `Configura las descripciones técnicas de Siesa del tipo ${type.name} en el admin`,
        ],
        body: null,
        reference: reference.value,
      };
    }

    const segments = parse<Segment[]>(element.sapReferenceSegments, []);
    const values = parse<{ key?: string; name?: string; value?: unknown }[]>(
      element.values,
      [],
    );
    const campos: { campo: string; dato: string }[] = [];

    for (const field of fields) {
      const { value, origin } = this.resolve(field, element, segments, values);
      const problem =
        textProblem(field.siesaField, SIESA_FIELD_MAX, { required: true }) ??
        textProblem(value, VALUE_MAX, {
          required: field.required,
          missing: `Obligatorio sin dato: ${origin === 'Referencia SAP' ? 'la referencia SAP' : origin.toLowerCase()} no lo tiene`,
        });
      rows.push({
        key: field.siesaField,
        label:
          field.name === field.siesaField
            ? field.name
            : `${field.name} (${field.siesaField})`,
        value,
        origin,
        problem,
        // Un valor fijo marcado como provisional en el admin: la guía v1.2
        // (6.4) pide que Familia, Descripción Familia y Unid/Equivalente sean
        // las de cada transformador, y su origen aún no está definido.
        provisional:
          field.source === TechnicalFieldSource.FIXED &&
          field.provisional === true,
      });
      if (value && !problem)
        campos.push({ campo: field.siesaField, dato: value });
    }

    const ok = rows.every((row) => !row.problem);
    return {
      rows,
      problems: [],
      body: ok
        ? {
            referencia: reference.value,
            ...(descriptionCode ? { codigoDescripcion: descriptionCode } : {}),
            campos,
          }
        : null,
      reference: reference.value,
    };
  }

  private resolve(
    field: SiesaTechnicalField,
    element: Element,
    segments: Segment[],
    values: { key?: string; name?: string; value?: unknown }[],
  ): { value: string | null; origin: string } {
    const fromElement = () => {
      const entry = values.find((item) => item?.key === field.fieldKey);
      return {
        value: text(entry?.value),
        origin: `Campo ${entry?.name ?? field.name}`,
      };
    };
    switch (field.source) {
      case TechnicalFieldSource.SAP_SEGMENT: {
        const segment = segments.find(
          (s) => s.source === 'ELEMENT_FIELD' && s.fieldKey === field.fieldKey,
        );
        return segment
          ? { value: text(segment.value), origin: 'Referencia SAP' }
          : fromElement();
      }
      case TechnicalFieldSource.ELEMENT_FIELD:
        return fromElement();
      case TechnicalFieldSource.SUBTYPE_CODE: {
        const segment = segments.find((s) => s.source === 'SUBTYPE_CODE');
        return {
          value: text(segment?.value) ?? text(element.subType?.code),
          origin: segment ? 'Referencia SAP' : 'Subtipo',
        };
      }
      case TechnicalFieldSource.NORM: {
        const segment = segments.find((s) => s.source === 'NORM_NAME');
        return {
          value: text(segment?.value) ?? text(element.norm?.name),
          origin: segment ? 'Referencia SAP' : 'Norma',
        };
      }
      case TechnicalFieldSource.COUNTRY:
        return {
          value:
            text(element.norm?.country?.name)?.toLocaleUpperCase('es') ?? null,
          origin: 'País de la norma',
        };
      case TechnicalFieldSource.FIXED:
        return { value: text(field.fixedValue), origin: 'Valor fijo del tipo' };
    }
  }
}
