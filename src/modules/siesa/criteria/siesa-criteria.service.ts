import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { Type } from '../../type/entities/type.entity';
import { SubType } from '../../subtype/entities/subtype.entity';
import { Element } from '../../element/entities/element.entity';
import { firstInvalidChar } from '../general-finished-good';
import {
  CriterionSource,
  SiesaCriterionEquivalence,
  SiesaCriterionPlan,
} from './siesa-criterion.entities';
import {
  CreateCriterionPlanDto,
  CreateEquivalenceDto,
  UpdateCriterionPlanDto,
  UpdateEquivalenceDto,
  MAJOR_PATTERN,
} from './siesa-criteria.dto';

export interface TypeField {
  key: string;
  label: string;
}

export interface ValueInUse {
  value: string;
  elementCount: number;
  major: string | null;
}

/**
 * Catálogo de criterios de Siesa por tipo (change `siesa-item-plans`, D8;
 * spec `siesa-criteria-catalog`). Solo ADMIN lo modifica.
 */
@Injectable()
export class SiesaCriteriaService {
  constructor(
    @InjectRepository(Type) private readonly types: Repository<Type>,
    @InjectRepository(SubType) private readonly subTypes: Repository<SubType>,
    @InjectRepository(Element) private readonly elements: Repository<Element>,
    @InjectRepository(SiesaCriterionPlan)
    private readonly plans: Repository<SiesaCriterionPlan>,
    @InjectRepository(SiesaCriterionEquivalence)
    private readonly equivalences: Repository<SiesaCriterionEquivalence>,
  ) {}

  /** Planes del tipo, en orden, con sus equivalencias. */
  async list(typeId: number): Promise<SiesaCriterionPlan[]> {
    await this.activeType(typeId);
    return this.plansOf(typeId);
  }

  /** Lo usa el plano Criterios: sin validar el tipo (ya viene del elemento). */
  plansOf(typeId: number): Promise<SiesaCriterionPlan[]> {
    return this.plans.find({
      where: { typeId },
      relations: { equivalences: true },
      order: {
        position: 'ASC',
        id: 'ASC',
        equivalences: { sourceValue: 'ASC' },
      },
    });
  }

  /** Campos de los elementos del tipo, para elegir el origen de un plan. */
  async fieldsOf(typeId: number): Promise<TypeField[]> {
    const subTypes = await this.subTypes.find({
      where: { typeId, deletedAt: IsNull() },
      relations: { field: true },
    });
    const byKey = new Map<string, TypeField>();
    for (const subType of subTypes) {
      let base: Record<string, { label?: string }> = {};
      try {
        base = JSON.parse(subType.field?.base ?? '{}') ?? {};
      } catch {
        continue;
      }
      for (const [key, definition] of Object.entries(base)) {
        if (!byKey.has(key))
          byKey.set(key, { key, label: definition?.label ?? key });
      }
    }
    return [...byKey.values()];
  }

  async createPlan(
    typeId: number,
    dto: CreateCriterionPlanDto,
  ): Promise<SiesaCriterionPlan> {
    await this.activeType(typeId);
    const shape = await this.checkShape(typeId, dto);
    const directValue = resolveDirectValue(shape.source, dto.directValue);
    await this.assertPlanAvailable(typeId, dto.plan);
    const last = await this.plans.findOne({
      where: { typeId },
      order: { position: 'DESC' },
    });
    return this.plans.save(
      this.plans.create({
        typeId,
        plan: dto.plan,
        description: dto.description,
        position: (last?.position ?? 0) + 1,
        ...shape,
        directValue,
      }),
    );
  }

  /**
   * Edita un plan. Si cambia de dónde sale el mayor (origen o campo) o pasa
   * a valor directo, sus equivalencias dejan de tener sentido y se borran.
   */
  async updatePlan(
    typeId: number,
    planId: number,
    dto: UpdateCriterionPlanDto,
  ): Promise<SiesaCriterionPlan> {
    const current = await this.planOf(typeId, planId);
    const merged = {
      source: dto.source ?? current.source,
      fixedMajor:
        dto.fixedMajor !== undefined ? dto.fixedMajor : current.fixedMajor,
      fieldKey: dto.fieldKey !== undefined ? dto.fieldKey : current.fieldKey,
    };
    // Al pasar a otro origen, lo que no aplica se descarta en vez de dar 400.
    if (dto.source && dto.source !== current.source) {
      if (dto.source !== CriterionSource.FIXED && dto.fixedMajor === undefined)
        merged.fixedMajor = null;
      if (
        dto.source !== CriterionSource.ELEMENT_FIELD &&
        dto.fieldKey === undefined
      )
        merged.fieldKey = null;
    }
    const shape = await this.checkShape(typeId, merged);
    // Un plan que pasa a fijo deja de ser de valor directo.
    const directValue = resolveDirectValue(
      shape.source,
      dto.directValue ??
        (shape.source === CriterionSource.FIXED ? false : current.directValue),
    );
    if (dto.plan !== undefined && dto.plan !== current.plan) {
      await this.assertPlanAvailable(typeId, dto.plan, planId);
    }
    const sourceChanged =
      shape.source !== current.source ||
      shape.fieldKey !== current.fieldKey ||
      (directValue && !current.directValue);
    await this.plans.update(planId, {
      ...(dto.plan !== undefined ? { plan: dto.plan } : {}),
      ...(dto.description !== undefined
        ? { description: dto.description }
        : {}),
      ...shape,
      directValue,
    });
    if (sourceChanged) await this.equivalences.delete({ planId });
    return this.planOf(typeId, planId);
  }

  async removePlan(typeId: number, planId: number): Promise<void> {
    await this.planOf(typeId, planId);
    await this.equivalences.delete({ planId });
    await this.plans.delete(planId);
  }

  /** Nuevo orden: deben venir todos los planes del tipo, una vez cada uno. */
  async reorder(
    typeId: number,
    planIds: number[],
  ): Promise<SiesaCriterionPlan[]> {
    await this.activeType(typeId);
    const plans = await this.plans.find({ where: { typeId } });
    const ids = new Set(plans.map((plan) => plan.id));
    if (
      planIds.length !== ids.size ||
      new Set(planIds).size !== ids.size ||
      planIds.some((id) => !ids.has(id))
    ) {
      throw new BadRequestException(
        'El orden debe incluir cada plan del tipo una sola vez',
      );
    }
    for (const [index, id] of planIds.entries()) {
      await this.plans.update(id, { position: index + 1 });
    }
    return this.plansOf(typeId);
  }

  async createEquivalence(
    typeId: number,
    planId: number,
    dto: CreateEquivalenceDto,
  ): Promise<SiesaCriterionEquivalence> {
    const plan = await this.planWithEquivalences(typeId, planId);
    checkMajor(dto.major);
    await this.assertValueAvailable(planId, dto.sourceValue);
    return this.equivalences.save(
      this.equivalences.create({
        planId: plan.id,
        sourceValue: dto.sourceValue,
        major: dto.major,
      }),
    );
  }

  async updateEquivalence(
    typeId: number,
    planId: number,
    equivalenceId: number,
    dto: UpdateEquivalenceDto,
  ): Promise<SiesaCriterionEquivalence> {
    await this.planWithEquivalences(typeId, planId);
    const current = await this.equivalences.findOne({
      where: { id: equivalenceId, planId },
    });
    if (!current)
      throw new NotFoundException(`No existe la equivalencia ${equivalenceId}`);
    if (dto.major !== undefined) checkMajor(dto.major);
    if (
      dto.sourceValue !== undefined &&
      dto.sourceValue !== current.sourceValue
    ) {
      await this.assertValueAvailable(planId, dto.sourceValue);
    }
    await this.equivalences.update(equivalenceId, {
      ...(dto.sourceValue !== undefined
        ? { sourceValue: dto.sourceValue }
        : {}),
      ...(dto.major !== undefined ? { major: dto.major } : {}),
    });
    return { ...current, ...dto } as SiesaCriterionEquivalence;
  }

  async removeEquivalence(
    typeId: number,
    planId: number,
    equivalenceId: number,
  ): Promise<void> {
    await this.planWithEquivalences(typeId, planId);
    const result = await this.equivalences.delete({
      id: equivalenceId,
      planId,
    });
    if (!result.affected)
      throw new NotFoundException(`No existe la equivalencia ${equivalenceId}`);
  }

  /**
   * Valores que tienen los elementos vigentes del tipo para el origen del
   * plan, cuántos elementos los usan y el mayor que se enviaría: su
   * equivalencia, o el valor mismo si el plan es de valor directo (`null` si
   * falta o no cumple las reglas del mayor).
   */
  async valuesInUse(typeId: number, planId: number): Promise<ValueInUse[]> {
    const plan = await this.planOf(typeId, planId);
    if (plan.source === CriterionSource.FIXED) {
      throw new BadRequestException(
        'Un plan con mayor fijo no toma valores de los elementos',
      );
    }
    const subTypes = await this.subTypes.find({ where: { typeId } });
    if (subTypes.length === 0) return [];
    const elements = await this.elements.find({
      where: {
        subType: { id: In(subTypes.map((subType) => subType.id)) },
        deletedAt: IsNull(),
      },
      relations: { subType: true },
    });
    const counts = new Map<string, number>();
    for (const element of elements) {
      const value = criterionSourceValue(plan, element);
      if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    const majorOf = new Map(
      (plan.equivalences ?? []).map((eq) => [eq.sourceValue, eq.major]),
    );
    return [...counts.entries()]
      .map(([value, elementCount]) => ({
        value,
        elementCount,
        major: plan.directValue
          ? majorProblem(value)
            ? null
            : value
          : (majorOf.get(value) ?? null),
      }))
      .sort((a, b) => a.value.localeCompare(b.value, 'es', { numeric: true }));
  }

  // -------------------------------------------------------------- internos

  private async activeType(typeId: number): Promise<Type> {
    const type = await this.types.findOne({
      where: { id: typeId, deletedAt: IsNull() },
    });
    if (!type) throw new NotFoundException(`No existe el tipo ${typeId}`);
    return type;
  }

  private async planOf(
    typeId: number,
    planId: number,
  ): Promise<SiesaCriterionPlan> {
    await this.activeType(typeId);
    const plan = await this.plans.findOne({
      where: { id: planId, typeId },
      relations: { equivalences: true },
    });
    if (!plan)
      throw new NotFoundException(
        `No existe el plan ${planId} en el tipo ${typeId}`,
      );
    return plan;
  }

  /** Las equivalencias solo aplican a planes que no son fijos. */
  private async planWithEquivalences(
    typeId: number,
    planId: number,
  ): Promise<SiesaCriterionPlan> {
    const plan = await this.planOf(typeId, planId);
    if (plan.source === CriterionSource.FIXED) {
      throw new BadRequestException(
        'Un plan con mayor fijo no tiene equivalencias',
      );
    }
    if (plan.directValue) {
      throw new BadRequestException(
        'Un plan de valor directo envía el valor tal cual: no usa equivalencias',
      );
    }
    return plan;
  }

  /** Reglas de origen (D8) y forma final de las columnas. */
  private async checkShape(
    typeId: number,
    dto: {
      source?: CriterionSource;
      fixedMajor?: string | null;
      fieldKey?: string | null;
    },
  ): Promise<Pick<SiesaCriterionPlan, 'source' | 'fixedMajor' | 'fieldKey'>> {
    switch (dto.source) {
      case CriterionSource.FIXED:
        if (!dto.fixedMajor)
          throw fieldError(
            'fixedMajor',
            'El mayor es obligatorio en un plan fijo',
          );
        checkMajor(dto.fixedMajor);
        if (dto.fieldKey)
          throw fieldError(
            'fieldKey',
            'Un plan fijo no toma un campo del elemento',
          );
        return {
          source: dto.source,
          fixedMajor: dto.fixedMajor,
          fieldKey: null,
        };
      case CriterionSource.ELEMENT_FIELD: {
        if (!dto.fieldKey)
          throw fieldError('fieldKey', 'Elige el campo del elemento');
        const fields = await this.fieldsOf(typeId);
        if (!fields.some((field) => field.key === dto.fieldKey)) {
          throw fieldError(
            'fieldKey',
            `Los elementos del tipo no tienen el campo ${dto.fieldKey}`,
          );
        }
        if (dto.fixedMajor)
          throw fieldError(
            'fixedMajor',
            'Un plan de campo no lleva mayor fijo',
          );
        return { source: dto.source, fixedMajor: null, fieldKey: dto.fieldKey };
      }
      case CriterionSource.SUBTYPE_CODE:
        if (dto.fixedMajor || dto.fieldKey) {
          throw fieldError(
            'source',
            'Un plan del código del subtipo no lleva mayor fijo ni campo',
          );
        }
        return { source: dto.source, fixedMajor: null, fieldKey: null };
      default:
        throw fieldError('source', 'Origen del mayor no válido');
    }
  }

  private async assertPlanAvailable(
    typeId: number,
    plan: string,
    exceptId?: number,
  ) {
    const owner = await this.plans.findOne({ where: { typeId, plan } });
    if (owner && owner.id !== exceptId) {
      throw new ConflictException(`El plan ${plan} ya está en este tipo`);
    }
  }

  private async assertValueAvailable(planId: number, sourceValue: string) {
    const owner = await this.equivalences.findOne({
      where: { planId, sourceValue },
    });
    if (owner) {
      throw new ConflictException(
        `El valor ${sourceValue} ya tiene equivalencia (${owner.major})`,
      );
    }
  }
}

/** Valor del elemento para el origen del plan (campo o código del subtipo). */
export const criterionSourceValue = (
  plan: Pick<SiesaCriterionPlan, 'source' | 'fieldKey'>,
  element: Pick<Element, 'values'> & {
    subType?: { code?: string | null } | null;
  },
): string | null => {
  if (plan.source === CriterionSource.SUBTYPE_CODE)
    return element.subType?.code?.trim() || null;
  if (plan.source !== CriterionSource.ELEMENT_FIELD || !plan.fieldKey)
    return null;
  let values: { key?: string; value?: unknown }[] = [];
  try {
    values = JSON.parse(element.values ?? '[]') ?? [];
  } catch {
    return null;
  }
  const raw = values.find((entry) => entry?.key === plan.fieldKey)?.value;
  const text = raw === null || raw === undefined ? '' : String(raw).trim();
  return text === '' ? null : text;
};

/** Por qué un texto no sirve como mayor (1–4, sin espacios, Windows-1252), o `null`. */
export const majorProblem = (major: string): string | null => {
  if (!MAJOR_PATTERN.test(major)) {
    return major.length > 4
      ? `Tiene ${major.length} caracteres y el mayor admite 4`
      : 'El mayor no puede llevar espacios';
  }
  const invalid = firstInvalidChar(major);
  return invalid ? `El mayor no puede llevar «${invalid}»` : null;
};

const resolveDirectValue = (
  source: CriterionSource,
  directValue: boolean | undefined,
): boolean => {
  if (source === CriterionSource.FIXED) {
    if (directValue) {
      throw fieldError('directValue', 'Un plan fijo no usa valor directo');
    }
    return false;
  }
  return directValue === true;
};

const checkMajor = (major: string) => {
  const invalid = firstInvalidChar(major);
  if (invalid)
    throw fieldError('major', `El mayor no puede llevar «${invalid}»`);
};

const fieldError = (field: string, message: string) =>
  new BadRequestException({
    message: 'Validation failed',
    errors: { [field]: [message] },
  });
