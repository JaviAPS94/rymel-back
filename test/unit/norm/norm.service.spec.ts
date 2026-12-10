import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { File as MulterFile } from 'multer';
import { NormService } from '../../../src/modules/norm/services/norm.service';
import { CreateNormDto } from '../../../src/modules/norm/dtos/create-norm.dto';
import { Country } from '../../../src/modules/country/entities/country.entity';
import { Norm } from '../../../src/modules/norm/entities/norm.entity';
import { Element } from '../../../src/modules/element/entities/element.entity';
import { SubType } from '../../../src/modules/subtype/entities/subtype.entity';
import { SapReferenceService } from '../../../src/modules/element-format/services/sap-reference.service';
import { ElementDescriptionService } from '../../../src/modules/element-format/services/element-description.service';
import { SpecialItem } from '../../../src/modules/element/entities/special-item.entity';

describe('NormService', () => {
  let service: NormService;
  let sapReference: { resolveForSave: jest.Mock };
  let description: { resolveForSave: jest.Mock };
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
        // La norma 7 ya tiene el elemento 50 (el que editan las pruebas).
        find: jest.fn(async (_entity, options) =>
          options?.where?.norm?.id === 7
            ? [Object.assign(new Element(), { id: 50 })]
            : [],
        ),
        save: jest.fn(async (entity) => entity),
        remove: jest.fn(),
      },
    };

    sapReference = {
      resolveForSave: jest.fn(async () => ({
        sapReference: 'CALCULADA',
        sapReferenceFormatId: 1,
        sapReferenceSegments: '[]',
        sapReferenceManual: false,
      })),
    };

    description = {
      resolveForSave: jest.fn(async () => ({
        description: 'DESCRIPCION CALCULADA',
        descriptionFormatId: 6,
      })),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NormService,
        {
          provide: DataSource,
          useValue: { createQueryRunner: jest.fn(() => queryRunner) },
        },
        { provide: getRepositoryToken(Norm), useValue: {} },
        { provide: SapReferenceService, useValue: sapReference },
        { provide: ElementDescriptionService, useValue: description },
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
      found(country, subType);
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
        sapReference: 'CALCULADA',
        sapReferenceFormatId: 1,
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
      // el elemento de la petición no trae id: es nuevo

      await service.createNorm({ ...normData, id: 7 }, files);

      expect(queryRunner.manager.remove).toHaveBeenCalledWith(stale);
      expect(queryRunner.commitTransaction).toHaveBeenCalled();
    });

    it.each([undefined, '', 'abc', 0, -3])(
      'con id %p crea una norma nueva sin buscar ninguna existente',
      async (id) => {
        found(country, subType);

        await service.createNorm({ ...normData, id } as CreateNormDto, files);

        expect(queryRunner.manager.findOne).not.toHaveBeenCalledWith(
          Norm,
          expect.anything(),
        );
        expect(queryRunner.commitTransaction).toHaveBeenCalled();
      },
    );

    it('con un id que no existe, lanza 404 y no crea otra norma', async () => {
      found(country, null);

      await expect(
        service.createNorm({ ...normData, id: 404 }, files),
      ).rejects.toThrow(new NotFoundException('No existe la norma 404'));
      expect(queryRunner.manager.save).not.toHaveBeenCalled();
      expect(queryRunner.rollbackTransaction).toHaveBeenCalled();
    });

    it('acepta el id como texto, tal como llega del formulario', async () => {
      const existing = Object.assign(new Norm(), { id: 7, elements: [] });
      found(country, existing, subType);

      await service.createNorm(
        { ...normData, id: '7' } as unknown as CreateNormDto,
        files,
      );

      expect(queryRunner.manager.findOne).toHaveBeenCalledWith(Norm, {
        where: { id: 7 },
        relations: ['elements'],
      });
    });

    it('un elemento de otra norma da 400 y no se mueve', async () => {
      found(country, null);
      const otherNormElement = {
        ...normData.elements[0],
        id: 3050,
      };

      await expect(
        service.createNorm(
          { ...normData, elements: [otherNormElement] },
          files,
        ),
      ).rejects.toThrow(
        new BadRequestException(
          'Elemento 1: el elemento 3050 no pertenece a esta norma',
        ),
      );
      expect(queryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(queryRunner.manager.findOne).not.toHaveBeenCalledWith(
        Element,
        expect.anything(),
      );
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
      found(country, null);

      await expect(service.createNorm(normData, files)).rejects.toThrow(
        new NotFoundException('SubType not found'),
      );
      expect(queryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(queryRunner.release).toHaveBeenCalled();
    });

    it('revierte si falla cualquier guardado', async () => {
      found(country);
      queryRunner.manager.save.mockRejectedValueOnce(new Error('Save Error'));

      await expect(service.createNorm(normData, files)).rejects.toThrow(
        'Save Error',
      );
      expect(queryRunner.rollbackTransaction).toHaveBeenCalled();
      expect(queryRunner.release).toHaveBeenCalled();
    });
  });

  describe('referencia SAP al guardar (design D5)', () => {
    const existingNorm = Object.assign(new Norm(), { id: 7, elements: [] });
    const stored = () =>
      Object.assign(new Element(), {
        id: 50,
        subType,
        values: JSON.stringify([
          { key: 'power', name: 'Potencia', type: 'number', value: '15' },
        ]),
        sapReference: '1-15-NTCA-CO',
        sapReferenceFormatId: 1,
        sapReferenceSegments: '[{"role":"POTENCIA","value":"15"}]',
        sapReferenceManual: false,
        description: 'TRAFO 1F 15KVA',
        descriptionFormatId: 6,
      });
    const editing = (element: Partial<CreateNormDto['elements'][number]>) =>
      ({
        ...normData,
        id: 7,
        elements: [{ ...normData.elements[0], id: 50, ...element }],
      }) as CreateNormDto;
    const savedElement = (): Element =>
      queryRunner.manager.save.mock.calls
        .map(([entity]) => entity)
        .find((entity) => entity instanceof Element);

    it('un elemento nuevo se calcula con el nombre y el país de la norma', async () => {
      found(country, subType);

      await service.createNorm(normData, files);

      expect(sapReference.resolveForSave).toHaveBeenCalledWith(
        expect.objectContaining({
          subTypeId: 1002,
          normName: 'Test Norm',
          countryId: 1,
          sapReference: 'CV-15',
          label: 'Elemento 1',
        }),
      );
    });

    it('cambiar el nombre de la norma no toca la referencia de un elemento intacto', async () => {
      found(country, existingNorm, stored(), subType);

      await service.createNorm(
        { ...editing({ sapReference: 'otra' }), name: 'NTCA2' },
        files,
      );

      expect(sapReference.resolveForSave).not.toHaveBeenCalled();
      expect(savedElement()).toMatchObject({
        sapReference: '1-15-NTCA-CO',
        sapReferenceFormatId: 1,
      });
    });

    it('si cambian los valores, se vuelve a calcular', async () => {
      found(country, existingNorm, stored(), subType);

      await service.createNorm(
        editing({ values: [{ key: 'power', value: '25' }] }),
        files,
      );

      expect(sapReference.resolveForSave).toHaveBeenCalled();
      expect(savedElement().sapReference).toBe('CALCULADA');
    });

    it('si cambia el subtipo, se vuelve a calcular', async () => {
      const other = Object.assign(new SubType(), { id: 2000 });
      found(country, existingNorm, stored(), other);

      await service.createNorm(editing({ subType: 2000 }), files);

      expect(sapReference.resolveForSave).toHaveBeenCalled();
    });

    it('escribirla a mano en un elemento intacto sí se guarda', async () => {
      found(country, existingNorm, stored(), subType);

      await service.createNorm(
        editing({ sapReference: '1-15-ESPECIAL', sapReferenceManual: true }),
        files,
      );

      expect(sapReference.resolveForSave).toHaveBeenCalledWith(
        expect.objectContaining({
          sapReference: '1-15-ESPECIAL',
          sapReferenceManual: true,
        }),
      );
    });

    it('restablecer una manual la vuelve a calcular', async () => {
      found(
        country,
        existingNorm,
        Object.assign(stored(), { sapReferenceManual: true }),
        subType,
      );

      await service.createNorm(
        editing({ sapReference: '1-15-NTCA-CO', sapReferenceManual: false }),
        files,
      );

      expect(sapReference.resolveForSave).toHaveBeenCalled();
    });
  });
  describe('descripción al guardar (element-description-format D5)', () => {
    const existingNorm = Object.assign(new Norm(), { id: 7, elements: [] });
    const stored = (extra: Partial<Element> = {}) =>
      Object.assign(new Element(), {
        id: 50,
        subType,
        values: JSON.stringify([{ key: 'power', value: '15' }]),
        sapReference: '1-15-NTCA-CO',
        sapReferenceManual: false,
        description: 'TRAFO 1F 15KVA',
        descriptionFormatId: 6,
        ...extra,
      });
    const editing = (element: Partial<CreateNormDto['elements'][number]>) =>
      ({
        ...normData,
        id: 7,
        elements: [
          {
            ...normData.elements[0],
            id: 50,
            sapReference: '1-15-NTCA-CO',
            ...element,
          },
        ],
      }) as CreateNormDto;
    const savedElement = (): Element =>
      queryRunner.manager.save.mock.calls
        .map(([entity]) => entity)
        .find((entity) => entity instanceof Element);

    it('un elemento nuevo la calcula', async () => {
      found(country, subType);

      await service.createNorm(normData, files);

      expect(description.resolveForSave).toHaveBeenCalledWith(
        expect.objectContaining({
          subTypeId: 1002,
          special: false,
          label: 'Elemento 1',
        }),
      );
      expect(savedElement()).toMatchObject({
        description: 'DESCRIPCION CALCULADA',
        descriptionFormatId: 6,
      });
    });

    it('cambiar el nombre de la norma no la recalcula', async () => {
      found(country, existingNorm, stored(), subType);

      await service.createNorm({ ...editing({}), name: 'NTCA2' }, files);

      expect(description.resolveForSave).not.toHaveBeenCalled();
      expect(savedElement()).toMatchObject({
        description: 'TRAFO 1F 15KVA',
        descriptionFormatId: 6,
      });
    });

    it('si cambian los valores, la recalcula', async () => {
      found(country, existingNorm, stored(), subType);

      await service.createNorm(
        editing({ values: [{ key: 'power', value: '25' }] }),
        files,
      );

      expect(description.resolveForSave).toHaveBeenCalled();
      expect(savedElement().description).toBe('DESCRIPCION CALCULADA');
    });

    it('si cambia el ítem especial, la recalcula', async () => {
      const special = Object.assign(new SpecialItem(), { id: 2, letter: 'B' });
      found(country, existingNorm, stored(), subType, special);

      await service.createNorm(editing({ specialItem: 2 }), files);

      expect(description.resolveForSave).toHaveBeenCalledWith(
        expect.objectContaining({ special: true }),
      );
    });

    it('un elemento sin descripción la recibe aunque no haya cambiado', async () => {
      found(
        country,
        existingNorm,
        stored({ description: null, descriptionFormatId: null }),
        subType,
      );

      await service.createNorm(editing({}), files);

      expect(description.resolveForSave).toHaveBeenCalled();
      expect(sapReference.resolveForSave).not.toHaveBeenCalled();
    });

    it('si el tipo no tiene formato de descripción, queda vacía sin error', async () => {
      description.resolveForSave.mockResolvedValueOnce({
        description: null,
        descriptionFormatId: null,
      });
      found(country, subType);

      await service.createNorm(normData, files);

      expect(queryRunner.commitTransaction).toHaveBeenCalled();
      expect(savedElement().description).toBeNull();
    });
  });
});
