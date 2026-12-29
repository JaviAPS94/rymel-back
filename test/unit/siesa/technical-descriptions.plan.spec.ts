import { TechnicalDescriptionsPlan } from '../../../src/modules/siesa/technical-descriptions.plan';
import { BuiltPlan } from '../../../src/modules/siesa/siesa-plan.types';
import { Design } from '../../../src/modules/design/entities/design.entity';
import { Element } from '../../../src/modules/element/entities/element.entity';
import {
  SiesaTechnicalField,
  TechnicalFieldSource,
} from '../../../src/modules/siesa/technical/siesa-technical-field.entity';
import { SiesaTechnicalFieldsService } from '../../../src/modules/siesa/technical/siesa-technical-fields.service';
import { TRANSFORMER_TECHNICAL_FIELDS } from '../../../src/db/migrations/1790000000000-siesa-technical-field';

/**
 * Spec `siesa-plan-data` («Datos de Descripciones técnicas») y change
 * `siesa-technical-fields`: el plano lee los campos del tipo.
 */
const SEGMENTS_3051 = [
  {
    position: 0,
    source: 'ELEMENT_FIELD',
    fieldKey: 'phases',
    role: 'FASE',
    value: '1',
  },
  {
    position: 1,
    source: 'ELEMENT_FIELD',
    fieldKey: 'power',
    role: 'POTENCIA',
    value: '25',
  },
  {
    position: 2,
    source: 'ELEMENT_FIELD',
    fieldKey: 'primaryVoltage',
    role: 'TENSION_PRIMARIA',
    value: '220',
  },
  {
    position: 3,
    source: 'ELEMENT_FIELD',
    fieldKey: 'secondaryVoltage',
    role: 'TENSION_SECUNDARIA',
    value: '120',
  },
  {
    position: 4,
    source: 'SUBTYPE_CODE',
    fieldKey: null,
    role: 'SUFIJO_FINAL',
    value: 'CV',
  },
  {
    position: 5,
    source: 'ELEMENT_FIELD',
    fieldKey: 'connection',
    role: null,
    value: 'CT',
  },
  {
    position: 6,
    source: 'NORM_NAME',
    fieldKey: null,
    role: null,
    value: 'NTCA',
  },
  {
    position: 7,
    source: 'COUNTRY_ISO',
    fieldKey: null,
    role: 'PAIS_CODE',
    value: 'CO',
  },
  {
    position: 8,
    source: 'ELEMENT_FIELD',
    fieldKey: 'specification',
    role: null,
    value: 'ST',
  },
];
/** La configuración que siembra la migración para el Transformador. */
const SEEDED = TRANSFORMER_TECHNICAL_FIELDS.map(
  (field, position) =>
    ({
      id: position + 1,
      typeId: 1002,
      position,
      fieldKey: null,
      fixedValue: null,
      ...field,
    }) as unknown as SiesaTechnicalField,
);
let configured: SiesaTechnicalField[] = SEEDED;
beforeEach(() => {
  configured = SEEDED;
});
const element3051 = (
  segments: object[] = SEGMENTS_3051,
  values: object[] = [],
) =>
  ({
    id: 3051,
    sapReference: '1-25-220-120-CV-CT-NTCA-CO-ST',
    sapReferenceSegments: JSON.stringify(segments),
    values: JSON.stringify(values),
    subType: { code: 'CV', type: { id: 1002, name: 'Transformador' } },
    norm: { name: 'NTCA', country: { name: 'Colombia' } },
  }) as unknown as Element;
const plan = new TechnicalDescriptionsPlan({
  fieldsOf: jest.fn(async () => configured),
} as unknown as SiesaTechnicalFieldsService);
const build = (el: Element) => plan.build({} as Design, el);
const dato = (built: BuiltPlan, campo: string) =>
  built.rows.find((row) => row.key === campo);

describe('Descripciones técnicas de producto terminado', () => {
  it('elemento 3051 con la configuración sembrada: el mismo cuerpo que se enviaba antes', async () => {
    const built = await build(element3051());
    expect(built.body).toEqual({
      referencia: '1-25-220-120-CV-CT-NTCA-CO-ST',
      campos: [
        { campo: 'Potencia', dato: '25' },
        { campo: 'TensionPrimariaNominal', dato: '220' },
        { campo: 'TensionSecundariaNominal', dato: '120' },
        { campo: 'Fases', dato: '1' },
        { campo: 'Transforamdor tipo', dato: 'CV' },
        { campo: 'GrupoConexion', dato: 'CT' },
        { campo: 'NormaReferencia', dato: 'NTCA' },
        { campo: 'Pais', dato: 'COLOMBIA' },
        { campo: 'Liquido aislante', dato: 'VEGETAL' },
        { campo: 'Familia', dato: '9.24' },
        { campo: 'Descripción Familia', dato: '3-(150-400]-15-PS' },
        { campo: 'Unid/Equivalente', dato: '3' },
        { campo: 'Derivaciones', dato: '0, ± 2,5%, ± 5%' },
      ],
    });
    expect(dato(built, 'Fases')?.origin).toBe('Referencia SAP');
    expect(dato(built, 'Pais')?.origin).toBe('País de la norma');
    expect(dato(built, 'Liquido aislante')).toMatchObject({
      label: 'Líquido aislante (Liquido aislante)',
      origin: 'Valor fijo del tipo',
      provisional: false,
    });
    expect(built.rows.some((row) => row.provisional)).toBe(false);
  });

  it('guía v1.2: los valores fijos marcados como provisionales se señalan y se envían igual', async () => {
    const provisional = ['Familia', 'Descripción Familia', 'Unid/Equivalente'];
    configured = SEEDED.map((field) =>
      provisional.includes(field.siesaField)
        ? ({ ...field, provisional: true } as SiesaTechnicalField)
        : field,
    );
    const built = await build(element3051());
    expect(
      built.rows.filter((row) => row.provisional).map((row) => row.key),
    ).toEqual(provisional);
    expect(dato(built, 'Familia')).toMatchObject({
      value: '9.24',
      problem: null,
    });
    expect(built.body?.campos).toEqual(
      expect.arrayContaining([{ campo: 'Familia', dato: '9.24' }]),
    );
  });

  it('provisional solo cuenta con valor fijo', async () => {
    configured = SEEDED.map((field) =>
      field.siesaField === 'Fases'
        ? ({ ...field, provisional: true } as SiesaTechnicalField)
        : field,
    );
    const built = await build(element3051());
    expect(dato(built, 'Fases')?.provisional).toBe(false);
  });

  it('guía v1.1: el código CV no se envía, se muestra como «Lo pone la API»', async () => {
    const built = await build(element3051());
    expect(built.body).not.toHaveProperty('codigoDescripcion');
    expect(dato(built, 'codigoDescripcion')).toMatchObject({
      value: 'CV',
      origin: 'Lo pone la API',
      problem: null,
    });
  });

  it('con código de descripción en el tipo, se envía con origen «Tipo»', async () => {
    const el = element3051();
    (el.subType as unknown as { type: object }).type = {
      id: 1002,
      name: 'Transformador',
      siesaDescriptionCode: 'CV2',
    };
    const built = await build(el);
    expect(built.body).toMatchObject({ codigoDescripcion: 'CV2' });
    expect(Object.keys(built.body ?? {})).toEqual([
      'referencia',
      'codigoDescripcion',
      'campos',
    ]);
    expect(dato(built, 'codigoDescripcion')).toMatchObject({
      value: 'CV2',
      origin: 'Tipo',
    });
  });

  it('la semilla trae los diez obligatorios de la descripción técnica CV (guía 9.5) con su ortografía de Siesa', () => {
    expect(
      TRANSFORMER_TECHNICAL_FIELDS.filter((field) => field.required)
        .map((field) => field.siesaField)
        .sort(),
    ).toEqual(
      [
        'Descripción Familia',
        'Familia',
        'Fases',
        'Liquido aislante',
        'NormaReferencia',
        'Potencia',
        'TensionPrimariaNominal',
        'TensionSecundariaNominal',
        'Transforamdor tipo',
        'Unid/Equivalente',
      ].sort(),
    );
  });

  it('respeta el alias, el orden y el origen configurados', async () => {
    configured = [
      {
        id: 1,
        typeId: 1002,
        position: 0,
        name: 'Líquido aislante',
        siesaField: 'liquido_aislante',
        required: true,
        source: TechnicalFieldSource.FIXED,
        fieldKey: null,
        fixedValue: 'MINERAL',
      },
      {
        id: 2,
        typeId: 1002,
        position: 1,
        name: 'Fases',
        siesaField: 'Fases',
        required: true,
        source: TechnicalFieldSource.ELEMENT_FIELD,
        fieldKey: 'phases',
        fixedValue: null,
      },
    ] as SiesaTechnicalField[];
    const built = await build(
      element3051(SEGMENTS_3051, [{ key: 'phases', name: 'Fases', value: 3 }]),
    );
    expect(built.body).toEqual({
      referencia: '1-25-220-120-CV-CT-NTCA-CO-ST',
      campos: [
        { campo: 'liquido_aislante', dato: 'MINERAL' },
        { campo: 'Fases', dato: '3' },
      ],
    });
    expect(dato(built, 'Fases')?.origin).toBe('Campo Fases');
  });

  it('tipo sin campos configurados: dice dónde configurarlos y no arma el cuerpo', async () => {
    configured = [];
    const built = await build(element3051());
    expect(built.body).toBeNull();
    expect(built.problems).toEqual([
      'Configura las descripciones técnicas de Siesa del tipo Transformador en el admin',
    ]);
  });

  it('busca los segmentos por su campo, no por su posición', async () => {
    const shuffled = [...SEGMENTS_3051]
      .reverse()
      .map((segment, position) => ({ ...segment, position }));
    expect((await build(element3051(shuffled))).body).toEqual(
      (await build(element3051())).body,
    );
  });

  it('sin el segmento de voltaje secundario usa el campo del elemento; sin ninguno, bloquea', async () => {
    const withoutSecondary = SEGMENTS_3051.filter(
      (segment) => segment.fieldKey !== 'secondaryVoltage',
    );
    const fromValues = await build(
      element3051(withoutSecondary, [
        { key: 'secondaryVoltage', name: 'Voltaje secundario', value: '240' },
      ]),
    );
    expect(dato(fromValues, 'TensionSecundariaNominal')).toMatchObject({
      value: '240',
      origin: 'Campo Voltaje secundario',
      problem: null,
    });

    const missing = await build(element3051(withoutSecondary));
    expect(missing.body).toBeNull();
    expect(dato(missing, 'TensionSecundariaNominal')?.problem).toBe(
      'Obligatorio sin dato: campo tensión secundaria nominal no lo tiene',
    );
  });

  it('un opcional vacío no se envía ni bloquea', async () => {
    const built = await build(
      element3051(
        SEGMENTS_3051.filter((segment) => segment.fieldKey !== 'connection'),
      ),
    );
    expect(built.body).not.toBeNull();
    expect(
      (built.body as { campos: { campo: string }[] }).campos.map(
        (c) => c.campo,
      ),
    ).not.toContain('GrupoConexion');
  });

  it('dato de más de 60 caracteres y carácter no permitido', async () => {
    const withoutNormSegment = element3051(
      SEGMENTS_3051.filter((segment) => segment.source !== 'NORM_NAME'),
    );
    (withoutNormSegment as unknown as { norm: { name: string } }).norm.name =
      'N'.repeat(61);
    expect(
      dato(await build(withoutNormSegment), 'NormaReferencia')?.problem,
    ).toBe('Tiene 61 caracteres y Siesa admite 60');

    const emoji = element3051(
      SEGMENTS_3051.map((segment) =>
        segment.fieldKey === 'connection'
          ? { ...segment, value: 'CT🚀' }
          : segment,
      ),
    );
    expect(dato(await build(emoji), 'GrupoConexion')?.problem).toMatch(
      /carácter «🚀»/,
    );
  });

  it('país con tilde en mayúsculas', async () => {
    const el = element3051();
    (
      el as unknown as { norm: { country: { name: string } } }
    ).norm.country.name = 'Perú';
    expect(dato(await build(el), 'Pais')?.value).toBe('PERÚ');
  });

  it('ruta y clave del plano (≤ 20 para la bitácora)', () => {
    expect(plan).toMatchObject({
      key: 'DESC_TECNICAS',
      slug: 'descripciones-tecnicas',
      apiPath: '/api/producto-terminado/descripciones-tecnicas',
    });
    expect(plan.key.length).toBeLessThanOrEqual(20);
  });
});
