import {
  TECHNICAL_FIELDS,
  TechnicalDescriptionsPlan,
} from '../../../src/modules/siesa/technical-descriptions.plan';
import { Design } from '../../../src/modules/design/entities/design.entity';
import { Element } from '../../../src/modules/element/entities/element.entity';

/** Spec `siesa-plan-data`: «Datos de Descripciones técnicas» y «Valores provisionales». */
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
const element3051 = (
  segments: object[] = SEGMENTS_3051,
  values: object[] = [],
) =>
  ({
    id: 3051,
    sapReference: '1-25-220-120-CV-CT-NTCA-CO-ST',
    sapReferenceSegments: JSON.stringify(segments),
    values: JSON.stringify(values),
    subType: { code: 'CV' },
    norm: { name: 'NTCA', country: { name: 'Colombia' } },
  }) as unknown as Element;
const plan = new TechnicalDescriptionsPlan();
const build = (el: Element) => plan.build({} as Design, el);
const dato = (built: ReturnType<typeof build>, campo: string) =>
  built.rows.find((row) => row.key === campo);

describe('Descripciones técnicas de producto terminado', () => {
  it('elemento 3051: datos de la referencia SAP y provisionales de la guía', () => {
    const built = build(element3051());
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
    expect(
      built.rows.filter((row) => row.provisional).map((row) => row.key),
    ).toEqual([
      'Liquido aislante',
      'Familia',
      'Descripción Familia',
      'Unid/Equivalente',
      'Derivaciones',
    ]);
    expect(dato(built, 'Fases')?.origin).toBe('Referencia SAP');
    expect(dato(built, 'Pais')?.origin).toBe('País de la norma');
  });

  it('guía v1.1: el código CV no se envía, se muestra como «Lo pone la API»', () => {
    const built = build(element3051());
    expect(built.body).not.toHaveProperty('codigoDescripcion');
    expect(dato(built, 'codigoDescripcion')).toMatchObject({
      value: 'CV',
      origin: 'Lo pone la API',
      problem: null,
      provisional: false,
    });
  });

  it('busca los segmentos por su campo, no por su posición', () => {
    const shuffled = [...SEGMENTS_3051]
      .reverse()
      .map((segment, position) => ({ ...segment, position }));
    expect(build(element3051(shuffled)).body).toEqual(
      build(element3051()).body,
    );
  });

  it('incluye los diez obligatorios de la descripción técnica CV (guía 9.5) con su ortografía de Siesa', () => {
    expect(
      TECHNICAL_FIELDS.filter((field) => field.required)
        .map((field) => field.campo)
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

  it('sin el segmento de voltaje secundario usa el campo del elemento; sin ninguno, bloquea', () => {
    const withoutSecondary = SEGMENTS_3051.filter(
      (segment) => segment.fieldKey !== 'secondaryVoltage',
    );
    const fromValues = build(
      element3051(withoutSecondary, [
        { key: 'secondaryVoltage', value: '240' },
      ]),
    );
    expect(dato(fromValues, 'TensionSecundariaNominal')).toMatchObject({
      value: '240',
      origin: 'Voltaje secundario',
      problem: null,
    });

    const missing = build(element3051(withoutSecondary));
    expect(missing.body).toBeNull();
    expect(dato(missing, 'TensionSecundariaNominal')?.problem).toBe(
      'Obligatorio sin dato: voltaje secundario no lo tiene',
    );
  });

  it('un opcional vacío no se envía ni bloquea', () => {
    const el = element3051(
      SEGMENTS_3051.filter((segment) => segment.fieldKey !== 'connection'),
    );
    const built = build(el);
    expect(built.body).not.toBeNull();
    expect(
      (built.body as { campos: { campo: string }[] }).campos.map(
        (c) => c.campo,
      ),
    ).not.toContain('GrupoConexion');
  });

  it('dato de más de 60 caracteres y carácter no permitido', () => {
    const long = element3051();
    (long as unknown as { norm: { name: string } }).norm.name = 'N'.repeat(61);
    const withoutNormSegment = element3051(
      SEGMENTS_3051.filter((segment) => segment.source !== 'NORM_NAME'),
    );
    (withoutNormSegment as unknown as { norm: { name: string } }).norm.name =
      'N'.repeat(61);
    expect(dato(build(withoutNormSegment), 'NormaReferencia')?.problem).toBe(
      'Tiene 61 caracteres y Siesa admite 60',
    );

    const emoji = element3051(
      SEGMENTS_3051.map((segment) =>
        segment.fieldKey === 'connection'
          ? { ...segment, value: 'CT🚀' }
          : segment,
      ),
    );
    expect(dato(build(emoji), 'GrupoConexion')?.problem).toMatch(
      /carácter «🚀»/,
    );
  });

  it('país con tilde en mayúsculas', () => {
    const el = element3051();
    (
      el as unknown as { norm: { country: { name: string } } }
    ).norm.country.name = 'Perú';
    expect(dato(build(el), 'Pais')?.value).toBe('PERÚ');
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
