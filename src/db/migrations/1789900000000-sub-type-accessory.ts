import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Accesorios sugeridos por subtipo (change `subtype-suggested-accessories`, D1).
 *
 * Cada fila guarda el ítem del ERP como vino al agregarlo (el ERP solo busca
 * por descripción), la cantidad por defecto y el semielaborado al que va. El
 * mismo ítem puede ir en dos semielaborados, no dos veces en el mismo.
 *
 * Arranca vacía: las sugerencias las carga el administrador.
 */
export class SubTypeAccessory1789900000000 implements MigrationInterface {
  name = 'SubTypeAccessory1789900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "sub_type_accessory" (
        "id" int NOT NULL IDENTITY(1,1),
        "sub_type_id" int NOT NULL,
        "item_id" int NOT NULL,
        "reference" nvarchar(50) NOT NULL,
        "description" nvarchar(255) NOT NULL,
        "unit_of_measurement" nvarchar(20) NULL,
        "average_cost" decimal(18,4) NULL,
        "last_cost" decimal(18,4) NULL,
        "quantity" decimal(18,4) NOT NULL,
        "semi_finished_id" int NOT NULL,
        "sort_order" int NOT NULL,
        "created_at" datetime2 NOT NULL CONSTRAINT "DF_sub_type_accessory_created_at" DEFAULT getdate(),
        "updated_at" datetime2 NOT NULL CONSTRAINT "DF_sub_type_accessory_updated_at" DEFAULT getdate(),
        CONSTRAINT "PK_sub_type_accessory" PRIMARY KEY ("id"),
        CONSTRAINT "FK_sub_type_accessory_sub_type" FOREIGN KEY ("sub_type_id") REFERENCES "sub_type"("id"),
        CONSTRAINT "FK_sub_type_accessory_semi_finished" FOREIGN KEY ("semi_finished_id") REFERENCES "semi_finished"("id"),
        CONSTRAINT "UQ_sub_type_accessory_item" UNIQUE ("sub_type_id", "item_id", "semi_finished_id"),
        CONSTRAINT "CK_sub_type_accessory_quantity" CHECK ("quantity" > 0)
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "sub_type_accessory"`);
  }
}
