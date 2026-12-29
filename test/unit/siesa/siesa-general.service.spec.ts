import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Repository } from 'typeorm';
import { SiesaGeneralService } from '../../../src/modules/siesa/siesa-general.service';
import { SiesaPlansClient } from '../../../src/modules/siesa/siesa-plans.client';
import {
  SiesaItemRegistration,
  SiesaRegistrationOutcome,
} from '../../../src/modules/siesa/entities/siesa-item-registration.entity';
import { Design } from '../../../src/modules/design/entities/design.entity';
import {
  RegisterOutcome,
  SiesaItemState,
} from '../../../src/modules/siesa/siesa-responses';

/** Vista previa, matrícula y refresco con la API simulada (spec `siesa-item-registration`). */
const TRAFO = {
  name: 'Transformador',
  siesaInventoryType: 'INV1430',
  siesaInventoryUnit: 'UND',
  siesaSerialConfig: '1',
};
const element = (id: number, sapReference: string, extra: object = {}) => ({
  id,
  sapReference,
  description: `TRAFO ${id}`,
  deletedAt: null,
  subType: { type: TRAFO },
  ...extra,
});
const design = (id: number, elements: object[], code = '1DAA2612-CO CV') =>
  ({
    id,
    code,
    deletedAt: null,
    designElements: elements.map((el) => ({ deletedAt: null, element: el })),
  }) as unknown as Design;

const AVAILABLE: SiesaItemState = { state: 'AVAILABLE' };

const setup = (
  designs: Design[],
  states: Record<string, SiesaItemState> = {},
) => {
  const rows: SiesaItemRegistration[] = [];
  let nextId = 1;
  const designRepo = {
    findOne: jest.fn(
      async ({ where }: { where: { id: number } }) =>
        designs.find((candidate) => candidate.id === where.id) ?? null,
    ),
  };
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
      async ({ where }: { where: { elementId: number; plan?: string } }) =>
        [...rows]
          .reverse()
          .find(
            (row) =>
              row.elementId === where.elementId &&
              (where.plan === undefined || row.plan === where.plan),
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
      async (reference: string) => states[reference] ?? AVAILABLE,
    ),
    registerGeneralFinishedGood: jest.fn(),
    generalFinishedGood: jest.fn(),
    cancelRecord: jest.fn(),
  };
  const service = new SiesaGeneralService(
    designRepo as unknown as Repository<Design>,
    registrations as unknown as Repository<SiesaItemRegistration>,
    client as unknown as SiesaPlansClient,
  );
  const answer = (outcome: RegisterOutcome) =>
    client.registerGeneralFinishedGood.mockResolvedValueOnce({
      outcome,
      raw: { kind: 'response', status: 201, body: {} },
    });
  return { service, client, rows, answer, registrations };
};

describe('SiesaGeneralService: vista previa', () => {
  it('un ítem por elemento, cada uno con su estado consultado en vivo', async () => {
    const { service, client } = setup(
      [
        design(29, [
          element(3052, 'REF-B'),
          element(3051, 'REF-A'),
          element(3053, 'REF-C'),
        ]),
      ],
      { 'REF-B': { state: 'EXISTS', item: '0600749', description: 'OTRA' } },
    );

    const items = await service.preview(29);

    expect(items.map((item) => item.elementId)).toEqual([3051, 3052, 3053]);
    expect(items.map((item) => [item.siesa.state, item.canRegister])).toEqual([
      ['AVAILABLE', true],
      ['EXISTS', false],
      ['AVAILABLE', true],
    ]);
    expect(client.consecutive).toHaveBeenCalledTimes(3);
  });

  it('con datos incompletos no se puede matricular, aunque Siesa diga disponible', async () => {
    const { service } = setup([
      design(29, [element(3051, 'REF-A')], 'DESIGN_1769136541805'),
    ]);

    const [item] = await service.preview(29);

    expect(item.problems).toEqual([
      'El diseño tiene un código provisional: genera su código de diseño',
    ]);
    expect(item.canRegister).toBe(false);
  });

  it('sin referencia válida no consulta Siesa', async () => {
    const { service, client } = setup([
      design(29, [element(3051, 'R'.repeat(41))]),
    ]);

    const [item] = await service.preview(29);

    expect(item.siesa.state).toBe('NOT_CHECKED');
    expect(client.consecutive).not.toHaveBeenCalled();
  });

  it('Siesa no responde: no se puede matricular', async () => {
    const { service } = setup([design(29, [element(3051, 'REF-A')])], {
      'REF-A': {
        state: 'UNREACHABLE',
        reason: 'SIESA_UNAVAILABLE',
        message: 'x',
      },
    });

    expect((await service.preview(29))[0].canRegister).toBe(false);
  });

  it('diseño inexistente: 404', async () => {
    const { service } = setup([]);
    await expect(service.preview(1)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('SiesaGeneralService: matricular', () => {
  it('201: queda enviado, pendiente, y la bitácora guarda lo enviado y quién', async () => {
    const { service, rows, answer } = setup([
      design(29, [element(3051, 'REF-A')]),
    ]);
    answer({
      outcome: 'REGISTERED',
      apiRecordId: 15,
      status: 'Pendiente',
      warnings: [],
      duplicateFileWarning: false,
      noGeneralWarning: false,
      location: null,
    });

    const result = await service.register(29, 3051, 'ana@rymel.com');

    expect(result.item.siesa).toEqual({ state: 'PENDING', apiRecordId: 15 });
    expect(result.item.canRegister).toBe(false);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      elementId: 3051,
      designId: 29,
      plan: 'GENERAL',
      reference: 'REF-A',
      outcome: SiesaRegistrationOutcome.REGISTERED,
      apiRecordId: 15,
      createdBy: 'ana@rymel.com',
    });
    expect(JSON.parse(rows[0].request)).toMatchObject({
      referencia: 'REF-A',
      descripcionCorta: '1DAA2612-CO CV',
    });
  });

  it('consulta Siesa justo antes y no envía si ya existe (creado por fuera de Rymel)', async () => {
    const { service, client, rows } = setup(
      [design(29, [element(3051, 'REF-A')])],
      {
        'REF-A': { state: 'EXISTS', item: '0600749', description: 'X' },
      },
    );

    await expect(service.register(29, 3051, 'ana')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(client.registerGeneralFinishedGood).not.toHaveBeenCalled();
    expect(rows).toHaveLength(0);
  });

  it('con datos incompletos: 400 sin llamar a Siesa', async () => {
    const { service, client } = setup([
      design(29, [element(3051, 'REF-A', { description: null })]),
    ]);

    await expect(service.register(29, 3051, 'ana')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(client.consecutive).not.toHaveBeenCalled();
  });

  it('elemento que no es del diseño: 404', async () => {
    const { service } = setup([design(29, [element(3051, 'REF-A')])]);
    await expect(service.register(29, 9999, 'ana')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('dos personas a la vez: la segunda recibe 409 de la API y queda enlazada al mismo id', async () => {
    const { service, rows, answer } = setup([
      design(29, [element(3051, 'REF-A')]),
    ]);
    answer({ outcome: 'LINKED', apiRecordId: 15 });

    const result = await service.register(29, 3051, 'luis');

    expect(result.item.siesa).toEqual({ state: 'PENDING', apiRecordId: 15 });
    expect(rows[0]).toMatchObject({
      outcome: SiesaRegistrationOutcome.LINKED,
      apiRecordId: 15,
    });
  });

  it('rechazo 400 de la API: queda en la bitácora y el elemento sigue disponible', async () => {
    const { service, rows, answer } = setup([
      design(29, [element(3051, 'REF-A')]),
    ]);
    answer({
      outcome: 'REJECTED',
      reason: 'VALIDATION',
      fieldErrors: [
        {
          field: 'descripcionCorta',
          label: 'Descripción corta (código de diseño)',
          messages: ['x'],
        },
      ],
      internalErrors: [],
    });

    const result = await service.register(29, 3051, 'ana');

    expect(result.outcome).toMatchObject({
      outcome: 'REJECTED',
      reason: 'VALIDATION',
    });
    expect(result.item.siesa.state).toBe('AVAILABLE');
    expect(rows[0].outcome).toBe(SiesaRegistrationOutcome.REJECTED);
  });

  it('sin respuesta: queda «por verificar», sin reenviar', async () => {
    const { service, client, rows, answer } = setup([
      design(29, [element(3051, 'REF-A')]),
    ]);
    answer({ outcome: 'UNKNOWN', reason: 'TIMEOUT', message: 'x' });

    const result = await service.register(29, 3051, 'ana');

    expect(result.item.siesa.state).toBe('UNVERIFIED');
    expect(rows[0].outcome).toBe(SiesaRegistrationOutcome.UNKNOWN);
    expect(client.registerGeneralFinishedGood).toHaveBeenCalledTimes(1);
  });

  it('avisa si el último envío se hizo desde otro diseño', async () => {
    const states: Record<string, SiesaItemState> = {};
    const shared = element(3051, 'REF-A');
    const { service, answer } = setup(
      [design(28, [shared]), design(29, [shared])],
      states,
    );
    answer({
      outcome: 'REGISTERED',
      apiRecordId: 15,
      status: 'Pendiente',
      warnings: [],
      duplicateFileWarning: false,
      noGeneralWarning: false,
      location: null,
    });
    await service.register(28, 3051, 'ana');
    states['REF-A'] = { state: 'PENDING', apiRecordId: 15 };

    const [item] = await service.preview(29);

    expect(item.fromOtherDesign).toBe(true);
    expect(item.lastRegistration).toMatchObject({
      designId: 28,
      apiRecordId: 15,
    });
    expect(item.canRegister).toBe(false);
  });
});

describe('SiesaGeneralService: actualizar estado', () => {
  it('Pendiente → Generado con su archivo, y luego el número de ítem', async () => {
    const states: Record<string, SiesaItemState> = {};
    const { service, client, rows, answer } = setup(
      [design(29, [element(3051, 'REF-A')])],
      states,
    );
    answer({
      outcome: 'REGISTERED',
      apiRecordId: 15,
      status: 'Pendiente',
      warnings: [],
      duplicateFileWarning: false,
      noGeneralWarning: false,
      location: null,
    });
    await service.register(29, 3051, 'ana');

    states['REF-A'] = {
      state: 'GENERATED',
      apiRecordId: 15,
      flatFile: '01_General_20261215_101600.txt',
    };
    client.generalFinishedGood.mockResolvedValueOnce({
      found: true,
      status: 'Generado',
      flatFile: '01_General_20261215_101600.txt',
      processedAt: '2026-12-15T10:16:00-05:00',
      reference: 'REF-A',
    });
    const generated = await service.refresh(29, 3051);
    expect(generated.siesa).toMatchObject({
      state: 'GENERATED',
      flatFile: '01_General_20261215_101600.txt',
    });
    expect(rows[0]).toMatchObject({
      status: 'Generado',
      flatFile: '01_General_20261215_101600.txt',
    });

    states['REF-A'] = {
      state: 'EXISTS',
      item: '0600812',
      description: 'TRAFO 3051',
    };
    client.generalFinishedGood.mockResolvedValueOnce({
      found: true,
      status: 'Generado',
      flatFile: 'x',
      processedAt: null,
      reference: 'REF-A',
    });
    const exists = await service.refresh(29, 3051);
    expect(exists.siesa).toMatchObject({ state: 'EXISTS', item: '0600812' });
    expect(rows[0].item).toBe('0600812');
  });

  it('«por verificar» se resuelve: si Siesa lo tiene pendiente, se enlaza', async () => {
    const states: Record<string, SiesaItemState> = {};
    const { service, client, rows, answer } = setup(
      [design(29, [element(3051, 'REF-A')])],
      states,
    );
    answer({ outcome: 'UNKNOWN', reason: 'TIMEOUT', message: 'x' });
    await service.register(29, 3051, 'ana');

    states['REF-A'] = { state: 'PENDING', apiRecordId: 21 };
    client.generalFinishedGood.mockResolvedValueOnce({
      found: true,
      status: 'Pendiente',
      flatFile: null,
      processedAt: null,
      reference: 'REF-A',
    });
    const item = await service.refresh(29, 3051);

    expect(item.siesa).toEqual({ state: 'PENDING', apiRecordId: 21 });
    expect(rows[0]).toMatchObject({
      outcome: SiesaRegistrationOutcome.LINKED,
      apiRecordId: 21,
    });
  });

  it('«por verificar» que no llegó: vuelve a estar disponible', async () => {
    const { service, answer } = setup([design(29, [element(3051, 'REF-A')])]);
    answer({ outcome: 'UNKNOWN', reason: 'NETWORK', message: 'x' });
    await service.register(29, 3051, 'ana');

    const item = await service.refresh(29, 3051);

    expect(item.siesa.state).toBe('AVAILABLE');
    expect(item.canRegister).toBe(true);
  });
});

describe('SiesaGeneralService: cancelar el General pendiente (guía v1.2, 6.7)', () => {
  const sent = async () => {
    const states: Record<string, SiesaItemState> = {};
    const ctx = setup([design(29, [element(3051, 'REF-A')])], states);
    ctx.answer({
      outcome: 'REGISTERED',
      apiRecordId: 12,
      status: 'Pendiente',
      warnings: [],
      duplicateFileWarning: false,
      noGeneralWarning: false,
      location: null,
    });
    await ctx.service.register(29, 3051, 'ana');
    states['REF-A'] = { state: 'PENDING', apiRecordId: 12 };
    return { ...ctx, states };
  };

  it('pendiente: se puede cancelar; 204 lo deja cancelado y disponible otra vez', async () => {
    const ctx = await sent();
    expect((await ctx.service.preview(29))[0].canCancel).toBe(true);
    ctx.client.cancelRecord.mockImplementationOnce(async () => {
      ctx.states['REF-A'] = AVAILABLE;
      return {
        outcome: { outcome: 'CANCELLED' },
        raw: { kind: 'response', status: 204, body: undefined },
      };
    });

    const result = await ctx.service.cancel(29, 3051, 'ana@rymel.com');

    expect(ctx.client.cancelRecord).toHaveBeenCalledWith(
      '/api/producto-terminado/general',
      12,
    );
    expect(result.outcome).toEqual({ outcome: 'CANCELLED' });
    expect(result.item.siesa).toEqual(AVAILABLE);
    expect(result.item.canRegister).toBe(true);
    expect(result.item.canCancel).toBe(false);
    expect(ctx.rows[0].status).toBe('Cancelado');
    expect(ctx.rows.at(-1)).toMatchObject({
      plan: 'GENERAL',
      outcome: SiesaRegistrationOutcome.CANCELLED,
      apiRecordId: 12,
      createdBy: 'ana@rymel.com',
    });
  });

  it('va de último: con Parámetros pendientes responde 409 sin llamar a la API', async () => {
    const ctx = await sent();
    await ctx.registrations.save({
      elementId: 3051,
      designId: 29,
      plan: 'PARAMETROS',
      outcome: SiesaRegistrationOutcome.REGISTERED,
      apiRecordId: 9,
      status: 'Pendiente',
    });
    await expect(ctx.service.cancel(29, 3051, 'ana')).rejects.toMatchObject({
      response: {
        message: 'El General se cancela de último. Cancela primero: Parámetros',
        pending: ['Parámetros'],
      },
    });
    expect(ctx.client.cancelRecord).not.toHaveBeenCalled();
  });

  it('Parámetros ya cancelados no bloquean', async () => {
    const ctx = await sent();
    await ctx.registrations.save({
      elementId: 3051,
      designId: 29,
      plan: 'PARAMETROS',
      outcome: SiesaRegistrationOutcome.CANCELLED,
      apiRecordId: 9,
      status: 'Cancelado',
    });
    ctx.client.cancelRecord.mockResolvedValueOnce({
      outcome: { outcome: 'CANCELLED' },
      raw: { kind: 'response', status: 204, body: undefined },
    });
    await expect(ctx.service.cancel(29, 3051, 'ana')).resolves.toBeDefined();
  });

  it('sin envío pendiente: 409', async () => {
    const ctx = setup([design(29, [element(3051, 'REF-A')])]);
    await expect(ctx.service.cancel(29, 3051, 'ana')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
