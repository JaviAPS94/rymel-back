import {
  BadRequestException,
  ConflictException,
  ExecutionContext,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Repository } from 'typeorm';
import { RolesGuard } from '../../../src/modules/auth/guards/roles.guard';
import { Role } from '../../../src/modules/auth/enums/role.enum';
import {
  CreateCriterionPlanDto,
  CreateEquivalenceDto,
} from '../../../src/modules/siesa/criteria/siesa-criteria.dto';
import {
  SiesaCriteriaService,
  criterionSourceValue,
} from '../../../src/modules/siesa/criteria/siesa-criteria.service';
import { SiesaCriteriaController } from '../../../src/modules/siesa/criteria/siesa-criteria.controller';
import {
  CriterionSource,
  SiesaCriterionEquivalence,
  SiesaCriterionPlan,
} from '../../../src/modules/siesa/criteria/siesa-criterion.entities';
import { Type } from '../../../src/modules/type/entities/type.entity';
import { SubType } from '../../../src/modules/subtype/entities/subtype.entity';
import { Element } from '../../../src/modules/element/entities/element.entity';

/** Spec `siesa-criteria-catalog`. */
type Row = Record<string, unknown> & { id: number };
const matches = (row: Row, where: Record<string, unknown> = {}) =>
  Object.entries(where).every(([key, value]) =>
    value && typeof value === 'object' && '_type' in (value as object)
      ? row[key] == null
      : row[key] === value,
  );
const repo = <T extends Row>(rows: T[]) => {
  let nextId = rows.length + 1;
  return {
    rows,
    find: jest.fn(async (options: { where?: Record<string, unknown> } = {}) =>
      rows.filter((row) => matches(row, options.where)),
    ),
    findOne: jest.fn(
      async (options: { where: Record<string, unknown> }) =>
        rows.find((row) => matches(row, options.where)) ?? null,
    ),
    create: jest.fn((entity: Partial<T>) => entity),
    save: jest.fn(async (entity: Partial<T>) => {
      const row = { ...entity, id: nextId++ } as T;
      rows.push(row);
      return row;
    }),
    update: jest.fn(async (id: number, changes: Partial<T>) => {
      Object.assign(rows.find((row) => row.id === id)!, changes);
    }),
    delete: jest.fn(async (where: number | Record<string, unknown>) => {
      const before = rows.length;
      const keep = rows.filter(
        (row) =>
          !(typeof where === 'number' ? row.id === where : matches(row, where)),
      );
      rows.splice(0, rows.length, ...keep);
      return { affected: before - rows.length };
    }),
  };
};

const FIELD_BASE = JSON.stringify({
  phases: { label: 'Fases' },
  primaryVoltage: { label: 'Voltaje Primario [V]' },
});
const values = (phases: string, primaryVoltage: string) =>
  JSON.stringify([
    { key: 'phases', value: phases },
    { key: 'primaryVoltage', value: primaryVoltage },
  ]);

const setup = () => {
  const types = repo<Row>([
    { id: 1002, name: 'Transformador', deletedAt: null },
  ]);
  const subTypes = repo<Row>([
    {
      id: 10,
      typeId: 1002,
      code: 'CV',
      deletedAt: null,
      field: { base: FIELD_BASE },
    },
  ]);
  const elements = repo<Row>([
    {
      id: 1,
      values: values('1', '13200'),
      subType: { code: 'CV' },
      deletedAt: null,
    },
    {
      id: 2,
      values: values('3', '13200'),
      subType: { code: 'CV' },
      deletedAt: null,
    },
    {
      id: 3,
      values: values('1', '220'),
      subType: { code: 'CV' },
      deletedAt: null,
    },
  ]);
  const plans = repo<Row>([]);
  const equivalences = repo<Row>([]);
  // `plansOf`/`planOf` piden la relación de equivalencias: se arma a mano.
  const withEquivalences = (row: Row | null) =>
    row && {
      ...row,
      equivalences: equivalences.rows.filter((eq) => eq.planId === row.id),
    };
  plans.findOne.mockImplementation(
    async (options: { where: Record<string, unknown> }) =>
      withEquivalences(
        plans.rows.find((row) => matches(row, options.where)) ?? null,
      ),
  );
  elements.find.mockImplementation(async () => elements.rows);
  const service = new SiesaCriteriaService(
    types as unknown as Repository<Type>,
    subTypes as unknown as Repository<SubType>,
    elements as unknown as Repository<Element>,
    plans as unknown as Repository<SiesaCriterionPlan>,
    equivalences as unknown as Repository<SiesaCriterionEquivalence>,
  );
  return { service, plans, equivalences };
};

const fieldPlan = {
  plan: '11',
  description: 'Voltajes primarios del TD',
  source: CriterionSource.ELEMENT_FIELD,
  fieldKey: 'primaryVoltage',
};

describe('DTOs del catálogo de criterios', () => {
  const errorsOf = async (cls: new () => object, body: object) =>
    (
      await validate(plainToInstance(cls, body), {
        whitelist: true,
        forbidNonWhitelisted: true,
      })
    ).map((e) => e.property);

  it('el plan va como texto con sus ceros', async () => {
    expect(
      plainToInstance(CreateCriterionPlanDto, { plan: ' 011 ' }).plan,
    ).toBe('011');
    expect(
      await errorsOf(CreateCriterionPlanDto, {
        plan: '011',
        description: 'Clasificación',
        source: 'FIXED',
        fixedMajor: 'TPI',
      }),
    ).toEqual([]);
  });

  it.each([['1234'], ['0 1'], ['0Ñ'], [1]])(
    'rechaza el plan %p',
    async (plan) => {
      expect(
        await errorsOf(CreateCriterionPlanDto, {
          plan,
          description: 'x',
          source: 'FIXED',
          fixedMajor: 'PM',
        }),
      ).toContain('plan');
    },
  );

  it('mayor de 1 a 4 sin espacios (13.8 sí)', async () => {
    expect(
      await errorsOf(CreateEquivalenceDto, {
        sourceValue: '13200',
        major: '13.8',
      }),
    ).toEqual([]);
    expect(
      await errorsOf(CreateEquivalenceDto, {
        sourceValue: '13200',
        major: '13.80',
      }),
    ).toContain('major');
    expect(
      await errorsOf(CreateEquivalenceDto, { sourceValue: '1', major: '1 F' }),
    ).toContain('major');
  });
});

describe('SiesaCriteriaService', () => {
  it('crea planes en orden y no repite un plan en el tipo (409)', async () => {
    const { service } = setup();
    await service.createPlan(1002, {
      plan: '01',
      description: 'Clase de ítem',
      source: CriterionSource.FIXED,
      fixedMajor: 'PM',
    });
    const second = await service.createPlan(1002, fieldPlan);
    expect(second).toMatchObject({
      position: 2,
      source: 'ELEMENT_FIELD',
      fieldKey: 'primaryVoltage',
      fixedMajor: null,
    });
    await expect(
      service.createPlan(1002, { ...fieldPlan, description: 'Otra' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('plan fijo sin mayor: 400 en el campo', async () => {
    const { service } = setup();
    await expect(
      service.createPlan(1002, {
        plan: '01',
        description: 'x',
        source: CriterionSource.FIXED,
      }),
    ).rejects.toMatchObject({
      response: {
        errors: { fixedMajor: ['El mayor es obligatorio en un plan fijo'] },
      },
    });
  });

  it('plan de campo con un campo que el tipo no tiene: 400', async () => {
    const { service } = setup();
    await expect(
      service.createPlan(1002, { ...fieldPlan, fieldKey: 'color' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('tipo inexistente: 404', async () => {
    const { service } = setup();
    await expect(service.list(9999)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('equivalencias: valor único por plan y no aplican a un plan fijo', async () => {
    const { service } = setup();
    const plan = await service.createPlan(1002, fieldPlan);
    await service.createEquivalence(1002, plan.id, {
      sourceValue: '13200',
      major: '13.8',
    });
    await expect(
      service.createEquivalence(1002, plan.id, {
        sourceValue: '13200',
        major: '13',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    const fixed = await service.createPlan(1002, {
      plan: '01',
      description: 'x',
      source: CriterionSource.FIXED,
      fixedMajor: 'PM',
    });
    await expect(
      service.createEquivalence(1002, fixed.id, {
        sourceValue: 'a',
        major: 'b',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('valores en uso del plan, con cuántos elementos y su equivalencia', async () => {
    const { service } = setup();
    const plan = await service.createPlan(1002, fieldPlan);
    await service.createEquivalence(1002, plan.id, {
      sourceValue: '13200',
      major: '13.8',
    });
    expect(await service.valuesInUse(1002, plan.id)).toEqual([
      { value: '220', elementCount: 1, major: null },
      { value: '13200', elementCount: 2, major: '13.8' },
    ]);
  });

  it('cambiar de dónde sale el mayor borra las equivalencias', async () => {
    const { service, equivalences } = setup();
    const plan = await service.createPlan(1002, fieldPlan);
    await service.createEquivalence(1002, plan.id, {
      sourceValue: '13200',
      major: '13.8',
    });
    await service.updatePlan(1002, plan.id, { fieldKey: 'phases' });
    expect(equivalences.rows).toHaveLength(0);
  });

  it('pasar un plan de campo a fijo descarta el campo', async () => {
    const { service, plans } = setup();
    const plan = await service.createPlan(1002, fieldPlan);
    await service.updatePlan(1002, plan.id, {
      source: CriterionSource.FIXED,
      fixedMajor: 'TD',
    });
    expect(plans.rows[0]).toMatchObject({
      source: 'FIXED',
      fixedMajor: 'TD',
      fieldKey: null,
    });
  });

  it('reordenar exige todos los planes una sola vez', async () => {
    const { service, plans } = setup();
    const a = await service.createPlan(1002, {
      plan: '01',
      description: 'x',
      source: CriterionSource.FIXED,
      fixedMajor: 'PM',
    });
    const b = await service.createPlan(1002, fieldPlan);
    await service.reorder(1002, [b.id, a.id]);
    expect(plans.rows.map((row) => [row.plan, row.position])).toEqual([
      ['01', 2],
      ['11', 1],
    ]);
    await expect(service.reorder(1002, [a.id])).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('borrar un plan borra sus equivalencias', async () => {
    const { service, plans, equivalences } = setup();
    const plan = await service.createPlan(1002, fieldPlan);
    await service.createEquivalence(1002, plan.id, {
      sourceValue: '13200',
      major: '13.8',
    });
    await service.removePlan(1002, plan.id);
    expect([plans.rows.length, equivalences.rows.length]).toEqual([0, 0]);
  });
});

describe('Valor directo', () => {
  it('un plan de campo puede ser de valor directo; un plan fijo no', async () => {
    const { service } = setup();
    const direct = await service.createPlan(1002, {
      ...fieldPlan,
      directValue: true,
    });
    expect(direct).toMatchObject({ directValue: true });
    await expect(
      service.createPlan(1002, {
        plan: '01',
        description: 'x',
        source: CriterionSource.FIXED,
        fixedMajor: 'PM',
        directValue: true,
      }),
    ).rejects.toMatchObject({
      response: {
        errors: { directValue: ['Un plan fijo no usa valor directo'] },
      },
    });
  });

  it('pasar a valor directo borra las equivalencias, y luego no se pueden agregar', async () => {
    const { service, equivalences } = setup();
    const plan = await service.createPlan(1002, fieldPlan);
    await service.createEquivalence(1002, plan.id, {
      sourceValue: '13200',
      major: '13.8',
    });
    await service.updatePlan(1002, plan.id, { directValue: true });
    expect(equivalences.rows).toHaveLength(0);
    await expect(
      service.createEquivalence(1002, plan.id, {
        sourceValue: '220',
        major: '220',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('pasar a fijo quita el valor directo', async () => {
    const { service, plans } = setup();
    const plan = await service.createPlan(1002, {
      ...fieldPlan,
      directValue: true,
    });
    await service.updatePlan(1002, plan.id, {
      source: CriterionSource.FIXED,
      fixedMajor: 'TD',
    });
    expect(plans.rows[0]).toMatchObject({
      source: 'FIXED',
      directValue: false,
    });
  });

  it('valores en uso de un plan directo: el mayor es el valor, o null si no cabe en 4', async () => {
    const { service } = setup();
    const plan = await service.createPlan(1002, {
      ...fieldPlan,
      directValue: true,
    });
    expect(await service.valuesInUse(1002, plan.id)).toEqual([
      { value: '220', elementCount: 1, major: '220' },
      { value: '13200', elementCount: 2, major: null },
    ]);
  });
});

describe('Valor del elemento para un plan', () => {
  it('campo, código del subtipo y vacío', () => {
    const element = { values: values('1', '13200'), subType: { code: 'CV' } };
    expect(
      criterionSourceValue(
        { source: CriterionSource.ELEMENT_FIELD, fieldKey: 'phases' },
        element,
      ),
    ).toBe('1');
    expect(
      criterionSourceValue(
        { source: CriterionSource.SUBTYPE_CODE, fieldKey: null },
        element,
      ),
    ).toBe('CV');
    expect(
      criterionSourceValue(
        { source: CriterionSource.ELEMENT_FIELD, fieldKey: 'power' },
        element,
      ),
    ).toBeNull();
  });
});

describe('SiesaCriteriaController: solo ADMIN', () => {
  const guard = new RolesGuard(new Reflector());
  const contextFor = (handler: string, roles: Role[]) =>
    ({
      getHandler: () =>
        (
          SiesaCriteriaController.prototype as unknown as Record<
            string,
            unknown
          >
        )[handler],
      getClass: () => SiesaCriteriaController,
      switchToHttp: () => ({ getRequest: () => ({ user: { roles } }) }),
    }) as unknown as ExecutionContext;

  it.each([
    'list',
    'fields',
    'createPlan',
    'updatePlan',
    'removePlan',
    'reorder',
    'valuesInUse',
    'createEquivalence',
    'updateEquivalence',
    'removeEquivalence',
  ])('%s: ADMIN sí, DESIGN y NORM no', (handler) => {
    expect(guard.canActivate(contextFor(handler, [Role.ADMIN]))).toBe(true);
    expect(guard.canActivate(contextFor(handler, [Role.DESIGN]))).toBe(false);
    expect(guard.canActivate(contextFor(handler, [Role.NORM]))).toBe(false);
  });
});
