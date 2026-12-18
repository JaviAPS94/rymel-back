import { ApiProperty, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { CriterionSource } from './siesa-criterion.entities';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const emptyToNull = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

/** Plan: código de Siesa (solo letras y números), siempre texto con sus ceros. */
export const PLAN_PATTERN = /^[A-Za-z0-9]{1,3}$/;
export const PLAN_MESSAGE =
  'El plan debe tener de 1 a 3 caracteres, solo letras sin tilde y números (por ejemplo 01 o 011)';
/** Mayor: hasta 4 caracteres, sin espacios (PM, 1F, 13.8, TPI). */
export const MAJOR_PATTERN = /^\S{1,4}$/;
export const MAJOR_MESSAGE =
  'El mayor debe tener de 1 a 4 caracteres, sin espacios';

export class CreateCriterionPlanDto {
  @ApiProperty({ example: '09' })
  @Transform(trim)
  @IsString({ message: 'El plan debe ir como texto' })
  @Matches(PLAN_PATTERN, { message: PLAN_MESSAGE })
  plan: string;

  @ApiProperty({ example: 'Número de fases del TD' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'La descripción es obligatoria' })
  @MaxLength(100, { message: 'La descripción admite máximo 100 caracteres' })
  description: string;

  @ApiProperty({ enum: CriterionSource })
  @IsEnum(CriterionSource, { message: 'Origen del mayor no válido' })
  source: CriterionSource;

  @ApiProperty({ example: null, required: false, nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @Matches(MAJOR_PATTERN, { message: MAJOR_MESSAGE })
  fixedMajor?: string | null;

  @ApiProperty({ example: 'phases', required: false, nullable: true })
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(50)
  fieldKey?: string | null;

  @ApiProperty({
    example: false,
    required: false,
    description:
      'Enviar el valor tal cual, sin equivalencias (no aplica a un plan fijo)',
  })
  @IsOptional()
  @IsBoolean({ message: 'Valor directo debe ser verdadero o falso' })
  directValue?: boolean;
}

export class UpdateCriterionPlanDto extends PartialType(
  CreateCriterionPlanDto,
) {}

export class ReorderCriterionPlansDto {
  @ApiProperty({ example: [3, 1, 2] })
  @IsArray()
  @ArrayNotEmpty()
  @IsInt({ each: true })
  planIds: number[];
}

export class CreateEquivalenceDto {
  @ApiProperty({ example: '13200' })
  @Transform(trim)
  @IsString({ message: 'El valor debe ir como texto' })
  @IsNotEmpty({ message: 'El valor es obligatorio' })
  @MaxLength(60, { message: 'El valor admite máximo 60 caracteres' })
  sourceValue: string;

  @ApiProperty({ example: '13.8' })
  @Transform(trim)
  @IsString({ message: 'El mayor debe ir como texto' })
  @Matches(MAJOR_PATTERN, { message: MAJOR_MESSAGE })
  major: string;
}

export class UpdateEquivalenceDto extends PartialType(CreateEquivalenceDto) {}
