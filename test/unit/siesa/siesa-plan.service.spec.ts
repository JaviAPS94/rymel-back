import { BadRequestException, ConflictException } from '@nestjs/common';
import { Repository } from 'typeorm';
import { SiesaPlanService } from '../../../src/modules/siesa/siesa-plan.service';
import { SiesaPlansClient } from '../../../src/modules/siesa/siesa-plans.client';
import {
  SiesaItemRegistration,
  SiesaRegistrationOutcome,
} from '../../../src/modules/siesa/entities/siesa-item-registration.entity';
import { Design } from '../../../src/modules/design/entities/design.entity';
import { PlanBuilder } from '../../../src/modules/siesa/siesa-plan.types';
import { ParametersPlan } from '../../../src/modules/siesa/parameters.plan';
import {
  RegisterOutcome,
  SiesaItemState,
} from '../../../src/modules/siesa/siesa-responses';

/** Flujo genérico de un plano con un plano de prueba (spec `siesa-plan-registration`). */
const PRUEBA: PlanBuilder = {
  key: 'PARAMETROS',
  slug: 'prueba',
  label: 'Prueba',
  apiPath: '/api/producto-terminado/prueba',
  fieldLabels: { referencia: 'Referencia SAP' },
  build: (_design, element) => {
    const reference = element.sapReference ?? null;
    const problem = reference ? null : 'Sin referencia';
    return {
      rows: [
        {
          key: 'referencia',
          label: 'Referencia SAP',
          value: reference,
          origin: 'Referencia SAP',
          problem,
          provisional: false,
        },
        {
          key: 'x',
          label: 'X',
          value: 'FIJO',
          origin: 'Fijo',
          problem: null,
          provisional: true,
        },
      ],
      problems: [],
      body: problem ? null : { referencia: reference, x: 'FIJO' },
      reference,
    };
  },
};

const element = (id: number, sapReference: string | null) => ({
  id,
  sapReference,
  deletedAt: null,
});
const design = (id: number, elements: object[]) =>
  ({
    id,
    code: 'C',
    deletedAt: null,
    designElements: elements.map((el) => ({ deletedAt: null, element: el })),
  }) as unknown as Design;

const setup = (
  designs: Design[],
  states: Record<string, SiesaItemState> = {},
) => {
  const rows: SiesaItemRegistration[] = [];
  let nextId = 1;
  const registrations = {
    create: jest.fn((entity: Partial<SiesaItemRegistration>) => entity),
    save: jest.fn(async (entity: Partial<SiesaItemRegistration>) => {
      const row = {
        id: nextId++,
        createdAt: new Date(Date.now() + nextId),
        ...entity,
      } as SiesaItemRegistration;
      rows.push(row);
      return row;
    }),
    findOne: jest.fn(
      async ({ where }: { where: { elementId: number; plan: string } }) =>
        [...rows]
          .reverse()
          .find(
            (row) =>
              row.elementId === where.elementId && row.plan === where.plan,
          ) ?? null,
    ),
    update: jest.fn(
      async (id: number, changes: Partial<SiesaItemRegistration>) => {
        Object.assign(rows.find((row) => row.id === id)!, changes);
      },
    ),
  };
  const client = {
    consecutive: jest.fn(
      async (reference: string) =>
        states[reference] ?? ({ state: 'AVAILABLE' } as SiesaItemState),
    ),
    registerPlan: jest.fn(),
    planRecord: jest.fn(),
    cancelRecord: jest.fn(),
  };
  const service = new SiesaPlanService(
    {
      findOne: jest.fn(
        async ({ where }: { where: { id: number } }) =>
          designs.find((d) => d.id === where.id) ?? null,
      ),
    } as unknown as Repository<Design>,
    registrations as unknown as Repository<SiesaItemRegistration>,
    client as unknown as SiesaPlansClient,
    [PRUEBA],
  );
  const general = (elementId: number, outcome: SiesaRegistrationOutcome) =>
    registrations.save({
      elementId,
      designId: 29,
      plan: 'GENERAL',
      outcome,
      apiRecordId: 11,
    });
  const answer = (outcome: RegisterOutcome) =>
    client.registerPlan.mockResolvedValueOnce({
      outcome,
      raw: { kind: 'response', status: 201, body: {} },
    });
  return { service, client, rows, general, answer };
};

const registered = (
  apiRecordId: number,
  warnings: string[] = [],
): RegisterOutcome => ({
  outcome: 'REGISTERED',
  apiRecordId,
  status: 'Pendiente',
  warnings,
  duplicateFileWarning: false,
  noGeneralWarning: false,
  location: null,
});

describe('SiesaPlanService: requisito del General', () => {
  it('sin General enviado desde Rymel: bloqueado, «Matricula primero el General»', async () => {
    const { service } = setup([design(29, [element(3051, 'REF-A')])]);
    const [item] = await service.preview(29, 'prueba');
    expect(item.state).toEqual({
      state: 'BLOCKED',
      reason: 'NO_GENERAL',
      message: 'Matricula primero el General',
    });
    expect(item.canRegister).toBe(false);
  });

  it('ítem creado por fuera de Rymel: bloqueado con el motivo', async () => {
    const { service } = setup([design(29, [element(3051, 'REF-A')])], {
      'REF-A': { state: 'EXISTS', item: '0600749', description: 'X' },
    });
    const [item] = await service.preview(29, 'prueba');
    expect(item.state).toMatchObject({
      state: 'BLOCKED',
      reason: 'EXTERNAL_ITEM',
    });
  });

  it('General por verificar: bloqueado hasta resolverlo', async () => {
    const { service, general } = setup([design(29, [element(3051, 'REF-A')])]);
    await general(3051, SiesaRegistrationOutcome.UNKNOWN);
    const [item] = await service.preview(29, 'prueba');
    expect(item.state).toMatchObject({
      state: 'BLOCKED',
      reason: 'GENERAL_UNVERIFIED',
    });
  });

  it('General registrado (o enlazado): se puede matricular, sin consultar el consecutivo', async () => {
    const { service, client, general } = setup([
      design(29, [element(3051, 'REF-A')]),
    ]);
    await general(3051, SiesaRegistrationOutcome.LINKED);
    const [item] = await service.preview(29, 'prueba');
    expect(item).toMatchObject({
      state: { state: 'AVAILABLE' },
      canRegister: true,
      provisionalCount: 1,
    });
    expect(client.consecutive).not.toHaveBeenCalled();
  });

  it('con un faltante no se puede matricular y la matrícula responde 400 sin llamar a la API', async () => {
    const { service, client, general } = setup([
      design(29, [element(3051, null)]),
    ]);
    await general(3051, SiesaRegistrationOutcome.REGISTERED);
    const [item] = await service.preview(29, 'prueba');
    expect(item.problems).toEqual(['Referencia SAP: Sin referencia']);
    expect(item.canRegister).toBe(false);
    await expect(
      service.register(29, 3051, 'prueba', 'ana'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(client.registerPlan).not.toHaveBeenCalled();
  });

  it('plano desconocido: 400', async () => {
    const { service } = setup([design(29, [element(3051, 'REF-A')])]);
    await expect(service.preview(29, 'general')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('SiesaPlanService: matricular y estado', () => {
  const ready = async () => {
    const ctx = setup([design(29, [element(3051, 'REF-A')])]);
    await ctx.general(3051, SiesaRegistrationOutcome.REGISTERED);
    return ctx;
  };

  it('201: pendiente, bitácora con el plano, lo enviado y quién', async () => {
    const { service, client, rows, answer } = await ready();
    answer(registered(21));

    const result = await service.register(29, 3051, 'prueba', 'ana@rymel.com');

    expect(client.registerPlan).toHaveBeenCalledWith(
      '/api/producto-terminado/prueba',
      { referencia: 'REF-A', x: 'FIJO' },
      { referencia: 'Referencia SAP' },
    );
    expect(result.item.state).toEqual({ state: 'PENDING', apiRecordId: 21 });
    expect(result.item.canRegister).toBe(false);
    expect(rows.at(-1)).toMatchObject({
      plan: 'PARAMETROS',
      reference: 'REF-A',
      apiRecordId: 21,
      outcome: SiesaRegistrationOutcome.REGISTERED,
      createdBy: 'ana@rymel.com',
    });
  });

  it('ya enviado: 409 sin volver a llamar a la API', async () => {
    const { service, client, answer } = await ready();
    answer(registered(21));
    await service.register(29, 3051, 'prueba', 'ana');

    await expect(
      service.register(29, 3051, 'prueba', 'ana'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(client.registerPlan).toHaveBeenCalledTimes(1);
  });

  it('409 de plano pendiente: queda enlazado', async () => {
    const { service, rows, answer } = await ready();
    answer({ outcome: 'LINKED', apiRecordId: 30 });
    const result = await service.register(29, 3051, 'prueba', 'ana');
    expect(result.item.state).toEqual({ state: 'PENDING', apiRecordId: 30 });
    expect(rows.at(-1)?.outcome).toBe(SiesaRegistrationOutcome.LINKED);
  });

  it('rechazado: se puede volver a matricular', async () => {
    const { service, answer } = await ready();
    answer({
      outcome: 'REJECTED',
      reason: 'VALIDATION',
      fieldErrors: [],
      internalErrors: ['x'],
    });
    const result = await service.register(29, 3051, 'prueba', 'ana');
    expect(result.item.state.state).toBe('REJECTED');
    expect(result.item.canRegister).toBe(true);
  });

  it('por verificar: solo se reenvía con confirmación; el 409 lo enlaza', async () => {
    const { service, client, rows, answer } = await ready();
    answer({ outcome: 'UNKNOWN', reason: 'TIMEOUT', message: 'x' });
    const first = await service.register(29, 3051, 'prueba', 'ana');
    expect(first.item).toMatchObject({
      state: { state: 'UNVERIFIED' },
      canRegister: false,
      canResend: true,
    });

    await expect(
      service.register(29, 3051, 'prueba', 'ana'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(client.registerPlan).toHaveBeenCalledTimes(1);

    answer({ outcome: 'LINKED', apiRecordId: 21 });
    const resent = await service.register(29, 3051, 'prueba', 'ana', {
      resend: true,
    });
    expect(resent.item.state).toEqual({ state: 'PENDING', apiRecordId: 21 });
    expect(rows.filter((row) => row.plan === 'PARAMETROS')).toHaveLength(2);
  });

  it('por verificar reenviado que ya se había generado: 201 con advertencia de duplicado', async () => {
    const { service, answer } = await ready();
    answer({ outcome: 'UNKNOWN', reason: 'TIMEOUT', message: 'x' });
    await service.register(29, 3051, 'prueba', 'ana');
    answer({
      ...registered(22, [
        'Ya se había generado antes un plano del mismo tipo para esa referencia.',
      ]),
      duplicateFileWarning: true,
    } as RegisterOutcome);

    const result = await service.register(29, 3051, 'prueba', 'ana', {
      resend: true,
    });

    expect(result.outcome).toMatchObject({
      outcome: 'REGISTERED',
      duplicateFileWarning: true,
    });
    expect(result.item.lastRegistration?.warnings).toHaveLength(1);
  });

  it('refresco: Pendiente → Generado con su archivo, por el id del registro', async () => {
    const { service, client, answer } = await ready();
    answer(registered(21));
    await service.register(29, 3051, 'prueba', 'ana');
    client.planRecord.mockResolvedValueOnce({
      found: true,
      status: 'Generado',
      flatFile: '02_Parametros_20261216_101600.txt',
      processedAt: '2026-12-16T10:16:00-05:00',
      reference: 'REF-A',
    });

    const item = await service.refresh(29, 3051, 'prueba');

    expect(client.planRecord).toHaveBeenCalledWith(
      '/api/producto-terminado/prueba',
      21,
    );
    expect(item.state).toEqual({
      state: 'GENERATED',
      apiRecordId: 21,
      flatFile: '02_Parametros_20261216_101600.txt',
    });
  });
});

describe('SiesaPlanService: cancelar un envío pendiente (guía v1.2, 6.7)', () => {
  const sent = async () => {
    const ctx = setup([design(29, [element(3051, 'REF-A')])]);
    await ctx.general(3051, SiesaRegistrationOutcome.REGISTERED);
    ctx.answer(registered(21));
    await ctx.service.register(29, 3051, 'prueba', 'ana');
    return ctx;
  };
  const cancelAnswer = (
    ctx: ReturnType<typeof setup>,
    outcome: object,
    status = 204,
  ) =>
    ctx.client.cancelRecord.mockResolvedValueOnce({
      outcome,
      raw: { kind: 'response', status, body: undefined },
    });

  it('pendiente: se puede cancelar; 204 lo deja cancelado y se puede volver a matricular', async () => {
    const ctx = await sent();
    const before = (await ctx.service.preview(29, 'prueba'))[0];
    expect(before.canCancel).toBe(true);
    cancelAnswer(ctx, { outcome: 'CANCELLED' });

    const result = await ctx.service.cancel(
      29,
      3051,
      'prueba',
      'ana@rymel.com',
    );

    expect(ctx.client.cancelRecord).toHaveBeenCalledWith(
      '/api/producto-terminado/prueba',
      21,
    );
    expect(result.outcome).toEqual({ outcome: 'CANCELLED' });
    expect(result.item.state).toEqual({ state: 'AVAILABLE' });
    expect(result.item.canRegister).toBe(true);
    expect(result.item.canCancel).toBe(false);
    const original = ctx.rows.find(
      (row) =>
        row.apiRecordId === 21 &&
        row.outcome === SiesaRegistrationOutcome.REGISTERED,
    );
    expect(original?.status).toBe('Cancelado');
    expect(ctx.rows.at(-1)).toMatchObject({
      plan: 'PARAMETROS',
      outcome: SiesaRegistrationOutcome.CANCELLED,
      apiRecordId: 21,
      status: 'Cancelado',
      reference: 'REF-A',
      createdBy: 'ana@rymel.com',
    });
  });

  it('404: la API ya no lo tiene; también queda cancelado', async () => {
    const ctx = await sent();
    cancelAnswer(ctx, { outcome: 'NOT_FOUND', message: 'x' }, 404);
    const result = await ctx.service.cancel(29, 3051, 'prueba', 'ana');
    expect(result.item.state).toEqual({ state: 'AVAILABLE' });
  });

  it('409 ya generado: no se cancela y queda Generado con su archivo', async () => {
    const ctx = await sent();
    cancelAnswer(
      ctx,
      { outcome: 'GENERATED', flatFile: '02_Parametros_x.txt', message: 'm' },
      409,
    );
    const result = await ctx.service.cancel(29, 3051, 'prueba', 'ana');
    expect(result.item.state).toEqual({
      state: 'GENERATED',
      apiRecordId: 21,
      flatFile: '02_Parametros_x.txt',
    });
    expect(
      ctx.rows.some(
        (row) => row.outcome === SiesaRegistrationOutcome.CANCELLED,
      ),
    ).toBe(false);
  });

  it('sin respuesta: no cambia nada y sigue pendiente', async () => {
    const ctx = await sent();
    ctx.client.cancelRecord.mockResolvedValueOnce({
      outcome: { outcome: 'UNKNOWN', reason: 'TIMEOUT', message: 'm' },
      raw: { kind: 'network', reason: 'TIMEOUT', message: 'm' },
    });
    const result = await ctx.service.cancel(29, 3051, 'prueba', 'ana');
    expect(result.item.state).toEqual({ state: 'PENDING', apiRecordId: 21 });
    expect(result.item.canCancel).toBe(true);
  });

  it('sin envío pendiente: 409 sin llamar a la API', async () => {
    const ctx = setup([design(29, [element(3051, 'REF-A')])]);
    await ctx.general(3051, SiesaRegistrationOutcome.REGISTERED);
    await expect(
      ctx.service.cancel(29, 3051, 'prueba', 'ana'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(ctx.client.cancelRecord).not.toHaveBeenCalled();
  });

  it('General cancelado: el plano vuelve a pedir que se matricule primero el General', async () => {
    const ctx = setup([design(29, [element(3051, 'REF-A')])]);
    await ctx.general(3051, SiesaRegistrationOutcome.CANCELLED);
    const [item] = await ctx.service.preview(29, 'prueba');
    expect(item.state).toMatchObject({
      state: 'BLOCKED',
      reason: 'NO_GENERAL',
    });
  });
});

describe('SiesaPlanService con Parámetros', () => {
  it('matricula Parámetros del 3051 con el cuerpo de la guía 10.4', async () => {
    const rows: SiesaItemRegistration[] = [
      {
        id: 1,
        elementId: 3051,
        plan: 'GENERAL',
        outcome: SiesaRegistrationOutcome.REGISTERED,
        createdAt: new Date(),
      } as SiesaItemRegistration,
    ];
    const client = {
      consecutive: jest.fn(),
      registerPlan: jest.fn(async () => ({
        outcome: registered(21),
        raw: { kind: 'response', status: 201, body: {} },
      })),
      planRecord: jest.fn(),
    };
    const service = new SiesaPlanService(
      {
        findOne: jest.fn(async () =>
          design(29, [
            {
              ...element(3051, '1-25-220-120-CV-CT-NTCA-CO-ST'),
              subType: {
                type: { name: 'Transformador', siesaWarehouse: 'RCAL' },
              },
            },
          ]),
        ),
      } as unknown as Repository<Design>,
      {
        create: (e: object) => e,
        save: jest.fn(async (e: SiesaItemRegistration) => {
          rows.push({
            ...e,
            id: rows.length + 1,
            createdAt: new Date(Date.now() + 10),
          });
          return e;
        }),
        findOne: jest.fn(
          async ({ where }: { where: { plan: string } }) =>
            [...rows].reverse().find((r) => r.plan === where.plan) ?? null,
        ),
        update: jest.fn(),
      } as unknown as Repository<SiesaItemRegistration>,
      client as unknown as SiesaPlansClient,
      [new ParametersPlan()],
    );

    const result = await service.register(29, 3051, 'parametros', 'ana');

    expect(client.registerPlan).toHaveBeenCalledWith(
      '/api/producto-terminado/parametros',
      {
        referencia: '1-25-220-120-CV-CT-NTCA-CO-ST',
        bodegaAsignacion: 'RCAL',
      },
      expect.objectContaining({ bodegaAsignacion: 'Bodega de asignación' }),
    );
    expect(result.item.state).toEqual({ state: 'PENDING', apiRecordId: 21 });
    expect(rows.at(-1)).toMatchObject({
      plan: 'PARAMETROS',
      reference: '1-25-220-120-CV-CT-NTCA-CO-ST',
    });
  });
});
