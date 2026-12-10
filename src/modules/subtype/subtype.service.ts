import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { SubType } from './entities/subtype.entity';
import { Type } from '../type/entities/type.entity';
import { Field } from '../field/entities/field.entity';
import { Element } from '../element/entities/element.entity';
import { DesignType } from '../design/entities/design-type.entity';
import { CreateSubTypeDto, UpdateSubTypeDto } from './dtos/subtype-admin.dto';
import { comparableName, isUniqueViolation } from '../type/catalog-code';
import { ElementFormatService } from '../element-format/services/element-format.service';

export type SubTypeWithUsage = SubType & {
  elementCount: number;
  codeLocked: boolean;
};

@Injectable()
export class SubTypeService {
  constructor(
    @InjectRepository(SubType)
    private readonly subTypeRepository: Repository<SubType>,
    @InjectRepository(Type)
    private readonly typeRepository: Repository<Type>,
    @InjectRepository(Field)
    private readonly fieldRepository: Repository<Field>,
    @InjectRepository(DesignType)
    private readonly designTypeRepository: Repository<DesignType>,
    @InjectRepository(Element)
    private readonly elementRepository: Repository<Element>,
    private readonly sapReferenceFormats: ElementFormatService,
  ) {}

  /** Los subtipos activos de un tipo: lo que ofrece el selector del cliente. */
  async findAllWithFieldsByType(typeId: number): Promise<SubType[]> {
    return await this.subTypeRepository.find({
      where: { type: { id: typeId }, deletedAt: IsNull() },
      relations: ['field'],
    });
  }

  /**
   * Sin filtrar borrados: el cliente lo usa para abrir un elemento que ya
   * existe, aunque su subtipo se haya retirado.
   */
  async findById(id: number): Promise<SubType | null> {
    const subType = await this.subTypeRepository.findOne({
      where: { id },
      relations: ['field'],
    });

    return subType || null;
  }

  async findAllWithFields(): Promise<SubType[]> {
    return await this.subTypeRepository.find({
      where: { deletedAt: IsNull() },
      relations: ['field'],
    });
  }

  /** Lista de administración de todos los tipos, con uso y bloqueo. */
  async findAdminList(includeDeleted: boolean): Promise<SubTypeWithUsage[]> {
    const [subTypes, usage] = await Promise.all([
      this.subTypeRepository.find({
        where: includeDeleted ? {} : { deletedAt: IsNull() },
        order: { typeId: 'ASC', id: 'ASC' },
      }),
      this.elementCountBySubType(),
    ]);
    return subTypes.map((subType) => this.withUsage(subType, usage));
  }

  async create(dto: CreateSubTypeDto): Promise<SubType> {
    const type = await this.typeRepository.findOne({
      where: { id: dto.typeId },
    });
    if (!type) throw new BadRequestException(`El tipo ${dto.typeId} no existe`);
    if (type.deletedAt) {
      throw new ConflictException(
        `El tipo ${type.name} está borrado; restáuralo antes de agregarle subtipos`,
      );
    }
    await this.assertFieldExists(dto.fieldId, dto.typeId);
    await this.assertDesignTypeExists(dto.designTypeId);
    await this.assertNameAvailable(dto.name, dto.typeId);
    await this.assertCodeAvailable(dto.code);

    return this.saveGuarded(() =>
      this.subTypeRepository.save(
        this.subTypeRepository.create({
          name: dto.name,
          code: dto.code,
          typeId: dto.typeId,
          fieldId: dto.fieldId,
          designTypeId: dto.designTypeId,
        }),
      ),
    );
  }

  /**
   * El código y el campo se congelan cuando hay elementos: el código ya va
   * escrito en su `sap_refence` y sus `values` usan las claves del campo.
   * Repetir el valor actual no cuenta como cambio.
   */
  async update(id: number, dto: UpdateSubTypeDto): Promise<SubType> {
    const subType = await this.findActive(id);
    const changes: Partial<SubType> = {};

    const codeChanges = dto.code !== undefined && dto.code !== subType.code;
    const fieldChanges =
      dto.fieldId !== undefined && dto.fieldId !== subType.fieldId;
    if (codeChanges || fieldChanges) {
      const elements = await this.elementCount(id);
      if (elements > 0) {
        throw new ConflictException(
          `${elements} elemento(s) ya llevan el código ${subType.code} en su referencia SAP; ` +
            `no se puede cambiar ${codeChanges ? 'el código' : 'el campo'} de este subtipo`,
        );
      }
    }
    if (codeChanges) {
      await this.assertCodeAvailable(dto.code, id);
      changes.code = dto.code;
    }
    if (fieldChanges) {
      await this.assertFieldExists(dto.fieldId, subType.typeId);
      changes.fieldId = dto.fieldId;
    }
    if (dto.name !== undefined && dto.name !== subType.name) {
      await this.assertNameAvailable(dto.name, subType.typeId, id);
      changes.name = dto.name;
    }
    if (
      dto.designTypeId !== undefined &&
      dto.designTypeId !== subType.designTypeId
    ) {
      await this.assertDesignTypeExists(dto.designTypeId);
      changes.designTypeId = dto.designTypeId;
    }
    if (Object.keys(changes).length > 0) {
      await this.saveGuarded(() => this.subTypeRepository.update(id, changes));
    }
    return { ...subType, ...changes };
  }

  /** Baja lógica, también con elementos: ellos conservan el subtipo. */
  async remove(id: number): Promise<void> {
    await this.findActive(id);
    await this.subTypeRepository.update(id, { deletedAt: new Date() });
  }

  async restore(id: number): Promise<SubType> {
    const subType = await this.subTypeRepository.findOne({ where: { id } });
    if (!subType) {
      throw new NotFoundException(`Subtipo con id ${id} no encontrado`);
    }
    if (!subType.deletedAt) return subType;
    const type = await this.typeRepository.findOne({
      where: { id: subType.typeId },
    });
    if (!type || type.deletedAt) {
      throw new ConflictException(
        `El tipo del subtipo ${subType.name} está borrado; restáuralo antes`,
      );
    }
    await this.assertNameAvailable(subType.name, subType.typeId, id);
    await this.subTypeRepository.update(id, { deletedAt: null });
    return { ...subType, deletedAt: null };
  }

  private withUsage(
    subType: SubType,
    usage: Map<number, number>,
  ): SubTypeWithUsage {
    const elementCount = usage.get(subType.id) ?? 0;
    return { ...subType, elementCount, codeLocked: elementCount > 0 };
  }

  private async findActive(id: number): Promise<SubType> {
    const subType = await this.subTypeRepository.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!subType) {
      throw new NotFoundException(`Subtipo con id ${id} no encontrado`);
    }
    return subType;
  }

  /**
   * Elementos por subtipo, **contando los borrados**: la referencia SAP de un
   * elemento borrado también puede estar ya en SAP.
   */
  private async elementCountBySubType(): Promise<Map<number, number>> {
    const rows: { subtype_id: number; n: number }[] =
      await this.elementRepository.query(
        `SELECT "subtype_id", COUNT(*) AS n FROM "element"
          WHERE "subtype_id" IS NOT NULL GROUP BY "subtype_id"`,
      );
    return new Map(rows.map((row) => [row.subtype_id, Number(row.n)]));
  }

  private async elementCount(subTypeId: number): Promise<number> {
    const [row]: { n: number }[] = await this.elementRepository.query(
      `SELECT COUNT(*) AS n FROM "element" WHERE "subtype_id" = @0`,
      [subTypeId],
    );
    return Number(row?.n ?? 0);
  }

  private async assertNameAvailable(
    name: string,
    typeId: number,
    exceptId?: number,
  ): Promise<void> {
    const wanted = comparableName(name);
    const siblings = await this.subTypeRepository.find({
      where: { typeId, deletedAt: IsNull() },
    });
    const taken = siblings.find(
      (sibling) =>
        sibling.id !== exceptId && comparableName(sibling.name) === wanted,
    );
    if (taken) {
      throw new ConflictException(
        `Ya existe el subtipo ${taken.name} en este tipo`,
      );
    }
  }

  /** Contra todos los subtipos de todos los tipos, borrados incluidos. */
  private async assertCodeAvailable(
    code: string,
    exceptId?: number,
  ): Promise<void> {
    const owner = await this.subTypeRepository.findOne({ where: { code } });
    if (owner && owner.id !== exceptId) {
      throw new ConflictException(
        `El código ${code} ya es del subtipo ${owner.name}` +
          (owner.deletedAt ? ' (borrado; se puede restaurar)' : ''),
      );
    }
  }

  /**
   * El campo debe existir y tener todas las claves que usa la referencia SAP
   * activa del tipo (change sap-reference-format).
   */
  private async assertFieldExists(id: number, typeId: number): Promise<void> {
    const field = await this.fieldRepository.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!field) {
      throw new BadRequestException(`El campo ${id} no existe`);
    }
    await this.sapReferenceFormats.assertFieldCompatible(typeId, field);
  }

  private async assertDesignTypeExists(id: number): Promise<void> {
    const designType = await this.designTypeRepository.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!designType) {
      throw new BadRequestException(`El tipo de diseño ${id} no existe`);
    }
  }

  /** La carrera entre dos administradores la resuelve `UQ_sub_type_code`. */
  private async saveGuarded<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('El código ya está en uso');
      }
      throw error;
    }
  }
}
