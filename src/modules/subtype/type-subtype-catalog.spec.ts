import {
  BadRequestException,
  ConflictException,
  ExecutionContext,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { FindOperator, Repository } from 'typeorm';
import { SubTypeService } from './subtype.service';
import { SubTypeController } from './subtype.controller';
import { SubType } from './entities/subtype.entity';
import { CreateSubTypeDto, UpdateSubTypeDto } from './dtos/subtype-admin.dto';
import { TypeService } from '../type/type.service';
import { TypeController } from '../type/type.controller';
import { Type } from '../type/entities/type.entity';
import { Field } from '../field/entities/field.entity';
import { DesignType } from '../design/entities/design-type.entity';
import { Element } from '../element/entities/element.entity';
import { FieldService } from '../field/field.service';
import { FieldController } from '../field/field.controller';
import { DesignSubType } from '../design/entities/design-subtype.entity';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Role } from '../auth/enums/role.enum';
import { ElementFormatService } from '../element-format/services/element-format.service';
import { ElementFormatSource } from '../element-format/enums/element-format-source.enum';

/**
 * Contrato de `type-subtype-catalog` sobre repositorios en memoria. Los datos
 * imitan la base real: `Transformador` (TRAFO) con `CV` (14 elementos) y
 * `PRFV` (0 elementos).
 */

type Row = { id: number; deletedAt?: Date | null } & Record<string, unknown>;

/** `where` por igualdad; `IsNull()` acepta null o undefined; `{ type: { id } }` mira `typeId`. */
const matches = (row: Row, where: Record<string, unknown> = {}): boolean =>
  Object.entries(where).every(([key, expected]) => {
    if (key === 'type' && expected && typeof expected === 'object') {
      return row.typeId === (expected as { id: number }).id;
    }
    const value = row[key];
    return expected instanceof FindOperator
      ? value === null || value === undefined
      : value === expected;
  });

const fakeRepository = <T extends Row>(rows: T[]) => {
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
  };
};

const setup = () => {
  const types = fakeRepository<Row>([
    { id: 1002, name: 'Transformador', code: 'TRAFO', deletedAt: null },
  ]);
  const subTypes = fakeRepository<Row>([
    {
      id: 1002,
      name: 'Convencional',
      code: 'CV',
      typeId: 1002,
      fieldId: 2,
      designTypeId: 1,
      deletedAt: null,
    },
    {
      id: 1022,
      name: 'Pedestal Radial Frente Muerto',
      code: 'PRFV',
      typeId: 1002,
      fieldId: 2,
      designTypeId: 2,
      deletedAt: null,
    },
  ]);
  const base = (keys: string[]) =>
    JSON.stringify(
      Object.fromEntries(keys.map((key) => [key, { label: key }])),
    );
  const fields = fakeRepository<Row>([
    {
      id: 2,
      base: base([
        'phases',
        'power',
        'primaryVoltage',
        'secondaryVoltage',
        'connection',
      ]),
    },
    {
      id: 3,
      base: base(['phases', 'power', 'primaryVoltage', 'secondaryVoltage']),
    },
  ]);
  // Servicio real con el formato activo fijo: la v1 de TRAFO usa `connection`.
  const sapReferenceFormats = Object.assign(
    Object.create(ElementFormatService.prototype),
    {
      typeRepository: types,
      active: jest.fn(async () => ({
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
      })),
    },
  ) as ElementFormatService;
  const designTypes = fakeRepository<Row>([
    { id: 1, name: 'Convencionales', deletedAt: null },
    { id: 2, name: 'Pedestales', deletedAt: null },
  ]);
  /** subtype_id de cada elemento; los borrados también cuentan. */
  const elementSubTypeIds: number[] = Array(14).fill(1002);
  const elements = {
    query: jest.fn(async (sql: string, params?: number[]) => {
      if (params) {
        return [
          { n: elementSubTypeIds.filter((id) => id === params[0]).length },
        ];
      }
      const counts = new Map<number, number>();
      for (const id of elementSubTypeIds)
        counts.set(id, (counts.get(id) ?? 0) + 1);
      return [...counts].map(([subtype_id, n]) => ({ subtype_id, n }));
    }),
  };

  const typeService = new TypeService(
    types as unknown as Repository<Type>,
    subTypes as unknown as Repository<SubType>,
  );
  const subTypeService = new SubTypeService(
    subTypes as unknown as Repository<SubType>,
    types as unknown as Repository<Type>,
    fields as unknown as Repository<Field>,
    designTypes as unknown as Repository<DesignType>,
    elements as unknown as Repository<Element>,
    sapReferenceFormats,
  );
  return { typeService, subTypeService, types, subTypes, elementSubTypeIds };
};

const newSubType = (
  overrides: Partial<CreateSubTypeDto> = {},
): CreateSubTypeDto => ({
  name: 'Pedestal Radial Antifraude',
  code: 'PRAF',
  typeId: 1002,
  fieldId: 2,
  designTypeId: 2,
  ...overrides,
});

const conflictMessage = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ConflictException);
    return (error as ConflictException).message;
  }
  throw new Error('se esperaba un 409');
};

describe('DTOs: formato y normalización del código', () => {
  const errorsOf = async (cls: new () => object, body: object) =>
    validate(plainToInstance(cls, body), {
      whitelist: true,
      forbidNonWhitelisted: true,
    });

  it('guarda el código sin espacios y en mayúsculas', async () => {
    const dto = plainToInstance(
      CreateSubTypeDto,
      newSubType({ code: ' cvel2 ' }),
    );
    expect(dto.code).toBe('CVEL2');
    expect(await validate(dto)).toHaveLength(0);
  });

  it.each(['CV-X', '', 'ABCDEFGHIJK', 'CV X', 'CVÑ'])(
    'rechaza el código %p',
    async (code) => {
      const errors = await errorsOf(CreateSubTypeDto, newSubType({ code }));
      expect(errors.map((error) => error.property)).toContain('code');
    },
  );

  it('exige campo y tipo de diseño al crear un subtipo', async () => {
    const { fieldId, designTypeId, ...rest } = newSubType();
    void fieldId;
    void designTypeId;
    const errors = await errorsOf(CreateSubTypeDto, rest);
    expect(errors.map((error) => error.property).sort()).toEqual([
      'designTypeId',
      'fieldId',
    ]);
  });

  it('no deja cambiar el tipo de un subtipo', async () => {
    const errors = await errorsOf(UpdateSubTypeDto, { typeId: 2000 });
    expect(errors.map((error) => error.property)).toContain('typeId');
  });
});

describe('TypeService', () => {
  it('GET /type omite los borrados', async () => {
    const { typeService, types } = setup();
    types.rows.push({
      id: 2000,
      name: 'Reactor',
      code: 'RE',
      deletedAt: new Date(),
    });

    const result = await typeService.findAllWithFields();

    expect(result.map((type) => type.code)).toEqual(['TRAFO']);
  });

  it('la lista admin cuenta solo subtipos activos', async () => {
    const { typeService, subTypes } = setup();
    subTypes.rows[1].deletedAt = new Date();

    const [transformador] = await typeService.findAdminList(false);

    expect(transformador).toMatchObject({ code: 'TRAFO', subTypeCount: 1 });
  });

  it('409 con nombre repetido sin distinguir mayúsculas ni tildes', async () => {
    const { typeService } = setup();
    expect(
      await conflictMessage(
        typeService.create({ name: 'TRANSFÓRMADOR', code: 'TX' }),
      ),
    ).toContain('Transformador');
  });

  it('409 con el código de un tipo borrado, y dice que se puede restaurar', async () => {
    const { typeService, types } = setup();
    types.rows.push({
      id: 2000,
      name: 'Reactor',
      code: 'RE',
      deletedAt: new Date(),
    });

    const message = await conflictMessage(
      typeService.create({ name: 'Resistencia', code: 'RE' }),
    );

    expect(message).toContain('Reactor');
    expect(message).toContain('restaurar');
  });

  it('no borra un tipo con subtipos activos', async () => {
    const { typeService, types } = setup();
    expect(await conflictMessage(typeService.remove(1002))).toContain(
      '2 subtipo',
    );
    expect(types.rows[0].deletedAt).toBeNull();
  });

  it('borra lógicamente un tipo sin subtipos activos y lo restaura', async () => {
    const { typeService, types } = setup();
    const created = await typeService.create({ name: 'Reactor', code: 'RE' });

    await typeService.remove(created.id);
    expect(
      types.rows.find((row) => row.id === created.id)!.deletedAt,
    ).toBeInstanceOf(Date);

    await typeService.restore(created.id);
    expect(
      types.rows.find((row) => row.id === created.id)!.deletedAt,
    ).toBeNull();
  });

  it('editar uno borrado da 404', async () => {
    const { typeService, types } = setup();
    types.rows[0].deletedAt = new Date();
    await expect(
      typeService.update(1002, { name: 'X' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('traduce la violación del índice único (carrera) a 409', async () => {
    const { typeService, types } = setup();
    types.save.mockRejectedValueOnce({ driverError: { number: 2627 } });
    await expect(
      typeService.create({ name: 'Reactor', code: 'RE' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('SubTypeService', () => {
  describe('lecturas', () => {
    it('las del cliente omiten los borrados; GET /sub-type/:id no', async () => {
      const { subTypeService, subTypes } = setup();
      subTypes.rows[1].deletedAt = new Date();

      expect(
        (await subTypeService.findAllWithFieldsByType(1002)).map((s) => s.code),
      ).toEqual(['CV']);
      expect(
        (await subTypeService.findAllWithFields()).map((s) => s.code),
      ).toEqual(['CV']);
      expect(await subTypeService.findById(1022)).toMatchObject({
        code: 'PRFV',
      });
    });

    it('la lista admin trae uso y bloqueo', async () => {
      const { subTypeService } = setup();

      const result = await subTypeService.findAdminList(false);

      expect(
        result.map(({ code, elementCount, codeLocked }) => ({
          code,
          elementCount,
          codeLocked,
        })),
      ).toEqual([
        { code: 'CV', elementCount: 14, codeLocked: true },
        { code: 'PRFV', elementCount: 0, codeLocked: false },
      ]);
    });

    it('includeDeleted agrega los borrados', async () => {
      const { subTypeService, subTypes } = setup();
      subTypes.rows[1].deletedAt = new Date();

      expect(await subTypeService.findAdminList(false)).toHaveLength(1);
      expect(await subTypeService.findAdminList(true)).toHaveLength(2);
    });
  });

  describe('crear', () => {
    it('crea con tipo, campo y tipo de diseño', async () => {
      const { subTypeService } = setup();
      await expect(subTypeService.create(newSubType())).resolves.toMatchObject({
        code: 'PRAF',
        typeId: 1002,
        fieldId: 2,
        designTypeId: 2,
      });
    });

    it('409 si el código es de un subtipo de cualquier tipo', async () => {
      const { subTypeService } = setup();
      expect(
        await conflictMessage(
          subTypeService.create(newSubType({ code: 'CV' })),
        ),
      ).toContain('Convencional');
    });

    it('409 con el código de un subtipo borrado, con pista de restaurar', async () => {
      const { subTypeService, subTypes } = setup();
      subTypes.rows[1].deletedAt = new Date();
      expect(
        await conflictMessage(
          subTypeService.create(newSubType({ code: 'PRFV' })),
        ),
      ).toContain('restaurar');
    });

    it('409 si el nombre ya lo tiene un hermano activo', async () => {
      const { subTypeService } = setup();
      await expect(
        subTypeService.create(newSubType({ name: 'convencional' })),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('409 en un tipo borrado; 400 con campo o tipo de diseño inexistente', async () => {
      const { subTypeService, types } = setup();
      await expect(
        subTypeService.create(newSubType({ fieldId: 99 })),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        subTypeService.create(newSubType({ designTypeId: 99 })),
      ).rejects.toBeInstanceOf(BadRequestException);
      types.rows[0].deletedAt = new Date();
      await expect(subTypeService.create(newSubType())).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });

  describe('bloqueo por uso', () => {
    it('CV (14 elementos) no cambia de código', async () => {
      const { subTypeService, subTypes } = setup();
      const message = await conflictMessage(
        subTypeService.update(1002, { code: 'CVN' }),
      );
      expect(message).toContain('14 elemento');
      expect(subTypes.rows[0].code).toBe('CV');
    });

    it('CV no cambia de campo', async () => {
      const { subTypeService } = setup();
      await expect(
        subTypeService.update(1002, { fieldId: 3 }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('CV sí se renombra, cambia de tipo de diseño y acepta repetir su código', async () => {
      const { subTypeService, subTypes } = setup();
      await subTypeService.update(1002, {
        name: 'Convencional estándar',
        code: 'CV',
        fieldId: 2,
        designTypeId: 2,
      });
      expect(subTypes.rows[0]).toMatchObject({
        name: 'Convencional estándar',
        code: 'CV',
        designTypeId: 2,
      });
    });

    it('cuenta también los elementos borrados', async () => {
      const { subTypeService, elementSubTypeIds } = setup();
      elementSubTypeIds.push(1022); // un elemento borrado sigue en la query sin filtro
      await expect(
        subTypeService.update(1022, { code: 'PRFM' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('PRFV (0 elementos) pasa a PRFM', async () => {
      const { subTypeService, subTypes } = setup();
      await subTypeService.update(1022, { code: 'PRFM' });
      expect(subTypes.rows[1].code).toBe('PRFM');
    });
  });

  describe('coherencia con la referencia SAP activa', () => {
    it('409 al crear con un campo al que le falta una clave del formato', async () => {
      const { subTypeService } = setup();
      const error = await subTypeService
        .create(newSubType({ fieldId: 3 }))
        .catch((e) => e);
      expect(error).toBeInstanceOf(ConflictException);
      expect(error.message).toBe(
        'Al campo le falta «connection», que usa la referencia SAP de TRAFO',
      );
    });

    it('409 al cambiar a un campo incompleto un subtipo sin elementos', async () => {
      const { subTypeService } = setup();
      await expect(subTypeService.update(1022, { fieldId: 3 })).rejects.toThrow(
        /connection/,
      );
    });
  });

  describe('borrado lógico y restauración', () => {
    it('borra un subtipo con elementos sin tocar la fila más que deleted_at', async () => {
      const { subTypeService, subTypes } = setup();
      await subTypeService.remove(1002);
      expect(subTypes.rows[0]).toMatchObject({
        code: 'CV',
        deletedAt: expect.any(Date),
      });
    });

    it('restaura con su mismo código', async () => {
      const { subTypeService, subTypes } = setup();
      await subTypeService.remove(1022);
      await subTypeService.restore(1022);
      expect(subTypes.rows[1]).toMatchObject({ code: 'PRFV', deletedAt: null });
      expect(
        (await subTypeService.findAllWithFieldsByType(1002)).map((s) => s.code),
      ).toContain('PRFV');
    });

    it('409 al restaurar si su tipo está borrado o su nombre ya lo usa un hermano', async () => {
      const { subTypeService, subTypes, types } = setup();
      await subTypeService.remove(1022);
      subTypes.rows.push({
        id: 1100,
        name: 'Pedestal Radial Frente Muerto',
        code: 'PRFM',
        typeId: 1002,
        deletedAt: null,
      });
      await expect(subTypeService.restore(1022)).rejects.toBeInstanceOf(
        ConflictException,
      );

      subTypes.rows.pop();
      types.rows[0].deletedAt = new Date();
      await expect(subTypeService.restore(1022)).rejects.toBeInstanceOf(
        ConflictException,
      );
    });
  });
});

describe('FieldService.findAdminList', () => {
  it('lista cada campo con sus claves y los subtipos activos que lo usan', async () => {
    const fields = fakeRepository<Row>([
      {
        id: 2,
        name: 'Transformador',
        base: '{"phases":{},"power":{}}',
        deletedAt: null,
      },
      { id: 3, name: 'Roto', base: 'no es JSON', deletedAt: null },
      { id: 4, name: 'Borrado', base: '{}', deletedAt: new Date() },
    ]);
    const subTypes = fakeRepository<Row>([
      { id: 1, fieldId: 2, deletedAt: null },
      { id: 2, fieldId: 2, deletedAt: null },
      { id: 3, fieldId: 2, deletedAt: new Date() },
    ]);
    const service = new FieldService(
      fields as unknown as Repository<Field>,
      subTypes as unknown as Repository<SubType>,
      {} as Repository<DesignSubType>,
      {} as ElementFormatService,
    );

    expect(await service.findAdminList()).toEqual([
      {
        id: 2,
        name: 'Transformador',
        keys: ['phases', 'power'],
        subTypeCount: 2,
      },
      { id: 3, name: 'Roto', keys: [], subTypeCount: 0 },
    ]);
  });
});

describe('Roles: la administración es solo para ADMIN', () => {
  const guard = new RolesGuard(new Reflector());
  const contextFor = (
    controller: new (...args: never[]) => object,
    handler: string,
    roles: Role[],
  ): ExecutionContext =>
    ({
      getHandler: () => controller.prototype[handler],
      getClass: () => controller,
      switchToHttp: () => ({ getRequest: () => ({ user: { roles } }) }),
    }) as unknown as ExecutionContext;

  const adminHandlers: [new (...args: never[]) => object, string][] = [
    [TypeController, 'findAdminList'],
    [TypeController, 'create'],
    [TypeController, 'update'],
    [TypeController, 'remove'],
    [TypeController, 'restore'],
    [SubTypeController, 'findAdminList'],
    [SubTypeController, 'create'],
    [SubTypeController, 'update'],
    [SubTypeController, 'remove'],
    [SubTypeController, 'restore'],
    [FieldController, 'findAdminList'],
  ];

  it.each(adminHandlers)(
    '%p.%s rechaza DESIGN y NORM y deja pasar ADMIN',
    (controller, handler) => {
      expect(
        guard.canActivate(
          contextFor(controller, handler, [Role.DESIGN, Role.NORM]),
        ),
      ).toBe(false);
      expect(
        guard.canActivate(contextFor(controller, handler, [Role.ADMIN])),
      ).toBe(true);
    },
  );

  it('las lecturas del cliente siguen abiertas a DESIGN y NORM', () => {
    expect(
      guard.canActivate(
        contextFor(TypeController, 'findAllWithFields', [Role.NORM]),
      ),
    ).toBe(true);
    expect(
      guard.canActivate(
        contextFor(SubTypeController, 'findAllWithFields', [Role.DESIGN]),
      ),
    ).toBe(true);
  });
});
