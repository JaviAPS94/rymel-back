import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Length,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { ElementFormatSource } from '../enums/element-format-source.enum';
import { ElementFormatStatus } from '../enums/element-format-status.enum';
import { ElementFormatKind } from '../enums/element-format-kind.enum';
import { DESCRIPTION_SEPARATORS } from '../element-format.rules';
import { DesignCodeSapSegmentName } from '../../design-code-rules/enums/design-code-sap-segment-name.enum';

export class ElementFormatSegmentDto {
  @ApiProperty({ enum: ElementFormatSource })
  @IsEnum(ElementFormatSource)
  source: ElementFormatSource;

  @ApiPropertyOptional({ example: 'power', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  fieldKey?: string | null;

  @ApiPropertyOptional({ example: 'TR', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  literal?: string | null;

  @ApiPropertyOptional({ enum: DesignCodeSapSegmentName, nullable: true })
  @IsOptional()
  @IsEnum(DesignCodeSapSegmentName)
  role?: DesignCodeSapSegmentName | null;

  @ApiPropertyOptional({ description: 'Solo descripción', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  prefix?: string | null;

  @ApiPropertyOptional({
    example: 'KVA',
    description: 'Solo descripción',
    nullable: true,
  })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  suffix?: string | null;

  @ApiPropertyOptional({
    example: '/',
    description:
      'Solo descripción. Unión con el segmento anterior: null = separador del formato, "" = pegado',
    nullable: true,
  })
  @IsOptional()
  @IsIn(['', ...DESCRIPTION_SEPARATORS])
  separatorBefore?: string | null;

  @ApiPropertyOptional({ example: 'ST', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  standardText?: string | null;

  @ApiPropertyOptional({ example: 'SP', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(10)
  specialText?: string | null;

  @ApiPropertyOptional({
    description: 'Se ignora: el orden lo da la posición en el arreglo',
  })
  @IsOptional()
  @IsInt()
  position?: number;
}

export class ElementFormatSegmentOutputDto extends ElementFormatSegmentDto {
  @ApiProperty({ example: 0 })
  declare position: number;
}

export class CreateElementFormatDraftDto {
  @ApiProperty({ example: 1002 })
  @IsInt()
  typeId: number;

  @ApiPropertyOptional({
    enum: ElementFormatKind,
    default: ElementFormatKind.SAP_REFERENCE,
  })
  @IsOptional()
  @IsEnum(ElementFormatKind)
  kind?: ElementFormatKind;

  @ApiPropertyOptional({
    example: 1,
    description: 'Versión que se clona. Por defecto, la activa.',
  })
  @IsOptional()
  @IsInt()
  fromFormatId?: number;
}

export class UpdateElementFormatDraftDto {
  @ApiProperty({ example: '-' })
  @IsString()
  @Length(1, 1)
  separator: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;

  @ApiProperty({ type: () => ElementFormatSegmentDto, isArray: true })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ElementFormatSegmentDto)
  segments: ElementFormatSegmentDto[];

  @ApiProperty({
    description: '`updatedAt` leído; si otro lo cambió después, responde 409',
  })
  @IsDateString()
  updatedAt: string;
}

export class ElementFormatOutputDto {
  @ApiProperty() id: number;
  @ApiProperty() typeId: number;
  @ApiProperty({ enum: ElementFormatKind }) kind: ElementFormatKind;
  @ApiProperty({
    nullable: true,
    description: 'Largo máximo del texto (40 en la descripción)',
  })
  maxLength: number | null;
  @ApiProperty() version: number;
  @ApiProperty({ enum: ElementFormatStatus })
  status: ElementFormatStatus;
  @ApiProperty() separator: string;
  @ApiProperty({ nullable: true }) notes: string | null;
  @ApiProperty({ nullable: true }) activatedAt: Date | null;
  @ApiProperty({ nullable: true }) activatedBy: string | null;
  @ApiProperty() createdAt: Date;
  @ApiProperty() updatedAt: Date;
  @ApiProperty({ description: 'Elementos generados con esta versión' })
  elementCount: number;
  @ApiProperty({ type: () => ElementFormatSegmentOutputDto, isArray: true })
  segments: ElementFormatSegmentOutputDto[];
}

export class SapReferencePreviewDto {
  @ApiProperty({ example: 12 })
  @IsInt()
  subTypeId: number;

  @ApiProperty({ example: 'NTCA' })
  @IsString()
  @MaxLength(255)
  normName: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  countryId: number;

  @ApiProperty({
    example: [{ key: 'power', value: '25' }],
    description: 'Valores del elemento, como los guarda la norma',
  })
  @IsArray()
  values: { key: string; value: unknown }[];

  @ApiPropertyOptional({
    description:
      'Elemento que se está editando, para no avisarse a sí mismo de duplicado',
  })
  @IsOptional()
  @IsInt()
  elementId?: number;
}
