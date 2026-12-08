import { Test, TestingModule } from '@nestjs/testing';
import { HttpException } from '@nestjs/common';
import { NormController } from '../../../src/modules/norm/norm.controller';
import { NormService } from '../../../src/modules/norm/services/norm.service';
import { CreateNormDto } from '../../../src/modules/norm/dtos/create-norm.dto';
import { NormSpecificationService } from '../../../src/modules/norm/services/norm-specification.service';
import { File as MulterFile } from 'multer';

describe('NormController', () => {
  let controller: NormController;
  let normService: NormService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [NormController],
      providers: [
        {
          provide: NormService,
          useValue: {
            createNorm: jest.fn(),
          },
        },
        { provide: NormSpecificationService, useValue: {} },
      ],
    }).compile();

    controller = module.get<NormController>(NormController);
    normService = module.get<NormService>(NormService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('createNorm', () => {
    const mockNormData = {
      id: undefined,
      name: 'Test Norm',
      version: '1.0',
      country: 1,
      elements: [
        {
          subType: 1002,
          specialItem: undefined,
          sapReference: 'CV-15',
          values: [{ key: 'power', value: '15' }],
        },
      ],
    } as CreateNormDto;
    const files = [
      { fieldname: 'normFile', filename: 'norma.pdf' },
    ] as MulterFile[];

    it('should call NormService.createNorm and return void', async () => {
      await controller.createNorm(mockNormData, files);

      expect(normService.createNorm).toHaveBeenCalledWith(mockNormData, files);
    });

    it('should throw an HttpException when NormService.createNorm throws an error', async () => {
      const errorMessage = 'Country not found';
      const errorStatus = 404;

      (normService.createNorm as jest.Mock).mockRejectedValue(
        new HttpException(errorMessage, errorStatus),
      );

      await expect(controller.createNorm(mockNormData, files)).rejects.toThrow(
        HttpException,
      );
      await expect(controller.createNorm(mockNormData, files)).rejects.toThrow(
        errorMessage,
      );
    });
  });
});
