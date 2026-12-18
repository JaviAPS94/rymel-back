import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Valor directo en los planes de criterios (change `siesa-item-plans`, D8).
 *
 * Un plan que toma su mayor de un campo del elemento o del código del
 * subtipo puede enviar ese valor tal cual, sin tabla de equivalencias: por
 * ejemplo el voltaje secundario (plan 12), que es dinámico.
 *
 * El plan 12 del Transformador, si existe y toma el voltaje secundario, pasa
 * a valor directo y pierde sus equivalencias (pedido de Alex, 2026-12-16).
 */
export class SiesaCriteriaDirectValue1789700000000
  implements MigrationInterface
{
  name = 'SiesaCriteriaDirectValue1789700000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "siesa_criterion_plan" ADD "direct_value" bit NOT NULL CONSTRAINT "DF_siesa_criterion_plan_direct_value" DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "siesa_criterion_plan" ADD CONSTRAINT "CK_siesa_criterion_plan_direct_value" CHECK ("direct_value" = 0 OR "source" <> 'FIXED')`,
    );
    const plans: { id: number }[] = await queryRunner.query(
      `SELECT "id" FROM "siesa_criterion_plan" WHERE "type_id" = 1002 AND "plan" = '12' AND "source" = 'ELEMENT_FIELD' AND "field_key" = 'secondaryVoltage'`,
    );
    for (const plan of plans) {
      await queryRunner.query(
        `UPDATE "siesa_criterion_plan" SET "direct_value" = 1 WHERE "id" = @0`,
        [plan.id],
      );
      await queryRunner.query(
        `DELETE FROM "siesa_criterion_equivalence" WHERE "plan_id" = @0`,
        [plan.id],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // El plan 12 vuelve a la equivalencia de la guía (240 → 240) que borró el up.
    const plans: { id: number }[] = await queryRunner.query(
      `SELECT "id" FROM "siesa_criterion_plan" WHERE "type_id" = 1002 AND "plan" = '12' AND "direct_value" = 1 AND "field_key" = 'secondaryVoltage'`,
    );
    for (const plan of plans) {
      await queryRunner.query(
        `INSERT INTO "siesa_criterion_equivalence" ("plan_id", "source_value", "major") SELECT @0, '240', '240' WHERE NOT EXISTS (SELECT 1 FROM "siesa_criterion_equivalence" WHERE "plan_id" = @0 AND "source_value" = '240')`,
        [plan.id],
      );
    }
    await queryRunner.query(
      `ALTER TABLE "siesa_criterion_plan" DROP CONSTRAINT "CK_siesa_criterion_plan_direct_value"`,
    );
    await queryRunner.query(
      `ALTER TABLE "siesa_criterion_plan" DROP CONSTRAINT "DF_siesa_criterion_plan_direct_value"`,
    );
    await queryRunner.query(
      `ALTER TABLE "siesa_criterion_plan" DROP COLUMN "direct_value"`,
    );
  }
}
