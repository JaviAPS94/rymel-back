import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { SubType } from './entities/subtype.entity';
import { SubTypeAccessory } from './entities/subtype-accessory.entity';
import { SemiFinished } from '../semi-finished/entities/semiFinished.entity';
import {
  AccessoryProblem,
  validateSuggestedAccessories,
} from './subtype-accessory.rules';

/**
 * Un accesorio sugerido con la forma que guarda la norma en `accesories`
 * (`project-front`, tipo `Accessory`): precargarlo es copiarlo.
 */
export interface SuggestedAccessory {
  id: number;
  reference: string;
  description: string;
  unitOfMeasurement: string | null;
  averageCost: number | null;
  lastCost: number | null;
  value: number;
  semiFinished: { id: number; name: string; code: string };
}

@Injectable()
export class SubTypeAccessoryService {
  constructor(
    @InjectRepository(SubTypeAccessory)
    private readonly accessories: Repository<SubTypeAccessory>,
    @InjectRepository(SubType)
    private readonly subTypes: Repository<SubType>,
    @InjectRepository(SemiFinished)
    private readonly semiFinished: Repository<SemiFinished>,
    private readonly dataSource: DataSource,
  ) {}

  /** También para un subtipo borrado: una norma vieja puede pedirlas. */
  async findBySubType(subTypeId: number): Promise<SuggestedAccessory[]> {
    const subType = await this.subTypes.findOne({ where: { id: subTypeId } });
    if (!subType) {
      throw new NotFoundException(`Subtipo con id ${subTypeId} no encontrado`);
    }
    const rows = await this.accessories.find({
      where: { subTypeId },
      relations: ['semiFinished'],
      order: { sortOrder: 'ASC', id: 'ASC' },
    });
    return rows.map(toSuggested);
  }

  /** Accesorios sugeridos por subtipo, para la lista del admin. */
  async countBySubType(): Promise<Map<number, number>> {
    const rows: { sub_type_id: number; n: number }[] =
      await this.accessories.query(
        `SELECT "sub_type_id", COUNT(*) AS n FROM "sub_type_accessory" GROUP BY "sub_type_id"`,
      );
    return new Map(rows.map((row) => [row.sub_type_id, Number(row.n)]));
  }

  /** Reemplaza la lista completa, en orden, en una transacción. */
  async replace(
    subTypeId: number,
    input: unknown,
  ): Promise<SuggestedAccessory[]> {
    const subType = await this.subTypes.findOne({
      where: { id: subTypeId, deletedAt: IsNull() },
    });
    if (!subType) {
      throw new NotFoundException(`Subtipo con id ${subTypeId} no encontrado`);
    }
    const { accessories, problems } = validateSuggestedAccessories(input);

    const wanted = [...new Set(accessories.map((a) => a.semiFinishedId))];
    const active = wanted.length
      ? await this.semiFinished.find({
          where: { id: In(wanted), deletedAt: IsNull() },
        })
      : [];
    const activeIds = new Set(active.map((s) => s.id));
    // Las filas válidas conservan su índice original para la ruta del error.
    const original = Array.isArray(input) ? input : [];
    accessories.forEach((accessory) => {
      if (activeIds.has(accessory.semiFinishedId)) return;
      const index = original.findIndex(
        (raw) =>
          raw?.itemId === accessory.itemId &&
          raw?.semiFinishedId === accessory.semiFinishedId,
      );
      problems.push({
        path: `accessories[${index}].semiFinishedId`,
        message: `El semielaborado ${accessory.semiFinishedId} no existe o está borrado`,
      });
    });
    if (problems.length) throw badRequest(problems);

    await this.dataSource.transaction(async (manager) => {
      await manager.delete(SubTypeAccessory, { subTypeId });
      if (accessories.length) {
        await manager.insert(
          SubTypeAccessory,
          accessories.map((accessory, sortOrder) => ({
            ...accessory,
            subTypeId,
            sortOrder,
          })),
        );
      }
    });
    return this.findBySubType(subTypeId);
  }
}

const toSuggested = (row: SubTypeAccessory): SuggestedAccessory => ({
  id: row.itemId,
  reference: row.reference,
  description: row.description,
  unitOfMeasurement: row.unitOfMeasurement,
  averageCost: row.averageCost,
  lastCost: row.lastCost,
  value: row.quantity,
  semiFinished: {
    id: row.semiFinished?.id ?? row.semiFinishedId,
    name: row.semiFinished?.name ?? '',
    code: row.semiFinished?.code ?? '',
  },
});

const badRequest = (problems: AccessoryProblem[]) =>
  new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message: 'Hay accesorios con problemas',
    problems,
  });
