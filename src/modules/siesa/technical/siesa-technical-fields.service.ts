import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { Type } from '../../type/entities/type.entity';
import {
  SiesaCriteriaService,
  TypeField,
} from '../criteria/siesa-criteria.service';
import {
  SiesaTechnicalField,
  TechnicalFieldSource,
} from './siesa-technical-field.entity';
import {
  TechnicalFieldProblem,
  validateTechnicalFields,
} from './siesa-technical-fields.rules';

/** Un campo tal como lo ve el admin. */
export interface TechnicalFieldOutput {
  id: number;
  position: number;
  name: string;
  siesaField: string;
  required: boolean;
  source: TechnicalFieldSource;
  fieldKey: string | null;
  fixedValue: string | null;
  provisional: boolean;
}

/**
 * Campos de la descripción técnica de Siesa por tipo (change
 * `siesa-technical-fields`): qué se envía, con qué nombre, en qué orden y de
 * dónde sale cada dato.
 */
@Injectable()
export class SiesaTechnicalFieldsService {
  constructor(
    @InjectRepository(SiesaTechnicalField)
    private readonly fields: Repository<SiesaTechnicalField>,
    @InjectRepository(Type)
    private readonly types: Repository<Type>,
    private readonly criteria: SiesaCriteriaService,
    private readonly dataSource: DataSource,
  ) {}

  /** Los campos del tipo en orden de envío (para el plano y el admin). */
  async fieldsOf(typeId: number): Promise<SiesaTechnicalField[]> {
    return this.fields.find({
      where: { typeId },
      order: { position: 'ASC', id: 'ASC' },
    });
  }

  async list(typeId: number): Promise<TechnicalFieldOutput[]> {
    await this.activeType(typeId);
    return (await this.fieldsOf(typeId)).map(toOutput);
  }

  /** Campos del elemento del tipo, para elegir el origen. */
  async elementFieldsOf(typeId: number): Promise<TypeField[]> {
    await this.activeType(typeId);
    return this.criteria.fieldsOf(typeId);
  }

  /** Reemplaza la lista completa, en orden, en una transacción. */
  async replace(
    typeId: number,
    input: unknown,
  ): Promise<TechnicalFieldOutput[]> {
    await this.activeType(typeId);
    const { fields, problems } = validateTechnicalFields(input);

    const known = new Set(
      (await this.criteria.fieldsOf(typeId)).map((field) => field.key),
    );
    const original = Array.isArray(input) ? input : [];
    fields.forEach((field) => {
      if (!field.fieldKey || known.has(field.fieldKey)) return;
      const index = original.findIndex(
        (raw: { siesaField?: unknown }) =>
          typeof raw?.siesaField === 'string' &&
          raw.siesaField.trim() === field.siesaField,
      );
      problems.push({
        path: `fields[${index}].fieldKey`,
        message: `Ningún subtipo del tipo tiene el campo «${field.fieldKey}»`,
      });
    });
    if (problems.length) throw badRequest(problems);

    await this.dataSource.transaction(async (manager) => {
      await manager.delete(SiesaTechnicalField, { typeId });
      if (fields.length) {
        await manager.insert(
          SiesaTechnicalField,
          fields.map((field, position) => ({ ...field, typeId, position })),
        );
      }
    });
    return this.list(typeId);
  }

  private async activeType(typeId: number): Promise<Type> {
    const type = await this.types.findOne({
      where: { id: typeId, deletedAt: IsNull() },
    });
    if (!type) throw new NotFoundException(`No existe el tipo ${typeId}`);
    return type;
  }
}

const toOutput = (row: SiesaTechnicalField): TechnicalFieldOutput => ({
  id: row.id,
  position: row.position,
  name: row.name,
  siesaField: row.siesaField,
  required: row.required,
  source: row.source,
  fieldKey: row.fieldKey,
  fixedValue: row.fixedValue,
  provisional: row.provisional,
});

const badRequest = (problems: TechnicalFieldProblem[]) =>
  new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message: 'Hay campos de la descripción técnica con problemas',
    problems,
  });
