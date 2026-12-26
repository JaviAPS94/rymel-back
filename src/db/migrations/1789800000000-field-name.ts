import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Nombre de los conjuntos de campos (change element-fields-admin, D2).
 *
 * - `field.name` nace aquí. El 2 (el que usan los 28 subtipos) se llama
 *   `Transformador`; el 3, copia idéntica sin uso, `Transformador (copia)`.
 *   Son datos de negocio: se escriben tal cual.
 * - Único entre los activos: el nombre no queda escrito en ningún otro lado,
 *   así que borrar un conjunto libera su nombre.
 * - `base` no cambia.
 *
 * Precondición: `src/db/scripts/check-field-sets.ts` en verde.
 */
export class FieldName1789800000000 implements MigrationInterface {
  name = 'FieldName1789800000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "field" ADD "name" nvarchar(100) NULL`,
    );
    await queryRunner.query(
      `UPDATE "field" SET "name" = N'Transformador' WHERE "id" = 2`,
    );
    await queryRunner.query(
      `UPDATE "field" SET "name" = N'Transformador (copia)' WHERE "id" = 3`,
    );

    const [missing] = await queryRunner.query(
      `SELECT COUNT(*) n FROM "field" WHERE "name" IS NULL`,
    );
    if (Number(missing.n) > 0) {
      throw new Error(
        `${missing.n} conjunto(s) de campos quedan sin nombre. Asigna uno en esta migración antes de correrla.`,
      );
    }

    await queryRunner.query(
      `ALTER TABLE "field" ALTER COLUMN "name" nvarchar(100) NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_field_name_active" ON "field" ("name") WHERE "deleted_at" IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "UQ_field_name_active" ON "field"`);
    await queryRunner.query(`ALTER TABLE "field" DROP COLUMN "name"`);
  }
}
