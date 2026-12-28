import {
  firstInvalidChar,
  generalFields,
  generalPayload,
  GeneralSource,
} from '../../../src/modules/siesa/general-finished-good';

/** Elemento 3051 del diseño 29, con el Transformador configurado. */
const source = (overrides: Partial<GeneralSource> = {}): GeneralSource => ({
  designCode: '1DAA2612-CO CV',
  reference: '1-25-220-120-CV-CT-NTCA-CO-ST',
  description: 'TRAFO 1F 25KVA 220/120 CT ST',
  typeName: 'Transformador',
  siesaInventoryType: 'INV1430',
  siesaInventoryUnit: 'UND',
  siesaSerialConfig: '1',
  siesaOrderUnit: null,
  siesaTaxGroup: null,
  ...overrides,
});
const problemOf = (overrides: Partial<GeneralSource>, field: string) =>
  generalFields(source(overrides)).find((row) => row.field === field)?.problem;

describe('General de producto terminado', () => {
  it('elemento completo: exactamente los seis campos, sin item ni reemplaza', () => {
    expect(generalPayload(generalFields(source()))).toEqual({
      referencia: '1-25-220-120-CV-CT-NTCA-CO-ST',
      descripcion: 'TRAFO 1F 25KVA 220/120 CT ST',
      descripcionCorta: '1DAA2612-CO CV',
      tipoInventario: 'INV1430',
      unidadInventario: 'UND',
      configSerial: '1',
    });
  });

  it('cada campo dice de dónde sale', () => {
    expect(
      generalFields(source()).map((row) => [row.field, row.origin]),
    ).toEqual([
      ['referencia', 'NORMA'],
      ['descripcion', 'NORMA'],
      ['descripcionCorta', 'DISEÑO'],
      ['tipoInventario', 'TIPO'],
      ['unidadInventario', 'TIPO'],
      ['unidadOrden', 'API'],
      ['configSerial', 'TIPO'],
      ['grupoImpositivo', 'API'],
    ]);
  });

  it('valores fijos opcionales del tipo: vacíos los pone la API; con dato se envían', () => {
    const empty = generalFields(source());
    expect(empty.find((row) => row.field === 'unidadOrden')).toMatchObject({
      value: 'UND',
      origin: 'API',
      problem: null,
    });
    expect(empty.find((row) => row.field === 'grupoImpositivo')).toMatchObject({
      value: '0001',
      origin: 'API',
      problem: null,
    });

    const set = generalFields(
      source({ siesaOrderUnit: 'KG', siesaTaxGroup: '0048' }),
    );
    expect(generalPayload(set)).toMatchObject({
      unidadOrden: 'KG',
      grupoImpositivo: '0048',
    });
    expect(
      generalFields(source({ siesaTaxGroup: '00480' })).find(
        (row) => row.field === 'grupoImpositivo',
      )?.problem,
    ).toBe('Tiene 5 caracteres y Siesa admite 4');
  });

  it('sin unidad de orden, la vista previa muestra la unidad de inventario del tipo', () => {
    expect(
      generalFields(source({ siesaInventoryUnit: 'KG' })).find(
        (row) => row.field === 'unidadOrden',
      )?.value,
    ).toBe('KG');
  });

  it('guía v1.1: tipo sin unidad de inventario, no bloquea y no se envía (la API pone UND)', () => {
    const fields = generalFields(source({ siesaInventoryUnit: '  ' }));
    expect(
      fields.find((row) => row.field === 'unidadInventario'),
    ).toMatchObject({ value: 'UND', origin: 'API', problem: null });
    expect(generalPayload(fields)).toEqual({
      referencia: '1-25-220-120-CV-CT-NTCA-CO-ST',
      descripcion: 'TRAFO 1F 25KVA 220/120 CT ST',
      descripcionCorta: '1DAA2612-CO CV',
      tipoInventario: 'INV1430',
      configSerial: '1',
    });
  });

  it('guía v1.1: si el tipo tiene unidad de inventario, se envía la del tipo', () => {
    expect(
      generalPayload(generalFields(source({ siesaInventoryUnit: 'KIT' }))),
    ).toMatchObject({ unidadInventario: 'KIT' });
  });

  it('tipo sin tipo de inventario: dice dónde configurarlo y no arma el General', () => {
    const fields = generalFields(source({ siesaInventoryType: null }));
    expect(fields.find((row) => row.field === 'tipoInventario')?.problem).toBe(
      'Configura el tipo de inventario del tipo Transformador en el admin',
    );
    expect(generalPayload(fields)).toBeNull();
  });

  it('faltantes de la norma y del diseño', () => {
    expect(problemOf({ reference: '  ' }, 'referencia')).toMatch(
      /no tiene referencia SAP/,
    );
    expect(problemOf({ description: null }, 'descripcion')).toMatch(
      /no tiene descripción/,
    );
    expect(problemOf({ designCode: null }, 'descripcionCorta')).toMatch(
      /no tiene código de diseño/,
    );
  });

  it('código de diseño provisional', () => {
    expect(
      problemOf({ designCode: 'DESIGN_1769136541805' }, 'descripcionCorta'),
    ).toBe('El diseño tiene un código provisional: genera su código de diseño');
  });

  it('largos máximos de Siesa', () => {
    expect(problemOf({ reference: 'R'.repeat(41) }, 'referencia')).toBe(
      'Tiene 41 caracteres y Siesa admite 40',
    );
    expect(problemOf({ designCode: 'C'.repeat(21) }, 'descripcionCorta')).toBe(
      'Tiene 21 caracteres y Siesa admite 20',
    );
    expect(problemOf({ reference: 'R'.repeat(40) }, 'referencia')).toBeNull();
  });

  it('caracteres fuera de Windows-1252', () => {
    expect(problemOf({ description: 'TRAFO 🚀' }, 'descripcion')).toMatch(
      /carácter «🚀»/,
    );
    expect(firstInvalidChar('Descripción ± 2,5% ° ñ € “x”')).toBeNull();
    expect(firstInvalidChar('a\tb')).toBe('\t');
    expect(firstInvalidChar('Ж')).toBe('Ж');
  });

  it('recorta espacios al borde', () => {
    expect(
      generalFields(source({ siesaInventoryUnit: ' UND ' }))[4].value,
    ).toBe('UND');
  });
});
