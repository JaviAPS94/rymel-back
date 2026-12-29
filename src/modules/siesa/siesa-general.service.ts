import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Design } from '../design/entities/design.entity';
import { Element } from '../element/entities/element.entity';
import {
  SiesaItemRegistration,
  SiesaRegistrationOutcome,
} from './entities/siesa-item-registration.entity';
import { GENERAL_FINISHED_GOOD, SiesaPlansClient } from './siesa-plans.client';
import {
  CancelOutcome,
  RegisterOutcome,
  SiesaItemState,
} from './siesa-responses';
import { isCancellable, recordCancellation } from './siesa-plan.service';
import {
  GeneralFieldPreview,
  generalFields,
  generalPayload,
} from './general-finished-good';

const PLAN = 'GENERAL';
const CATEGORY = 'PRODUCTO_TERMINADO';
/** Planos que dependen del General y se cancelan antes que él (guía v1.2, 6.7). */
const DEPENDENT_PLANS: [string, string][] = [
  ['DESC_TECNICAS', 'Descripciones técnicas'],
  ['CRITERIOS', 'Criterios'],
  ['PARAMETROS', 'Parámetros'],
];

/** Estado de un elemento: el de Siesa (D4) o, justo después de matricular sin respuesta, «por verificar». */
export type ElementSiesaState =
  | SiesaItemState
  | { state: 'NOT_CHECKED'; message: string }
  | { state: 'UNVERIFIED'; message: string };

export interface LastRegistration {
  id: number;
  designId: number;
  outcome: SiesaRegistrationOutcome;
  apiRecordId: number | null;
  status: string | null;
  flatFile: string | null;
  processedAt: string | null;
  item: string | null;
  warnings: string[];
  createdBy: string | null;
  createdAt: Date;
}

export interface GeneralItemPreview {
  elementId: number;
  fields: GeneralFieldPreview[];
  /** Problemas que impiden matricular (uno por campo con problema). */
  problems: string[];
  siesa: ElementSiesaState;
  /** Último intento hecho desde Rymel, como contexto (no decide nada). */
  lastRegistration: LastRegistration | null;
  /** El último intento se hizo desde otro diseño. */
  fromOtherDesign: boolean;
  canRegister: boolean;
  /** El General sigue Pendiente en la API y se puede cancelar (guía v1.2, 6.7). */
  canCancel: boolean;
}

export interface CancelResult {
  item: GeneralItemPreview;
  outcome: CancelOutcome;
}

export interface RegisterResult {
  item: GeneralItemPreview;
  outcome: RegisterOutcome;
}

/**
 * Vista previa, matrícula y seguimiento del plano General de producto
 * terminado (change `siesa-item-registration`, D4–D6).
 */
@Injectable()
export class SiesaGeneralService {
  constructor(
    @InjectRepository(Design) private readonly designs: Repository<Design>,
    @InjectRepository(SiesaItemRegistration)
    private readonly registrations: Repository<SiesaItemRegistration>,
    private readonly client: SiesaPlansClient,
  ) {}

  /** Un ítem por elemento del diseño, con el estado en Siesa consultado en vivo. */
  async preview(designId: number): Promise<GeneralItemPreview[]> {
    const design = await this.loadDesign(designId);
    return Promise.all(
      this.elementsOf(design).map((element) =>
        this.itemPreview(design, element),
      ),
    );
  }

  async register(
    designId: number,
    elementId: number,
    actor: string,
  ): Promise<RegisterResult> {
    const design = await this.loadDesign(designId);
    const element = this.elementOf(design, elementId);
    const fields = generalFields(this.sourceOf(design, element));
    const payload = generalPayload(fields);
    if (!payload) {
      throw new BadRequestException({
        message: 'Faltan datos para matricular en Siesa',
        problems: fields
          .filter((field) => field.problem)
          .map((field) => field.problem),
      });
    }

    // Siesa decide, justo antes de enviar (D5, paso 3).
    const state = await this.client.consecutive(payload.referencia);
    if (state.state !== 'AVAILABLE') {
      throw new ConflictException({
        message: 'Este ítem no se puede matricular en este momento',
        siesa: state,
      });
    }

    const { outcome, raw } =
      await this.client.registerGeneralFinishedGood(payload);
    const log = this.registrations.create({
      elementId: element.id,
      designId: design.id,
      plan: PLAN,
      category: CATEGORY,
      reference: payload.referencia,
      request: JSON.stringify(payload),
      response: JSON.stringify(raw.kind === 'response' ? raw.body : raw),
      createdBy: actor,
      ...this.logFieldsOf(outcome),
    });
    await this.registrations.save(log);

    const item = await this.itemPreview(
      design,
      element,
      this.stateAfter(outcome),
    );
    return { item, outcome };
  }

  /**
   * Cancela en la API el General pendiente del elemento (guía v1.2, 6.7). Va
   * de último: si Parámetros, Criterios o Descripciones técnicas siguen
   * pendientes, primero hay que cancelarlos.
   */
  async cancel(
    designId: number,
    elementId: number,
    actor: string,
  ): Promise<CancelResult> {
    const design = await this.loadDesign(designId);
    const element = this.elementOf(design, elementId);
    const last = await this.lastRegistration(element.id);
    if (!isCancellable(last)) {
      throw new ConflictException(
        'El General no tiene un envío pendiente para cancelar',
      );
    }
    const pending: string[] = [];
    for (const [plan, label] of DEPENDENT_PLANS) {
      const row = await this.registrations.findOne({
        where: { elementId: element.id, plan },
        order: { createdAt: 'DESC', id: 'DESC' },
      });
      if (isCancellable(row)) pending.push(label);
    }
    if (pending.length > 0) {
      throw new ConflictException({
        message: `El General se cancela de último. Cancela primero: ${pending.join(', ')}`,
        pending,
      });
    }
    const { outcome, raw } = await this.client.cancelRecord(
      GENERAL_FINISHED_GOOD,
      last.apiRecordId,
    );
    await recordCancellation(
      this.registrations,
      last,
      outcome,
      raw.kind === 'response' ? (raw.body ?? { status: raw.status }) : raw,
      actor,
    );
    return { item: await this.itemPreview(design, element), outcome };
  }

  /** Actualiza el estado del último envío (Pendiente → Generado → ítem N) y resuelve «por verificar». */
  async refresh(
    designId: number,
    elementId: number,
  ): Promise<GeneralItemPreview> {
    const design = await this.loadDesign(designId);
    const element = this.elementOf(design, elementId);
    const last = await this.lastRegistration(element.id);
    const reference = element.sapReference?.trim();
    const state = reference ? await this.client.consecutive(reference) : null;

    if (last) {
      const changes: Partial<SiesaItemRegistration> = {};
      // Un «no se sabe» se resuelve con lo que dice Siesa.
      if (
        last.outcome === SiesaRegistrationOutcome.UNKNOWN &&
        state &&
        (state.state === 'PENDING' || state.state === 'GENERATED') &&
        state.apiRecordId !== null
      ) {
        changes.outcome = SiesaRegistrationOutcome.LINKED;
        changes.apiRecordId = state.apiRecordId;
      }
      const recordId = changes.apiRecordId ?? last.apiRecordId;
      if (typeof recordId === 'number') {
        const record = await this.client.generalFinishedGood(recordId);
        if (record.found) {
          changes.status = record.status;
          changes.flatFile = record.flatFile;
          changes.processedAt = record.processedAt;
        }
      }
      if (state?.state === 'EXISTS') changes.item = state.item;
      if (Object.keys(changes).length > 0) {
        await this.registrations.update(last.id, changes);
      }
    }
    return this.itemPreview(design, element, state ?? undefined);
  }

  // -------------------------------------------------------------- internos

  private async itemPreview(
    design: Design,
    element: Element,
    knownState?: ElementSiesaState,
  ): Promise<GeneralItemPreview> {
    const fields = generalFields(this.sourceOf(design, element));
    const problems = fields
      .filter((field) => field.problem)
      .map((field) => field.problem as string);
    const reference = fields.find((field) => field.field === 'referencia');
    const siesa: ElementSiesaState =
      knownState ??
      (reference?.value && !reference.problem
        ? await this.client.consecutive(reference.value)
        : {
            state: 'NOT_CHECKED',
            message: 'Sin una referencia válida no se puede consultar Siesa',
          });
    const last = await this.lastRegistration(element.id);
    return {
      elementId: element.id,
      fields,
      problems,
      siesa,
      lastRegistration: last ? this.toLast(last) : null,
      fromOtherDesign: !!last && last.designId !== design.id,
      canRegister: problems.length === 0 && siesa.state === 'AVAILABLE',
      canCancel: siesa.state === 'PENDING' && isCancellable(last),
    };
  }

  private async loadDesign(designId: number): Promise<Design> {
    const design = await this.designs.findOne({
      where: { id: designId, deletedAt: IsNull() },
      relations: {
        designElements: { element: { subType: { type: true } } },
      },
    });
    if (!design) throw new NotFoundException(`No existe el diseño ${designId}`);
    return design;
  }

  /** Elementos vigentes del diseño, en orden de id. */
  private elementsOf(design: Design): Element[] {
    return (design.designElements ?? [])
      .filter(
        (link) => !link.deletedAt && link.element && !link.element.deletedAt,
      )
      .map((link) => link.element)
      .sort((a, b) => a.id - b.id);
  }

  private elementOf(design: Design, elementId: number): Element {
    const element = this.elementsOf(design).find(
      (candidate) => candidate.id === elementId,
    );
    if (!element) {
      throw new NotFoundException(
        `El elemento ${elementId} no pertenece al diseño ${design.id}`,
      );
    }
    return element;
  }

  private sourceOf(design: Design, element: Element) {
    const type = element.subType?.type;
    return {
      designCode: design.code,
      reference: element.sapReference,
      description: element.description,
      typeName: type?.name ?? null,
      siesaInventoryType: type?.siesaInventoryType ?? null,
      siesaInventoryUnit: type?.siesaInventoryUnit ?? null,
      siesaSerialConfig: type?.siesaSerialConfig ?? null,
      siesaOrderUnit: type?.siesaOrderUnit ?? null,
      siesaTaxGroup: type?.siesaTaxGroup ?? null,
    };
  }

  private lastRegistration(
    elementId: number,
  ): Promise<SiesaItemRegistration | null> {
    return this.registrations.findOne({
      where: { elementId, plan: PLAN },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
  }

  /** Columnas de la bitácora según el resultado (tabla de D5). */
  private logFieldsOf(
    outcome: RegisterOutcome,
  ): Partial<SiesaItemRegistration> {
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
  }

  /** Estado que se muestra justo después de matricular, sin volver a consultar. */
  private stateAfter(outcome: RegisterOutcome): ElementSiesaState | undefined {
    switch (outcome.outcome) {
      case 'REGISTERED':
      case 'LINKED':
        return { state: 'PENDING', apiRecordId: outcome.apiRecordId };
      case 'UNKNOWN':
        return {
          state: 'UNVERIFIED',
          message:
            'No se sabe si Siesa recibió la matrícula: actualiza el estado',
        };
      case 'REJECTED':
        // Sigue disponible; el rechazo va en `outcome`.
        return undefined;
    }
  }

  private toLast(row: SiesaItemRegistration): LastRegistration {
    return {
      id: row.id,
      designId: row.designId,
      outcome: row.outcome,
      apiRecordId: row.apiRecordId,
      status: row.status,
      flatFile: row.flatFile,
      processedAt: row.processedAt,
      item: row.item,
      warnings: row.warnings ? (JSON.parse(row.warnings) as string[]) : [],
      createdBy: row.createdBy,
      createdAt: row.createdAt,
    };
  }
}
