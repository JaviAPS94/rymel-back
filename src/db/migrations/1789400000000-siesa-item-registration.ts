import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bitácora de las matrículas en Siesa hechas desde Rymel (change
 * `siesa-item-registration`, D3).
 *
 * No es la fuente de verdad: Siesa lo es. Por eso no hay índice único por
 * elemento; los índices solo sirven para buscar el último intento de un
 * elemento o de una referencia.
 */
export class SiesaItemRegistration1789400000000 implements MigrationInterface {
  name = 'SiesaItemRegistration1789400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "siesa_item_registration" (
        "id" int NOT NULL IDENTITY(1,1),
        "element_id" int NOT NULL,
        "design_id" int NOT NULL,
        "plan" nvarchar(20) NOT NULL,
        "category" nvarchar(30) NOT NULL,
        "reference" nvarchar(40) NOT NULL,
        "api_record_id" int NULL,
        "outcome" nvarchar(20) NOT NULL,
        "status" nvarchar(20) NULL,
        "flat_file" nvarchar(255) NULL,
        "processed_at" nvarchar(40) NULL,
        "item" nvarchar(7) NULL,
        "warnings" nvarchar(max) NULL,
        "request" nvarchar(max) NOT NULL,
        "response" nvarchar(max) NULL,
        "created_by" nvarchar(255) NULL,
        "created_at" datetime2 NOT NULL CONSTRAINT "DF_siesa_item_registration_created_at" DEFAULT getdate(),
        "updated_at" datetime2 NOT NULL CONSTRAINT "DF_siesa_item_registration_updated_at" DEFAULT getdate(),
        CONSTRAINT "PK_siesa_item_registration" PRIMARY KEY ("id"),
        CONSTRAINT "FK_siesa_item_registration_element" FOREIGN KEY ("element_id") REFERENCES "element"("id"),
        CONSTRAINT "FK_siesa_item_registration_design" FOREIGN KEY ("design_id") REFERENCES "design"("id"),
        CONSTRAINT "CK_siesa_item_registration_outcome" CHECK ("outcome" IN ('REGISTERED', 'LINKED', 'REJECTED', 'UNKNOWN'))
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IX_siesa_item_registration_element" ON "siesa_item_registration" ("element_id", "plan")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IX_siesa_item_registration_reference" ON "siesa_item_registration" ("reference")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "siesa_item_registration"`);
  }
}
