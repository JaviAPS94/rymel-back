import { Injectable } from '@nestjs/common';
import { Design } from '../design/entities/design.entity';
import { Element } from '../element/entities/element.entity';
import { BuiltPlan, PlanBuilder, PlanRow } from './siesa-plan.types';
import { PARAMETERS_SALES_UNIT, PARAMETERS_WAREHOUSE } from './siesa-constants';
import { codeProblem, referenceOf } from './plan-rules';

/**
 * Parámetros de producto terminado (guía 6.2 y 10.4; spec «Datos de
 * Parámetros»): referencia SAP, unidad de venta y bodega fijas. La API
 * completa los parámetros de planeación (sección 7).
 */
@Injectable()
export class ParametersPlan implements PlanBuilder {
  readonly key = 'PARAMETROS' as const;
  readonly slug = 'parametros';
  readonly label = 'Parámetros';
  readonly apiPath = '/api/producto-terminado/parametros';
  readonly fieldLabels = {
    referencia: 'Referencia SAP',
    unidadVenta: 'Unidad de venta',
    bodegaAsignacion: 'Bodega de asignación',
  };

  build(_design: Design, element: Element): BuiltPlan {
    const reference = referenceOf(element.sapReference);
    const rows: PlanRow[] = [
      {
        key: 'referencia',
        label: this.fieldLabels.referencia,
        value: reference.value,
        origin: 'Referencia SAP',
        problem: reference.problem,
        provisional: false,
      },
      {
        key: 'unidadVenta',
        label: this.fieldLabels.unidadVenta,
        value: PARAMETERS_SALES_UNIT,
        origin: 'Fijo',
        problem: codeProblem(PARAMETERS_SALES_UNIT, 4),
        provisional: false,
      },
      {
        key: 'bodegaAsignacion',
        label: this.fieldLabels.bodegaAsignacion,
        value: PARAMETERS_WAREHOUSE,
        origin: 'Fijo',
        problem: codeProblem(PARAMETERS_WAREHOUSE, 5),
        provisional: false,
      },
    ];
    const ok = rows.every((row) => !row.problem);
    return {
      rows,
      problems: [],
      body: ok
        ? {
            referencia: reference.value,
            unidadVenta: PARAMETERS_SALES_UNIT,
            bodegaAsignacion: PARAMETERS_WAREHOUSE,
          }
        : null,
      reference: reference.value,
    };
  }
}
