import { HttpService } from '@nestjs/axios';
import { of, throwError } from 'rxjs';
import {
  QUERY_TIMEOUT_MS,
  REGISTER_TIMEOUT_MS,
  SiesaPlansClient,
} from '../../../src/modules/siesa/siesa-plans.client';

/** El cliente con la API simulada: nunca llama a la real. */
describe('SiesaPlansClient', () => {
  const ORIGINAL = process.env.SIESA_API_URL;
  let request: jest.Mock;
  let client: SiesaPlansClient;

  beforeEach(() => {
    process.env.SIESA_API_URL = 'https://siesa.example/';
    request = jest.fn();
    client = new SiesaPlansClient({ request } as unknown as HttpService);
  });
  afterAll(() => {
    process.env.SIESA_API_URL = ORIGINAL;
  });

  const payload = {
    referencia: '1-25-220-120-CV-CT-NTCA-CO-ST',
    descripcion: 'TRAFO 1F 25KVA 220/120 CT ST',
    descripcionCorta: '1DAA2612-CO CV',
    tipoInventario: 'INV1430',
    unidadInventario: 'UND',
    configSerial: '1',
  };

  it('consulta el consecutivo con la referencia codificada y el tiempo límite corto', async () => {
    request.mockReturnValue(
      of({
        status: 200,
        data: { item: '0501042', descripcion: 'X' },
        headers: {},
      }),
    );

    await expect(client.consecutive('FANTASMA PRUEBA')).resolves.toMatchObject({
      state: 'EXISTS',
    });

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'GET',
        url: 'https://siesa.example/api/items/consecutivo?referencia=FANTASMA%20PRUEBA',
        timeout: QUERY_TIMEOUT_MS,
      }),
    );
    expect(request.mock.calls[0][0].validateStatus(409)).toBe(true);
  });

  it('registra el General con los seis campos, sin item ni reemplaza', async () => {
    request.mockReturnValue(
      of({
        status: 201,
        data: { id: 15, estado: 'Pendiente', advertencias: [] },
        headers: { location: '/api/producto-terminado/general/15' },
      }),
    );

    const { outcome } = await client.registerGeneralFinishedGood(payload);

    expect(outcome).toMatchObject({ outcome: 'REGISTERED', apiRecordId: 15 });
    const sent = request.mock.calls[0][0];
    expect(sent).toMatchObject({
      method: 'POST',
      url: 'https://siesa.example/api/producto-terminado/general',
      timeout: REGISTER_TIMEOUT_MS,
      data: payload,
    });
    expect(sent.data).not.toHaveProperty('item');
    expect(sent.data).not.toHaveProperty('reemplaza');
  });

  it('un 409 no lanza: se interpreta', async () => {
    request.mockReturnValue(
      of({
        status: 409,
        data: {
          detail:
            "Ya existe un plano General pendiente (id 15) para la referencia 'X'.",
        },
        headers: {},
      }),
    );

    await expect(
      client.registerGeneralFinishedGood(payload),
    ).resolves.toMatchObject({
      outcome: { outcome: 'LINKED', apiRecordId: 15 },
    });
  });

  it('tiempo agotado y error de red: «no se sabe»', async () => {
    request.mockReturnValueOnce(
      throwError(() => ({ code: 'ECONNABORTED', message: 'timeout' })),
    );
    request.mockReturnValueOnce(
      throwError(() => ({ code: 'ECONNREFUSED', message: 'refused' })),
    );

    await expect(
      client.registerGeneralFinishedGood(payload),
    ).resolves.toMatchObject({
      outcome: { outcome: 'UNKNOWN', reason: 'TIMEOUT' },
    });
    await expect(client.consecutive('X')).resolves.toMatchObject({
      state: 'UNREACHABLE',
      reason: 'NETWORK',
    });
  });

  it('sin SIESA_API_URL no llama a nada', async () => {
    delete process.env.SIESA_API_URL;

    await expect(client.consecutive('X')).resolves.toMatchObject({
      state: 'UNREACHABLE',
      reason: 'NOT_CONFIGURED',
    });
    await expect(
      client.registerGeneralFinishedGood(payload),
    ).resolves.toMatchObject({
      outcome: { outcome: 'UNKNOWN', reason: 'NOT_CONFIGURED' },
    });
    expect(request).not.toHaveBeenCalled();
  });

  it('consulta un registro por id', async () => {
    request.mockReturnValue(
      of({
        status: 200,
        data: { estado: 'Generado', archivoPlano: '01_General_x.txt' },
        headers: {},
      }),
    );

    await expect(client.generalFinishedGood(15)).resolves.toMatchObject({
      found: true,
      status: 'Generado',
      flatFile: '01_General_x.txt',
    });
    expect(request.mock.calls[0][0].url).toBe(
      'https://siesa.example/api/producto-terminado/general/15',
    );
  });

  it('cancela un registro con DELETE en la ruta del plano y su id (guía v1.2, 6.7)', async () => {
    request.mockReturnValue(of({ status: 204, data: '', headers: {} }));

    await expect(
      client.cancelRecord('/api/producto-terminado/criterios', 9),
    ).resolves.toMatchObject({ outcome: { outcome: 'CANCELLED' } });
    expect(request.mock.calls[0][0]).toMatchObject({
      method: 'DELETE',
      url: 'https://siesa.example/api/producto-terminado/criterios/9',
    });
  });
});
