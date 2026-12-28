import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Valores fijos de los planos de Siesa en el tipo (change `siesa-fixed-values`).
 *
 * - Bodega de asignación (Parámetros, guía 6.2 y 9.3): estaba fija en el código
 *   (`RCAL`). Pasa al tipo con ese valor en los tipos que ya tienen códigos de
 *   Siesa, para que el próximo plano se envíe igual que hoy.
 * - Unidad de orden, grupo impositivo (General), unidad de venta (Parámetros) y
 *   código de descripción técnica: la API los pone si no se envían (guía v1.1,
 *   4 y 7). Quedan en `NULL`, que es lo mismo que hoy.
 */
export class TypeSiesaFixedValues1790100000000 implements MigrationInterface {
  name = 'TypeSiesaFixedValues1790100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "type" ADD "siesa_order_unit" nvarchar(4) NULL, "siesa_tax_group" nvarchar(4) NULL, "siesa_warehouse" nvarchar(5) NULL, "siesa_sales_unit" nvarchar(4) NULL, "siesa_description_code" nvarchar(10) NULL`,
    );
    await queryRunner.query(
      `UPDATE "type" SET "siesa_warehouse" = 'RCAL' WHERE "siesa_inventory_type" IS NOT NULL OR "siesa_serial_config" IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "type" DROP COLUMN "siesa_order_unit", "siesa_tax_group", "siesa_warehouse", "siesa_sales_unit", "siesa_description_code"`,
    );
  }
}
