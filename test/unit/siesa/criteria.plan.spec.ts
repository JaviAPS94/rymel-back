import { CriteriaPlan } from '../../../src/modules/siesa/criteria.plan';
import { SiesaCriteriaService } from '../../../src/modules/siesa/criteria/siesa-criteria.service';
import {
  CriterionSource,
  SiesaCriterionPlan,
} from '../../../src/modules/siesa/criteria/siesa-criterion.entities';
import { Design } from '../../../src/modules/design/entities/design.entity';
import { Element } from '../../../src/modules/element/entities/element.entity';

/** Spec `siesa-plan-data`: «Datos de Criterios». */
const plan = (
  id: number,
  code: string,
  description: string,
  source: CriterionSource,
  extra: Partial<SiesaCriterionPlan> = {},
  equivalences: [string, string][] = [],
) =>
  ({
    id,
    plan: code,
    description,
    source,
    fixedMajor: null,
    fieldKey: null,
    equivalences: equivalences.map(([sourceValue, major], i) => ({
      id: i + 1,
      planId: id,
      sourceValue,
      major,
    })),
    ...extra,
  }) as SiesaCriterionPlan;

const CATALOG = [
  plan(1, '01', 'Clase de ítem', CriterionSource.FIXED, { fixedMajor: 'PM' }),
  plan(
    2,
    '08',
    'Tipo de transformador de distribución',
    CriterionSource.SUBTYPE_CODE,
    {},
    [['CV', 'CV']],
  ),
  plan(
    3,
    '09',
    'Número de fases del TD',
    CriterionSource.ELEMENT_FIELD,
    { fieldKey: 'phases' },
    [
      ['1', '1F'],
      ['3', '3F'],
    ],
  ),
  plan(
    4,
    '11',
    'Voltajes primarios del TD',
    CriterionSource.ELEMENT_FIELD,
    { fieldKey: 'primaryVoltage' },
    [['13200', '13.8']],
  ),
];

const service = (plans: SiesaCriterionPlan[]) =>
  ({
    plansOf: jest.fn(async () => plans),
    fieldsOf: jest.fn(async () => [
      { key: 'phases', label: 'Fases' },
      { key: 'primaryVoltage', label: 'Voltaje Primario [V]' },
    ]),
  }) as unknown as SiesaCriteriaService;

const element = (primaryVoltage: string, phases = '1') =>
  ({
    id: 3051,
    sapReference: '1-25-13200-120-CV-CT-NTCA-CO-ST',
    values: JSON.stringify([
      { key: 'phases', value: phases },
      { key: 'primaryVoltage', value: primaryVoltage },
    ]),
    subType: { code: 'CV', type: { id: 1002, name: 'Transformador' } },
  }) as unknown as Element;

const build = (plans: SiesaCriterionPlan[], el: Element) =>
  new CriteriaPlan(service(plans)).build({} as Design, el);

describe('Criterios de producto terminado', () => {
  it('un criterio por plan, en orden, con el mayor fijo o por equivalencia; plan como texto con ceros', async () => {
    const built = await build(CATALOG, element('13200'));
    expect(built.body).toEqual({
      referencia: '1-25-13200-120-CV-CT-NTCA-CO-ST',
      criterios: [
        { plan: '01', mayor: 'PM' },
        { plan: '08', mayor: 'CV' },
        { plan: '09', mayor: '1F' },
        { plan: '11', mayor: '13.8' },
      ],
    });
    expect(
      built.rows.slice(1).map((row) => [row.label, row.value, row.origin]),
    ).toEqual([
      ['01 · Clase de ítem', 'PM', 'Fijo'],
      [
        '08 · Tipo de transformador de distribución',
        'CV',
        'Código del subtipo: CV',
      ],
      ['09 · Número de fases del TD', '1F', 'Fases: 1'],
      ['11 · Voltajes primarios del TD', '13.8', 'Voltaje Primario [V]: 13200'],
    ]);
  });

  it('valor directo: envía el valor del elemento tal cual, sin equivalencias', async () => {
    const direct = plan(
      5,
      '12',
      'Voltajes secundarios del TD',
      CriterionSource.ELEMENT_FIELD,
      { fieldKey: 'primaryVoltage', directValue: true },
    );
    const built = await build([direct], element('120'));
    expect(built.body).toEqual({
      referencia: '1-25-13200-120-CV-CT-NTCA-CO-ST',
      criterios: [{ plan: '12', mayor: '120' }],
    });
    expect(built.rows[1]).toMatchObject({
      value: '120',
      origin: 'Voltaje Primario [V]: 120 (valor directo)',
      problem: null,
    });
  });

  it('valor directo de más de 4 caracteres: marca el plan', async () => {
    const direct = plan(5, '12', 'Voltajes', CriterionSource.ELEMENT_FIELD, {
      fieldKey: 'primaryVoltage',
      directValue: true,
    });
    const built = await build([direct], element('13200'));
    expect(built.body).toBeNull();
    expect(built.rows[1].problem).toBe(
      'El valor 13200 no se puede enviar como mayor: tiene 5 caracteres y el mayor admite 4',
    );
  });

  it('valor directo con el código del subtipo', async () => {
    const direct = plan(6, '08', 'Tipo de TD', CriterionSource.SUBTYPE_CODE, {
      directValue: true,
    });
    expect((await build([direct], element('13200'))).body).toMatchObject({
      criterios: [{ plan: '08', mayor: 'CV' }],
    });
  });

  it('valor sin equivalencia: marca el plan y no arma el cuerpo', async () => {
    const built = await build(CATALOG, element('220'));
    expect(built.body).toBeNull();
    expect(built.rows.find((row) => row.key === 'plan-11')?.problem).toBe(
      'Agrega la equivalencia de 220 para el plan 11 en el admin',
    );
  });

  it('el elemento no tiene el campo del plan', async () => {
    const el = element('13200');
    el.values = JSON.stringify([{ key: 'phases', value: '1' }]);
    const built = await build(CATALOG, el);
    expect(built.rows.find((row) => row.key === 'plan-11')?.problem).toBe(
      'El elemento no tiene «Voltaje Primario [V]»',
    );
  });

  it('tipo sin criterios configurados', async () => {
    const built = await build([], element('13200'));
    expect(built.body).toBeNull();
    expect(built.problems).toEqual([
      'Configura los criterios de Siesa del tipo Transformador en el admin',
    ]);
  });

  it('ruta y clave del plano', () => {
    expect(new CriteriaPlan(service([]))).toMatchObject({
      key: 'CRITERIOS',
      slug: 'criterios',
      apiPath: '/api/producto-terminado/criterios',
    });
  });
});
