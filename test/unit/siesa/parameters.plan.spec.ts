import { ParametersPlan } from '../../../src/modules/siesa/parameters.plan';
import { Design } from '../../../src/modules/design/entities/design.entity';
import { Element } from '../../../src/modules/element/entities/element.entity';

/** Spec `siesa-plan-data`: «Datos de Parámetros» y reglas de la guía. */
const plan = new ParametersPlan();
const build = (sapReference: string | null) =>
  plan.build({} as Design, { id: 3051, sapReference } as Element);

describe('Parámetros de producto terminado', () => {
  it('elemento 3051: referencia SAP, UND y RCAL, sin unidadInventario, item ni reemplaza', () => {
    const built = build('1-25-220-120-CV-CT-NTCA-CO-ST');
    expect(built.body).toEqual({
      referencia: '1-25-220-120-CV-CT-NTCA-CO-ST',
      unidadVenta: 'UND',
      bodegaAsignacion: 'RCAL',
    });
    expect(built.rows.map((row) => [row.label, row.value, row.origin])).toEqual(
      [
        ['Referencia SAP', '1-25-220-120-CV-CT-NTCA-CO-ST', 'Referencia SAP'],
        ['Unidad de venta', 'UND', 'Fijo'],
        ['Bodega de asignación', 'RCAL', 'Fijo'],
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
});
