import { Injectable } from '@nestjs/common';
import { Design } from '../design/entities/design.entity';
import { Element } from '../element/entities/element.entity';
import { BuiltPlan, PlanBuilder, PlanRow } from './siesa-plan.types';
import { referenceOf, textProblem } from './plan-rules';
import {
  API_ORIGIN,
  API_TECHNICAL_DESCRIPTION_CODE,
  TECHNICAL_PROVISIONAL_VALUES,
} from './siesa-constants';

type Source =
  /** Segmento de la referencia SAP por su campo; si no está, el campo del elemento. */
  | { kind: 'SEGMENT'; fieldKey: string; label: string }
  | { kind: 'NORM' }
  | { kind: 'SUBTYPE_CODE' }
  | { kind: 'COUNTRY' }
  | { kind: 'PROVISIONAL'; value: string };

/**
 * Campos de la descripción técnica CV que envía Rymel (D9). El nombre va con
 * la ortografía exacta de Siesa, errores incluidos («Transforamdor tipo»).
 * Cambiar de dónde sale un dato, o sus unidades, se hace solo aquí.
 */
export const TECHNICAL_FIELDS: {
  campo: string;
  required: boolean;
  source: Source;
}[] = [
  {
    campo: 'Potencia',
    required: true,
    source: { kind: 'SEGMENT', fieldKey: 'power', label: 'Potencia' },
  },
  {
    campo: 'TensionPrimariaNominal',
    required: true,
    source: {
      kind: 'SEGMENT',
      fieldKey: 'primaryVoltage',
      label: 'Voltaje primario',
    },
  },
  {
    campo: 'TensionSecundariaNominal',
    required: true,
    source: {
      kind: 'SEGMENT',
      fieldKey: 'secondaryVoltage',
      label: 'Voltaje secundario',
    },
  },
  {
    campo: 'Fases',
    required: true,
    source: { kind: 'SEGMENT', fieldKey: 'phases', label: 'Fases' },
  },
  {
    campo: 'Transforamdor tipo',
    required: true,
    source: { kind: 'SUBTYPE_CODE' },
  },
  {
    campo: 'GrupoConexion',
    required: false,
    source: { kind: 'SEGMENT', fieldKey: 'connection', label: 'Conexión' },
  },
  { campo: 'NormaReferencia', required: true, source: { kind: 'NORM' } },
  { campo: 'Pais', required: false, source: { kind: 'COUNTRY' } },
  ...Object.entries(TECHNICAL_PROVISIONAL_VALUES).map(([campo, value]) => ({
    campo,
    required: campo !== 'Derivaciones',
    source: { kind: 'PROVISIONAL' as const, value },
  })),
];

const FIELD_NAME_MAX = 50;
const VALUE_MAX = 60;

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
 * Descripciones técnicas de producto terminado (guía v1.1, 6.4, 9.5 y 10.6;
 * spec «Datos de Descripciones técnicas» y «Valores provisionales»). El código
 * de descripción CV ya no se envía: lo pone la API.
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

  build(_design: Design, element: Element): BuiltPlan {
    const reference = referenceOf(element.sapReference);
    const segments = parse<Segment[]>(element.sapReferenceSegments, []);
    const values = parse<{ key?: string; value?: unknown }[]>(
      element.values,
      [],
    );

    const rows: PlanRow[] = [
      {
        key: 'referencia',
        label: 'Referencia SAP',
        value: reference.value,
        origin: 'Referencia SAP',
        problem: reference.problem,
        provisional: false,
      },
      {
        key: 'codigoDescripcion',
        label: this.fieldLabels.codigoDescripcion,
        value: API_TECHNICAL_DESCRIPTION_CODE,
        origin: API_ORIGIN,
        problem: null,
        provisional: false,
      },
    ];
    const campos: { campo: string; dato: string }[] = [];

    for (const field of TECHNICAL_FIELDS) {
      const { value, origin } = this.resolve(
        field.source,
        element,
        segments,
        values,
      );
      const problem =
        textProblem(field.campo, FIELD_NAME_MAX, { required: true }) ??
        textProblem(value, VALUE_MAX, {
          required: field.required,
          missing: `Obligatorio sin dato: ${origin === 'Referencia SAP' ? 'la referencia SAP' : origin.toLowerCase()} no lo tiene`,
        });
      rows.push({
        key: field.campo,
        label: field.campo,
        value,
        origin,
        problem,
        provisional: field.source.kind === 'PROVISIONAL',
      });
      if (value && !problem) campos.push({ campo: field.campo, dato: value });
    }

    const ok = rows.every((row) => !row.problem);
    return {
      rows,
      problems: [],
      body: ok
        ? {
            referencia: reference.value,
            campos,
          }
        : null,
      reference: reference.value,
    };
  }

  private resolve(
    source: Source,
    element: Element,
    segments: Segment[],
    values: { key?: string; value?: unknown }[],
  ): { value: string | null; origin: string } {
    switch (source.kind) {
      case 'SEGMENT': {
        const segment = segments.find(
          (s) => s.source === 'ELEMENT_FIELD' && s.fieldKey === source.fieldKey,
        );
        if (segment)
          return { value: text(segment.value), origin: 'Referencia SAP' };
        return {
          value: text(
            values.find((entry) => entry?.key === source.fieldKey)?.value,
          ),
          origin: source.label,
        };
      }
      case 'SUBTYPE_CODE': {
        const segment = segments.find((s) => s.source === 'SUBTYPE_CODE');
        return {
          value: text(segment?.value) ?? text(element.subType?.code),
          origin: segment ? 'Referencia SAP' : 'Subtipo',
        };
      }
      case 'NORM': {
        const segment = segments.find((s) => s.source === 'NORM_NAME');
        return {
          value: text(segment?.value) ?? text(element.norm?.name),
          origin: segment ? 'Referencia SAP' : 'Norma',
        };
      }
      case 'COUNTRY':
        return {
          value:
            text(element.norm?.country?.name)?.toLocaleUpperCase('es') ?? null,
          origin: 'País de la norma',
        };
      case 'PROVISIONAL':
        return { value: source.value, origin: 'Provisional (guía)' };
    }
  }
}
