import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsArray } from 'class-validator';

export class ReplaceTechnicalFieldsDto {
  @ApiProperty({
    description:
      'Campos de la descripción técnica, en el orden en que se envían a Siesa',
    example: [
      {
        name: 'Líquido aislante',
        siesaField: 'Liquido aislante',
        required: true,
        source: 'FIXED',
        fixedValue: 'VEGETAL',
      },
      {
        name: 'Familia',
        siesaField: 'Familia',
        required: true,
        source: 'FIXED',
        fixedValue: '9.24',
        provisional: true,
      },
      {
        name: 'Fases',
        siesaField: 'Fases',
        required: true,
        source: 'SAP_SEGMENT',
        fieldKey: 'phases',
      },
    ],
  })
  // Sin esto, la conversión implícita del ValidationPipe propio convierte
  // cada fila en `[]` (el tipo reflejado es Array). Se deja la lista tal cual.
  @Transform(({ obj }) => obj.fields)
  @IsArray({ message: 'Los campos deben ser una lista' })
  fields: unknown[];
}
