import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { validateTechnicalFields } from '../../../src/modules/siesa/technical/siesa-technical-fields.rules';
import { SiesaTechnicalFieldsService } from '../../../src/modules/siesa/technical/siesa-technical-fields.service';
import {
  SiesaTechnicalField,
  TechnicalFieldSource,
} from '../../../src/modules/siesa/technical/siesa-technical-field.entity';
import { Type } from '../../../src/modules/type/entities/type.entity';
import { SiesaCriteriaService } from '../../../src/modules/siesa/criteria/siesa-criteria.service';
import { ReplaceTechnicalFieldsDto } from '../../../src/modules/siesa/technical/siesa-technical-fields.dto';
import { ValidationPipe } from '../../../src/common/pipes/validation.pipe';

/** Change `siesa-technical-fields`: campos de la descripción técnica por tipo. */
const fixed = (siesaField: string, fixedValue = 'VEGETAL') => ({
  name: siesaField,
  siesaField,
  required: true,
  source: 'FIXED',
  fixedValue,
});

describe('Reglas de los campos de la descripción técnica', () => {
  it('acepta una lista válida, recorta espacios y limpia lo que no aplica al origen', () => {
    const { fields, problems } = validateTechnicalFields([
      { ...fixed('  Liquido aislante '), fieldKey: 'phases' },
      {
        name: 'Fases',
        siesaField: 'Fases',
        source: 'SAP_SEGMENT',
        fieldKey: 'phases',
        fixedValue: 'x',
      },
      { name: 'País', siesaField: 'Pais', source: 'COUNTRY' },
    ]);
    expect(problems).toEqual([]);
    expect(fields).toEqual([
      {
        name: 'Liquido aislante',
        siesaField: 'Liquido aislante',
        required: true,
        source: 'FIXED',
        fieldKey: null,
        fixedValue: 'VEGETAL',
        provisional: false,
      },
      {
        name: 'Fases',
        siesaField: 'Fases',
        required: false,
        source: 'SAP_SEGMENT',
        fieldKey: 'phases',
        fixedValue: null,
        provisional: false,
      },
      {
        name: 'País',
        siesaField: 'Pais',
        required: false,
        source: 'COUNTRY',
        fieldKey: null,
        fixedValue: null,
        provisional: false,
      },
    ]);
  });

  it('provisional: solo con valor fijo, y debe ser verdadero o falso', () => {
    const { fields, problems } = validateTechnicalFields([
      { ...fixed('Familia', '9.24'), provisional: true },
      {
        name: 'Fases',
        siesaField: 'Fases',
        source: 'SAP_SEGMENT',
        fieldKey: 'phases',
        provisional: true,
      },
    ]);
    expect(problems).toEqual([]);
    expect(fields.map((field) => field.provisional)).toEqual([true, false]);
    expect(
      validateTechnicalFields([{ ...fixed('Familia'), provisional: 'sí' }])
        .problems,
    ).toEqual([
      {
        path: 'fields[0].provisional',
        message: 'Provisional debe ser verdadero o falso',
      },
    ]);
  });

  it('cada problema dice su fila', () => {
    const { problems } = validateTechnicalFields([
      fixed('Familia'),
      fixed('familia'),
      { name: '', siesaField: 'X'.repeat(51), source: 'FIXED', fixedValue: '' },
      { name: 'Fases', siesaField: 'Fases', source: 'ELEMENT_FIELD' },
      { name: 'Otro', siesaField: 'Otro', source: 'NADA' },
      { ...fixed('Emoji', 'A🚀'), required: 'sí' },
    ]);
    expect(problems).toEqual([
      {
        path: 'fields[1].siesaField',
        message:
          '«familia» ya está en la fila 1: cada campo se envía una sola vez',
      },
      { path: 'fields[2].name', message: 'El nombre es obligatorio' },
      {
        path: 'fields[2].siesaField',
        message: 'Nombre en Siesa: tiene 51 caracteres y Siesa admite 50',
      },
      { path: 'fields[2].fixedValue', message: 'El valor fijo es obligatorio' },
      { path: 'fields[3].fieldKey', message: 'Elige el campo del elemento' },
      { path: 'fields[4].source', message: 'Origen no válido' },
      {
        path: 'fields[5].required',
        message: 'Obligatorio debe ser verdadero o falso',
      },
      {
        path: 'fields[5].fixedValue',
        message: 'No se puede enviar con el carácter «🚀»',
      },
    ]);
  });

  it('no es una lista', () => {
    expect(validateTechnicalFields({}).problems).toEqual([
      { path: 'fields', message: 'Los campos deben ser una lista' },
    ]);
  });
});

describe('SiesaTechnicalFieldsService', () => {
  const setup = (typeExists = true) => {
    const stored: SiesaTechnicalField[] = [];
    const manager = {
      delete: jest.fn(async () => stored.splice(0)),
      insert: jest.fn(async (_entity: unknown, rows: SiesaTechnicalField[]) =>
        stored.push(...rows.map((row, i) => ({ ...row, id: i + 1 }))),
      ),
    };
    const service = new SiesaTechnicalFieldsService(
      {
        find: jest.fn(async () => [...stored]),
      } as unknown as Repository<SiesaTechnicalField>,
      {
        findOne: jest.fn(async () => (typeExists ? { id: 1002 } : null)),
      } as unknown as Repository<Type>,
      {
        fieldsOf: jest.fn(async () => [{ key: 'phases', label: 'Fases' }]),
      } as unknown as SiesaCriteriaService,
      {
        transaction: async (work: (m: typeof manager) => Promise<void>) =>
          work(manager),
      } as unknown as DataSource,
    );
    return { service, manager, stored };
  };

  it('reemplaza la lista en orden y la devuelve', async () => {
    const { service, manager } = setup();
    const result = await service.replace(1002, [
      fixed('Liquido aislante'),
      {
        name: 'Fases',
        siesaField: 'Fases',
        source: 'SAP_SEGMENT',
        fieldKey: 'phases',
      },
    ]);
    expect(manager.delete).toHaveBeenCalledWith(SiesaTechnicalField, {
      typeId: 1002,
    });
    expect(result.map((f) => [f.position, f.siesaField, f.source])).toEqual([
      [0, 'Liquido aislante', TechnicalFieldSource.FIXED],
      [1, 'Fases', TechnicalFieldSource.SAP_SEGMENT],
    ]);
  });

  it('un campo del elemento que no tiene el tipo: 400 con su fila, sin tocar nada', async () => {
    const { service, manager } = setup();
    await expect(
      service.replace(1002, [
        fixed('Familia'),
        {
          name: 'Altura',
          siesaField: 'Altura',
          source: 'ELEMENT_FIELD',
          fieldKey: 'height',
        },
      ]),
    ).rejects.toMatchObject({
      response: {
        problems: [
          {
            path: 'fields[1].fieldKey',
            message: 'Ningún subtipo del tipo tiene el campo «height»',
          },
        ],
      },
    });
    expect(manager.delete).not.toHaveBeenCalled();
  });

  it('lista vacía: deja el tipo sin campos', async () => {
    const { service, manager } = setup();
    expect(await service.replace(1002, [])).toEqual([]);
    expect(manager.insert).not.toHaveBeenCalled();
  });

  it('tipo inexistente o borrado: 404', async () => {
    const { service } = setup(false);
    await expect(service.list(9)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.replace(9, [])).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('400 genérico cuando hay problemas de forma', async () => {
    const { service } = setup();
    await expect(service.replace(1002, [{ name: 'x' }])).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('ReplaceTechnicalFieldsDto con el ValidationPipe propio', () => {
  it('deja las filas tal cual (no las convierte en [])', async () => {
    const rows = [fixed('Familia', '9.24')];
    const dto = (await new ValidationPipe().transform(
      { fields: rows },
      { type: 'body', metatype: ReplaceTechnicalFieldsDto },
    )) as ReplaceTechnicalFieldsDto;
    expect(dto.fields).toEqual(rows);
  });
});
