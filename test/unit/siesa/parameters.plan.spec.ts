import { ParametersPlan } from '../../../src/modules/siesa/parameters.plan';
import { Design } from '../../../src/modules/design/entities/design.entity';
import { Element } from '../../../src/modules/element/entities/element.entity';

/** Spec `siesa-plan-data`: «Datos de Parámetros» y reglas de la guía. */
const plan = new ParametersPlan();
const TRAFO = {
  name: 'Transformador',
  siesaWarehouse: 'RCAL',
  siesaSalesUnit: null,
};
const build = (
  sapReference: string | null,
  type: Record<string, unknown> | null = TRAFO,
) =>
  plan.build(
    {} as Design,
    {
      id: 3051,
      sapReference,
      subType: type ? { type } : undefined,
    } as unknown as Element,
  );

describe('Parámetros de producto terminado', () => {
  it('elemento 3051 (guía v1.1): referencia SAP y la bodega del tipo; la unidad de venta la pone la API y no se envía', () => {
    const built = build('1-25-220-120-CV-CT-NTCA-CO-ST');
    expect(built.body).toEqual({
      referencia: '1-25-220-120-CV-CT-NTCA-CO-ST',
      bodegaAsignacion: 'RCAL',
    });
    expect(built.rows.map((row) => [row.label, row.value, row.origin])).toEqual(
      [
        ['Referencia SAP', '1-25-220-120-CV-CT-NTCA-CO-ST', 'Referencia SAP'],
        ['Unidad de venta', 'UND', 'Lo pone la API'],
        ['Bodega de asignación', 'RCAL', 'Tipo'],
      ],
    );
    expect(built.reference).toBe('1-25-220-120-CV-CT-NTCA-CO-ST');
  });

  it('ruta y etiquetas del plano', () => {
    expect(plan).toMatchObject({
      key: 'PARAMETROS',
      slug: 'parametros',
      apiPath: '/api/producto-terminado/parametros',
    });
    expect(plan.fieldLabels.unidadVenta).toBe('Unidad de venta');
  });

  it('sin referencia SAP: no hay cuerpo y la fila dice cómo resolverlo', () => {
    const built = build('  ');
    expect(built.body).toBeNull();
    expect(built.rows[0].problem).toBe(
      'El elemento no tiene referencia SAP: revísalo en la norma',
    );
  });

  it('referencia de más de 40 o con un carácter no permitido', () => {
    expect(build('R'.repeat(41)).rows[0].problem).toBe(
      'Tiene 41 caracteres y Siesa admite 40',
    );
    expect(build('REF 🚀').rows[0].problem).toMatch(/carácter «🚀»/);
    expect(build('R'.repeat(40)).body).not.toBeNull();
  });

  it('la bodega sale del tipo; sin bodega se bloquea y dice dónde configurarla', () => {
    expect(build('REF', { ...TRAFO, siesaWarehouse: 'RPLT' }).body).toEqual({
      referencia: 'REF',
      bodegaAsignacion: 'RPLT',
    });
    const built = build('REF', { ...TRAFO, siesaWarehouse: null });
    expect(built.body).toBeNull();
    expect(built.rows[2].problem).toBe(
      'Configura la bodega de asignación del tipo Transformador en el admin',
    );
  });

  it('con unidad de venta en el tipo se envía con origen «Tipo»', () => {
    const built = build('REF', { ...TRAFO, siesaSalesUnit: 'KG' });
    expect(built.body).toEqual({
      referencia: 'REF',
      unidadVenta: 'KG',
      bodegaAsignacion: 'RCAL',
    });
    expect(built.rows[1]).toMatchObject({ value: 'KG', origin: 'Tipo' });
  });
});
