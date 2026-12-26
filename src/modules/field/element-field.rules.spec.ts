import {
  decimalsOf,
  fromFieldBase,
  toFieldBase,
  validateElementFields,
} from './element-field.rules';
import { REAL_FIELD_BASE } from './element-field.fixtures';

const real = () => fromFieldBase(REAL_FIELD_BASE);

const withField = (index: number, changes: Record<string, unknown>) =>
  real().map((field, i) => (i === index ? { ...field, ...changes } : field));

const paths = (input: unknown) =>
  validateElementFields(input).problems.map((problem) => problem.path);

describe('element-field.rules', () => {
  it('el conjunto real no tiene problemas', () => {
    expect(validateElementFields(real()).problems).toEqual([]);
  });

  it('ida y vuelta arreglo ↔ objeto deja el mismo field.base, en el mismo orden', () => {
    const { fields } = validateElementFields(real());
    const base = toFieldBase(fields);
    expect(base).toEqual(JSON.parse(REAL_FIELD_BASE));
    expect(Object.keys(base)).toEqual([
      'phases',
      'power',
      'primaryVoltage',
      'secondaryVoltage',
      'connection',
    ]);
  });

  it('JSON roto o vacío da una lista vacía', () => {
    expect(fromFieldBase('{no')).toEqual([]);
    expect(fromFieldBase(null)).toEqual([]);
    expect(fromFieldBase('[]')).toEqual([]);
  });

  describe('clave', () => {
    it.each(['Power', '1phase', 'pow-er', 'p'.repeat(51), ''])(
      'rechaza «%s»',
      (key) => {
        expect(paths(withField(1, { key }))).toContain('fields[1].key');
      },
    );

    it('rechaza una clave repetida en el segundo campo', () => {
      expect(paths(withField(4, { key: 'power' }))).toEqual(['fields[4].key']);
    });

    it('rechaza la clave reservada specification', () => {
      expect(paths(withField(0, { key: 'specification' }))).toEqual([
        'fields[0].key',
      ]);
    });
  });

  it('exige etiqueta', () => {
    expect(paths(withField(0, { label: '   ' }))).toEqual(['fields[0].label']);
  });

  it('rechaza el tipo object', () => {
    expect(paths(withField(0, { type: 'object' }))).toContain('fields[0].type');
  });

  it('rechaza atributos desconocidos', () => {
    expect(paths(withField(0, { options: [1] }))).toEqual(['fields[0]']);
  });

  describe('validaciones de número', () => {
    it('rechaza positivo y negativo a la vez', () => {
      expect(
        paths(
          withField(1, { validations: { positives: true, negatives: true } }),
        ),
      ).toEqual(['fields[1].validations']);
    });

    it('rechaza entero con decimales', () => {
      expect(
        paths(
          withField(1, { validations: { integer: true, decimalsNumber: 2 } }),
        ),
      ).toEqual(['fields[1].validations']);
    });

    it('rechaza min > max', () => {
      expect(
        paths(withField(1, { validations: { range: { min: 10, max: 1 } } })),
      ).toEqual(['fields[1].validations.range']);
    });

    it('rechaza un grupo con repetidos o fuera del rango', () => {
      expect(paths(withField(0, { validations: { group: [1, 1] } }))).toEqual([
        'fields[0].validations.group',
      ]);
      expect(
        paths(
          withField(0, {
            validations: { range: { min: 1, max: 2 }, group: [1, 3] },
          }),
        ),
      ).toEqual(['fields[0].validations.group']);
    });

    it('rechaza validaciones de texto en un número', () => {
      expect(paths(withField(1, { validations: { maxLength: 4 } }))).toEqual([
        'fields[1].validations',
      ]);
    });

    it('omite las validaciones vacías', () => {
      const { fields } = validateElementFields(
        withField(1, { validations: { positives: false, integer: false } }),
      );
      expect(fields[1].validations).toBeUndefined();
    });
  });

  describe('validaciones de texto', () => {
    it('rechaza un patrón que no compila', () => {
      expect(
        paths(withField(4, { validations: { pattern: '([A-Z' } })),
      ).toEqual(['fields[4].validations.pattern']);
    });

    it('rechaza minLength > maxLength', () => {
      expect(
        paths(withField(4, { validations: { minLength: 5, maxLength: 2 } })),
      ).toEqual(['fields[4].validations.minLength']);
    });

    it('rechaza un grupo que no cumple el patrón', () => {
      expect(
        paths(
          withField(4, {
            validations: { pattern: '^[A-Z]+$', group: ['DY', 'yn'] },
          }),
        ),
      ).toEqual(['fields[4].validations.group']);
    });
  });

  describe('valor por defecto', () => {
    it('rechaza un valor fuera del grupo', () => {
      expect(paths(withField(0, { value: 2 }))).toEqual(['fields[0].value']);
    });

    it('acepta un valor que cumple', () => {
      const { fields, problems } = validateElementFields(
        withField(0, { value: 3 }),
      );
      expect(problems).toEqual([]);
      expect(fields[0].value).toBe(3);
    });

    it('rechaza texto en un número y más decimales de los permitidos', () => {
      expect(paths(withField(1, { value: '25' }))).toEqual(['fields[1].value']);
      expect(paths(withField(1, { value: 25.55 }))).toEqual([
        'fields[1].value',
      ]);
    });
  });

  it('cuenta decimales', () => {
    expect(decimalsOf(1)).toBe(0);
    expect(decimalsOf(1.25)).toBe(2);
    expect(decimalsOf(1e-7)).toBe(7);
  });

  it('no acepta algo que no sea lista', () => {
    expect(paths({})).toEqual(['fields']);
  });
});
