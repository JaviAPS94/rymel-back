import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { TypeService } from '../../../src/modules/type/type.service';
import { Type } from '../../../src/modules/type/entities/type.entity';
import { SubType } from '../../../src/modules/subtype/entities/subtype.entity';

/**
 * Lo básico de `TypeService` con el módulo de Nest. Las reglas de código,
 * borrado y restauración están en
 * `src/modules/subtype/type-subtype-catalog.spec.ts`.
 */
describe('TypeService', () => {
  let service: TypeService;
  let types: jest.Mocked<Repository<Type>>;
  let subTypes: jest.Mocked<Repository<SubType>>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TypeService,
        {
          provide: getRepositoryToken(Type),
          useValue: { find: jest.fn() },
        },
        {
          provide: getRepositoryToken(SubType),
          useValue: { find: jest.fn() },
        },
      ],
    }).compile();

    service = module.get<TypeService>(TypeService);
    types = module.get(getRepositoryToken(Type));
    subTypes = module.get(getRepositoryToken(SubType));
  });

  it('debe estar definido', () => {
    expect(service).toBeDefined();
  });

  describe('findAllWithFields', () => {
    it('pide solo los tipos no borrados', async () => {
      types.find.mockResolvedValue([]);

      await service.findAllWithFields();

      expect(types.find).toHaveBeenCalledWith({
        where: { deletedAt: IsNull() },
      });
    });
  });

  describe('findAdminList', () => {
    it('cuenta los subtipos activos de cada tipo', async () => {
      types.find.mockResolvedValue([
        { id: 1, name: 'A', code: 'A' } as Type,
        { id: 2, name: 'B', code: 'B' } as Type,
      ]);
      subTypes.find.mockResolvedValue([
        { id: 10, typeId: 1 } as SubType,
        { id: 11, typeId: 1 } as SubType,
      ]);

      const result = await service.findAdminList(false);

      expect(result.map((type) => type.subTypeCount)).toEqual([2, 0]);
      expect(subTypes.find).toHaveBeenCalledWith({
        where: { deletedAt: IsNull() },
      });
    });
  });
});
