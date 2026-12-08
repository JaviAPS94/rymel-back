import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { File as MulterFile } from 'multer';
import { NormService } from '../../../src/modules/norm/services/norm.service';
import { CreateNormDto } from '../../../src/modules/norm/dtos/create-norm.dto';
import { Country } from '../../../src/modules/country/entities/country.entity';
import { Norm } from '../../../src/modules/norm/entities/norm.entity';
import { Element } from '../../../src/modules/element/entities/element.entity';
import { SubType } from '../../../src/modules/subtype/entities/subtype.entity';

describe('NormService', () => {
  let service: NormService;
  let queryRunner: {
    connect: jest.Mock;
    startTransaction: jest.Mock;
    commitTransaction: jest.Mock;
    rollbackTransaction: jest.Mock;
    release: jest.Mock;
    manager: {
      findOne: jest.Mock;
      find: jest.Mock;
      save: jest.Mock;
      remove: jest.Mock;
    };
  };

  const normData = {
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

  const country = Object.assign(new Country(), { id: 1 });
  const subType = Object.assign(new SubType(), { id: 1002 });

  beforeEach(async () => {
    queryRunner = {
      connect: jest.fn(),
      startTransaction: jest.fn(),
      commitTransaction: jest.fn(),
      rollbackTransaction: jest.fn(),
      release: jest.fn(),
      manager: {
        findOne: jest.fn(),
        find: jest.fn().mockResolvedValue([]),
        save: jest.fn(async (entity) => entity),
        remove: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NormService,
        {
          provide: DataSource,
          useValue: { createQueryRunner: jest.fn(() => queryRunner) },
        },
        { provide: getRepositoryToken(Norm), useValue: {} },
      ],
    }).compile();

    service = module.get<NormService>(NormService);
  });

  /** País, norma existente (null = nueva) y subtipo, en el orden en que se buscan. */
  const found = (...results: unknown[]) =>
    results.forEach((result) =>
      queryRunner.manager.findOne.mockResolvedValueOnce(result),
    );

  describe('createNorm', () => {
    it('crea la norma con su archivo y sus elementos dentro de una transacción', async () => {
      found(country, null, subType);
      queryRunner.manager.save.mockImplementationOnce(async (norm: Norm) =>
        Object.assign(norm, { id: 7 }),
      );

      await service.createNorm(normData, files);

      expect(queryRunner.manager.findOne).toHaveBeenCalledWith(Country, {
        where: { id: 1 },
      });
      expect(queryRunner.manager.findOne).toHaveBeenCalledWith(SubType, {
        where: { id: 1002 },
      });
      expect(queryRunner.manager.save).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          name: 'Test Norm',
          version: '1.0',
          country,
          normFile: 'uploads/norma.pdf',
        }),
      );
      const element: Element = queryRunner.manager.save.mock.calls[1][0];
      expect(element).toBeInstanceOf(Element);
      expect(element).toMatchObject({
        subType,
        sapReference: 'CV-15',
        values: JSON.stringify([{ key: 'power', value: '15' }]),
      });
      expect(element.norm.id).toBe(7);
      expect(queryRunner.commitTransaction).toHaveBeenCalled();
      expect(queryRunner.release).toHaveBeenCalled();
    });

    it('al editar, borra los elementos que ya no vienen en la petición', async () => {
      const existing = Object.assign(new Norm(), { id: 7, elements: [] });
      const stale = Object.assign(new Element(), { id: 99 });
      found(country, existing, subType);
      queryRunner.manager.find.mockResolvedValueOnce([stale]);

      await service.createNorm({ ...normData, id: 7 }, files);

      expect(queryRunner.manager.remove).toHaveBeenCalledWith(stale);
      expect(queryRunner.commitTransaction).toHaveBeenCalled();
    });

    it('si el país no existe, lanza 404 y revierte', async () => {
      found(null);

      await expect(service.createNorm(normData, files)).rejects.toThrow(
        new NotFoundException('Country not found'),
      );
      expect(queryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(queryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(queryRunner.release).toHaveBeenCalled();
    });

    it('si el subtipo no existe, lanza 404 y revierte', async () => {
      found(country, null, null);

      await expect(service.createNorm(normData, files)).rejects.toThrow(
        new NotFoundException('SubType not found'),
      );
      expect(queryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(queryRunner.release).toHaveBeenCalled();
    });

    it('revierte si falla cualquier guardado', async () => {
      found(country, null);
      queryRunner.manager.save.mockRejectedValueOnce(new Error('Save Error'));

      await expect(service.createNorm(normData, files)).rejects.toThrow(
        'Save Error',
      );
      expect(queryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(queryRunner.release).toHaveBeenCalled();
    });
  });
});
