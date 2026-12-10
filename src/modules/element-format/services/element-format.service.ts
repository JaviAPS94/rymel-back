import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { ElementFormat } from '../entities/element-format.entity';
import { ElementFormatSegment } from '../entities/element-format-segment.entity';
import { ElementFormatStatus } from '../enums/element-format-status.enum';
import { ElementFormatSource } from '../enums/element-format-source.enum';
import { ElementFormatKind } from '../enums/element-format-kind.enum';
import { Type } from '../../type/entities/type.entity';
import { SubType } from '../../subtype/entities/subtype.entity';
import { Field } from '../../field/entities/field.entity';
import { Element } from '../../element/entities/element.entity';
import { BillOfMaterials } from '../../bill-of-materials/entities/bill-of-materials.entity';
import {
  ElementFormatOutputDto,
  ElementFormatSegmentDto,
  UpdateElementFormatDraftDto,
} from '../dtos/element-format.dto';
import {
  BuildContext,
  KIND_LABELS,
  ROLE_LABELS,
  SPECIFICATION_KEY,
  activationProblems,
  buildText,
  fieldBaseLabels,
  kindViolations,
  maxLengthOf,
  valuesToMap,
} from '../element-format.rules';
import { Country } from '../../country/entities/country.entity';
import { contextFromElement, ELEMENT_RELATIONS } from '../element-context';
import { isUniqueViolation } from '../../type/catalog-code';
import { DesignCodeSapSegmentName } from '../../design-code-rules/enums/design-code-sap-segment-name.enum';

const ACTIVE_CACHE_TTL_MS = 60_000;
const IMPACT_SAMPLE = 5;

export interface FieldKeyOption {
  key: string;
  label: string;
  /** Códigos de los subtipos activos cuyo campo no tiene la clave. */
  missingIn: string[];
}

@Injectable()
export class ElementFormatService {
  private readonly activeCache = new Map<
    string,
    { format: ElementFormat | null; at: number }
  >();

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ElementFormat)
    private readonly formatRepository: Repository<ElementFormat>,
    @InjectRepository(ElementFormatSegment)
    private readonly segmentRepository: Repository<ElementFormatSegment>,
    @InjectRepository(Type)
    private readonly typeRepository: Repository<Type>,
    @InjectRepository(SubType)
    private readonly subTypeRepository: Repository<SubType>,
    @InjectRepository(Element)
    private readonly elementRepository: Repository<Element>,
    @InjectRepository(BillOfMaterials)
    private readonly bomRepository: Repository<BillOfMaterials>,
    @InjectRepository(Country)
    private readonly countryRepository: Repository<Country>,
  ) {}

  // ---- Lecturas ----

  async list(
    typeId: number,
    kind: ElementFormatKind = ElementFormatKind.SAP_REFERENCE,
  ): Promise<ElementFormatOutputDto[]> {
    await this.findType(typeId);
    const formats = await this.formatRepository.find({
      where: { typeId, kind, deletedAt: IsNull() },
      relations: ['segments'],
      order: { version: 'DESC' },
    });
    const counts = await this.elementCountByFormat(formats.map((f) => f.id));
    return formats.map((format) => this.toOutput(format, counts));
  }

  async detail(id: number): Promise<ElementFormatOutputDto> {
    const format = await this.findFormat(id);
    const counts = await this.elementCountByFormat([id]);
    return this.toOutput(format, counts);
  }

  /** El formato activo del tipo, en caché un minuto (se limpia al activar). */
  async active(
    typeId: number,
    kind: ElementFormatKind = ElementFormatKind.SAP_REFERENCE,
  ): Promise<ElementFormat | null> {
    const key = `${typeId}:${kind}`;
    const cached = this.activeCache.get(key);
    if (cached && Date.now() - cached.at < ACTIVE_CACHE_TTL_MS) {
      return cached.format;
    }
    const format = await this.formatRepository.findOne({
      where: {
        typeId,
        kind,
        status: ElementFormatStatus.ACTIVE,
        deletedAt: IsNull(),
      },
      relations: ['segments'],
    });
    if (format) this.sortSegments(format);
    this.activeCache.set(key, { format, at: Date.now() });
    return format;
  }

  /**
   * El contexto de un elemento que todavía no se guardó (formulario o
   * guardado de la norma): subtipo con su tipo y campo, y país.
   */
  async contextFor(input: {
    subTypeId: number;
    normName: string;
    countryId: number;
    values: { key?: string; value?: unknown }[];
    special?: boolean;
  }): Promise<{ subType: SubType; ctx: BuildContext }> {
    const subType = await this.subTypeRepository.findOne({
      where: { id: input.subTypeId },
      relations: ['type', 'field'],
    });
    if (!subType) {
      throw new NotFoundException(`No existe el subtipo ${input.subTypeId}`);
    }
    const country = await this.countryRepository.findOne({
      where: { id: input.countryId },
    });
    if (!country) {
      throw new NotFoundException(`No existe el país ${input.countryId}`);
    }
    return {
      subType,
      ctx: {
        values: valuesToMap(input.values),
        subTypeCode: subType.code,
        typeCode: subType.type?.code ?? '',
        normName: input.normName ?? '',
        countryIso: country.isoCode,
        fieldLabels: fieldBaseLabels(subType.field?.base),
        special: input.special,
      },
    };
  }

  /** Claves que se pueden elegir: las de los campos de los subtipos activos. */
  async fieldKeys(typeId: number): Promise<FieldKeyOption[]> {
    await this.findType(typeId);
    const subTypes = await this.activeSubTypes(typeId);
    const labels: Record<string, string> = {};
    const keysBySubType = subTypes.map((subType) => {
      const fieldLabels = fieldBaseLabels(subType.field?.base);
      Object.assign(labels, fieldLabels);
      return { code: subType.code, keys: new Set(Object.keys(fieldLabels)) };
    });
    const options = Object.entries(labels).map(([key, label]) => ({
      key,
      label,
      missingIn: keysBySubType
        .filter((subType) => !subType.keys.has(key))
        .map((subType) => subType.code),
    }));
    options.push({
      key: SPECIFICATION_KEY,
      label: 'Especificación',
      missingIn: [],
    });
    return options;
  }

  /** Elementos vivos del tipo, para elegir el ejemplo de la vista previa. */
  async elements(typeId: number, search?: string, limit = 20) {
    const query = this.elementRepository
      .createQueryBuilder('element')
      .innerJoinAndSelect('element.subType', 'subType')
      .innerJoinAndSelect('element.norm', 'norm')
      .where('subType.typeId = :typeId', { typeId })
      .andWhere('element.deletedAt IS NULL')
      .orderBy('element.id', 'DESC')
      .take(Math.min(Math.max(limit, 1), 50));
    const term = search?.trim();
    if (term) {
      query.andWhere(
        '(element.sapReference LIKE :term OR norm.name LIKE :term OR CAST(element.id AS nvarchar(20)) = :exact)',
        { term: `%${term}%`, exact: term },
      );
    }
    const rows = await query.getMany();
    return rows.map((element) => ({
      id: element.id,
      normName: element.norm?.name,
      subTypeCode: element.subType?.code,
      sapReference: element.sapReference,
      description: element.description,
      formatId: element.sapReferenceFormatId,
      manual: Boolean(element.sapReferenceManual),
    }));
  }

  /**
   * Cómo queda un elemento real con esta versión y con la activa. No guarda
   * nada. Sin `elementId` usa el elemento más reciente del tipo.
   */
  async preview(id: number, elementId?: number) {
    const format = await this.findFormat(id);
    const element = await this.sampleElement(format.typeId, elementId);
    if (!element) {
      return { element: null, active: null, format: null };
    }
    const ctx = contextFromElement(element);
    const active = await this.active(format.typeId, format.kind);
    const description = format.kind === ElementFormatKind.DESCRIPTION;
    const built = buildText(
      format.kind,
      format.separator,
      format.segments,
      ctx,
    );
    return {
      element: {
        id: element.id,
        normName: element.norm?.name,
        subTypeCode: element.subType?.code,
        current: description ? element.description : element.sapReference,
        manual: description ? false : Boolean(element.sapReferenceManual),
      },
      active: active
        ? {
            id: active.id,
            version: active.version,
            reference: buildText(
              active.kind,
              active.separator,
              active.segments,
              ctx,
            ).reference,
          }
        : null,
      format: {
        ...built,
        length: built.reference.length,
        maxLength: maxLengthOf(format.kind),
      },
    };
  }

  /**
   * Qué cambia si se activa el borrador. No modifica ningún elemento: las
   * referencias existentes se congelan.
   */
  async impact(id: number) {
    const draft = await this.findFormat(id);
    const active = await this.active(draft.typeId, draft.kind);
    const elements = await this.elementRepository.find({
      where: { subType: { typeId: draft.typeId }, deletedAt: IsNull() },
      relations: ELEMENT_RELATIONS,
      order: { id: 'DESC' },
    });
    const withDraft = new Map(
      elements.map((element) => [
        element.id,
        buildText(
          draft.kind,
          draft.separator,
          draft.segments,
          contextFromElement(element),
        ).reference,
      ]),
    );
    const description = draft.kind === ElementFormatKind.DESCRIPTION;

    const sample = elements.slice(0, IMPACT_SAMPLE).map((element) => ({
      elementId: element.id,
      normName: element.norm?.name,
      subTypeCode: element.subType?.code,
      current: description ? element.description : element.sapReference,
      withDraft: withDraft.get(element.id),
    }));

    if (description) {
      return {
        kind: draft.kind,
        activeVersion: active?.version ?? null,
        draftVersion: draft.version,
        elementCount: elements.length,
        sample,
        boms: null,
        roleChanges: [],
        tooLong: this.tooLong(draft, withDraft),
        problems: await this.problemsOf(draft, withDraft),
      };
    }

    // La búsqueda de BOM es por prefijo (`bill-of-materials.service.ts`).
    const boms = await this.bomRepository.find({
      where: { deletedAt: IsNull() },
    });
    const startsWith = (reference: string | null | undefined, code: string) =>
      (reference ?? '').toUpperCase().startsWith(code.toUpperCase());
    const lostBoms = boms.flatMap((bom) => {
      const example = elements.find(
        (element) =>
          startsWith(element.sapReference, bom.code) &&
          !startsWith(withDraft.get(element.id), bom.code),
      );
      return example
        ? [
            {
              code: bom.code,
              name: bom.name,
              exampleElementId: example.id,
              exampleCurrent: example.sapReference,
              exampleWithDraft: withDraft.get(example.id),
            },
          ]
        : [];
    });
    const keptBoms = boms.length - lostBoms.length;

    const where = (format: ElementFormat | null, role: string) => {
      const index = format?.segments.findIndex((s) => s.role === role) ?? -1;
      return index < 0
        ? null
        : { position: index + 1, source: format.segments[index].source };
    };
    const roleChanges = Object.values(DesignCodeSapSegmentName).flatMap(
      (role) => {
        const from = where(active, role);
        const to = where(draft, role);
        const same =
          from?.position === to?.position && from?.source === to?.source;
        return same ? [] : [{ role, label: ROLE_LABELS[role], from, to }];
      },
    );

    return {
      kind: draft.kind,
      activeVersion: active?.version ?? null,
      draftVersion: draft.version,
      elementCount: elements.length,
      sample,
      boms: { total: boms.length, kept: keptBoms, lost: lostBoms },
      roleChanges,
      tooLong: null,
      problems: await this.problemsOf(draft),
    };
  }

  // ---- Escrituras (solo ADMIN) ----

  /** Clona la versión indicada (o la activa) a un borrador `version = máx + 1`. */
  async createDraft(
    typeId: number,
    fromFormatId?: number,
    kind: ElementFormatKind = ElementFormatKind.SAP_REFERENCE,
  ): Promise<ElementFormatOutputDto> {
    await this.findType(typeId);
    const existing = await this.formatRepository.findOne({
      where: {
        typeId,
        kind,
        status: ElementFormatStatus.DRAFT,
        deletedAt: IsNull(),
      },
    });
    if (existing) {
      throw new ConflictException({
        statusCode: 409,
        message: `Ya hay un borrador (v${existing.version}) para este tipo`,
        draftId: existing.id,
      });
    }

    const base = fromFormatId
      ? await this.findFormat(fromFormatId)
      : await this.active(typeId, kind);
    if (base && base.typeId !== typeId) {
      throw new BadRequestException(
        'La versión base pertenece a otro tipo de producto',
      );
    }
    if (base && base.kind !== kind) {
      throw new BadRequestException(
        `La versión base no es de ${KIND_LABELS[kind]}`,
      );
    }

    const [{ max }] = await this.dataSource.query(
      `SELECT MAX("version") max FROM "element_format" WHERE "type_id" = @0 AND "kind" = @1`,
      [typeId, kind],
    );

    const id = await this.guarded(() =>
      this.dataSource.transaction(async (manager) => {
        const draft = await manager.save(
          manager.create(ElementFormat, {
            typeId,
            kind,
            version: Number(max ?? 0) + 1,
            status: ElementFormatStatus.DRAFT,
            separator:
              base?.separator ??
              (kind === ElementFormatKind.DESCRIPTION ? ' ' : '-'),
            notes: null,
          }),
        );
        if (base?.segments?.length) {
          await manager.save(
            base.segments.map((segment, position) =>
              manager.create(ElementFormatSegment, {
                formatId: draft.id,
                position,
                source: segment.source,
                fieldKey: segment.fieldKey,
                literal: segment.literal,
                role: segment.role,
                prefix: segment.prefix,
                suffix: segment.suffix,
                separatorBefore: segment.separatorBefore,
                standardText: segment.standardText,
                specialText: segment.specialText,
              }),
            ),
          );
        }
        return draft.id;
      }),
    );
    return this.detail(id);
  }

  async updateDraft(
    id: number,
    dto: UpdateElementFormatDraftDto,
  ): Promise<ElementFormatOutputDto> {
    const format = await this.findFormat(id);
    this.assertDraft(format);
    if (new Date(dto.updatedAt).getTime() !== format.updatedAt.getTime()) {
      throw new ConflictException(
        'Otro administrador cambió este borrador; recarga la página',
      );
    }

    const segments = dto.segments.map((segment, index) =>
      this.normalize(segment, format.kind, index),
    );
    const roles = segments.map((s) => s.role).filter(Boolean);
    if (new Set(roles).size !== roles.length) {
      throw new BadRequestException('Cada rol puede estar en un solo segmento');
    }
    const violations = kindViolations(format.kind, segments);
    if (violations.length) {
      throw new BadRequestException(violations.join('; '));
    }

    await this.guarded(() =>
      this.dataSource.transaction(async (manager) => {
        await manager.delete(ElementFormatSegment, { formatId: id });
        if (segments.length) {
          await manager.save(
            segments.map((segment, position) =>
              manager.create(ElementFormatSegment, {
                ...segment,
                formatId: id,
                position,
              }),
            ),
          );
        }
        // `updated_at` sube aunque solo cambien los segmentos: es la marca
        // del control optimista.
        await manager.update(ElementFormat, id, {
          separator: dto.separator,
          notes: dto.notes?.trim() || null,
          updatedAt: new Date(),
        });
      }),
    );
    return this.detail(id);
  }

  async discardDraft(id: number): Promise<void> {
    const format = await this.findFormat(id);
    this.assertDraft(format);
    await this.formatRepository.update(id, { deletedAt: new Date() });
  }

  async activate(id: number, actor: string): Promise<ElementFormatOutputDto> {
    const draft = await this.findFormat(id);
    this.assertDraft(draft);
    const problems = await this.problemsOf(draft);
    if (problems.length) {
      throw new ConflictException({
        statusCode: 409,
        message: `No se puede activar la v${draft.version}`,
        problems,
      });
    }

    await this.guarded(() =>
      this.dataSource.transaction(async (manager) => {
        await manager.update(
          ElementFormat,
          {
            typeId: draft.typeId,
            kind: draft.kind,
            status: ElementFormatStatus.ACTIVE,
          },
          { status: ElementFormatStatus.RETIRED },
        );
        await manager.update(ElementFormat, id, {
          status: ElementFormatStatus.ACTIVE,
          activatedAt: new Date(),
          activatedBy: actor,
        });
      }),
    );
    this.activeCache.delete(`${draft.typeId}:${draft.kind}`);
    return this.detail(id);
  }

  /**
   * Un subtipo nuevo (o que cambia de campo) debe tener todas las claves que
   * usa la referencia activa de su tipo.
   */
  async assertFieldCompatible(typeId: number, field: Field | null) {
    if (!field) return;
    const keys = new Set(Object.keys(fieldBaseLabels(field.base)));
    for (const kind of Object.values(ElementFormatKind)) {
      const active = await this.active(typeId, kind);
      if (!active) continue;
      const missing = active.segments
        .filter(
          (segment) =>
            segment.source === ElementFormatSource.ELEMENT_FIELD &&
            segment.fieldKey &&
            segment.fieldKey !== SPECIFICATION_KEY &&
            !keys.has(segment.fieldKey),
        )
        .map((segment) => segment.fieldKey);
      if (missing.length) {
        const type = await this.typeRepository.findOne({
          where: { id: typeId },
        });
        throw new ConflictException(
          `Al campo le falta ${missing.map((k) => `«${k}»`).join(', ')}, que usa ${KIND_LABELS[kind]} de ${type?.code ?? 'su tipo'}`,
        );
      }
    }
  }

  // ---- Apoyo ----

  /**
   * Problemas que impiden activar. En la descripción incluye el largo, que se
   * mide sobre todos los elementos del tipo (design D4); `texts` evita
   * recalcularlos si ya se calcularon.
   */
  private async problemsOf(
    format: ElementFormat,
    texts?: Map<number, string>,
  ): Promise<string[]> {
    const type = await this.findType(format.typeId);
    const subTypes = await this.activeSubTypes(format.typeId);
    const problems = activationProblems(
      format.separator,
      format.segments,
      {
        typeCode: type.code,
        subTypes: subTypes.map((subType) => ({
          name: subType.name,
          code: subType.code,
          designTypeId: subType.designTypeId,
          fieldKeys: new Set(Object.keys(fieldBaseLabels(subType.field?.base))),
        })),
      },
      format.kind,
    );
    const maxLength = maxLengthOf(format.kind);
    if (maxLength && format.segments.length) {
      const tooLong = this.tooLong(
        format,
        texts ?? (await this.textsOf(format)),
      );
      if (tooLong.count) {
        problems.push(
          `${tooLong.count} elemento(s) pasarían de ${maxLength} caracteres (el más largo: ${tooLong.longest.elementId}, ${tooLong.longest.length})`,
        );
      }
    }
    return problems;
  }

  /** El texto de cada elemento vivo del tipo con este formato. */
  private async textsOf(format: ElementFormat): Promise<Map<number, string>> {
    const elements = await this.elementRepository.find({
      where: { subType: { typeId: format.typeId }, deletedAt: IsNull() },
      relations: ELEMENT_RELATIONS,
    });
    return new Map(
      elements.map((element) => [
        element.id,
        buildText(
          format.kind,
          format.separator,
          format.segments,
          contextFromElement(element),
        ).reference,
      ]),
    );
  }

  private tooLong(format: ElementFormat, texts: Map<number, string>) {
    const maxLength = maxLengthOf(format.kind) ?? Infinity;
    let count = 0;
    let longest = { elementId: 0, length: 0 };
    for (const [elementId, text] of texts) {
      if (text.length > maxLength) count += 1;
      if (text.length > longest.length) {
        longest = { elementId, length: text.length };
      }
    }
    return { count, maxLength: maxLengthOf(format.kind), longest };
  }

  private normalize(
    segment: ElementFormatSegmentDto,
    kind: ElementFormatKind,
    index: number,
  ) {
    const description = kind === ElementFormatKind.DESCRIPTION;
    const kindText = segment.source === ElementFormatSource.SPECIFICATION_KIND;
    const piece = (value?: string | null) =>
      description ? value?.trim() || null : (value ?? null) || null;
    return {
      source: segment.source,
      fieldKey:
        segment.source === ElementFormatSource.ELEMENT_FIELD
          ? segment.fieldKey?.trim() || null
          : null,
      literal:
        segment.source === ElementFormatSource.LITERAL
          ? segment.literal?.trim() || null
          : null,
      role: segment.role ?? null,
      prefix: kindText ? null : piece(segment.prefix),
      suffix: kindText ? null : piece(segment.suffix),
      // La unión del primer segmento no se usa; `''` (pegado) es un valor válido.
      separatorBefore:
        index === 0 || segment.separatorBefore === undefined
          ? null
          : segment.separatorBefore,
      standardText: kindText ? segment.standardText?.trim() || null : null,
      specialText: kindText ? segment.specialText?.trim() || null : null,
    };
  }

  private assertDraft(format: ElementFormat) {
    if (format.status !== ElementFormatStatus.DRAFT) {
      throw new ConflictException(
        `La v${format.version} está ${format.status === ElementFormatStatus.ACTIVE ? 'activa' : 'retirada'} y no se puede modificar; crea un borrador`,
      );
    }
  }

  private async findType(id: number): Promise<Type> {
    const type = await this.typeRepository.findOne({ where: { id } });
    if (!type) throw new NotFoundException(`No existe el tipo ${id}`);
    return type;
  }

  private async findFormat(id: number): Promise<ElementFormat> {
    const format = await this.formatRepository.findOne({
      where: { id, deletedAt: IsNull() },
      relations: ['segments'],
    });
    if (!format) {
      throw new NotFoundException(`No existe la versión de formato ${id}`);
    }
    return this.sortSegments(format);
  }

  private activeSubTypes(typeId: number): Promise<SubType[]> {
    return this.subTypeRepository.find({
      where: { typeId, deletedAt: IsNull() },
      relations: ['field'],
    });
  }

  private async sampleElement(
    typeId: number,
    elementId?: number,
  ): Promise<Element | null> {
    if (elementId) {
      const element = await this.elementRepository.findOne({
        where: { id: elementId },
        relations: ELEMENT_RELATIONS,
      });
      if (!element || element.subType?.typeId !== typeId) {
        throw new NotFoundException(
          `El elemento ${elementId} no es de este tipo de producto`,
        );
      }
      return element;
    }
    const [latest] = await this.elementRepository.find({
      where: { subType: { typeId }, deletedAt: IsNull() },
      relations: ELEMENT_RELATIONS,
      order: { id: 'DESC' },
      take: 1,
    });
    return latest ?? null;
  }

  private async elementCountByFormat(
    ids: number[],
  ): Promise<Map<number, number>> {
    if (!ids.length) return new Map();
    const count = async (
      column: 'sapReferenceFormatId' | 'descriptionFormatId',
    ): Promise<{ formatId: number; n: number }[]> =>
      this.elementRepository
        .createQueryBuilder('element')
        .select(`element.${column}`, 'formatId')
        .addSelect('COUNT(*)', 'n')
        .where({ [column]: In(ids) })
        .groupBy(`element.${column}`)
        .getRawMany();
    const rows = [
      ...(await count('sapReferenceFormatId')),
      ...(await count('descriptionFormatId')),
    ];
    return new Map(rows.map((row) => [Number(row.formatId), Number(row.n)]));
  }

  private sortSegments(format: ElementFormat): ElementFormat {
    format.segments = [...(format.segments ?? [])].sort(
      (a, b) => a.position - b.position,
    );
    return format;
  }

  private toOutput(
    format: ElementFormat,
    counts: Map<number, number>,
  ): ElementFormatOutputDto {
    this.sortSegments(format);
    return {
      id: format.id,
      typeId: format.typeId,
      kind: format.kind,
      maxLength: maxLengthOf(format.kind),
      version: format.version,
      status: format.status,
      separator: format.separator,
      notes: format.notes,
      activatedAt: format.activatedAt,
      activatedBy: format.activatedBy,
      createdAt: format.createdAt,
      updatedAt: format.updatedAt,
      elementCount: counts.get(format.id) ?? 0,
      segments: format.segments.map((segment) => ({
        position: segment.position,
        source: segment.source,
        fieldKey: segment.fieldKey,
        literal: segment.literal,
        role: segment.role,
        prefix: segment.prefix,
        suffix: segment.suffix,
        separatorBefore: segment.separatorBefore,
        standardText: segment.standardText,
        specialText: segment.specialText,
      })),
    };
  }

  /** Los índices únicos cubren la carrera entre dos administradores. */
  private async guarded<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'Otro administrador cambió las versiones de este tipo al mismo tiempo; recarga la página',
        );
      }
      throw error;
    }
  }
}
