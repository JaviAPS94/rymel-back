import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Código obligatorio y único para tipos y subtipos.
 *
 * - `type.code` nace aquí. `Transformador` (1002) arranca con `TRAFO`, el valor
 *   que fijó el responsable: es un dato de negocio, no una sugerencia.
 * - `sub_type.code` pasa a NOT NULL. Ningún código existente cambia.
 * - Los índices únicos NO se filtran por `deleted_at`: el código de un subtipo
 *   borrado sigue escrito en `element.sap_refence`, así que no se puede
 *   reutilizar.
 *
 * Precondición: `src/db/scripts/check-type-subtype-codes.ts` en verde. Si hay
 * datos que la rompen, la migración aborta en vez de corregirlos sola.
 */
export class TypeSubtypeCodes1788900000000 implements MigrationInterface {
  name = 'TypeSubtypeCodes1788900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "type" ADD "code" nvarchar(20) NULL`);
    await queryRunner.query(
      `UPDATE "type" SET "code" = 'TRAFO' WHERE "id" = 1002`,
    );

    const [missingType] = await queryRunner.query(
      `SELECT COUNT(*) n FROM "type" WHERE "code" IS NULL`,
    );
    if (Number(missingType.n) > 0) {
      throw new Error(
        `${missingType.n} tipo(s) quedan sin código. Asigna uno en esta migración antes de correrla.`,
      );
    }
    const [missingSubType] = await queryRunner.query(
      `SELECT COUNT(*) n FROM "sub_type" WHERE "code" IS NULL OR LTRIM(RTRIM("code")) = ''`,
    );
    if (Number(missingSubType.n) > 0) {
      throw new Error(
        `${missingSubType.n} subtipo(s) sin código. Corre check-type-subtype-codes.ts y corrígelos antes.`,
      );
    }

    await queryRunner.query(
      `ALTER TABLE "type" ALTER COLUMN "code" nvarchar(20) NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "sub_type" ALTER COLUMN "code" nvarchar(20) NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_type_code" ON "type" ("code")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_sub_type_code" ON "sub_type" ("code")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // `deleted_at` no se toca: lo borrado lógicamente sigue borrado.
    await queryRunner.query(`DROP INDEX "UQ_sub_type_code" ON "sub_type"`);
    await queryRunner.query(`DROP INDEX "UQ_type_code" ON "type"`);
    await queryRunner.query(
      `ALTER TABLE "sub_type" ALTER COLUMN "code" nvarchar(255) NULL`,
    );
    await queryRunner.query(`ALTER TABLE "type" DROP COLUMN "code"`);
  }
}
