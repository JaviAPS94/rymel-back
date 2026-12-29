import { Injectable } from '@nestjs/common';
import { Design } from '../design/entities/design.entity';
import { Element } from '../element/entities/element.entity';
import { BuiltPlan, PlanBuilder, PlanRow } from './siesa-plan.types';
import { API_ORIGIN, API_SALES_UNIT, TYPE_ORIGIN } from './siesa-constants';
import { codeProblem, referenceOf } from './plan-rules';

/**
 * Parámetros de producto terminado (guía v1.1, 6.2 y 10.4; spec «Datos de
 * Parámetros»): referencia SAP y la bodega de asignación del tipo. La unidad
 * de venta se envía solo si el tipo la tiene; si no, la pone la API (UND),
 * igual que los parámetros de planeación (sección 7). Change `siesa-fixed-values`.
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
    const type = element.subType?.type;
    const typeName = type?.name ?? 'del elemento';
    const warehouse = type?.siesaWarehouse?.trim() || null;
    const salesUnit = type?.siesaSalesUnit?.trim() || null;
    const rows: PlanRow[] = [
      {
        key: 'referencia',
        label: this.fieldLabels.referencia,
        value: reference.value,
        origin: 'Referencia SAP',
        problem: reference.problem,
        provisional: false,
      },
      salesUnit
        ? {
            key: 'unidadVenta',
            label: this.fieldLabels.unidadVenta,
            value: salesUnit,
            origin: TYPE_ORIGIN,
            problem: codeProblem(salesUnit, 4),
            provisional: false,
          }
        : {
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
        value: warehouse,
        origin: TYPE_ORIGIN,
        problem: warehouse
          ? codeProblem(warehouse, 5)
          : `Configura la bodega de asignación del tipo ${typeName} en el admin`,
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
            ...(salesUnit ? { unidadVenta: salesUnit } : {}),
            bodegaAsignacion: warehouse,
          }
        : null,
      reference: reference.value,
    };
  }
}
