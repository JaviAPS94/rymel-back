import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Type } from './entities/type.entity';
import { SubType } from '../subtype/entities/subtype.entity';
import { CreateTypeDto, UpdateTypeDto } from './dtos/type-admin.dto';
import { comparableName, isUniqueViolation } from './catalog-code';
import { SIESA_CODE_KEYS } from './siesa-codes';

export type TypeWithUsage = Type & { subTypeCount: number };

/**
 * Códigos de Siesa que cambian. `undefined` = no se mandó (no se toca);
 * `null` = se borró el código.
 */
const siesaCodeChanges = (
  dto: CreateTypeDto | UpdateTypeDto,
  current: Type | null,
): Partial<Type> => {
  const changes: Partial<Type> = {};
  for (const key of SIESA_CODE_KEYS) {
    const value = dto[key];
    if (value !== undefined && value !== (current?.[key] ?? null)) {
      changes[key] = value;
    }
  }
  return changes;
};

@Injectable()
export class TypeService {
  constructor(
    @InjectRepository(Type)
    private readonly typeRepository: Repository<Type>,
    @InjectRepository(SubType)
    private readonly subTypeRepository: Repository<SubType>,
  ) {}

  /** Los tipos activos: lo que ofrece el selector del cliente. */
  async findAllWithFields(): Promise<Type[]> {
    return this.typeRepository.find({ where: { deletedAt: IsNull() } });
  }

  /** Lista de administración, con cuántos subtipos activos tiene cada tipo. */
  async findAdminList(includeDeleted: boolean): Promise<TypeWithUsage[]> {
    const [types, subTypes] = await Promise.all([
      this.typeRepository.find({
        where: includeDeleted ? {} : { deletedAt: IsNull() },
        order: { name: 'ASC' },
      }),
      this.subTypeRepository.find({ where: { deletedAt: IsNull() } }),
    ]);
    const count = new Map<number, number>();
    for (const subType of subTypes) {
      if (subType.typeId == null) continue;
      count.set(subType.typeId, (count.get(subType.typeId) ?? 0) + 1);
    }
    return types.map((type) => ({
      ...type,
      subTypeCount: count.get(type.id) ?? 0,
    }));
  }

  async create(dto: CreateTypeDto): Promise<Type> {
    await this.assertNameAvailable(dto.name);
    await this.assertCodeAvailable(dto.code);
    return this.saveGuarded(() =>
      this.typeRepository.save(
        this.typeRepository.create({
          name: dto.name,
          code: dto.code,
          ...siesaCodeChanges(dto, null),
        }),
      ),
    );
  }

  async update(id: number, dto: UpdateTypeDto): Promise<Type> {
    const type = await this.findActive(id);
    const changes: Partial<Type> = {};
    if (dto.name !== undefined && dto.name !== type.name) {
      await this.assertNameAvailable(dto.name, id);
      changes.name = dto.name;
    }
    if (dto.code !== undefined && dto.code !== type.code) {
      await this.assertCodeAvailable(dto.code, id);
      changes.code = dto.code;
    }
    Object.assign(changes, siesaCodeChanges(dto, type));
    if (Object.keys(changes).length > 0) {
      await this.saveGuarded(() => this.typeRepository.update(id, changes));
    }
    return { ...type, ...changes };
  }

  /**
   * Baja lógica. Sin cascada: un tipo con subtipos activos no se borra,
   * porque restaurarlo no sabría cuáles se fueron con él.
   */
  async remove(id: number): Promise<void> {
    const type = await this.findActive(id);
    const active = await this.subTypeRepository.count({
      where: { typeId: id, deletedAt: IsNull() },
    });
    if (active > 0) {
      throw new ConflictException(
        `El tipo ${type.name} tiene ${active} subtipo(s) activo(s); bórralos antes`,
      );
    }
    await this.typeRepository.update(id, { deletedAt: new Date() });
  }

  async restore(id: number): Promise<Type> {
    const type = await this.typeRepository.findOne({ where: { id } });
    if (!type) throw new NotFoundException(`Tipo con id ${id} no encontrado`);
    if (!type.deletedAt) return type;
    await this.assertNameAvailable(type.name, id);
    await this.typeRepository.update(id, { deletedAt: null });
    return { ...type, deletedAt: null };
  }

  private async findActive(id: number): Promise<Type> {
    const type = await this.typeRepository.findOne({
      where: { id, deletedAt: IsNull() },
    });
    if (!type) throw new NotFoundException(`Tipo con id ${id} no encontrado`);
    return type;
  }

  private async assertNameAvailable(
    name: string,
    exceptId?: number,
  ): Promise<void> {
    const wanted = comparableName(name);
    const active = await this.typeRepository.find({
      where: { deletedAt: IsNull() },
    });
    const taken = active.find(
      (type) => type.id !== exceptId && comparableName(type.name) === wanted,
    );
    if (taken) {
      throw new ConflictException(`Ya existe el tipo ${taken.name}`);
    }
  }

  /** Contra todos los tipos, borrados incluidos. */
  private async assertCodeAvailable(
    code: string,
    exceptId?: number,
  ): Promise<void> {
    const owner = await this.typeRepository.findOne({ where: { code } });
    if (owner && owner.id !== exceptId) {
      throw new ConflictException(
        `El código ${code} ya es del tipo ${owner.name}` +
          (owner.deletedAt ? ' (borrado; se puede restaurar)' : ''),
      );
    }
  }

  /** La carrera entre dos administradores la resuelve `UQ_type_code`. */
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
