import {
  SiesaRawResponse,
  interpretCancel,
  interpretConsecutive,
  interpretRecord,
  interpretRegister,
} from '../../../src/modules/siesa/siesa-responses';

/**
 * Textos reales de la API de planos Siesa: los de las guías v1.0 y v1.1 y los
 * de las pruebas del 2026-12-13 y del 2026-12-28
 * (`Rymel/pruebas-api-siesa/resultados-2026-12-13.json` y `traza-2026-12-28.jsonl`).
 * Si Harry cambia la redacción, estas pruebas deben fallar.
 */
const response = (
  status: number,
  body: unknown,
  location?: string,
): SiesaRawResponse => ({
  kind: 'response',
  status,
  body,
  location,
});
const problem = (
  status: number,
  title: string,
  detail: string | null,
  errors?: object,
) =>
  response(status, {
    type: 'https://tools.ietf.org/html/rfc9110',
    title,
    status,
    detail,
    errors,
  });

const REF = 'PRUEBA-CLAUDE-PT-20261213';

describe('Consecutivo: estado de una referencia en Siesa', () => {
  it('200: el ítem ya existe en Siesa (también si se creó por fuera de Rymel)', () => {
    expect(
      interpretConsecutive(
        response(200, {
          referencia: 'FANTASMA PRUEBA',
          item: '0501042',
          descripcion: 'FANTASMA PRUEBA',
        }),
      ),
    ).toEqual({
      state: 'EXISTS',
      item: '0501042',
      description: 'FANTASMA PRUEBA',
    });
  });

  it('404 sin plano General registrado: se puede matricular', () => {
    expect(
      interpretConsecutive(
        problem(
          404,
          'La referencia no existe en Siesa',
          "La referencia 'PRUEBA CLAUDE NO EXISTE 20261213' no existe en Siesa y no tiene un plano General registrado en esta API.",
        ),
      ),
    ).toEqual({ state: 'AVAILABLE' });
  });

  it('404 con el General pendiente de generarse: trae el id', () => {
    expect(
      interpretConsecutive(
        problem(
          404,
          'La referencia no existe en Siesa',
          `La referencia '${REF}' aún no existe en Siesa. Su plano General (id 8) está pendiente de generarse.`,
        ),
      ),
    ).toEqual({ state: 'PENDING', apiRecordId: 8 });
  });

  it('404 con el General ya en un archivo plano: trae el id y el archivo', () => {
    expect(
      interpretConsecutive(
        problem(
          404,
          'La referencia no existe en Siesa',
          "La referencia 'REF-1' aún no existe en Siesa. Su plano General (id 15) ya se generó en el archivo 01_General_20261203_101600.txt; el número de ítem estará disponible cuando ese archivo se cargue en Siesa.",
        ),
      ),
    ).toEqual({
      state: 'GENERATED',
      apiRecordId: 15,
      flatFile: '01_General_20261203_101600.txt',
    });
  });

  it('una referencia que contiene «pendiente» o «(id 5)» no confunde la lectura', () => {
    expect(
      interpretConsecutive(
        problem(
          404,
          'La referencia no existe en Siesa',
          "La referencia 'X pendiente de generarse (id 5)' no existe en Siesa y no tiene un plano General registrado en esta API.",
        ),
      ),
    ).toEqual({ state: 'AVAILABLE' });
  });

  it('404 con un texto desconocido: no se matricula', () => {
    expect(
      interpretConsecutive(
        problem(404, 'Not Found', 'Algo distinto que la API empezó a decir'),
      ),
    ).toMatchObject({ state: 'UNREACHABLE', reason: 'UNRECOGNIZED' });
  });

  it('400: referencia vacía o de más de 40', () => {
    expect(
      interpretConsecutive(
        problem(400, 'Los datos enviados no son válidos.', null, {
          referencia: ['El campo referencia admite máximo 40 caracteres.'],
        }),
      ),
    ).toEqual({
      state: 'INVALID',
      message: 'El campo referencia admite máximo 40 caracteres.',
    });
  });

  it('503: no se pudo consultar Siesa', () => {
    expect(
      interpretConsecutive(problem(503, 'Service Unavailable', null)),
    ).toMatchObject({
      state: 'UNREACHABLE',
      reason: 'SIESA_UNAVAILABLE',
    });
  });

  it('sin respuesta (tiempo agotado, red, sin configurar)', () => {
    for (const reason of ['TIMEOUT', 'NETWORK', 'NOT_CONFIGURED'] as const) {
      expect(
        interpretConsecutive({ kind: 'network', reason, message: 'x' }),
      ).toEqual({
        state: 'UNREACHABLE',
        reason,
        message: 'x',
      });
    }
  });
});

describe('Registro del General de producto terminado', () => {
  const created = (advertencias: string[] = []) =>
    response(
      201,
      {
        id: 8,
        categoria: 'ProductoTerminado',
        estado: 'Pendiente',
        referencia: REF,
        advertencias,
      },
      'https://rymelapisiesa.kompasslabs.com/api/producto-terminado/general/8',
    );

  it('201: registrado, con el id y la ruta de consulta', () => {
    expect(interpretRegister(created())).toEqual({
      outcome: 'REGISTERED',
      apiRecordId: 8,
      status: 'Pendiente',
      warnings: [],
      duplicateFileWarning: false,
      noGeneralWarning: false,
      location:
        'https://rymelapisiesa.kompasslabs.com/api/producto-terminado/general/8',
    });
  });

  it('201 con advertencias: las conserva y marca la de archivo duplicado', () => {
    const outcome = interpretRegister(
      created([
        'Ya se había generado antes un plano General para esta referencia; avise a Rymel para que no cargue ambos archivos.',
      ]),
    );
    expect(outcome).toMatchObject({
      outcome: 'REGISTERED',
      duplicateFileWarning: true,
    });
    expect(outcome.outcome === 'REGISTERED' && outcome.warnings).toHaveLength(
      1,
    );
  });

  it('201 con otra advertencia: no la marca como duplicado', () => {
    expect(
      interpretRegister(
        created([
          'El plano no es General y no hay un General registrado en la API.',
        ]),
      ),
    ).toMatchObject({ outcome: 'REGISTERED', duplicateFileWarning: false });
  });

  it('400: errores por campo con el nombre de Rymel', () => {
    expect(
      interpretRegister(
        problem(400, 'Los datos enviados no son válidos.', null, {
          descripcionCorta: [
            'El campo DescripcionCorta admite máximo 20 caracteres.',
          ],
          configSerial: ['El campo ConfigSerial es obligatorio.'],
        }),
      ),
    ).toEqual({
      outcome: 'REJECTED',
      reason: 'VALIDATION',
      fieldErrors: [
        {
          field: 'descripcionCorta',
          label: 'Descripción corta (código de diseño)',
          messages: ['El campo DescripcionCorta admite máximo 20 caracteres.'],
        },
        {
          field: 'configSerial',
          label: 'Configuración de serial',
          messages: ['El campo ConfigSerial es obligatorio.'],
        },
      ],
      internalErrors: [],
    });
  });

  it('400 con claves `$` o `request`: es un error interno de Rymel', () => {
    const outcome = interpretRegister(
      problem(400, 'Los datos enviados no son válidos.', null, {
        request: ['The request field is required.'],
        $: [
          'Expected start of a property name or value, but instead reached end of data.',
        ],
      }),
    );
    expect(outcome).toMatchObject({
      outcome: 'REJECTED',
      reason: 'VALIDATION',
      fieldErrors: [],
    });
    expect(
      outcome.outcome === 'REJECTED' &&
        'internalErrors' in outcome &&
        outcome.internalErrors,
    ).toHaveLength(2);
  });

  it('409: la referencia está registrada con otro tipo de ítem', () => {
    expect(
      interpretRegister(
        problem(
          409,
          'Conflicto con un plano ya registrado',
          `La referencia '${REF}' ya está registrada como ProductoTerminado. Una referencia pertenece a un solo tipo de ítem: use los servicios de esa categoría.`,
        ),
      ),
    ).toMatchObject({
      outcome: 'REJECTED',
      reason: 'OTHER_CATEGORY',
      category: 'ProductoTerminado',
    });
  });

  it('409: ya había un General pendiente, se enlaza a ese id', () => {
    expect(
      interpretRegister(
        problem(
          409,
          'Conflicto con un plano ya registrado',
          `Ya existe un plano General pendiente (id 8) para la referencia '${REF}'. Espere a que se genere el archivo antes de enviar otro para la misma referencia.`,
        ),
      ),
    ).toEqual({ outcome: 'LINKED', apiRecordId: 8 });
  });

  it('409 con un texto desconocido: conflicto sin enlazar', () => {
    expect(
      interpretRegister(problem(409, 'Conflicto', 'Otra cosa')),
    ).toMatchObject({
      outcome: 'REJECTED',
      reason: 'CONFLICT',
    });
  });

  it('sin respuesta o 5xx: no se sabe si llegó', () => {
    expect(
      interpretRegister({ kind: 'network', reason: 'TIMEOUT', message: 'x' }),
    ).toMatchObject({
      outcome: 'UNKNOWN',
      reason: 'TIMEOUT',
    });
    expect(interpretRegister(problem(502, 'Bad Gateway', null))).toMatchObject({
      outcome: 'UNKNOWN',
      reason: 'SERVER_ERROR',
    });
  });
});

describe('Consulta de un registro', () => {
  it('200 Pendiente y Generado', () => {
    expect(
      interpretRecord(
        response(200, {
          id: 8,
          estado: 'Pendiente',
          archivoPlano: null,
          fechaProcesado: null,
          referencia: REF,
        }),
      ),
    ).toEqual({
      found: true,
      status: 'Pendiente',
      flatFile: null,
      processedAt: null,
      reference: REF,
    });
    expect(
      interpretRecord(
        response(200, {
          id: 3,
          estado: 'Generado',
          archivoPlano: '01_General_20261203_063951.txt',
          fechaProcesado: '2026-12-03T06:39:51.2426077-05:00',
          referencia: '1-10-13200-240-AU-B-NTCDL2CEO-CO-PRUE2',
        }),
      ),
    ).toMatchObject({
      found: true,
      status: 'Generado',
      flatFile: '01_General_20261203_063951.txt',
    });
  });

  it('404: el id no existe; sin respuesta: no se sabe', () => {
    expect(interpretRecord(problem(404, 'Not Found', null))).toEqual({
      found: false,
      unreachable: false,
    });
    expect(
      interpretRecord({ kind: 'network', reason: 'NETWORK', message: 'x' }),
    ).toMatchObject({
      found: false,
      unreachable: true,
    });
  });
});

describe('Registro de otros planos (change siesa-item-plans)', () => {
  const PARAMS = {
    referencia: 'Referencia SAP',
    unidadVenta: 'Unidad de venta',
    criterios: 'Criterios',
  };

  it('409 de un plano pendiente que no es el General: se enlaza', () => {
    expect(
      interpretRegister(
        problem(
          409,
          'Conflicto con un plano ya registrado',
          "Ya existe un plano Parametros pendiente (id 21) para la referencia 'X'.",
        ),
        PARAMS,
      ),
    ).toEqual({ outcome: 'LINKED', apiRecordId: 21 });
  });

  it('409 real de Parámetros pendiente (API, 2026-12-16): «plano de Parámetros»', () => {
    expect(
      interpretRegister(
        problem(
          409,
          'Conflicto con un plano ya registrado',
          "Ya existe un plano de Parámetros pendiente (id 8) para la referencia '1-25-220-120-CV-CT-NTCA-CO-ST'. Espere a que se genere el archivo antes de enviar otro para la misma referencia.",
        ),
        PARAMS,
      ),
    ).toEqual({ outcome: 'LINKED', apiRecordId: 8 });
  });

  it('errores por campo con las etiquetas del plano, también los de una posición de la lista', () => {
    expect(
      interpretRegister(
        problem(400, 'Los datos enviados no son válidos.', null, {
          unidadVenta: ['El campo UnidadVenta es obligatorio.'],
          'criterios[1].mayor': ['El campo Mayor admite máximo 4 caracteres.'],
        }),
        PARAMS,
      ),
    ).toMatchObject({
      fieldErrors: [
        { field: 'unidadVenta', label: 'Unidad de venta' },
        { field: 'criterios', label: 'Criterios' },
      ],
      internalErrors: [],
    });
  });

  it('marca la advertencia de plano sin General (8.1)', () => {
    expect(
      interpretRegister(
        response(201, {
          id: 21,
          estado: 'Pendiente',
          advertencias: [
            'El plano no es General y no hay un General registrado en la API para esa referencia: el ítem debe existir ya en Siesa.',
          ],
        }),
        PARAMS,
      ),
    ).toMatchObject({
      outcome: 'REGISTERED',
      noGeneralWarning: true,
      duplicateFileWarning: false,
    });
  });
});

describe('Textos reales de la guía v1.1 (prueba del 2026-12-28)', () => {
  const REF_V11 = '1-25-220-120-CV-CT-NTCA-CO-PR1228A';

  it('consecutivo 404 del 3051, pendiente desde el 14/12', () => {
    expect(
      interpretConsecutive(
        problem(
          404,
          'La referencia no existe en Siesa',
          "La referencia '1-25-220-120-CV-CT-NTCA-CO-ST' aún no existe en Siesa. Su plano General (id 11) está pendiente de generarse.",
        ),
      ),
    ).toEqual({ state: 'PENDING', apiRecordId: 11 });
  });

  it('409 por reenviar un General pendiente: se enlaza', () => {
    expect(
      interpretRegister(
        problem(
          409,
          'Conflicto con un plano ya registrado',
          `Ya existe un plano General pendiente (id 12) para la referencia '${REF_V11}'. Espere a que se genere el archivo antes de enviar otro para la misma referencia.`,
        ),
      ),
    ).toEqual({ outcome: 'LINKED', apiRecordId: 12 });
  });

  it('201 del General sin unidadInventario: la API completa UND y queda Pendiente', () => {
    const outcome = interpretRegister(
      response(
        201,
        {
          id: 12,
          categoria: 'ProductoTerminado',
          referencia: REF_V11,
          unidadInventario: 'UND',
          unidadOrden: 'UND',
          estado: 'Pendiente',
          fechaProcesado: null,
          archivoPlano: null,
          advertencias: [],
        },
        'https://rymelapisiesa.kompasslabs.com/api/producto-terminado/general/12',
      ),
    );
    expect(outcome).toMatchObject({ outcome: 'REGISTERED', apiRecordId: 12 });
  });

  it('400 de tipo (plan como número): trae `request` y `$.…`, es un error interno', () => {
    const outcome = interpretRegister(
      problem(400, 'Los datos enviados no son válidos.', null, {
        request: ['The request field is required.'],
        '$.criterios[0].plan': [
          'The JSON value could not be converted to System.String. Path: $.criterios[0].plan | LineNumber: 0 | BytePositionInLine: 61.',
        ],
      }),
    );
    expect(outcome.outcome).toBe('REJECTED');
  });
});

describe('interpretCancel (guía v1.2, 6.7 y 10.8)', () => {
  const res = (status: number, body?: unknown) =>
    ({ kind: 'response', status, body }) as const;

  it('204: cancelado', () => {
    expect(interpretCancel(res(204))).toEqual({ outcome: 'CANCELLED' });
  });

  it('404: la API ya no lo tiene', () => {
    expect(interpretCancel(res(404)).outcome).toBe('NOT_FOUND');
  });

  it('409 del General con otros planos pendientes (texto real de la guía 10.8)', () => {
    const detail =
      "El plano General (id 12) se cancela de último: la referencia 'REF-1' todavía tiene pendientes Parámetros (id 9). Cancélelos primero.";
    expect(
      interpretCancel(
        res(409, {
          title: 'Conflicto con un plano ya registrado',
          status: 409,
          detail,
        }),
      ),
    ).toEqual({ outcome: 'PENDING_PLANS', message: detail });
  });

  it('409 ya generado: trae el archivo', () => {
    expect(
      interpretCancel(
        res(409, {
          detail:
            'El registro ya se generó en el archivo 04_DescTecnicas_20261229_101500.txt y no se puede cancelar.',
        }),
      ),
    ).toMatchObject({
      outcome: 'GENERATED',
      flatFile: '04_DescTecnicas_20261229_101500.txt',
    });
  });

  it('una referencia con «generado» entre comillas no cambia la lectura', () => {
    expect(
      interpretCancel(res(409, { detail: "Conflicto con 'REF-generado'." }))
        .outcome,
    ).toBe('CONFLICT');
  });

  it('sin respuesta o 5xx: no se sabe', () => {
    expect(
      interpretCancel({ kind: 'network', reason: 'TIMEOUT', message: 'm' }),
    ).toEqual({ outcome: 'UNKNOWN', reason: 'TIMEOUT', message: 'm' });
    expect(interpretCancel(res(500)).outcome).toBe('UNKNOWN');
  });
});
