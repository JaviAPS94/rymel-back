import { BadRequestException, Injectable } from '@nestjs/common';
import { ElementFormatService } from './element-format.service';
import { ElementFormatKind } from '../enums/element-format-kind.enum';
import { buildText, DESCRIPTION_MAX_LENGTH } from '../element-format.rules';

export interface DescriptionInput {
  subTypeId: number;
  normName: string;
  countryId: number;
  values: { key?: string; value?: unknown }[];
  /** Marca de especial, solo si el elemento no trae `specification`. */
  special?: boolean;
  /** Letra del ítem especial, solo si el elemento no trae `specification`. */
  specialLetter?: string;
  /** Nombra al elemento en los errores («Elemento 2»). */
  label: string;
}

export interface ResolvedDescription {
  description: string | null;
  descriptionFormatId: number | null;
}

/**
 * La descripción del elemento para el ERP (change
 * `element-description-format`). No se muestra en el cliente ni se edita a
 * mano: el back la calcula al guardar con el formato activo del tipo.
 */
@Injectable()
export class ElementDescriptionService {
  constructor(private readonly formats: ElementFormatService) {}

  /**
   * La descripción que se guarda. Si el tipo no tiene formato de descripción
   * activo, queda vacía y no es un error (design D5).
   */
  async resolveForSave(input: DescriptionInput): Promise<ResolvedDescription> {
    const { subType, ctx } = await this.formats.contextFor(input);
    const format = subType.typeId
      ? await this.formats.active(subType.typeId, ElementFormatKind.DESCRIPTION)
      : null;
    if (!format) return { description: null, descriptionFormatId: null };

    const result = buildText(
      format.kind,
      format.separator,
      format.segments,
      ctx,
    );
    if (result.errors.length) {
      throw new BadRequestException(
        `${input.label}: descripción: ${result.errors.join('; ')}`,
      );
    }
    if (result.reference.length > DESCRIPTION_MAX_LENGTH) {
      throw new BadRequestException(
        `${input.label}: la descripción tiene ${result.reference.length} caracteres; el máximo es ${DESCRIPTION_MAX_LENGTH} (${result.reference})`,
      );
    }
    return { description: result.reference, descriptionFormatId: format.id };
  }
}
