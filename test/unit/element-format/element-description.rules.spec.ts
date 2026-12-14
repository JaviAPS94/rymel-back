import {
  activationProblems,
  buildText,
  isSpecial,
  kindViolations,
  SegmentDefinition,
} from '../../../src/modules/element-format/element-format.rules';
import { ElementFormatSource } from '../../../src/modules/element-format/enums/element-format-source.enum';
import { ElementFormatKind } from '../../../src/modules/element-format/enums/element-format-kind.enum';
import { DesignCodeSapSegmentName as Role } from '../../../src/modules/design-code-rules/enums/design-code-sap-segment-name.enum';

const { DESCRIPTION, SAP_REFERENCE } = ElementFormatKind;
const { ELEMENT_FIELD, TYPE_CODE, SPECIFICATION_KIND, LITERAL } =
  ElementFormatSource;

/** La descripción v1 que siembra la migración. */
const V1: SegmentDefinition[] = [
  { source: TYPE_CODE },
  { source: ELEMENT_FIELD, fieldKey: 'phases', suffix: 'F' },
  { source: ELEMENT_FIELD, fieldKey: 'power', suffix: 'KVA' },
  { source: ELEMENT_FIELD, fieldKey: 'primaryVoltage' },
  { source: ELEMENT_FIELD, fieldKey: 'secondaryVoltage', separatorBefore: '/' },
  { source: ELEMENT_FIELD, fieldKey: 'connection' },
  { source: SPECIFICATION_KIND, standardText: 'ST' },
];

const ctx = (
  values: Record<string, string>,
  special?: boolean,
  specialLetter?: string,
) => ({
  values,
  subTypeCode: 'AU',
  typeCode: 'TRAFO',
  normName: 'NTCDL2CEO',
  countryIso: 'CO',
  fieldLabels: { connection: 'Conexión', power: 'Potencia [kVA]' },
  special,
  specialLetter,
});

const ERP = {
  phases: '1',
  power: '10',
  primaryVoltage: '13200',
  secondaryVoltage: '240',
  connection: 'B',
  specification: 'ST',
};

const activation = {
  typeCode: 'TRAFO',
  subTypes: [
    {
      name: 'Convencional',
      code: 'CV',
      designTypeId: 1,
      fieldKeys: new Set([
        'phases',
        'power',
        'primaryVoltage',
        'secondaryVoltage',
        'connection',
      ]),
    },
  ],
};

describe('descripción: armado', () => {
  it('reproduce el ejemplo del ERP', () => {
    const result = buildText(DESCRIPTION, ' ', V1, ctx(ERP));
    expect(result.reference).toBe('TRAFO 1F 10KVA 13200/240 B ST');
    expect(result.errors).toEqual([]);
    expect(result.segments[4]).toMatchObject({ value: '240', joiner: '/' });
  });

  it('un elemento especial termina con la letra de su ítem especial', () => {
    const result = buildText(
      DESCRIPTION,
      ' ',
      V1,
      ctx({ ...ERP, specification: 'B' }),
    );
    expect(result.reference).toBe('TRAFO 1F 10KVA 13200/240 B B');
    expect(result.errors).toEqual([]);
  });

  it('la letra es la misma con la que termina la referencia SAP', () => {
    const values = { ...ERP, specification: 'N' };
    const sap = buildText(
      SAP_REFERENCE,
      '-',
      [
        { source: ELEMENT_FIELD, fieldKey: 'phases' },
        { source: ELEMENT_FIELD, fieldKey: 'specification' },
      ],
      ctx(values),
    );
    const description = buildText(DESCRIPTION, ' ', V1, ctx(values));
    expect(sap.reference.split('-').pop()).toBe('N');
    expect(description.reference.split(' ').pop()).toBe('N');
  });

  it('sin especificación, un especial toma la letra del ítem especial', () => {
    const { specification, ...sinEspecificacion } = ERP;
    expect(specification).toBe('ST');
    const result = buildText(
      DESCRIPTION,
      ' ',
      V1,
      ctx(sinEspecificacion, true, 'N'),
    );
    expect(result.reference).toBe('TRAFO 1F 10KVA 13200/240 B N');
  });

  it('la especificación manda sobre la letra del ítem especial', () => {
    const result = buildText(
      DESCRIPTION,
      ' ',
      V1,
      ctx({ ...ERP, specification: 'B' }, true, 'N'),
    );
    expect(result.reference).toBe('TRAFO 1F 10KVA 13200/240 B B');
  });

  it('un estándar con ítem especial sigue siendo estándar', () => {
    const result = buildText(DESCRIPTION, ' ', V1, ctx(ERP, true, 'B'));
    expect(result.reference).toBe('TRAFO 1F 10KVA 13200/240 B ST');
  });

  it('un especial sin letra informa que falta el valor', () => {
    const { specification, ...sinEspecificacion } = ERP;
    expect(specification).toBe('ST');
    const result = buildText(
      DESCRIPTION,
      ' ',
      V1,
      ctx(sinEspecificacion, true),
    );
    expect(result.reference).toBe('TRAFO 1F 10KVA 13200/240 B ');
    expect(result.errors).toEqual(['Falta el valor de «Estándar / especial»']);
  });

  it('la especificación manda sobre la marca de ítem especial', () => {
    expect(isSpecial(ctx({ specification: 'ST' }, true))).toBe(false);
    expect(isSpecial(ctx({ specification: 'B' }, false))).toBe(true);
    expect(isSpecial(ctx({}, true))).toBe(true);
    expect(isSpecial(ctx({}))).toBe(false);
  });

  it('un valor vacío no deja el sufijo suelto y se informa', () => {
    const result = buildText(DESCRIPTION, ' ', V1, ctx({ ...ERP, power: '' }));
    expect(result.reference).toBe('TRAFO 1F  13200/240 B ST');
    expect(result.errors).toEqual(['Falta el valor de «Potencia [kVA]»']);
  });

  it('la unión vacía pega los segmentos, y un valor puede contener el separador', () => {
    const result = buildText(
      DESCRIPTION,
      ' ',
      [
        { source: ELEMENT_FIELD, fieldKey: 'connection', prefix: 'C:' },
        { source: LITERAL, literal: 'X Y', separatorBefore: '' },
      ],
      ctx({ connection: 'D YN' }),
    );
    expect(result.reference).toBe('C:D YNX Y');
    expect(result.errors).toEqual([]);
  });

  it('la referencia SAP no cambia: ignora la unión y rechaza el separador en un valor', () => {
    const result = buildText(
      SAP_REFERENCE,
      '-',
      [
        { source: ELEMENT_FIELD, fieldKey: 'phases' },
        { source: ELEMENT_FIELD, fieldKey: 'connection' },
      ],
      ctx({ phases: '1', connection: 'A-B' }),
    );
    expect(result.reference).toBe('1-A-B');
    expect(result.errors).toEqual(['«Conexión» no puede contener «-» (A-B)']);
  });
});

describe('piezas por clase', () => {
  it('la referencia SAP no admite sufijo, unión ni estándar/especial', () => {
    expect(
      kindViolations(SAP_REFERENCE, [
        { source: ELEMENT_FIELD, fieldKey: 'phases' },
        { source: ELEMENT_FIELD, fieldKey: 'power', suffix: 'KVA' },
        { source: ELEMENT_FIELD, fieldKey: 'power', separatorBefore: '' },
        { source: SPECIFICATION_KIND, standardText: 'ST' },
      ]),
    ).toEqual([
      'Segmento 2: la referencia SAP no admite prefijo, sufijo ni unión propia',
      'Segmento 3: la referencia SAP no admite prefijo, sufijo ni unión propia',
      'Segmento 4: la referencia SAP no admite la fuente «Estándar / especial»',
    ]);
  });

  it('la descripción no lleva roles y estándar/especial va una vez con su texto de estándar', () => {
    expect(
      kindViolations(DESCRIPTION, [
        { source: TYPE_CODE },
        { source: ELEMENT_FIELD, fieldKey: 'power', role: Role.POTENCIA },
        { source: SPECIFICATION_KIND, standardText: ' ' },
        { source: SPECIFICATION_KIND, standardText: 'ST' },
        { source: LITERAL, literal: 'X', separatorBefore: '+' },
      ]),
    ).toEqual([
      'Segmento 2: la descripción no lleva roles',
      'Segmento 3: escribe el texto de estándar',
      'Segmento 5: la unión debe ser el separador, nada o uno de espacio - _ . /',
      '«Estándar / especial» puede estar en un solo segmento',
    ]);
  });

  it('la v1 de la descripción se puede activar aunque el tipo tenga diseños', () => {
    expect(activationProblems(' ', V1, activation, DESCRIPTION)).toEqual([]);
  });

  it('el espacio solo es separador válido en la descripción', () => {
    expect(
      activationProblems(
        ' ',
        [{ source: TYPE_CODE }],
        activation,
        SAP_REFERENCE,
      ),
    ).toContain('El separador debe ser uno de - _ . /');
  });

  it('la descripción también exige claves que existan en los campos', () => {
    expect(
      activationProblems(
        ' ',
        [{ source: ELEMENT_FIELD, fieldKey: 'frequency' }],
        activation,
        DESCRIPTION,
      ),
    ).toEqual([
      'Segmento 1: la clave «frequency» no existe en el campo de 1 subtipo(s): CV',
    ]);
  });
});
