import { Test, TestingModule } from '@nestjs/testing';
import { ElementController } from '../../../src/modules/element/element.controller';
import { ElementService } from '../../../src/modules/element/services/element.service';
import { SpecialItemService } from '../../../src/modules/element/services/special-item.service';
import { Element } from '../../../src/modules/element/entities/element.entity';
import { ElementResponseDto } from '../../../src/modules/element/dtos/element.dto';

describe('ElementController', () => {
  let controller: ElementController;
  let elementService: ElementService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [ElementController],
      providers: [
        {
          provide: ElementService,
          useValue: {
            getElementsByFilters: jest.fn(),
          },
        },
        { provide: SpecialItemService, useValue: {} },
      ],
    }).compile();

    controller = module.get<ElementController>(ElementController);
    elementService = module.get<ElementService>(ElementService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('getElementsByFilters', () => {
    it('devuelve los elementos con su subtipo y la norma con su país', async () => {
      const mockElements = [
        {
          id: 1,
          values: JSON.stringify({ key: 'value' }),
          sapReference: 'CV-15KVA',
          subType: { id: 1002, name: 'Convencional', code: 'CV' },
          norm: {
            id: 1,
            name: 'Norm 1',
            version: '1.0',
            country: { id: 1, name: 'Colombia', isoCode: 'CO' },
          },
        },
      ] as unknown as Element[];

      const expectedResponse: ElementResponseDto[] = [
        Object.assign(new ElementResponseDto(), {
          id: 1,
          values: { key: 'value' },
          subType: { id: 1002, name: 'Convencional' },
          norm: {
            id: 1,
            name: 'Norm 1',
            version: '1.0',
            country: { id: 1, name: 'Colombia', isoCode: 'CO' },
          },
        }),
      ];

      (elementService.getElementsByFilters as jest.Mock).mockResolvedValue(
        mockElements,
      );

      const result = await controller.getElementsByFilters(
        1,
        'test',
        'Convencional',
        'CV',
      );

      expect(elementService.getElementsByFilters).toHaveBeenCalledWith(
        1,
        'test',
        'Convencional',
        'CV',
      );
      expect(result).toEqual(expectedResponse);
    });

    it('devuelve un arreglo vacío si no hay elementos', async () => {
      (elementService.getElementsByFilters as jest.Mock).mockResolvedValue([]);

      const result = await controller.getElementsByFilters(
        1,
        'non-existing',
        undefined,
        undefined,
      );

      expect(elementService.getElementsByFilters).toHaveBeenCalledWith(
        1,
        'non-existing',
        undefined,
        undefined,
      );
      expect(result).toEqual([]);
    });
  });
});
