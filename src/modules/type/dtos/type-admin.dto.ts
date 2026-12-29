import { ApiProperty, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  CATALOG_CODE_MESSAGE,
  CATALOG_CODE_PATTERN,
  normalizeCode,
  trimString,
} from '../catalog-code';
import {
  SIESA_CODE_PATTERN,
  SIESA_CODES,
  emptyToNull,
  siesaCodeLengthMessage,
  siesaCodeMessage,
} from '../siesa-codes';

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

  @ApiProperty({ example: 'INV1430', required: false, nullable: true })
  @IsOptional()
  @Transform(({ value }) => emptyToNull(value))
  @IsString()
  @Matches(SIESA_CODE_PATTERN, {
    message: siesaCodeMessage('siesaInventoryType'),
  })
  @MaxLength(SIESA_CODES.siesaInventoryType.maxLength, {
    message: siesaCodeLengthMessage('siesaInventoryType'),
  })
  siesaInventoryType?: string | null;

  @ApiProperty({ example: 'UND', required: false, nullable: true })
  @IsOptional()
  @Transform(({ value }) => emptyToNull(value))
  @IsString()
  @Matches(SIESA_CODE_PATTERN, {
    message: siesaCodeMessage('siesaInventoryUnit'),
  })
  @MaxLength(SIESA_CODES.siesaInventoryUnit.maxLength, {
    message: siesaCodeLengthMessage('siesaInventoryUnit'),
  })
  siesaInventoryUnit?: string | null;

  @ApiProperty({ example: '1', required: false, nullable: true })
  @IsOptional()
  @Transform(({ value }) => emptyToNull(value))
  @IsString()
  @Matches(SIESA_CODE_PATTERN, {
    message: siesaCodeMessage('siesaSerialConfig'),
  })
  @MaxLength(SIESA_CODES.siesaSerialConfig.maxLength, {
    message: siesaCodeLengthMessage('siesaSerialConfig'),
  })
  siesaSerialConfig?: string | null;

  @ApiProperty({ example: 'UND', required: false, nullable: true })
  @IsOptional()
  @Transform(({ value }) => emptyToNull(value))
  @IsString()
  @Matches(SIESA_CODE_PATTERN, {
    message: siesaCodeMessage('siesaOrderUnit'),
  })
  @MaxLength(SIESA_CODES.siesaOrderUnit.maxLength, {
    message: siesaCodeLengthMessage('siesaOrderUnit'),
  })
  siesaOrderUnit?: string | null;

  @ApiProperty({ example: '0001', required: false, nullable: true })
  @IsOptional()
  @Transform(({ value }) => emptyToNull(value))
  @IsString()
  @Matches(SIESA_CODE_PATTERN, {
    message: siesaCodeMessage('siesaTaxGroup'),
  })
  @MaxLength(SIESA_CODES.siesaTaxGroup.maxLength, {
    message: siesaCodeLengthMessage('siesaTaxGroup'),
  })
  siesaTaxGroup?: string | null;

  @ApiProperty({ example: 'RCAL', required: false, nullable: true })
  @IsOptional()
  @Transform(({ value }) => emptyToNull(value))
  @IsString()
  @Matches(SIESA_CODE_PATTERN, {
    message: siesaCodeMessage('siesaWarehouse'),
  })
  @MaxLength(SIESA_CODES.siesaWarehouse.maxLength, {
    message: siesaCodeLengthMessage('siesaWarehouse'),
  })
  siesaWarehouse?: string | null;

  @ApiProperty({ example: 'UND', required: false, nullable: true })
  @IsOptional()
  @Transform(({ value }) => emptyToNull(value))
  @IsString()
  @Matches(SIESA_CODE_PATTERN, {
    message: siesaCodeMessage('siesaSalesUnit'),
  })
  @MaxLength(SIESA_CODES.siesaSalesUnit.maxLength, {
    message: siesaCodeLengthMessage('siesaSalesUnit'),
  })
  siesaSalesUnit?: string | null;

  @ApiProperty({ example: 'CV', required: false, nullable: true })
  @IsOptional()
  @Transform(({ value }) => emptyToNull(value))
  @IsString()
  @Matches(SIESA_CODE_PATTERN, {
    message: siesaCodeMessage('siesaDescriptionCode'),
  })
  @MaxLength(SIESA_CODES.siesaDescriptionCode.maxLength, {
    message: siesaCodeLengthMessage('siesaDescriptionCode'),
  })
  siesaDescriptionCode?: string | null;
}

export class UpdateTypeDto extends PartialType(CreateTypeDto) {}

export class TypeAdminOutputDto {
  @ApiProperty({ example: 1002 })
  id: number;

  @ApiProperty({ example: 'Transformador' })
  name: string;

  @ApiProperty({ example: 'TRAFO' })
  code: string;

  @ApiProperty({ example: 'INV1430', nullable: true })
  siesaInventoryType: string | null;

  @ApiProperty({ example: 'UND', nullable: true })
  siesaInventoryUnit: string | null;

  @ApiProperty({ example: '1', nullable: true })
  siesaSerialConfig: string | null;

  @ApiProperty({ example: 'UND', nullable: true })
  siesaOrderUnit: string | null;

  @ApiProperty({ example: '0001', nullable: true })
  siesaTaxGroup: string | null;

  @ApiProperty({ example: 'RCAL', nullable: true })
  siesaWarehouse: string | null;

  @ApiProperty({ example: 'UND', nullable: true })
  siesaSalesUnit: string | null;

  @ApiProperty({ example: 'CV', nullable: true })
  siesaDescriptionCode: string | null;

  @ApiProperty({ example: 28, description: 'Subtipos activos del tipo' })
  subTypeCount: number;

  @ApiProperty({ example: null, nullable: true })
  deletedAt: Date | null;
}
