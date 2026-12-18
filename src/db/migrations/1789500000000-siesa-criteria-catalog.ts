import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Catálogo de criterios de Siesa por tipo (change `siesa-item-plans`, D8).
 *
 * - `siesa_criterion_plan`: planes de criterios del tipo y de dónde sale su
 *   mayor (fijo, un campo del elemento o el código del subtipo).
 * - `siesa_criterion_equivalence`: valor del elemento → mayor, por plan.
 *
 * Arranca vacío: los planes y mayores reales del Transformador los confirma
 * Rymel y se cargan desde el admin.
 */
export class SiesaCriteriaCatalog1789500000000 implements MigrationInterface {
  name = 'SiesaCriteriaCatalog1789500000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "siesa_criterion_plan" (
        "id" int NOT NULL IDENTITY(1,1),
        "type_id" int NOT NULL,
        "plan" nvarchar(3) NOT NULL,
        "description" nvarchar(100) NOT NULL,
        "position" int NOT NULL,
        "source" nvarchar(20) NOT NULL,
        "fixed_major" nvarchar(4) NULL,
        "field_key" nvarchar(50) NULL,
        "created_at" datetime2 NOT NULL CONSTRAINT "DF_siesa_criterion_plan_created_at" DEFAULT getdate(),
        "updated_at" datetime2 NOT NULL CONSTRAINT "DF_siesa_criterion_plan_updated_at" DEFAULT getdate(),
        CONSTRAINT "PK_siesa_criterion_plan" PRIMARY KEY ("id"),
        CONSTRAINT "FK_siesa_criterion_plan_type" FOREIGN KEY ("type_id") REFERENCES "type"("id"),
        CONSTRAINT "UQ_siesa_criterion_plan_type_plan" UNIQUE ("type_id", "plan"),
        CONSTRAINT "CK_siesa_criterion_plan_source" CHECK (
          ("source" = 'FIXED' AND "fixed_major" IS NOT NULL AND "field_key" IS NULL)
          OR ("source" = 'ELEMENT_FIELD' AND "field_key" IS NOT NULL AND "fixed_major" IS NULL)
          OR ("source" = 'SUBTYPE_CODE' AND "field_key" IS NULL AND "fixed_major" IS NULL)
        )
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "siesa_criterion_equivalence" (
        "id" int NOT NULL IDENTITY(1,1),
        "plan_id" int NOT NULL,
        "source_value" nvarchar(60) NOT NULL,
        "major" nvarchar(4) NOT NULL,
        "created_at" datetime2 NOT NULL CONSTRAINT "DF_siesa_criterion_equivalence_created_at" DEFAULT getdate(),
        "updated_at" datetime2 NOT NULL CONSTRAINT "DF_siesa_criterion_equivalence_updated_at" DEFAULT getdate(),
        CONSTRAINT "PK_siesa_criterion_equivalence" PRIMARY KEY ("id"),
        CONSTRAINT "FK_siesa_criterion_equivalence_plan" FOREIGN KEY ("plan_id") REFERENCES "siesa_criterion_plan"("id") ON DELETE CASCADE,
        CONSTRAINT "UQ_siesa_criterion_equivalence_plan_value" UNIQUE ("plan_id", "source_value")
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "siesa_criterion_equivalence"`);
    await queryRunner.query(`DROP TABLE "siesa_criterion_plan"`);
  }
}
