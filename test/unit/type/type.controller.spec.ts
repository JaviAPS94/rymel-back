import { Test, TestingModule } from '@nestjs/testing';
import { TypeController } from '../../../src/modules/type/type.controller';
import { TypeService } from '../../../src/modules/type/type.service';
import { Type } from '../../../src/modules/type/entities/type.entity';

const transformador = (): Type => ({
  id: 1002,
  name: 'Transformador',
  code: 'TRAFO',
  siesaInventoryType: 'INV1430',
  siesaInventoryUnit: 'UND',
  siesaSerialConfig: '1',
  siesaOrderUnit: null,
  siesaTaxGroup: null,
  siesaWarehouse: 'RCAL',
  siesaSalesUnit: null,
  siesaDescriptionCode: null,
  subTypes: [],
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
});

describe('TypeController', () => {
  let controller: TypeController;
  let service: jest.Mocked<TypeService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [TypeController],
      providers: [
        {
          provide: TypeService,
          useValue: {
            findAllWithFields: jest.fn(),
            findAdminList: jest.fn(),
            create: jest.fn(),
          },
        },
      ],
    }).compile();

    controller = module.get<TypeController>(TypeController);
    service = module.get<jest.Mocked<TypeService>>(TypeService);
  });

  it('debe estar definido', () => {
    expect(controller).toBeDefined();
  });

  describe('findAllWithFields (GET /type)', () => {
    it('devuelve los tipos activos tal cual, con su código', async () => {
      const types = [transformador()];
      service.findAllWithFields.mockResolvedValue(types);

      const result = await controller.findAllWithFields();

      expect(result).toEqual(types);
      expect(result[0].code).toBe('TRAFO');
    });
  });

  describe('findAdminList (GET /type/admin)', () => {
    it('incluye los borrados solo con includeDeleted=true', async () => {
      service.findAdminList.mockResolvedValue([
        { ...transformador(), subTypeCount: 28 },
      ]);

      const result = await controller.findAdminList('true');
      await controller.findAdminList(undefined);

      expect(result).toEqual([
        {
          id: 1002,
          name: 'Transformador',
          code: 'TRAFO',
          siesaInventoryType: 'INV1430',
          siesaInventoryUnit: 'UND',
          siesaSerialConfig: '1',
          siesaOrderUnit: null,
          siesaTaxGroup: null,
          siesaWarehouse: 'RCAL',
          siesaSalesUnit: null,
          siesaDescriptionCode: null,
          subTypeCount: 28,
          deletedAt: null,
        },
      ]);
      expect(service.findAdminList).toHaveBeenNthCalledWith(1, true);
      expect(service.findAdminList).toHaveBeenNthCalledWith(2, false);
    });
  });

  describe('create (POST /type)', () => {
    it('devuelve el tipo creado sin subtipos', async () => {
      service.create.mockResolvedValue({ ...transformador(), id: 2000 });

      const result = await controller.create({
        name: 'Transformador',
        code: 'TRAFO',
      });

      expect(result).toMatchObject({ id: 2000, subTypeCount: 0 });
    });
  });
});
