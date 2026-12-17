import { Injectable } from '@nestjs/common';
import { Design } from '../design/entities/design.entity';
import { Element } from '../element/entities/element.entity';
import { BuiltPlan, PlanBuilder, PlanRow } from './siesa-plan.types';
import { referenceOf } from './plan-rules';
import { firstInvalidChar } from './general-finished-good';
import {
  SiesaCriteriaService,
  criterionSourceValue,
  majorProblem,
} from './criteria/siesa-criteria.service';
import { CriterionSource } from './criteria/siesa-criterion.entities';
import { MAJOR_PATTERN, PLAN_PATTERN } from './criteria/siesa-criteria.dto';

/**
 * Criterios de producto terminado (guía 6.3 y 10.5; spec «Datos de
 * Criterios»): un criterio por plan configurado en el tipo del elemento, con
 * su mayor fijo o calculado con la tabla de equivalencias. Todos en una sola
 * solicitud.
 */
@Injectable()
export class CriteriaPlan implements PlanBuilder {
  readonly key = 'CRITERIOS' as const;
  readonly slug = 'criterios';
  readonly label = 'Criterios';
  readonly apiPath = '/api/producto-terminado/criterios';
  readonly fieldLabels = {
    referencia: 'Referencia SAP',
    criterios: 'Criterios',
  };

  constructor(private readonly criteria: SiesaCriteriaService) {}

  async build(_design: Design, element: Element): Promise<BuiltPlan> {
    const reference = referenceOf(element.sapReference);
    const type = element.subType?.type;
    const rows: PlanRow[] = [
      {
        key: 'referencia',
        label: 'Referencia SAP',
        value: reference.value,
        origin: 'Referencia SAP',
        problem: reference.problem,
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

    const plans = await this.criteria.plansOf(type.id);
    if (plans.length === 0) {
      return {
        rows,
        problems: [
          `Configura los criterios de Siesa del tipo ${type.name} en el admin`,
        ],
        body: null,
        reference: reference.value,
      };
    }
    const labelOf = new Map(
      (await this.criteria.fieldsOf(type.id)).map((field) => [
        field.key,
        field.label,
      ]),
    );

    const criterios: { plan: string; mayor: string }[] = [];
    for (const plan of plans) {
      const label = `${plan.plan} · ${plan.description}`;
      let major: string | null = null;
      let origin = 'Fijo';
      let problem: string | null = null;

      if (plan.source === CriterionSource.FIXED) {
        major = plan.fixedMajor;
      } else {
        const sourceName =
          plan.source === CriterionSource.SUBTYPE_CODE
            ? 'Código del subtipo'
            : (labelOf.get(plan.fieldKey ?? '') ?? plan.fieldKey ?? 'Campo');
        const value = criterionSourceValue(plan, element);
        if (!value) {
          origin = sourceName;
          problem = `El elemento no tiene «${sourceName}»`;
        } else if (plan.directValue) {
          // Valor dinámico: se envía tal cual, sin equivalencias.
          origin = `${sourceName}: ${value} (valor directo)`;
          const invalid = majorProblem(value);
          if (invalid)
            problem = `El valor ${value} no se puede enviar como mayor: ${invalid.toLowerCase()}`;
          else major = value;
        } else {
          major =
            (plan.equivalences ?? []).find((eq) => eq.sourceValue === value)
              ?.major ?? null;
          origin = `${sourceName}: ${value}`;
          if (!major) {
            problem = `Agrega la equivalencia de ${value} para el plan ${plan.plan} en el admin`;
          }
        }
      }
      // Lo valida el catálogo; se vuelve a revisar por si se cargó a mano.
      if (!problem && !PLAN_PATTERN.test(plan.plan))
        problem = 'Código de plan no válido';
      if (
        !problem &&
        (!major || !MAJOR_PATTERN.test(major) || firstInvalidChar(major))
      ) {
        problem = 'Mayor no válido: de 1 a 4 caracteres, sin espacios';
      }

      rows.push({
        key: `plan-${plan.plan}`,
        label,
        value: major,
        origin,
        problem,
        provisional: false,
      });
      if (!problem && major) criterios.push({ plan: plan.plan, mayor: major });
    }

    const ok = rows.every((row) => !row.problem);
    return {
      rows,
      problems: [],
      body: ok ? { referencia: reference.value, criterios } : null,
      reference: reference.value,
    };
  }
}
