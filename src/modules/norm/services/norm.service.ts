import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, Repository } from 'typeorm';
import { CreateNormDto, ElementDto } from '../dtos/create-norm.dto';
import { Norm } from '../entities/norm.entity';
import { Country } from '../../country/entities/country.entity';
import { Element } from '../../element/entities/element.entity';
import { File as MulterFile } from 'multer';
import { SubType } from '../../subtype/entities/subtype.entity';
import { SpecialItem } from 'src/modules/element/entities/special-item.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { PaginationDto } from 'src/common/dtos/pagination.dto';
import { NormPaginatedMapper } from '../mappers/norm-paginated.mapper';
import { SapReferenceService } from 'src/modules/element-format/services/sap-reference.service';
import { ElementDescriptionService } from 'src/modules/element-format/services/element-description.service';
import { canonicalValues } from 'src/modules/element-format/element-format.rules';

/** El id si es un entero positivo (número o texto); si no, `null`. */
const toPositiveId = (value: unknown): number | null => {
  const id = typeof value === 'string' ? Number(value.trim()) : value;
  return typeof id === 'number' && Number.isInteger(id) && id > 0 ? id : null;
};

@Injectable()
export class NormService {
  constructor(
    private dataSource: DataSource,
    @InjectRepository(Norm)
    private readonly normRepository: Repository<Norm>,
    private readonly sapReferenceService: SapReferenceService,
    private readonly descriptionService: ElementDescriptionService,
  ) {}

  async createNorm(
    normData: CreateNormDto,
    files: MulterFile[],
  ): Promise<void> {
    const queryRunner = this.dataSource.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const country = await queryRunner.manager.findOne(Country, {
        where: { id: normData.country },
      });

      if (!country) {
        throw new NotFoundException('Country not found');
      }

      // Con `where: { id: undefined }` TypeORM ignora el filtro y devuelve la
      // primera norma: solo se busca si el id es un entero positivo.
      const normId = toPositiveId(normData.id);
      let norm = normId
        ? await queryRunner.manager.findOne(Norm, {
            where: { id: normId },
            relations: ['elements'], // Ensure elements are loaded
          })
        : null;
      if (normId && !norm) {
        throw new NotFoundException(`No existe la norma ${normId}`);
      }

      if (norm) {
        norm.version = normData.version;
        norm.name = normData.name;
        norm.country = country;
        norm.normFile = await this.processNormFile(files);
        norm = await queryRunner.manager.save(norm);
      } else {
        norm = new Norm();
        norm.name = normData.name;
        norm.version = normData.version;
        norm.country = country;
        norm.normFile = await this.processNormFile(files);
        norm = await queryRunner.manager.save(norm);
      }

      // **Handle Element Deletion** (Remove elements that are no longer in the request)
      const existingElements = await queryRunner.manager.find(Element, {
        where: { norm: { id: norm.id } },
      });

      const requestElementIds = new Set(normData.elements.map((e) => e.id));

      for (const existingElement of existingElements) {
        if (!requestElementIds.has(existingElement.id)) {
          await queryRunner.manager.remove(existingElement);
        }
      }

      const ownElementIds = new Set(existingElements.map((e) => e.id));
      for (const [elementIndex, elementData] of normData.elements.entries()) {
        // Un id de elemento solo vale si es de esta norma; si no, se movería
        // un elemento de otra norma a esta.
        const elementId = toPositiveId(elementData.id);
        if (elementData.id && !(elementId && ownElementIds.has(elementId))) {
          throw new BadRequestException(
            `Elemento ${elementIndex + 1}: el elemento ${elementData.id} no pertenece a esta norma`,
          );
        }
        const previous = elementId
          ? await queryRunner.manager.findOne(Element, {
              where: { id: elementId },
              relations: ['subType', 'specialItem'],
            })
          : null;
        const element = previous ?? new Element();
        // `element` y `previous` son el mismo objeto: se anota antes de cambiarlo.
        const previousSpecialItemId = previous?.specialItem?.id ?? null;

        const subType = await queryRunner.manager.findOne(SubType, {
          where: { id: elementData.subType },
        });

        if (!subType) {
          throw new NotFoundException('SubType not found');
        }

        if (elementData.specialItem) {
          const specialItem = await queryRunner.manager.findOne(SpecialItem, {
            where: { id: elementData.specialItem },
          });

          if (!specialItem) {
            throw new NotFoundException('SpecialItem not found');
          }

          element.specialItem = specialItem;
        }

        const processedValues = await this.processValues(
          elementData,
          files,
          elementIndex,
        );

        if (
          this.sapReferenceMustBeResolved(
            previous,
            elementData,
            subType,
            processedValues,
          )
        ) {
          Object.assign(
            element,
            await this.sapReferenceService.resolveForSave({
              subTypeId: subType.id,
              normName: normData.name,
              countryId: country.id,
              values: processedValues,
              sapReference: elementData.sapReference,
              sapReferenceManual: elementData.sapReferenceManual,
              label: `Elemento ${elementIndex + 1}`,
            }),
          );
        }

        if (
          this.descriptionMustBeResolved(
            previous,
            previousSpecialItemId,
            subType,
            processedValues,
            elementData.specialItem,
          )
        ) {
          Object.assign(
            element,
            await this.descriptionService.resolveForSave({
              subTypeId: subType.id,
              normName: normData.name,
              countryId: country.id,
              values: processedValues,
              special: Boolean(elementData.specialItem),
              specialLetter: elementData.specialItem
                ? element.specialItem?.letter
                : undefined,
              label: `Elemento ${elementIndex + 1}`,
            }),
          );
        }

        element.norm = norm;
        element.subType = subType;
        element.values = JSON.stringify(processedValues);

        await queryRunner.manager.save(element);
      }

      await queryRunner.commitTransaction();
    } catch (err) {
      await queryRunner.rollbackTransaction();
      throw err;
    } finally {
      await queryRunner.release();
    }
  }

  /**
   * Las referencias se congelan (design D5): solo se calculan para un elemento
   * nuevo, uno al que le cambiaron subtipo o valores, o cuando el usuario la
   * escribe a mano o la restablece. Cambiar el nombre o el país de la norma,
   * o el formato activo, no toca las referencias ya emitidas.
   */
  private sapReferenceMustBeResolved(
    previous: Element | null,
    elementData: ElementDto,
    subType: SubType,
    processedValues: Record<string, any>[],
  ): boolean {
    if (!previous) return true;
    if (previous.subType?.id !== subType.id) return true;
    let previousValues: Record<string, any>[] = [];
    try {
      previousValues = JSON.parse(previous.values ?? '[]');
    } catch {
      return true;
    }
    if (canonicalValues(previousValues) !== canonicalValues(processedValues)) {
      return true;
    }
    const received = elementData.sapReference?.trim() ?? '';
    if (elementData.sapReferenceManual === true) {
      return received !== (previous.sapReference ?? '');
    }
    if (elementData.sapReferenceManual === false) {
      return Boolean(previous.sapReferenceManual);
    }
    return false;
  }

  /**
   * La descripción se congela igual que la referencia (design D5 de
   * `element-description-format`): se calcula para un elemento nuevo, uno al
   * que le cambiaron subtipo, valores o ítem especial, o uno que todavía no la
   * tiene (creado antes de que su tipo tuviera formato).
   */
  private descriptionMustBeResolved(
    previous: Element | null,
    previousSpecialItemId: number | null,
    subType: SubType,
    processedValues: Record<string, any>[],
    specialItemId: number | undefined,
  ): boolean {
    if (!previous || !previous.description) return true;
    if (previous.subType?.id !== subType.id) return true;
    // Sin ítem en la petición no se cuenta como cambio: el back nunca lo borra.
    if (specialItemId && previousSpecialItemId !== Number(specialItemId)) {
      return true;
    }
    let previousValues: Record<string, any>[] = [];
    try {
      previousValues = JSON.parse(previous.values ?? '[]');
    } catch {
      return true;
    }
    return canonicalValues(previousValues) !== canonicalValues(processedValues);
  }

  private async processNormFile(files: MulterFile): Promise<string> {
    const file = files.find((file) => file.fieldname === 'normFile');
    return `uploads/${file.filename}`;
  }

  private async processValues(
    elementData: ElementDto,
    files: MulterFile[],
    elementIndex: number,
  ): Promise<Record<string, any>[]> {
    const processedValues: Record<string, any>[] = [];

    for (const [valueIndex, value] of elementData.values.entries()) {
      if (value.type === 'file') {
        const findFile = files.find((file) =>
          file.fieldname.includes(
            `[${elementIndex}].values[${valueIndex}].value`,
          ),
        );
        const filePath = `uploads/${findFile.filename}`;
        processedValues.push({
          ...value,
          value: filePath,
        });
      } else {
        processedValues.push(value);
      }
    }

    return processedValues;
  }

  async getAllNormsPaginated(paginationDto: PaginationDto) {
    const { page, limit, country, name } = paginationDto;

    const queryBuilder = this.normRepository
      .createQueryBuilder('norm')
      .leftJoinAndSelect('norm.normSpecification', 'normSpecification')
      .leftJoinAndSelect('norm.country', 'country')
      .leftJoinAndSelect('norm.elements', 'elements')
      .leftJoinAndSelect('elements.subType', 'subType')
      .skip((page - 1) * limit)
      .take(limit)
      .orderBy('norm.createdAt', 'DESC');

    if (country) {
      queryBuilder.andWhere('country.id = :id', { id: country });
    }

    if (name) {
      queryBuilder.andWhere('norm.name LIKE :name', {
        name: `%${name}%`,
      });
    }

    const [data, total] = await queryBuilder.getManyAndCount();

    return {
      data: data.map((norm) => NormPaginatedMapper.toDto(norm)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async getById(id: number) {
    const norm = await this.normRepository.findOne({
      where: { id },
      relations: [
        'country',
        'elements',
        'normSpecification',
        'elements.subType.type',
      ],
    });

    if (!norm) {
      throw new NotFoundException('Norm not found');
    }

    return NormPaginatedMapper.toDto(norm);
  }
}
