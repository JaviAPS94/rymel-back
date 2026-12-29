import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Valores fijos provisionales en la descripción técnica de Siesa (change
 * `siesa-guia-v1-2`).
 *
 * La guía v1.2 (29/12/2026, 6.4) aclara que Familia, Descripción Familia y
 * Unid/Equivalente deben ser las del transformador que se crea. El tipo
 * Transformador los tiene como valores fijos copiados del ejemplo de la guía
 * (9.24, 3-(150-400]-15-PS y 3) hasta que Rymel diga de dónde salen. Se
 * marcan como provisionales para que la vista previa lo advierta antes de
 * matricular. Solo se marcan si siguen fijos con esos valores: uno que
 * alguien ya cambió se deja como está.
 */
const TRANSFORMER = 1002;
const FROM_GUIDE: [string, string][] = [
  ['Familia', '9.24'],
  ['Descripción Familia', '3-(150-400]-15-PS'],
  ['Unid/Equivalente', '3'],
];

export class SiesaTechnicalFieldProvisional1790300000000
  implements MigrationInterface
{
  name = 'SiesaTechnicalFieldProvisional1790300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "siesa_technical_field" ADD "provisional" bit NOT NULL CONSTRAINT "DF_siesa_technical_field_provisional" DEFAULT 0`,
    );
    for (const [siesaField, value] of FROM_GUIDE) {
      await queryRunner.query(
        `UPDATE "siesa_technical_field" SET "provisional" = 1
         WHERE "type_id" = @0 AND "siesa_field" = @1 AND "source" = 'FIXED' AND "fixed_value" = @2`,
        [TRANSFORMER, siesaField, value],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "siesa_technical_field" DROP CONSTRAINT "DF_siesa_technical_field_provisional"`,
    );
    await queryRunner.query(
      `ALTER TABLE "siesa_technical_field" DROP COLUMN "provisional"`,
    );
  }
}
