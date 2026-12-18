/**
 * Planos de Siesa distintos del General (change `siesa-item-plans`, D1–D2).
 * Cada plano se describe una vez con un `PlanBuilder`; `SiesaPlanService`
 * hace con él la vista previa, la matrícula y el seguimiento.
 */
import { Design } from '../design/entities/design.entity';
import { Element } from '../element/entities/element.entity';

/** Clave del plano en la bitácora (`siesa_item_registration.plan`, ≤ 20). */
export type PlanKey = 'PARAMETROS' | 'CRITERIOS' | 'DESC_TECNICAS';

/** Una fila de la vista previa: un dato que se enviará y de dónde sale. */
export interface PlanRow {
  key: string;
  label: string;
  value: string | null;
  /** De dónde sale el dato, en palabras del usuario («Referencia SAP», «Fijo», «Fases: 1»). */
  origin: string;
  /** Qué impide enviarlo y cómo resolverlo. */
  problem: string | null;
  /** Valor provisional (de la guía), pendiente de definir. */
  provisional: boolean;
}

/** Lo que arma un plano para un elemento: filas para mostrar y cuerpo para enviar. */
export interface BuiltPlan {
  rows: PlanRow[];
  /** Problemas que no son de una fila (p. ej. «el tipo no tiene criterios»). */
  problems: string[];
  /** Cuerpo del POST; `null` si algo impide enviarlo. */
  body: Record<string, unknown> | null;
  /** Referencia que lleva el cuerpo (para la bitácora). */
  reference: string | null;
}

export interface PlanBuilder {
  key: PlanKey;
  /** Segmento de URL en Rymel: `/design/:id/siesa/<slug>`. */
  slug: string;
  /** Nombre para el usuario. */
  label: string;
  /** Ruta del POST en la API de planos. */
  apiPath: string;
  /** Claves de error de la API → nombre en Rymel. */
  fieldLabels: Record<string, string>;
  build(design: Design, element: Element): Promise<BuiltPlan> | BuiltPlan;
}

export const SIESA_PLAN_BUILDERS = Symbol('SIESA_PLAN_BUILDERS');
