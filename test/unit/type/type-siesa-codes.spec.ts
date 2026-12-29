import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Repository } from 'typeorm';
import { ValidationPipe } from '../../../src/common/pipes/validation.pipe';
import {
  CreateTypeDto,
  UpdateTypeDto,
} from '../../../src/modules/type/dtos/type-admin.dto';
import { TypeService } from '../../../src/modules/type/type.service';
import { Type } from '../../../src/modules/type/entities/type.entity';
import { SubType } from '../../../src/modules/subtype/entities/subtype.entity';

/** Códigos de Siesa del tipo (spec `siesa-type-codes`). */
describe('Códigos de Siesa del tipo', () => {
  const errorsOf = async (cls: new () => object, body: object) => {
    const errors = await validate(plainToInstance(cls, body), {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    return Object.fromEntries(
      errors.map((error) => [
        error.property,
        Object.values(error.constraints ?? {}),
      ]),
    );
  };

  describe('DTO', () => {
    it('acepta los códigos del Transformador y los guarda tal cual', async () => {
      const body = {
        siesaInventoryType: ' INV1430 ',
        siesaInventoryUnit: 'UND',
        siesaSerialConfig: '1',
      };
      expect(await errorsOf(UpdateTypeDto, body)).toEqual({});
      const dto = plainToInstance(UpdateTypeDto, body);
      expect(dto.siesaInventoryType).toBe('INV1430');
    });

    it('acepta los valores fijos de los planos (bodega, unidades, grupo y código)', async () => {
      const body = {
        siesaOrderUnit: 'UND',
        siesaTaxGroup: '0001',
        siesaWarehouse: ' RCAL ',
        siesaSalesUnit: '',
        siesaDescriptionCode: 'CV',
      };
      expect(await errorsOf(UpdateTypeDto, body)).toEqual({});
      const dto = plainToInstance(UpdateTypeDto, body);
      expect(dto.siesaWarehouse).toBe('RCAL');
      expect(dto.siesaTaxGroup).toBe('0001');
      expect(dto.siesaSalesUnit).toBeNull();
    });

    it('conserva minúsculas y ceros a la izquierda (no los normaliza)', async () => {
      const dto = plainToInstance(UpdateTypeDto, {
        siesaInventoryUnit: 'Jueg',
        siesaSerialConfig: '010',
      });
      expect(dto.siesaInventoryUnit).toBe('Jueg');
      expect(dto.siesaSerialConfig).toBe('010');
      expect(await validate(dto)).toHaveLength(0);
    });

    it.each([
      ['siesaInventoryType', 'INV 1430', 'solo letras sin tilde y números'],
      ['siesaInventoryUnit', 'UNÍ', 'solo letras sin tilde y números'],
      ['siesaSerialConfig', '1-A', 'solo letras sin tilde y números'],
      ['siesaInventoryType', 'INV14300000000X', 'máximo 14 caracteres'],
      ['siesaInventoryUnit', 'UNIDA', 'máximo 4 caracteres'],
      ['siesaSerialConfig', '12345678901', 'máximo 10 caracteres'],
      ['siesaOrderUnit', 'UNIDA', 'Unidad de orden: máximo 4 caracteres'],
      ['siesaTaxGroup', '00480', 'Grupo impositivo: máximo 4 caracteres'],
      ['siesaWarehouse', 'RCAL01', 'Bodega de asignación: máximo 5 caracteres'],
      ['siesaWarehouse', 'R CAL', 'solo letras sin tilde y números'],
      ['siesaSalesUnit', 'UNIDA', 'Unidad de venta: máximo 4 caracteres'],
      ['siesaDescriptionCode', 'CV-1', 'solo letras sin tilde y números'],
    ])('rechaza %s = %p (%s)', async (key, value, message) => {
      const errors = await errorsOf(UpdateTypeDto, { [key]: value });
      expect(errors[key].join(' ')).toContain(message);
    });

    it('con el pipe real, un número llega como texto (conversión implícita)', async () => {
      const dto = (await new ValidationPipe().transform(
        { siesaSerialConfig: 1 },
        { type: 'body', metatype: UpdateTypeDto },
      )) as UpdateTypeDto;
      expect(dto.siesaSerialConfig).toBe('1');
    });

    it('con el pipe real, vacío o null llega como null y un código inválido da 400', async () => {
      const pipe = new ValidationPipe();
      const meta = { type: 'body' as const, metatype: UpdateTypeDto };
      for (const value of ['', null]) {
        const dto = (await pipe.transform(
          { siesaInventoryType: value },
          meta,
        )) as UpdateTypeDto;
        expect(dto.siesaInventoryType).toBeNull();
      }
      await expect(
        pipe.transform({ siesaInventoryUnit: 'UNIDA' }, meta),
      ).rejects.toMatchObject({
        response: {
          errors: {
            siesaInventoryUnit: ['Unidad de inventario: máximo 4 caracteres'],
          },
        },
      });
    });

    it('vacío o null borra el código', async () => {
      for (const value of ['', '   ', null]) {
        const dto = plainToInstance(UpdateTypeDto, {
          siesaInventoryType: value,
        });
        expect(dto.siesaInventoryType).toBeNull();
        expect(await validate(dto)).toHaveLength(0);
      }
    });

    it('al crear un tipo los códigos son opcionales', async () => {
      expect(
        await errorsOf(CreateTypeDto, { name: 'Celda', code: 'CELDA' }),
      ).toEqual({});
    });
  });

  describe('TypeService', () => {
    const transformador = (): Type =>
      ({
        id: 1002,
        name: 'Transformador',
        code: 'TRAFO',
        siesaInventoryType: 'INV1430',
        siesaInventoryUnit: 'UND',
        siesaSerialConfig: '1',
        deletedAt: null,
      }) as Type;

    const setup = () => {
      const row = transformador();
      const types = {
        findOne: jest.fn(async ({ where }: { where: { id?: number } }) =>
          where.id === row.id ? row : null,
        ),
        find: jest.fn(async () => [row]),
        update: jest.fn(async (_id: number, changes: Partial<Type>) => {
          Object.assign(row, changes);
        }),
        create: jest.fn((entity: Partial<Type>) => entity),
        save: jest.fn(async (entity: Partial<Type>) => ({
          id: 2000,
          ...entity,
        })),
      };
      const service = new TypeService(
        types as unknown as Repository<Type>,
        { find: jest.fn(async () => []) } as unknown as Repository<SubType>,
      );
      return { service, types, row };
    };

    it('cambia solo el código que se mandó', async () => {
      const { service, types } = setup();

      const result = await service.update(1002, { siesaSerialConfig: '10' });

      expect(types.update).toHaveBeenCalledWith(1002, {
        siesaSerialConfig: '10',
      });
      expect(result).toMatchObject({
        siesaInventoryType: 'INV1430',
        siesaInventoryUnit: 'UND',
        siesaSerialConfig: '10',
      });
    });

    it('null borra el código', async () => {
      const { service, types } = setup();

      await service.update(1002, { siesaInventoryType: null });

      expect(types.update).toHaveBeenCalledWith(1002, {
        siesaInventoryType: null,
      });
    });

    it('no escribe si los códigos no cambian', async () => {
      const { service, types } = setup();

      await service.update(1002, {
        siesaInventoryType: 'INV1430',
        siesaInventoryUnit: 'UND',
      });

      expect(types.update).not.toHaveBeenCalled();
    });

    it('crea un tipo con sus códigos', async () => {
      const { service, types } = setup();
      types.findOne.mockResolvedValue(null);

      await service.create({
        name: 'Celda',
        code: 'CELDA',
        siesaInventoryType: 'INV1431',
      });

      expect(types.create).toHaveBeenCalledWith({
        name: 'Celda',
        code: 'CELDA',
        siesaInventoryType: 'INV1431',
      });
    });
  });
});
