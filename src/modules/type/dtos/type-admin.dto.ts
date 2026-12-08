import { ApiProperty, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';
import {
  CATALOG_CODE_MESSAGE,
  CATALOG_CODE_PATTERN,
  normalizeCode,
  trimString,
} from '../catalog-code';

export class CreateTypeDto {
  @ApiProperty({ example: 'Transformador' })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty({ message: 'El nombre es obligatorio' })
  @MaxLength(255)
  name: string;

  @ApiProperty({ example: 'TRAFO', description: CATALOG_CODE_MESSAGE })
  @Transform(({ value }) => normalizeCode(value))
  @IsString()
  @Matches(CATALOG_CODE_PATTERN, { message: CATALOG_CODE_MESSAGE })
  code: string;
}

export class UpdateTypeDto extends PartialType(CreateTypeDto) {}

export class TypeAdminOutputDto {
  @ApiProperty({ example: 1002 })
  id: number;

  @ApiProperty({ example: 'Transformador' })
  name: string;

  @ApiProperty({ example: 'TRAFO' })
  code: string;

  @ApiProperty({ example: 28, description: 'Subtipos activos del tipo' })
  subTypeCount: number;

  @ApiProperty({ example: null, nullable: true })
  deletedAt: Date | null;
}
