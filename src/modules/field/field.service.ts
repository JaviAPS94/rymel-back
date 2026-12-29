/**
 * Los campos que definen un elemento.
 *
 * `field.base` guarda un JSON con la definición de cada campo —`phases`,
 * `power`, `primaryVoltage`…— con su etiqueta, su tipo y sus validaciones. Sus
 * claves son exactamente los `elementKey` que una celda de plantilla puede
 * declarar para rellenarse con el dato del elemento al cargarse.
 *
 * La administración (change element-fields-admin) trabaja con los campos
 * como arreglo ordenado; `element-field.rules.ts` valida y convierte.
 */

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Field } from './entities/field.entity';
import { SubType } from '../subtype/entities/subtype.entity';
import { DesignSubType } from '../design/entities/design-subtype.entity';
import { ElementFormatService } from '../element-format/services/element-format.service';
import { comparableName, isUniqueViolation } from '../type/catalog-code';
import {
  ElementFieldDefinition,
  fromFieldBase,
  toFieldBase,
  validateElementFields,
} from './element-field.rules';
import { CreateFieldDto, UpdateFieldDto } from './dtos/field-admin.dto';

/** Un campo del elemento, tal como lo necesita quien escribe una plantilla. */
export interface ElementField {
  key: string;
  label: string;
  /** En un campo de selección, el tipo de su valor (`number` o `string`). */
  type: string;
  description?: string;
  /** Solo en un campo de selección. */
  options?: { label: string; value: string }[];
}

/** Un conjunto de campos, para elegir el de un subtipo en el admin. */
export interface FieldAdminItem {
  id: number;
  name: string;
  /** Claves del JSON de `base`, en orden. */
  keys: string[];
  /** Subtipos activos que lo usan. */
  subTypeCount: number;
}

export interface FieldSubTypeUsage {
  id: number;
  name: string;
  code: string;
  typeId: number;
  typeName?: string;
}

/** Una clave quitada que todavía usa alguna plantilla. */
export interface FieldWarning {
  key: string;
  templates: string[];
  message: string;
}

export interface FieldDetail {
  id: number;
  name: string;
  fields: ElementFieldDefinition[];
  subTypes: FieldSubTypeUsage[];
  warnings: FieldWarning[];
}

/** `"elementKey": "power"` dentro del JSON de una hoja o un borrador. */
const ELEMENT_KEY_IN_JSON = /"elementKey"\s*:\s*"([^"\\]+)"/g;

interface FieldDefinition {
  label?: string;
  type?: string;
  descriptionInfo?: string;
  valueType?: string;
  options?: { label: string; value: string }[];
}

@Injectable()
export class FieldService {
  constructor(
    @InjectRepository(Field)
    private readonly fields: Repository<Field>,
    @InjectRepository(SubType)
    private readonly subTypes: Repository<SubType>,
    @InjectRepository(DesignSubType)
    private readonly designSubTypes: Repository<DesignSubType>,
    private readonly formats: ElementFormatService,
  ) {}

  /**
   * Cada conjunto de campos por separado, con sus claves y su uso. La tabla
   * no tiene nombre: el admin los distingue por id y claves.
   */
  async findAdminList(): Promise<FieldAdminItem[]> {
    const [rows, subTypes] = await Promise.all([
      this.fields.find({
        where: { deletedAt: IsNull() },
        order: { id: 'ASC' },
      }),
      this.subTypes.find({ where: { deletedAt: IsNull() } }),
    ]);
    return rows.map((row) => {
      let keys: string[] = [];
      try {
        keys = Object.keys(JSON.parse(row.base) ?? {});
      } catch {
        keys = [];
      }
      return {
        id: row.id,
        name: row.name,
        keys,
        subTypeCount: subTypes.filter((s) => s.fieldId === row.id).length,
      };
    });
  }

  /** Todos los campos definidos, sin duplicar claves. */
  async findAll(): Promise<ElementField[]> {
    const rows = await this.fields.find({ where: { deletedAt: IsNull() } });
    return this.merge(rows);
  }

  /**
   * Los campos que alcanzan a un subtipo de diseño.
   *
   * El camino es indirecto porque el modelo lo es: un subtipo de diseño
   * pertenece a un tipo de diseño, y son los subtipos de elemento de ese tipo
   * los que apuntan a un conjunto de campos. Si el subtipo de diseño no lleva
   * a ninguno, se devuelven todos: es preferible ofrecer de más que dejar al
   * autor escribiendo claves a ciegas.
   */
  async findByDesignSubType(designSubTypeId: number): Promise<ElementField[]> {
    const designSubType = await this.designSubTypes.findOne({
      where: { id: designSubTypeId },
      relations: ['designType'],
    });

    if (!designSubType?.designType) return this.findAll();

    const subTypes = await this.subTypes.find({
      where: { designType: { id: designSubType.designType.id } },
      relations: ['field'],
    });

    const rows = subTypes
      .map((subType) => subType.field)
      .filter((field): field is Field => field != null);

    return rows.length > 0 ? this.merge(rows) : this.findAll();
  }

  // ---- Administración ----

  async findOne(id: number): Promise<FieldDetail> {
    const field = await this.findActive(id);
    return this.detail(field);
  }

  async create(dto: CreateFieldDto): Promise<FieldDetail> {
    const fields = this.validFields(dto.fields);
    await this.assertNameAvailable(dto.name);
    const saved = await this.saveGuarded(() =>
      this.fields.save(
        this.fields.create({
          name: dto.name,
          base: JSON.stringify(toFieldBase(fields)),
        }),
      ),
    );
    return this.detail(saved);
  }

  /**
   * Reemplaza el nombre y/o los campos. Los elementos existentes no cambian:
   * guardan su copia en `element.values`. Una clave que desaparece no puede
   * hacer falta a un formato activo (409); si la usa una plantilla, se avisa.
   */
  async update(id: number, dto: UpdateFieldDto): Promise<FieldDetail> {
    const field = await this.findActive(id);
    const changes: Partial<Field> = {};
    let warnings: FieldWarning[] = [];

    if (dto.name !== undefined && dto.name !== field.name) {
      await this.assertNameAvailable(dto.name, id);
      changes.name = dto.name;
    }
    if (dto.fields !== undefined) {
      const fields = this.validFields(dto.fields);
      const base = JSON.stringify(toFieldBase(fields));
      const kept = new Set(fields.map((f) => f.key));
      const removed = fromFieldBase(field.base)
        .map((f) => f.key)
        .filter((key) => !kept.has(key));
      if (removed.length) {
        await this.assertFormatsKeepWorking(id, base);
        warnings = await this.templateWarnings(removed);
      }
      changes.base = base;
    }
    if (Object.keys(changes).length) {
      await this.saveGuarded(() => this.fields.update(id, changes));
    }
    return { ...(await this.detail({ ...field, ...changes })), warnings };
  }

  /** Copia sin subtipos, con nombre `«<nombre> (copia)»` numerado. */
  async duplicate(id: number): Promise<FieldDetail> {
    const field = await this.findActive(id);
    const taken = new Set(
      (await this.fields.find({ where: { deletedAt: IsNull() } })).map((f) =>
        comparableName(f.name),
      ),
    );
    let name = `${field.name} (copia)`;
    for (let n = 2; taken.has(comparableName(name)); n++) {
      name = `${field.name} (copia ${n})`;
    }
    const saved = await this.saveGuarded(() =>
      this.fields.save(this.fields.create({ name, base: field.base })),
    );
    return this.detail(saved);
  }

  /** Baja lógica, solo si ningún subtipo activo lo usa. */
  async remove(id: number): Promise<void> {
    await this.findActive(id);
    const users = await this.subTypes.count({
      where: { fieldId: id, deletedAt: IsNull() },
    });
    if (users > 0) {
      throw new ConflictException(
        `Lo usan ${users} subtipo(s); asígnales otro conjunto antes de borrarlo`,
      );
    }
    await this.fields.update(id, { deletedAt: new Date() });
  }

  private validFields(input: unknown): ElementFieldDefinition[] {
    const { fields, problems } = validateElementFields(input);
    if (problems.length) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        message: 'Hay campos con problemas',
        problems,
      });
    }
    return fields;
  }

  private async findActive(id: number): Promise<Field> {
    const field = await this.fields.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!field) {
      throw new NotFoundException(`Conjunto de campos ${id} no encontrado`);
    }
    return field;
  }

  private async detail(field: Field): Promise<FieldDetail> {
    const users = await this.subTypes.find({
      where: { fieldId: field.id, deletedAt: IsNull() },
      relations: ['type'],
      order: { id: 'ASC' },
    });
    return {
      id: field.id,
      name: field.name,
      fields: fromFieldBase(field.base),
      subTypes: users.map((subType) => ({
        id: subType.id,
        name: subType.name,
        code: subType.code,
        typeId: subType.typeId,
        ...(subType.type?.name ? { typeName: subType.type.name } : {}),
      })),
      warnings: [],
    };
  }

  private async assertNameAvailable(
    name: string,
    exceptId?: number,
  ): Promise<void> {
    const wanted = comparableName(name);
    const active = await this.fields.find({ where: { deletedAt: IsNull() } });
    const owner = active.find(
      (row) => row.id !== exceptId && comparableName(row.name) === wanted,
    );
    if (owner) {
      throw new ConflictException(
        `El nombre ya lo usa el conjunto ${owner.id} (${owner.name})`,
      );
    }
  }

  /**
   * Con el `base` nuevo, cada tipo de los subtipos que usan el conjunto debe
   * seguir encontrando las claves de su referencia SAP y su descripción.
   */
  private async assertFormatsKeepWorking(
    id: number,
    base: string,
  ): Promise<void> {
    const users = await this.subTypes.find({
      where: { fieldId: id, deletedAt: IsNull() },
    });
    const typeIds = [...new Set(users.map((subType) => subType.typeId))];
    for (const typeId of typeIds) {
      if (typeId == null) continue;
      await this.formats.assertFieldCompatible(typeId, {
        id,
        base,
      } as Field);
    }
  }

  /** Plantillas activas (hojas publicadas y borradores) que usan las claves. */
  private async templateWarnings(keys: string[]): Promise<FieldWarning[]> {
    const rows: { name: string; content: string }[] = await this.fields.query(
      `SELECT t."name", s."cells" AS content
         FROM "sheet" s JOIN "template" t ON t."id" = s."template_id"
        WHERE t."deleted_at" IS NULL AND s."cells" LIKE '%elementKey%'
       UNION ALL
       SELECT t."name", d."document" AS content
         FROM "template_draft" d JOIN "template" t ON t."id" = d."template_id"
        WHERE t."deleted_at" IS NULL AND d."document" LIKE '%elementKey%'`,
    );
    const byKey = new Map<string, Set<string>>();
    for (const row of rows) {
      for (const match of (row.content ?? '').matchAll(ELEMENT_KEY_IN_JSON)) {
        if (!keys.includes(match[1])) continue;
        const names = byKey.get(match[1]) ?? new Set<string>();
        names.add(row.name);
        byKey.set(match[1], names);
      }
    }
    return [...byKey.entries()].map(([key, names]) => ({
      key,
      templates: [...names],
      message: `«${key}» la usan ${names.size} plantilla(s): ${[...names].join(', ')}. Esas celdas quedarán sin dato.`,
    }));
  }

  /** La carrera entre dos administradores la resuelve `UQ_field_name_active`. */
  private async saveGuarded<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('El nombre ya lo usa otro conjunto');
      }
      throw error;
    }
  }

  private merge(rows: Field[]): ElementField[] {
    const byKey = new Map<string, ElementField>();

    for (const row of rows) {
      let definitions: Record<string, FieldDefinition>;
      try {
        definitions = JSON.parse(row.base) as Record<string, FieldDefinition>;
      } catch {
        continue;
      }

      for (const [key, definition] of Object.entries(definitions ?? {})) {
        if (byKey.has(key)) continue;
        byKey.set(key, {
          key,
          label: definition?.label ?? key,
          type:
            definition?.type === 'select'
              ? (definition.valueType ?? 'string')
              : (definition?.type ?? 'string'),
          ...(definition?.type === 'select' && Array.isArray(definition.options)
            ? { options: definition.options }
            : {}),
          ...(definition?.descriptionInfo === undefined
            ? {}
            : { description: definition.descriptionInfo }),
        });
      }
    }

    return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
  }
}
