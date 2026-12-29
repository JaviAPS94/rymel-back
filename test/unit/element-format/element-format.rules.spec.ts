import {
  activationProblems,
  buildReference,
  canonicalValues,
  SegmentDefinition,
  snapshotOf,
  valuesToMap,
} from '../../../src/modules/element-format/element-format.rules';
import { ElementFormatSource } from '../../../src/modules/element-format/enums/element-format-source.enum';
import { DesignCodeSapSegmentName as Role } from '../../../src/modules/design-code-rules/enums/design-code-sap-segment-name.enum';
import { readFileSync } from 'fs';
import { join } from 'path';

type FixtureElement = {
  id: number;
  sapReference: string;
  subTypeCode: string;
  typeCode: string;
  normName: string;
  countryIso: string;
  values: { key: string; value: unknown }[];
};

/** Los 36 elementos de la base `project` al 2026-12-09. */
const elements: FixtureElement[] = JSON.parse(
  readFileSync(join(__dirname, 'elements.fixture.json'), 'utf8'),
);

const { ELEMENT_FIELD, SUBTYPE_CODE, NORM_NAME, COUNTRY_ISO, LITERAL } =
  ElementFormatSource;

/** La estructura que siembra la migración: la de `ElementForm.generateValue`. */
const V1: SegmentDefinition[] = [
  { source: ELEMENT_FIELD, fieldKey: 'phases', role: Role.FASE },
  { source: ELEMENT_FIELD, fieldKey: 'power', role: Role.POTENCIA },
  {
    source: ELEMENT_FIELD,
    fieldKey: 'primaryVoltage',
    role: Role.TENSION_PRIMARIA,
  },
  {
    source: ELEMENT_FIELD,
    fieldKey: 'secondaryVoltage',
    role: Role.TENSION_SECUNDARIA,
  },
  { source: SUBTYPE_CODE, role: Role.SUFIJO_FINAL },
  { source: ELEMENT_FIELD, fieldKey: 'connection' },
  { source: NORM_NAME },
  { source: COUNTRY_ISO, role: Role.PAIS_CODE },
  { source: ELEMENT_FIELD, fieldKey: 'specification' },
];

const contextOf = (element: FixtureElement) => ({
  values: valuesToMap(element.values),
  subTypeCode: element.subTypeCode,
  typeCode: element.typeCode,
  normName: element.normName,
  countryIso: element.countryIso,
});

describe('buildReference con la v1 y los 36 elementos reales', () => {
  const results = elements.map((element) => ({
    element,
    built: buildReference('-', V1, contextOf(element)),
  }));

  it('reproduce las referencias guardadas, salvo las 2 cuya norma cambió de país', () => {
    const differing = results.filter(
      ({ element, built }) => built.reference !== element.sapReference,
    );
    expect(results).toHaveLength(36);
    expect(differing.map(({ element }) => element.id)).toEqual([1014, 1015]);
    for (const { element, built } of differing) {
      // Solo cambia el país: la referencia se congeló cuando la norma cambió.
      expect(built.reference.replace(/-EC-/, '-CO-')).toBe(
        element.sapReference,
      );
    }
  });

  it('el ejemplo del spec: elemento 3050', () => {
    const { built } = results.find(({ element }) => element.id === 3050);
    expect(built.reference).toBe('1-25-220-120-CVFM-CG-NTCA-CO-ST');
    expect(built.errors).toEqual([]);
  });
});

describe('buildReference', () => {
  const ctx = {
    values: {
      phases: '1',
      power: '25',
      primaryVoltage: '220',
      secondaryVoltage: '120',
      connection: 'CG',
      specification: 'ST',
    },
    subTypeCode: 'CVFM',
    typeCode: 'TRAFO',
    normName: 'NTCA',
    countryIso: 'CO',
    fieldLabels: { connection: 'Conexión' },
  };

  it('un valor por defecto numérico, sin tocar, entra en la referencia', () => {
    // El cliente precarga el valor por defecto tal cual lo guarda la
    // definición: número en `power`, texto en `phases` (selección).
    const values = valuesToMap([
      { key: 'phases', value: '1' },
      { key: 'power', value: 25 },
      { key: 'primaryVoltage', value: 220 },
      { key: 'secondaryVoltage', value: '120' },
      { key: 'connection', value: 'CG' },
      { key: 'specification', value: 'ST' },
    ]);
    expect(values.power).toBe('25');
    expect(buildReference('-', V1, { ...ctx, values }).reference).toBe(
      '1-25-220-120-CVFM-CG-NTCA-CO-ST',
    );
  });

  it('deja el hueco y lo informa cuando falta un valor', () => {
    const built = buildReference('-', V1, {
      ...ctx,
      values: { ...ctx.values, connection: '  ' },
    });
    expect(built.reference).toBe('1-25-220-120-CVFM--NTCA-CO-ST');
    expect(built.segments[5]).toMatchObject({
      label: 'Conexión',
      missing: true,
    });
    expect(built.errors).toEqual(['Falta el valor de «Conexión»']);
  });

  it('rechaza un valor que contiene el separador', () => {
    const built = buildReference('-', V1, { ...ctx, normName: 'NTC-A' });
    expect(built.errors).toEqual(['«Norma» no puede contener «-» (NTC-A)']);
  });

  it('respeta otro orden, otro separador y los textos fijos', () => {
    const built = buildReference(
      '.',
      [
        { source: SUBTYPE_CODE },
        { source: LITERAL, literal: 'TR' },
        { source: ELEMENT_FIELD, fieldKey: 'power' },
      ],
      ctx,
    );
    expect(built.reference).toBe('CVFM.TR.25');
  });

  it('la foto conserva posición, fuente, rol y valor', () => {
    const snapshot = snapshotOf(buildReference('-', V1, ctx));
    expect(snapshot[1]).toEqual({
      position: 1,
      source: ELEMENT_FIELD,
      fieldKey: 'power',
      role: Role.POTENCIA,
      value: '25',
    });
  });
});

describe('canonicalValues', () => {
  it('ignora el orden y las propiedades que no son key/value', () => {
    expect(
      canonicalValues([
        { key: 'b', value: '2', name: 'B' } as { key: string; value: string },
        { key: 'a', value: ' 1 ' },
      ]),
    ).toBe(
      canonicalValues([
        { key: 'a', value: '1' },
        { key: 'b', value: '2' },
      ]),
    );
  });
});

describe('activationProblems', () => {
  const fieldKeys = new Set([
    'phases',
    'power',
    'primaryVoltage',
    'secondaryVoltage',
    'connection',
  ]);
  const ctx = {
    typeCode: 'TRAFO',
    subTypes: [
      { name: 'Convencional', code: 'CV', designTypeId: 1, fieldKeys },
      { name: 'Pedestal Malla', code: 'PM', designTypeId: 2, fieldKeys },
    ],
  };

  it('la v1 se puede activar', () => {
    expect(activationProblems('-', V1, ctx)).toEqual([]);
  });

  it('pide los seis roles cuando los subtipos tienen tipo de diseño', () => {
    const withoutPower = V1.map((s) =>
      s.role === Role.POTENCIA ? { ...s, role: null } : s,
    );
    expect(activationProblems('-', withoutPower, ctx)).toEqual([
      'Falta el rol Potencia, necesario para el código de diseño',
    ]);
  });

  it('no pide roles si ningún subtipo tiene tipo de diseño', () => {
    const noDesign = {
      ...ctx,
      subTypes: ctx.subTypes.map((s) => ({ ...s, designTypeId: null })),
    };
    expect(
      activationProblems('-', [{ source: SUBTYPE_CODE }], noDesign),
    ).toEqual([]);
  });

  it('nombra los subtipos a los que les falta una clave', () => {
    const problems = activationProblems(
      '-',
      [...V1, { source: ELEMENT_FIELD, fieldKey: 'frequency' }],
      ctx,
    );
    expect(problems).toEqual([
      'Segmento 10: la clave «frequency» no existe en el campo de 2 subtipo(s): CV, PM',
    ]);
  });

  it('junta todos los problemas a la vez', () => {
    const problems = activationProblems(
      '|',
      [
        { source: ELEMENT_FIELD },
        { source: LITERAL, literal: '' },
        { source: NORM_NAME, role: Role.PAIS_CODE },
      ],
      { ...ctx, subTypes: [] },
    );
    expect(problems).toEqual([
      'El separador debe ser uno de - _ . /',
      'Segmento 1: elige el campo del elemento',
      'Segmento 2: el texto fijo está vacío',
      'Segmento 3: el rol País debe tomar su valor de «País»',
    ]);
  });

  it('rechaza un separador que aparece en un código', () => {
    const problems = activationProblems('_', V1, {
      ...ctx,
      subTypes: [
        ...ctx.subTypes,
        { name: 'X', code: 'A_B', designTypeId: 1, fieldKeys },
      ],
    });
    expect(problems).toContain(
      'El separador «_» aparece en códigos: subtipo A_B',
    );
  });

  it('una sin segmentos no se activa', () => {
    expect(activationProblems('-', [], { ...ctx, subTypes: [] })).toEqual([
      'La estructura no tiene segmentos',
    ]);
  });
});
