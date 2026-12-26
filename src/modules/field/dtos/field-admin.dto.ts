import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsArray, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { trimString } from '../../type/catalog-code';
import { LABEL_MAX } from '../element-field.rules';

/**
 * Los campos solo se comprueban como lista aquí: sus reglas (D3) las aplica
 * `validateElementFields` en el servicio, que responde con la ruta de cada
 * problema.
 */
export class CreateFieldDto {
  @ApiProperty({ example: 'Transformador' })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El nombre es obligatorio' })
  @MaxLength(LABEL_MAX, {
    message: `El nombre puede tener hasta ${LABEL_MAX} caracteres`,
  })
  name: string;

  @ApiProperty({
    description: 'Campos en el orden en que el cliente los muestra',
    example: [
      {
        key: 'phases',
        label: 'Fases',
        type: 'number',
        sapReference: true,
        validations: { group: [1, 3] },
        descriptionInfo: 'Fases transformador, 1 ó 3',
      },
    ],
  })
  @IsArray({ message: 'Los campos deben ser una lista' })
  fields: unknown[];
}

export class UpdateFieldDto extends PartialType(CreateFieldDto) {}

export class FieldSubTypeDto {
  @ApiProperty({ example: 1002 })
  id: number;
  @ApiProperty({ example: 'Convencional' })
  name: string;
  @ApiProperty({ example: 'CV' })
  code: string;
  @ApiProperty({ example: 1002 })
  typeId: number;
  @ApiPropertyOptional({ example: 'Transformador' })
  typeName?: string;
}

export class FieldWarningDto {
  @ApiProperty({ example: 'power' })
  key: string;
  @ApiProperty({ example: ['Trafo monofásico'] })
  templates: string[];
  @ApiProperty()
  message: string;
}

export class FieldDetailDto {
  @ApiProperty({ example: 2 })
  id: number;
  @ApiProperty({ example: 'Transformador' })
  name: string;
  @ApiProperty({ description: 'Campos en orden' })
  fields: unknown[];
  @ApiProperty({ type: FieldSubTypeDto, isArray: true })
  subTypes: FieldSubTypeDto[];
  @ApiProperty({ type: FieldWarningDto, isArray: true })
  warnings: FieldWarningDto[];
}
