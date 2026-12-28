import { Injectable } from '@nestjs/common';
import { Design } from '../design/entities/design.entity';
import { Element } from '../element/entities/element.entity';
import { BuiltPlan, PlanBuilder, PlanRow } from './siesa-plan.types';
import {
  API_ORIGIN,
  API_SALES_UNIT,
  PARAMETERS_WAREHOUSE,
} from './siesa-constants';
import { codeProblem, referenceOf } from './plan-rules';

/**
 * Parámetros de producto terminado (guía v1.1, 6.2 y 10.4; spec «Datos de
 * Parámetros»): referencia SAP y bodega fija. La unidad de venta ya no se
 * envía: la pone la API (UND), igual que los parámetros de planeación
 * (sección 7).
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
        value: API_SALES_UNIT,
        origin: API_ORIGIN,
        problem: null,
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
            bodegaAsignacion: PARAMETERS_WAREHOUSE,
          }
        : null,
      reference: reference.value,
    };
  }
}
