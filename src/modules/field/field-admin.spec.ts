import {
  BadRequestException,
  ConflictException,
  ExecutionContext,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { FindOperator, Repository } from 'typeorm';
import { FieldService } from './field.service';
import { FieldController } from './field.controller';
import { Field } from './entities/field.entity';
import { SubType } from '../subtype/entities/subtype.entity';
import { DesignSubType } from '../design/entities/design-subtype.entity';
import { ElementFormatService } from '../element-format/services/element-format.service';
import { ElementFormatSource } from '../element-format/enums/element-format-source.enum';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Role } from '../auth/enums/role.enum';
import { fromFieldBase } from './element-field.rules';
import { REAL_FIELD_BASE } from './element-field.fixtures';

/**
 * Contrato de `element-field-catalog` sobre repositorios en memoria, con los
 * datos de la base real: el conjunto 2 lo usan los subtipos de TRAFO, cuya
 * referencia SAP activa usa las 5 claves; el 3 es una copia sin uso.
 */

type Row = { id: number; deletedAt?: Date | null } & Record<string, unknown>;

const matches = (row: Row, where: Record<string, unknown> = {}): boolean =>
  Object.entries(where).every(([key, expected]) => {
    const value = row[key];
    return expected instanceof FindOperator
      ? value === null || value === undefined
      : value === expected;
  });

const fakeRepository = <T extends Row>(
  rows: T[],
  queryRows: unknown[] = [],
) => {
  let nextId = Math.max(0, ...rows.map((row) => row.id)) + 1;
  return {
    rows,
    find: jest.fn(async (options: { where?: Record<string, unknown> } = {}) =>
      rows.filter((row) => matches(row, options.where)),
    ),
    findOne: jest.fn(
      async (options: { where: Record<string, unknown> }) =>
        rows.find((row) => matches(row, options.where)) ?? null,
    ),
    count: jest.fn(
      async (options: { where: Record<string, unknown> }) =>
        rows.filter((row) => matches(row, options.where)).length,
    ),
    create: jest.fn((entity: Partial<T>) => entity),
    save: jest.fn(async (entity: Partial<T>) => {
      const row = { deletedAt: null, ...entity, id: nextId++ } as T;
      rows.push(row);
      return row;
    }),
    update: jest.fn(async (id: number, changes: Partial<T>) => {
      Object.assign(rows.find((row) => row.id === id)!, changes);
    }),
    query: jest.fn(async () => queryRows),
  };
};

const setup = (templates: { name: string; content: string }[] = []) => {
  const fields = fakeRepository<Row>(
    [
      { id: 2, name: 'Transformador', base: REAL_FIELD_BASE, deletedAt: null },
      {
        id: 3,
        name: 'Transformador (copia)',
        base: REAL_FIELD_BASE,
        deletedAt: null,
      },
    ],
    templates,
  );
  const subTypes = fakeRepository<Row>([
    {
      id: 1002,
      name: 'Convencional',
      code: 'CV',
      typeId: 1002,
      fieldId: 2,
      deletedAt: null,
    },
    {
      id: 1022,
      name: 'Pedestal Radial Frente Muerto',
      code: 'PRFV',
      typeId: 1002,
      fieldId: 2,
      deletedAt: null,
    },
    {
      id: 1099,
      name: 'Borrado',
      code: 'BO',
      typeId: 1002,
      fieldId: 3,
      deletedAt: new Date(),
    },
  ]);
  // Servicio real con la referencia SAP activa de TRAFO fija.
  const formats = Object.assign(Object.create(ElementFormatService.prototype), {
    typeRepository: fakeRepository<Row>([
      { id: 1002, code: 'TRAFO', name: 'Transformador' },
    ]),
    active: jest.fn(async (_typeId: number, kind: string) =>
      kind === 'SAP_REFERENCE'
        ? {
            segments: [
              'phases',
              'power',
              'primaryVoltage',
              'secondaryVoltage',
              'connection',
              'specification',
            ].map((fieldKey) => ({
              source: ElementFormatSource.ELEMENT_FIELD,
              fieldKey,
            })),
          }
        : null,
    ),
  }) as ElementFormatService;

  const service = new FieldService(
    fields as unknown as Repository<Field>,
    subTypes as unknown as Repository<SubType>,
    {} as Repository<DesignSubType>,
    formats,
  );
  return { service, fields, subTypes };
};

const realFields = () => fromFieldBase(REAL_FIELD_BASE);

describe('FieldService: administración de conjuntos', () => {
  it('lee un conjunto con sus campos en orden y sus subtipos activos', async () => {
    const { service } = setup();
    const detail = await service.findOne(2);
    expect(detail.name).toBe('Transformador');
    expect(detail.fields.map((f) => f.key)).toEqual([
      'phases',
      'power',
      'primaryVoltage',
      'secondaryVoltage',
      'connection',
    ]);
    expect(detail.subTypes.map((s) => s.code)).toEqual(['CV', 'PRFV']);
  });

  it('un conjunto borrado o inexistente da 404', async () => {
    const { service, fields } = setup();
    fields.rows[1].deletedAt = new Date();
    await expect(service.findOne(3)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.update(3, { name: 'X' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.findOne(99)).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('crear', () => {
    it('guarda field.base como objeto en el orden recibido', async () => {
      const { service, fields } = setup();
      const created = await service.create({
        name: 'Seco',
        fields: [
          { key: 'power', label: 'Potencia', type: 'number' },
          {
            key: 'phases',
            label: 'Fases',
            type: 'number',
            validations: { group: [3] },
          },
        ],
      });
      const row = fields.rows.find((r) => r.id === created.id)!;
      expect(Object.keys(JSON.parse(row.base as string))).toEqual([
        'power',
        'phases',
      ]);
      expect(JSON.parse(row.base as string).phases).toEqual({
        label: 'Fases',
        type: 'number',
        sapReference: false,
        validations: { group: [3] },
      });
    });

    it('rechaza un nombre repetido sin distinguir mayúsculas', async () => {
      const { service } = setup();
      await expect(
        service.create({ name: 'transformador', fields: [] }),
      ).rejects.toThrow(/conjunto 2/);
    });

    it('acepta el nombre de un conjunto borrado', async () => {
      const { service, fields } = setup();
      fields.rows[1].deletedAt = new Date();
      await expect(
        service.create({ name: 'Transformador (copia)', fields: [] }),
      ).resolves.toMatchObject({ name: 'Transformador (copia)' });
    });

    it('responde 400 con la ruta de cada problema', async () => {
      const { service } = setup();
      const error = await service
        .create({
          name: 'Nuevo',
          fields: [
            {
              key: 'power',
              label: 'P',
              type: 'number',
              validations: { positives: true, negatives: true },
            },
          ],
        })
        .catch((e) => e);
      expect(error).toBeInstanceOf(BadRequestException);
      expect(error.getResponse().problems).toEqual([
        expect.objectContaining({ path: 'fields[0].validations' }),
      ]);
    });
  });

  describe('editar', () => {
    it('guardar sin cambios deja el mismo field.base', async () => {
      const { service, fields } = setup();
      await service.update(2, { fields: realFields() });
      expect(JSON.parse(fields.rows[0].base as string)).toEqual(
        JSON.parse(REAL_FIELD_BASE),
      );
    });

    it('corrige una ayuda aunque el conjunto lo usen subtipos con elementos', async () => {
      const { service, fields } = setup();
      const next = realFields().map((f) =>
        f.key === 'primaryVoltage'
          ? { ...f, descriptionInfo: 'Voltaje de entrada medido en voltios' }
          : f,
      );
      const result = await service.update(2, { fields: next });
      expect(result.warnings).toEqual([]);
      expect(
        JSON.parse(fields.rows[0].base as string).primaryVoltage
          .descriptionInfo,
      ).toBe('Voltaje de entrada medido en voltios');
    });

    it('agrega un campo al final', async () => {
      const { service, fields } = setup();
      await service.update(2, {
        fields: [
          ...realFields(),
          {
            key: 'frequency',
            label: 'Frecuencia',
            type: 'number',
            validations: { positives: true },
          },
        ],
      });
      expect(Object.keys(JSON.parse(fields.rows[0].base as string)).pop()).toBe(
        'frequency',
      );
    });

    it('no deja quitar una clave de la referencia SAP activa', async () => {
      const { service, fields } = setup();
      await expect(
        service.update(2, {
          fields: realFields().filter((f) => f.key !== 'connection'),
        }),
      ).rejects.toThrow(/connection.*TRAFO/);
      expect(fields.rows[0].base).toBe(REAL_FIELD_BASE);
    });

    it('cambiar la clave cuenta como quitar la anterior', async () => {
      const { service } = setup();
      await expect(
        service.update(2, {
          fields: realFields().map((f) =>
            f.key === 'power' ? { ...f, key: 'ratedPower' } : f,
          ),
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('en un conjunto sin subtipos se puede quitar cualquier clave', async () => {
      const { service, fields } = setup();
      await service.update(3, {
        fields: realFields().filter((f) => f.key !== 'connection'),
      });
      expect(
        Object.keys(JSON.parse(fields.rows[1].base as string)),
      ).not.toContain('connection');
    });

    it('avisa si una plantilla usa la clave quitada', async () => {
      const { service } = setup([
        {
          name: 'Trafo monofásico',
          content: '{"A1":{"elementKey": "connection"}}',
        },
        { name: 'Otra', content: '{"B2":{"elementKey":"power"}}' },
      ]);
      const result = await service.update(3, {
        fields: realFields().filter((f) => f.key !== 'connection'),
      });
      expect(result.warnings).toEqual([
        expect.objectContaining({
          key: 'connection',
          templates: ['Trafo monofásico'],
        }),
      ]);
    });
  });

  describe('selección', () => {
    const phasesSelect = () =>
      realFields().map((field) =>
        field.key === 'phases'
          ? {
              key: 'phases',
              label: 'Fases',
              type: 'select',
              valueType: 'number',
              sapReference: true,
              options: [
                { label: '1 · Monofásico', value: '1' },
                { label: '3 · Trifásico', value: '3' },
              ],
            }
          : field,
      );

    it('guarda Fases como selección aunque lo usen subtipos con elementos', async () => {
      const { service, fields } = setup();
      await service.update(2, {
        name: 'Transformador',
        fields: phasesSelect(),
      } as never);
      const phases = JSON.parse(fields.rows[0].base as string).phases;
      expect(phases).toMatchObject({ type: 'select', valueType: 'number' });
      expect(phases.validations).toBeUndefined();
    });

    it('la lista de campos da el tipo del valor y las opciones', async () => {
      const { service } = setup();
      await service.update(2, {
        name: 'Transformador',
        fields: phasesSelect(),
      } as never);
      const phases = (await service.findAll()).find((f) => f.key === 'phases');
      expect(phases).toMatchObject({
        type: 'number',
        options: [
          { label: '1 · Monofásico', value: '1' },
          { label: '3 · Trifásico', value: '3' },
        ],
      });
    });
  });

  describe('duplicar y borrar', () => {
    it('duplica con nombre numerado y sin subtipos', async () => {
      const { service } = setup();
      const copy = await service.duplicate(2);
      expect(copy.name).toBe('Transformador (copia 2)');
      expect(copy.subTypes).toEqual([]);
      expect(copy.fields).toEqual(realFields());
    });

    it('no borra el conjunto que usan subtipos activos', async () => {
      const { service } = setup();
      await expect(service.remove(2)).rejects.toThrow(/2 subtipo/);
    });

    it('borra lógicamente el conjunto sin uso y deja de listarlo', async () => {
      const { service, fields } = setup();
      await service.remove(3);
      expect(fields.rows[1].deletedAt).toBeInstanceOf(Date);
      expect((await service.findAdminList()).map((f) => f.id)).toEqual([2]);
    });
  });
});

describe('Roles: la administración de campos es solo para ADMIN', () => {
  const guard = new RolesGuard(new Reflector());
  const contextFor = (handler: string, roles: Role[]): ExecutionContext =>
    ({
      getHandler: () => (FieldController.prototype as never)[handler],
      getClass: () => FieldController,
      switchToHttp: () => ({ getRequest: () => ({ user: { roles } }) }),
    }) as unknown as ExecutionContext;

  it.each(['findOne', 'create', 'update', 'duplicate', 'remove'])(
    '%s rechaza DESIGN y NORM y acepta ADMIN',
    (handler) => {
      expect(guard.canActivate(contextFor(handler, [Role.DESIGN]))).toBe(false);
      expect(guard.canActivate(contextFor(handler, [Role.NORM]))).toBe(false);
      expect(guard.canActivate(contextFor(handler, [Role.ADMIN]))).toBe(true);
    },
  );
});
