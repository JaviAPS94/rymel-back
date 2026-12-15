import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Códigos de Siesa del tipo (change `siesa-item-registration`, D1).
 *
 * El plano General del producto terminado pide tipo de inventario, unidad de
 * inventario y configuración de serial, que son siempre los mismos para todos
 * los productos de un tipo. Quedan en `NULL` hasta que un ADMIN los asigne,
 * salvo `Transformador` (1002), que arranca con los valores de la guía de la
 * API de planos Siesa: `INV1430` (trafos), `UND` y `1` (serial transformador).
 */
export class TypeSiesaCodes1789300000000 implements MigrationInterface {
  name = 'TypeSiesaCodes1789300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "type" ADD "siesa_inventory_type" nvarchar(14) NULL, "siesa_inventory_unit" nvarchar(4) NULL, "siesa_serial_config" nvarchar(10) NULL`,
    );
    await queryRunner.query(
      `UPDATE "type" SET "siesa_inventory_type" = 'INV1430', "siesa_inventory_unit" = 'UND', "siesa_serial_config" = '1' WHERE "id" = 1002`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "type" DROP COLUMN "siesa_inventory_type", "siesa_inventory_unit", "siesa_serial_config"`,
    );
  }
}
