import { ExecutionContext, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource, FindOperator, Repository } from 'typeorm';
import { validateSuggestedAccessories } from './subtype-accessory.rules';
import { ValidationPipe } from '../../common/pipes/validation.pipe';
import { ReplaceSubTypeAccessoriesDto } from './dtos/subtype-admin.dto';
import { SubTypeAccessoryService } from './subtype-accessory.service';
import { SubTypeController } from './subtype.controller';
import { SubType } from './entities/subtype.entity';
import { SubTypeAccessory } from './entities/subtype-accessory.entity';
import { SemiFinished } from '../semi-finished/entities/semiFinished.entity';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Role } from '../auth/enums/role.enum';

/**
 * Contrato de `subtype-accessory-catalog`. Los datos imitan la base real:
 * `CV` activo, un subtipo borrado y los 5 semielaborados (uno borrado aquí).
 */

const ACEITE = {
  itemId: 2634,
  reference: '10010005',
  description: 'ACEITE DIELECTRICO R-TEM FLUIDO',
  unitOfMeasurement: 'GLS',
  averageCost: 1.5,
  lastCost: 1.6,
  quantity: 2,
  semiFinishedId: 4,
};
const AGUA = {
  itemId: 17537,
  reference: '18010012',
  description: 'AGUA DESTILADA',
  unitOfMeasurement: null,
  averageCost: null,
  lastCost: null,
  quantity: 1,
  semiFinishedId: 2,
};

const paths = (input: unknown) =>
  validateSuggestedAccessories(input).problems.map((p) => p.path);

describe('subtype-accessory.rules', () => {
  it('acepta filas válidas, con o sin unidad y costos', () => {
    expect(validateSuggestedAccessories([ACEITE, AGUA]).problems).toEqual([]);
  });

  it('el mismo ítem en dos semielaborados sí, en el mismo no', () => {
    expect(paths([ACEITE, { ...ACEITE, semiFinishedId: 5 }])).toEqual([]);
    expect(paths([ACEITE, { ...ACEITE }])).toEqual(['accessories[1]']);
  });

  it.each([0, -1, 1.23456, 2_000_000, '2'])(
    'rechaza la cantidad %p',
    (quantity) => {
      expect(paths([{ ...ACEITE, quantity }])).toEqual([
        'accessories[0].quantity',
      ]);
    },
  );

  it('exige ítem, referencia, descripción y semielaborado', () => {
    expect(paths([{ quantity: 1 }]).sort()).toEqual([
      'accessories[0].description',
      'accessories[0].itemId',
      'accessories[0].reference',
      'accessories[0].semiFinishedId',
    ]);
  });

  it('rechaza costos negativos', () => {
    expect(paths([{ ...ACEITE, lastCost: -1 }])).toEqual([
      'accessories[0].lastCost',
    ]);
  });

  it('no acepta algo que no sea lista ni más de 100', () => {
    expect(paths({})).toEqual(['accessories']);
    const many = Array.from({ length: 101 }, (_, i) => ({
      ...ACEITE,
      itemId: i + 1,
    }));
    expect(paths(many)).toEqual(['accessories']);
  });
});

type Row = { id: number; deletedAt?: Date | null } & Record<string, unknown>;

const matches = (row: Row, where: Record<string, unknown> = {}): boolean =>
  Object.entries(where).every(([key, expected]) => {
    const value = row[key];
    if (expected instanceof FindOperator) {
      if (expected.type === 'in') {
        return (expected.value as unknown[]).includes(value);
      }
      return value === null || value === undefined;
    }
    return value === expected;
  });

const setup = () => {
  const subTypes: Row[] = [
    { id: 1002, name: 'Convencional', code: 'CV', deletedAt: null },
    { id: 1099, name: 'Borrado', code: 'BO', deletedAt: new Date() },
  ];
  const semiFinished: Row[] = [
    { id: 1, name: 'Bobina', code: 'BOBINA', deletedAt: null },
    { id: 2, name: 'Núcleo', code: 'NUCLEO', deletedAt: null },
    { id: 4, name: 'TanquePintado', code: 'TANQUEPINTADO', deletedAt: null },
    {
      id: 5,
      name: 'EnsambleFinal',
      code: 'ENSAMBLEFINAL',
      deletedAt: new Date(),
    },
  ];
  let stored: Row[] = [{ id: 1, subTypeId: 1099, ...AGUA, sortOrder: 0 }];
  let nextId = 10;

  const withSemiFinished = (row: Row) => ({
    ...row,
    semiFinished: semiFinished.find((s) => s.id === row.semiFinishedId),
  });
  const accessories = {
    find: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
      stored
        .filter((row) => matches(row, where))
        .sort((a, b) => (a.sortOrder as number) - (b.sortOrder as number))
        .map(withSemiFinished),
    ),
    query: jest.fn(async () => {
      const counts = new Map<number, number>();
      for (const row of stored) {
        counts.set(
          row.subTypeId as number,
          (counts.get(row.subTypeId as number) ?? 0) + 1,
        );
      }
      return [...counts].map(([sub_type_id, n]) => ({ sub_type_id, n }));
    }),
  };
  const repo = (rows: Row[]) => ({
    findOne: jest.fn(
      async ({ where }: { where: Record<string, unknown> }) =>
        rows.find((row) => matches(row, where)) ?? null,
    ),
    find: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
      rows.filter((row) => matches(row, where)),
    ),
  });
  const manager = {
    delete: jest.fn(async (_entity: unknown, where: { subTypeId: number }) => {
      stored = stored.filter((row) => row.subTypeId !== where.subTypeId);
    }),
    insert: jest.fn(async (_entity: unknown, rows: Row[]) => {
      stored.push(...rows.map((row) => ({ ...row, id: nextId++ })));
    }),
  };
  const dataSource = {
    transaction: jest.fn(async (work: (m: typeof manager) => Promise<void>) =>
      work(manager),
    ),
  };
  const service = new SubTypeAccessoryService(
    accessories as unknown as Repository<SubTypeAccessory>,
    repo(subTypes) as unknown as Repository<SubType>,
    repo(semiFinished) as unknown as Repository<SemiFinished>,
    dataSource as unknown as DataSource,
  );
  return { service, stored: () => stored, manager };
};

describe('SubTypeAccessoryService', () => {
  it('guarda en orden y devuelve la forma de la norma', async () => {
    const { service } = setup();
    const result = await service.replace(1002, [ACEITE, AGUA]);
    expect(result).toEqual([
      {
        id: 2634,
        reference: '10010005',
        description: 'ACEITE DIELECTRICO R-TEM FLUIDO',
        unitOfMeasurement: 'GLS',
        averageCost: 1.5,
        lastCost: 1.6,
        value: 2,
        semiFinished: { id: 4, name: 'TanquePintado', code: 'TANQUEPINTADO' },
      },
      expect.objectContaining({
        id: 17537,
        value: 1,
        semiFinished: { id: 2, name: 'Núcleo', code: 'NUCLEO' },
      }),
    ]);
  });

  it('reemplazar quita lo anterior y una lista vacía borra todo', async () => {
    const { service } = setup();
    await service.replace(1002, [ACEITE, AGUA]);
    await service.replace(1002, [AGUA]);
    expect((await service.findBySubType(1002)).map((a) => a.id)).toEqual([
      17537,
    ]);
    await service.replace(1002, []);
    expect(await service.findBySubType(1002)).toEqual([]);
  });

  it('un semielaborado borrado da 400 en su fila y no cambia nada', async () => {
    const { service, manager } = setup();
    const error = await service
      .replace(1002, [ACEITE, { ...AGUA, semiFinishedId: 5 }])
      .catch((e) => e);
    expect(error.getStatus()).toBe(400);
    expect(error.getResponse().problems).toEqual([
      expect.objectContaining({ path: 'accessories[1].semiFinishedId' }),
    ]);
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it('no edita un subtipo borrado, pero sí lo lee', async () => {
    const { service } = setup();
    await expect(service.replace(1099, [])).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect((await service.findBySubType(1099)).map((a) => a.id)).toEqual([
      17537,
    ]);
    await expect(service.findBySubType(5)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('cuenta los sugeridos por subtipo', async () => {
    const { service } = setup();
    await service.replace(1002, [ACEITE, AGUA]);
    const counts = await service.countBySubType();
    expect(counts.get(1002)).toBe(2);
    expect(counts.get(1099)).toBe(1);
  });
});

describe('Roles de los accesorios sugeridos', () => {
  const guard = new RolesGuard(new Reflector());
  const contextFor = (handler: string, roles: Role[]): ExecutionContext =>
    ({
      getHandler: () => (SubTypeController.prototype as never)[handler],
      getClass: () => SubTypeController,
      switchToHttp: () => ({ getRequest: () => ({ user: { roles } }) }),
    }) as unknown as ExecutionContext;

  it('reemplazar es solo para ADMIN', () => {
    expect(
      guard.canActivate(contextFor('replaceAccessories', [Role.NORM])),
    ).toBe(false);
    expect(
      guard.canActivate(contextFor('replaceAccessories', [Role.DESIGN])),
    ).toBe(false);
    expect(
      guard.canActivate(contextFor('replaceAccessories', [Role.ADMIN])),
    ).toBe(true);
  });

  it('leer está abierto al cliente', () => {
    expect(guard.canActivate(contextFor('findAccessories', [Role.NORM]))).toBe(
      true,
    );
    expect(
      guard.canActivate(contextFor('findAccessories', [Role.DESIGN])),
    ).toBe(true);
  });
});

describe('PUT /sub-type/:id/accessories: cuerpo por el ValidationPipe propio', () => {
  // La conversión implícita del pipe convertía cada fila en `[]` y el
  // servicio respondía «Cada accesorio debe ser un objeto».
  it('las filas llegan al servicio como objetos, sin cambios', async () => {
    const body = await new ValidationPipe().transform(
      { accessories: [ACEITE, AGUA] },
      { type: 'body', metatype: ReplaceSubTypeAccessoriesDto },
    );
    expect(body.accessories).toEqual([ACEITE, AGUA]);
    expect(validateSuggestedAccessories(body.accessories).problems).toEqual([]);
  });
});
