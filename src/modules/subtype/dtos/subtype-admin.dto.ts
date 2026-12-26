import { ApiProperty, OmitType, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  CATALOG_CODE_MESSAGE,
  CATALOG_CODE_PATTERN,
  normalizeCode,
  trimString,
} from '../../type/catalog-code';

export class CreateSubTypeDto {
  @ApiProperty({ example: 'Pedestal Radial Antifraude' })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El nombre es obligatorio' })
  @MaxLength(255)
  name: string;

  @ApiProperty({ example: 'PRAF', description: CATALOG_CODE_MESSAGE })
  @Transform(({ value }) => normalizeCode(value))
  @IsString()
  @Matches(CATALOG_CODE_PATTERN, { message: CATALOG_CODE_MESSAGE })
  code: string;

  @ApiProperty({ example: 1002 })
  @IsInt({ message: 'typeId es obligatorio' })
  typeId: number;

  @ApiProperty({
    example: 2,
    description: 'Campo cuyas claves usan los valores de los elementos',
  })
  @IsInt({ message: 'fieldId es obligatorio' })
  fieldId: number;

  @ApiProperty({ example: 2 })
  @IsInt({ message: 'designTypeId es obligatorio' })
  designTypeId: number;
}

/** El tipo de un subtipo no cambia después de creado. */
export class UpdateSubTypeDto extends PartialType(
  OmitType(CreateSubTypeDto, ['typeId'] as const),
) {}

export class SubTypeAdminOutputDto {
  @ApiProperty({ example: 1002 })
  id: number;

  @ApiProperty({ example: 'Convencional' })
  name: string;

  @ApiProperty({ example: 'CV' })
  code: string;

  @ApiProperty({ example: 1002 })
  typeId: number;

  @ApiProperty({ example: 2, nullable: true })
  fieldId: number | null;

  @ApiProperty({ example: 1, nullable: true })
  designTypeId: number | null;

  @ApiProperty({
    example: 14,
    description: 'Elementos que usan el subtipo, contando los borrados',
  })
  elementCount: number;

  @ApiProperty({
    example: true,
    description:
      'El código y el campo no se pueden cambiar: hay elementos con el código en su referencia SAP',
  })
  codeLocked: boolean;

  @ApiProperty({ example: 3, description: 'Accesorios sugeridos' })
  accessoryCount: number;

  @ApiProperty({ example: null, nullable: true })
  deletedAt: Date | null;
}

/** Las reglas de cada fila las aplica el servicio, con la ruta del problema. */
export class ReplaceSubTypeAccessoriesDto {
  @ApiProperty({
    description: 'Accesorios sugeridos, en el orden en que los ve el cliente',
    example: [
      {
        itemId: 2634,
        reference: '10010005',
        description: 'ACEITE DIELECTRICO R-TEM FLUIDO',
        unitOfMeasurement: 'GLS',
        averageCost: 1.5,
        lastCost: 1.6,
        quantity: 2,
        semiFinishedId: 4,
      },
    ],
  })
  // Sin esto, la conversión implícita del ValidationPipe propio convierte
  // cada fila en `[]` (el tipo reflejado es Array). Se deja la lista tal cual.
  @Transform(({ obj }) => obj.accessories)
  @IsArray({ message: 'Los accesorios deben ser una lista' })
  accessories: unknown[];
}
