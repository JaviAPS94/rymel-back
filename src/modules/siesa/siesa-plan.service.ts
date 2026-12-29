import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Design } from '../design/entities/design.entity';
import { Element } from '../element/entities/element.entity';
import {
  SiesaItemRegistration,
  SiesaRegistrationOutcome,
} from './entities/siesa-item-registration.entity';
import { SiesaPlansClient } from './siesa-plans.client';
import { CancelOutcome, RegisterOutcome } from './siesa-responses';
import {
  BuiltPlan,
  PlanBuilder,
  PlanRow,
  SIESA_PLAN_BUILDERS,
} from './siesa-plan.types';
import {
  elementOfDesign,
  elementsOfDesign,
  loadDesignWithElements,
} from './design-elements';

const GENERAL = 'GENERAL';
const CATEGORY = 'PRODUCTO_TERMINADO';

/** Estado de un plano para un elemento (D3, D4). */
export type PlanState =
  | {
      state: 'BLOCKED';
      reason: 'NO_GENERAL' | 'GENERAL_UNVERIFIED' | 'EXTERNAL_ITEM';
      message: string;
    }
  | { state: 'AVAILABLE' }
  | { state: 'REJECTED'; message: string }
  | { state: 'PENDING'; apiRecordId: number | null }
  | { state: 'GENERATED'; apiRecordId: number | null; flatFile: string | null }
  | { state: 'UNVERIFIED'; message: string };

export interface PlanLastRegistration {
  id: number;
  designId: number;
  outcome: SiesaRegistrationOutcome;
  apiRecordId: number | null;
  status: string | null;
  flatFile: string | null;
  warnings: string[];
  createdBy: string | null;
  createdAt: Date;
}

export interface PlanItemPreview {
  elementId: number;
  plan: string;
  reference: string | null;
  rows: PlanRow[];
  problems: string[];
  state: PlanState;
  lastRegistration: PlanLastRegistration | null;
  canRegister: boolean;
  /** Por verificar: solo se puede reenviar con confirmación (D5). */
  canResend: boolean;
  /** El último envío sigue Pendiente en la API: se puede cancelar (guía v1.2, 6.7). */
  canCancel: boolean;
  provisionalCount: number;
}

export interface PlanRegisterResult {
  item: PlanItemPreview;
  outcome: RegisterOutcome;
}

export interface PlanCancelResult {
  item: PlanItemPreview;
  outcome: CancelOutcome;
}

/** Un envío que la API tiene Pendiente y que, por eso, se puede cancelar. */
export const isCancellable = (
  row: SiesaItemRegistration | null | undefined,
): row is SiesaItemRegistration & { apiRecordId: number } =>
  !!row &&
  (row.outcome === SiesaRegistrationOutcome.REGISTERED ||
    row.outcome === SiesaRegistrationOutcome.LINKED) &&
  typeof row.apiRecordId === 'number' &&
  row.status !== 'Generado' &&
  row.status !== 'Cancelado';

/**
 * Guarda en la bitácora lo que respondió la API al cancelar (D-cancel): si se
 * canceló (o la API ya no lo tiene), el envío queda `Cancelado` y se agrega
 * una fila `CANCELLED`; si ya se había generado, se anota el archivo.
 */
export const recordCancellation = async (
  registrations: Repository<SiesaItemRegistration>,
  last: SiesaItemRegistration & { apiRecordId: number },
  outcome: CancelOutcome,
  response: unknown,
  actor: string,
): Promise<void> => {
  if (outcome.outcome === 'CANCELLED' || outcome.outcome === 'NOT_FOUND') {
    await registrations.update(last.id, { status: 'Cancelado' });
    await registrations.save(
      registrations.create({
        elementId: last.elementId,
        designId: last.designId,
        plan: last.plan,
        category: last.category,
        reference: last.reference,
        apiRecordId: last.apiRecordId,
        outcome: SiesaRegistrationOutcome.CANCELLED,
        status: 'Cancelado',
        request: JSON.stringify({ cancelar: last.apiRecordId }),
        response: JSON.stringify(response),
        createdBy: actor,
      }),
    );
  } else if (outcome.outcome === 'GENERATED') {
    await registrations.update(last.id, {
      status: 'Generado',
      ...(outcome.flatFile ? { flatFile: outcome.flatFile } : {}),
    });
  }
};

/**
 * Vista previa, matrícula y seguimiento de Parámetros, Criterios y
 * Descripciones técnicas (change `siesa-item-plans`). El General tiene su
 * propio servicio; este solo lee su bitácora para el requisito previo.
 */
@Injectable()
export class SiesaPlanService {
  private readonly bySlug: Map<string, PlanBuilder>;

  constructor(
    @InjectRepository(Design) private readonly designs: Repository<Design>,
    @InjectRepository(SiesaItemRegistration)
    private readonly registrations: Repository<SiesaItemRegistration>,
    private readonly client: SiesaPlansClient,
    @Inject(SIESA_PLAN_BUILDERS) builders: PlanBuilder[],
  ) {
    this.bySlug = new Map(builders.map((builder) => [builder.slug, builder]));
  }

  async preview(designId: number, slug: string): Promise<PlanItemPreview[]> {
    const builder = this.builderOf(slug);
    const design = await loadDesignWithElements(this.designs, designId);
    return Promise.all(
      elementsOfDesign(design).map(async (element) =>
        this.itemPreview(
          builder,
          element,
          await builder.build(design, element),
        ),
      ),
    );
  }

  async register(
    designId: number,
    elementId: number,
    slug: string,
    actor: string,
    options: { resend?: boolean } = {},
  ): Promise<PlanRegisterResult> {
    const builder = this.builderOf(slug);
    const design = await loadDesignWithElements(this.designs, designId);
    const element = elementOfDesign(design, elementId);
    const built = await builder.build(design, element);
    const problems = problemsOf(built);
    if (!built.body || problems.length > 0) {
      throw new BadRequestException({
        message: `Faltan datos para matricular ${builder.label} en Siesa`,
        problems,
      });
    }

    const state = await this.stateOf(builder, element, built);
    const allowed =
      state.state === 'AVAILABLE' ||
      state.state === 'REJECTED' ||
      (state.state === 'UNVERIFIED' && options.resend === true);
    if (!allowed) {
      throw new ConflictException({
        message:
          state.state === 'UNVERIFIED'
            ? 'El último envío está por verificar: confirma el reenvío'
            : `${builder.label} no se puede matricular en este momento`,
        state,
      });
    }

    const { outcome, raw } = await this.client.registerPlan(
      builder.apiPath,
      built.body,
      builder.fieldLabels,
    );
    await this.registrations.save(
      this.registrations.create({
        elementId: element.id,
        designId: design.id,
        plan: builder.key,
        category: CATEGORY,
        reference: built.reference ?? '',
        request: JSON.stringify(built.body),
        response: JSON.stringify(raw.kind === 'response' ? raw.body : raw),
        createdBy: actor,
        ...logFieldsOf(outcome),
      }),
    );
    return { item: await this.itemPreview(builder, element, built), outcome };
  }

  /** Cancela en la API el último envío del plano, si sigue Pendiente (guía v1.2, 6.7). */
  async cancel(
    designId: number,
    elementId: number,
    slug: string,
    actor: string,
  ): Promise<PlanCancelResult> {
    const builder = this.builderOf(slug);
    const design = await loadDesignWithElements(this.designs, designId);
    const element = elementOfDesign(design, elementId);
    const last = await this.last(element.id, builder.key);
    if (!isCancellable(last)) {
      throw new ConflictException(
        `${builder.label} no tiene un envío pendiente para cancelar`,
      );
    }
    const { outcome, raw } = await this.client.cancelRecord(
      builder.apiPath,
      last.apiRecordId,
    );
    await recordCancellation(
      this.registrations,
      last,
      outcome,
      raw.kind === 'response' ? (raw.body ?? { status: raw.status }) : raw,
      actor,
    );
    return {
      item: await this.itemPreview(
        builder,
        element,
        await builder.build(design, element),
      ),
      outcome,
    };
  }

  /** Pendiente → Generado, consultando el registro en la API por su id. */
  async refresh(
    designId: number,
    elementId: number,
    slug: string,
  ): Promise<PlanItemPreview> {
    const builder = this.builderOf(slug);
    const design = await loadDesignWithElements(this.designs, designId);
    const element = elementOfDesign(design, elementId);
    const last = await this.last(element.id, builder.key);
    if (last && typeof last.apiRecordId === 'number') {
      const record = await this.client.planRecord(
        builder.apiPath,
        last.apiRecordId,
      );
      if (record.found) {
        await this.registrations.update(last.id, {
          status: record.status,
          flatFile: record.flatFile,
          processedAt: record.processedAt,
        });
      }
    }
    return this.itemPreview(
      builder,
      element,
      await builder.build(design, element),
    );
  }

  // -------------------------------------------------------------- internos

  private builderOf(slug: string): PlanBuilder {
    const builder = this.bySlug.get(slug);
    if (!builder) throw new BadRequestException(`Plano desconocido: ${slug}`);
    return builder;
  }

  private async itemPreview(
    builder: PlanBuilder,
    element: Element,
    built: BuiltPlan,
  ): Promise<PlanItemPreview> {
    const problems = problemsOf(built);
    const state = await this.stateOf(builder, element, built);
    const last = await this.last(element.id, builder.key);
    const complete = problems.length === 0 && !!built.body;
    return {
      elementId: element.id,
      plan: builder.slug,
      reference: built.reference,
      rows: built.rows,
      problems,
      state,
      lastRegistration: last ? toLast(last) : null,
      canRegister:
        complete && (state.state === 'AVAILABLE' || state.state === 'REJECTED'),
      canResend: complete && state.state === 'UNVERIFIED',
      canCancel: state.state === 'PENDING' && isCancellable(last),
      provisionalCount: built.rows.filter((row) => row.provisional).length,
    };
  }

  /** Requisito del General (D3) y estado del último envío del plano (D4). */
  private async stateOf(
    builder: PlanBuilder,
    element: Element,
    built: BuiltPlan,
  ): Promise<PlanState> {
    const general = await this.last(element.id, GENERAL);
    const generalSent =
      general?.outcome === SiesaRegistrationOutcome.REGISTERED ||
      general?.outcome === SiesaRegistrationOutcome.LINKED;
    if (general?.outcome === SiesaRegistrationOutcome.UNKNOWN) {
      return {
        state: 'BLOCKED',
        reason: 'GENERAL_UNVERIFIED',
        message:
          'El General está por verificar: actualiza su estado en la subpestaña General',
      };
    }
    if (!generalSent) {
      const reference = built.reference ?? element.sapReference?.trim();
      const siesa = reference ? await this.client.consecutive(reference) : null;
      if (
        siesa &&
        (siesa.state === 'EXISTS' ||
          siesa.state === 'PENDING' ||
          siesa.state === 'GENERATED')
      ) {
        return {
          state: 'BLOCKED',
          reason: 'EXTERNAL_ITEM',
          message:
            'El ítem ya existe en Siesa (o su General se envió) por fuera de Rymel: modificarlo requiere reemplazar, que todavía no está disponible',
        };
      }
      return {
        state: 'BLOCKED',
        reason: 'NO_GENERAL',
        message: 'Matricula primero el General',
      };
    }

    const last = await this.last(element.id, builder.key);
    if (!last) return { state: 'AVAILABLE' };
    switch (last.outcome) {
      // Cancelado en la API: se puede volver a matricular (guía v1.2, 6.7).
      case SiesaRegistrationOutcome.CANCELLED:
        return { state: 'AVAILABLE' };
      case SiesaRegistrationOutcome.REJECTED:
        return {
          state: 'REJECTED',
          message: `El último envío de ${builder.label} fue rechazado por la API`,
        };
      case SiesaRegistrationOutcome.UNKNOWN:
        return {
          state: 'UNVERIFIED',
          message:
            'No se sabe si la API recibió el último envío. Reenviarlo es la única forma de verificarlo: si seguía pendiente no se duplica; si ya se había generado, sí',
        };
      default:
        return last.status === 'Generado'
          ? {
              state: 'GENERATED',
              apiRecordId: last.apiRecordId,
              flatFile: last.flatFile,
            }
          : { state: 'PENDING', apiRecordId: last.apiRecordId };
    }
  }

  private last(
    elementId: number,
    plan: string,
  ): Promise<SiesaItemRegistration | null> {
    return this.registrations.findOne({
      where: { elementId, plan },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
  }
}

const problemsOf = (built: BuiltPlan): string[] => [
  ...built.problems,
  ...built.rows
    .filter((row) => row.problem)
    .map((row) => `${row.label}: ${row.problem}`),
];

const logFieldsOf = (
  outcome: RegisterOutcome,
): Partial<SiesaItemRegistration> => {
  switch (outcome.outcome) {
    case 'REGISTERED':
      return {
        outcome: SiesaRegistrationOutcome.REGISTERED,
        apiRecordId: outcome.apiRecordId,
        status: outcome.status,
        warnings: JSON.stringify(outcome.warnings),
      };
    case 'LINKED':
      return {
        outcome: SiesaRegistrationOutcome.LINKED,
        apiRecordId: outcome.apiRecordId,
        status: 'Pendiente',
      };
    case 'REJECTED':
      return { outcome: SiesaRegistrationOutcome.REJECTED };
    case 'UNKNOWN':
      return { outcome: SiesaRegistrationOutcome.UNKNOWN };
  }
};

const toLast = (row: SiesaItemRegistration): PlanLastRegistration => ({
  id: row.id,
  designId: row.designId,
  outcome: row.outcome,
  apiRecordId: row.apiRecordId ?? null,
  status: row.status ?? null,
  flatFile: row.flatFile ?? null,
  warnings: row.warnings ? (JSON.parse(row.warnings) as string[]) : [],
  createdBy: row.createdBy ?? null,
  createdAt: row.createdAt,
});
