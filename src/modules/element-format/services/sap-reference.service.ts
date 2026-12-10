import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { Element } from '../../element/entities/element.entity';
import { ElementFormat } from '../entities/element-format.entity';
import { ElementFormatService } from './element-format.service';
import {
  BuildResult,
  buildReference,
  snapshotOf,
} from '../element-format.rules';
import { ElementFormatKind } from '../enums/element-format-kind.enum';

/**
 * Regla transitoria (design D9): mientras siga desplegado el `project-front`
 * que armaba la referencia por su cuenta, un texto distinto del calculado que
 * llegue sin `sapReferenceManual` se guarda como manual en vez de pisarlo.
 * Quitar cuando el front nuevo esté desplegado (tarea 7.2).
 */
export const LEGACY_CLIENT_MANUAL_FALLBACK = true;

const MAX_REFERENCE_LENGTH = 255;

export interface SapReferenceInput {
  subTypeId: number;
  normName: string;
  countryId: number;
  values: { key?: string; value?: unknown }[];
}

export interface ResolvedSapReference {
  sapReference: string;
  sapReferenceFormatId: number;
  sapReferenceSegments: string;
  sapReferenceManual: boolean;
}

@Injectable()
export class SapReferenceService {
  private readonly logger = new Logger(SapReferenceService.name);

  constructor(
    private readonly formats: ElementFormatService,
    @InjectRepository(Element)
    private readonly elementRepository: Repository<Element>,
  ) {}

  /** Calcula con el formato activo del tipo del subtipo. No guarda nada. */
  async build(
    input: SapReferenceInput,
  ): Promise<{ format: ElementFormat; result: BuildResult }> {
    const { subType, ctx } = await this.formats.contextFor(input);
    const format = subType.typeId
      ? await this.formats.active(
          subType.typeId,
          ElementFormatKind.SAP_REFERENCE,
        )
      : null;
    if (!format) {
      throw new ConflictException(
        `El tipo ${subType.type?.name ?? ''} no tiene una estructura de referencia SAP activa`,
      );
    }
    return {
      format,
      result: buildReference(format.separator, format.segments, ctx),
    };
  }

  /** Lo que muestra el formulario de elementos mientras se llena. */
  async preview(input: SapReferenceInput & { elementId?: number }) {
    const { format, result } = await this.build(input);
    const duplicate = result.errors.length
      ? null
      : await this.elementRepository.findOne({
          where: {
            sapReference: result.reference,
            deletedAt: IsNull(),
            ...(input.elementId ? { id: Not(input.elementId) } : {}),
          },
          relations: ['norm'],
        });
    return {
      reference: result.reference,
      formatId: format.id,
      formatVersion: format.version,
      separator: format.separator,
      segments: result.segments,
      errors: result.errors,
      duplicateOf: duplicate
        ? { elementId: duplicate.id, normName: duplicate.norm?.name ?? null }
        : null,
    };
  }

  /**
   * La referencia que se guarda para un elemento nuevo o modificado (D5).
   * `label` nombra al elemento en los errores («Elemento 2»).
   */
  async resolveForSave(
    input: SapReferenceInput & {
      sapReference?: string;
      sapReferenceManual?: boolean;
      label: string;
    },
  ): Promise<ResolvedSapReference> {
    const { format, result } = await this.build(input);
    const received = input.sapReference?.trim() ?? '';
    const computed = {
      sapReferenceFormatId: format.id,
      sapReferenceSegments: JSON.stringify(snapshotOf(result)),
    };

    const asManual = (): ResolvedSapReference => {
      if (!received) {
        throw new BadRequestException(
          `${input.label}: la referencia SAP escrita a mano está vacía`,
        );
      }
      if (received.length > MAX_REFERENCE_LENGTH) {
        throw new BadRequestException(
          `${input.label}: la referencia SAP no puede pasar de ${MAX_REFERENCE_LENGTH} caracteres`,
        );
      }
      return { ...computed, sapReference: received, sapReferenceManual: true };
    };

    if (input.sapReferenceManual === true) return asManual();

    const legacyClient =
      LEGACY_CLIENT_MANUAL_FALLBACK &&
      input.sapReferenceManual === undefined &&
      received &&
      received !== result.reference;
    if (legacyClient) {
      this.logger.warn(
        `${input.label}: el cliente mandó «${received}» sin marcarla como manual y el back calcula «${result.reference}»; se guarda como manual (regla transitoria)`,
      );
      return asManual();
    }

    if (result.errors.length) {
      throw new BadRequestException(
        `${input.label}: ${result.errors.join('; ')}`,
      );
    }
    return {
      ...computed,
      sapReference: result.reference,
      sapReferenceManual: false,
    };
  }
}
