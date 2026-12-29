import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La bitácora de matrículas en Siesa admite el resultado `CANCELLED` (change
 * `siesa-guia-v1-2`): la guía v1.2 (6.7) permite cancelar un registro que
 * sigue Pendiente. No cambia ninguna fila existente.
 */
const CONSTRAINT = 'CK_siesa_item_registration_outcome';

export class SiesaRegistrationCancelled1790400000000
  implements MigrationInterface
{
  name = 'SiesaRegistrationCancelled1790400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "siesa_item_registration" DROP CONSTRAINT "${CONSTRAINT}"`,
    );
    await queryRunner.query(
      `ALTER TABLE "siesa_item_registration" ADD CONSTRAINT "${CONSTRAINT}" CHECK ("outcome" IN ('REGISTERED', 'LINKED', 'REJECTED', 'UNKNOWN', 'CANCELLED'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Las cancelaciones no caben en la restricción anterior: se borran.
    await queryRunner.query(
      `DELETE FROM "siesa_item_registration" WHERE "outcome" = 'CANCELLED'`,
    );
    await queryRunner.query(
      `ALTER TABLE "siesa_item_registration" DROP CONSTRAINT "${CONSTRAINT}"`,
    );
    await queryRunner.query(
      `ALTER TABLE "siesa_item_registration" ADD CONSTRAINT "${CONSTRAINT}" CHECK ("outcome" IN ('REGISTERED', 'LINKED', 'REJECTED', 'UNKNOWN'))`,
    );
  }
}
