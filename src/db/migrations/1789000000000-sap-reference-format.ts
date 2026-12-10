import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Estructura de la referencia SAP configurable por tipo (change
 * `sap-reference-format`).
 *
 * - Tablas `sap_reference_format` (versiones por tipo) y
 *   `sap_reference_format_segment` (segmentos ordenados).
 * - `TRAFO v1 ACTIVE` con la estructura exacta que armaba `project-front`
 *   (`ElementForm.generateValue`), y los roles en las posiciones que tenía
 *   `design_code_sap_segment_mapping`.
 * - `element` gana `sap_reference_format_id`, `sap_reference_segments` (foto
 *   JSON) y `sap_reference_manual`. La foto se llena **partiendo el texto
 *   guardado**, no recalculando: los elementos cuya norma cambió de país
 *   después (1014, 1015) conservan el país que dice su referencia, y sus
 *   códigos de diseño no cambian.
 * - `sap_refence` (el texto) no se toca.
 *
 * Precondición: `src/db/scripts/check-sap-reference-format.ts` en verde.
 * Esta migración la vuelve a comprobar y aborta si algo no cuadra.
 */

type V1Segment = {
  source: string;
  fieldKey: string | null;
  role: string | null;
};

// Estas definiciones quedan congeladas aquí a propósito: una migración no debe
// cambiar si después cambia el código de la aplicación.
const V1: V1Segment[] = [
  { source: 'ELEMENT_FIELD', fieldKey: 'phases', role: 'FASE' },
  { source: 'ELEMENT_FIELD', fieldKey: 'power', role: 'POTENCIA' },
  {
    source: 'ELEMENT_FIELD',
    fieldKey: 'primaryVoltage',
    role: 'TENSION_PRIMARIA',
  },
  {
    source: 'ELEMENT_FIELD',
    fieldKey: 'secondaryVoltage',
    role: 'TENSION_SECUNDARIA',
  },
  { source: 'SUBTYPE_CODE', fieldKey: null, role: 'SUFIJO_FINAL' },
  { source: 'ELEMENT_FIELD', fieldKey: 'connection', role: null },
  { source: 'NORM_NAME', fieldKey: null, role: null },
  { source: 'COUNTRY_ISO', fieldKey: null, role: 'PAIS_CODE' },
  { source: 'ELEMENT_FIELD', fieldKey: 'specification', role: null },
];

export class SapReferenceFormat1789000000000 implements MigrationInterface {
  name = 'SapReferenceFormat1789000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Los roles de v1 deben coincidir con el mapeo que usaba el código de diseño.
    const mapping: { name: string; idx: number }[] = await queryRunner.query(
      `SELECT "segment_name" name, "segment_index" idx
         FROM "design_code_sap_segment_mapping" WHERE "deleted_at" IS NULL`,
    );
    for (const row of mapping) {
      if (V1[row.idx]?.role !== row.name) {
        throw new Error(
          `El mapeo actual pone ${row.name} en la posición ${row.idx}, que no coincide con la v1. Revisa el mapeo antes de migrar.`,
        );
      }
    }

    const [trafo] = await queryRunner.query(
      `SELECT "id" FROM "type" WHERE "code" = 'TRAFO'`,
    );
    if (!trafo) {
      throw new Error(
        'No existe el tipo TRAFO; corre antes type-subtype-codes.',
      );
    }

    await queryRunner.query(`
      CREATE TABLE "sap_reference_format" (
        "id" int IDENTITY(1,1) NOT NULL,
        "type_id" int NOT NULL,
        "version" int NOT NULL,
        "status" varchar(10) NOT NULL,
        "separator" nvarchar(1) NOT NULL CONSTRAINT "DF_sap_reference_format_separator" DEFAULT '-',
        "notes" nvarchar(500) NULL,
        "activated_at" datetime2 NULL,
        "activated_by" nvarchar(255) NULL,
        "created_at" datetime2 NOT NULL CONSTRAINT "DF_sap_reference_format_created_at" DEFAULT getdate(),
        "updated_at" datetime2 NOT NULL CONSTRAINT "DF_sap_reference_format_updated_at" DEFAULT getdate(),
        "deleted_at" datetime NULL,
        CONSTRAINT "PK_sap_reference_format" PRIMARY KEY ("id"),
        CONSTRAINT "FK_sap_reference_format_type" FOREIGN KEY ("type_id") REFERENCES "type"("id"),
        CONSTRAINT "CK_sap_reference_format_status" CHECK ("status" IN ('DRAFT','ACTIVE','RETIRED'))
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_sap_reference_format_version" ON "sap_reference_format" ("type_id", "version")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_sap_reference_format_active" ON "sap_reference_format" ("type_id") WHERE "status" = 'ACTIVE'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_sap_reference_format_draft" ON "sap_reference_format" ("type_id") WHERE "status" = 'DRAFT' AND "deleted_at" IS NULL`,
    );

    await queryRunner.query(`
      CREATE TABLE "sap_reference_format_segment" (
        "id" int IDENTITY(1,1) NOT NULL,
        "format_id" int NOT NULL,
        "position" int NOT NULL,
        "source" varchar(20) NOT NULL,
        "field_key" nvarchar(100) NULL,
        "literal" nvarchar(20) NULL,
        "role" varchar(30) NULL,
        CONSTRAINT "PK_sap_reference_format_segment" PRIMARY KEY ("id"),
        CONSTRAINT "FK_sap_reference_format_segment_format" FOREIGN KEY ("format_id") REFERENCES "sap_reference_format"("id") ON DELETE CASCADE,
        CONSTRAINT "CK_sap_reference_format_segment_source" CHECK ("source" IN ('ELEMENT_FIELD','SUBTYPE_CODE','TYPE_CODE','NORM_NAME','COUNTRY_ISO','LITERAL'))
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_sap_reference_format_segment_position" ON "sap_reference_format_segment" ("format_id", "position")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_sap_reference_format_segment_role" ON "sap_reference_format_segment" ("format_id", "role") WHERE "role" IS NOT NULL`,
    );

    const [format] = await queryRunner.query(
      `INSERT INTO "sap_reference_format" ("type_id", "version", "status", "separator", "notes", "activated_at", "activated_by")
       OUTPUT INSERTED."id"
       VALUES (@0, 1, 'ACTIVE', '-', @1, getdate(), 'migración')`,
      [
        trafo.id,
        'Estructura que armaba project-front antes de que fuera configurable',
      ],
    );
    for (const [position, segment] of V1.entries()) {
      await queryRunner.query(
        `INSERT INTO "sap_reference_format_segment" ("format_id", "position", "source", "field_key", "role")
         VALUES (@0, @1, @2, @3, @4)`,
        [format.id, position, segment.source, segment.fieldKey, segment.role],
      );
    }

    await queryRunner.query(
      `ALTER TABLE "element" ADD "sap_reference_format_id" int NULL
         CONSTRAINT "FK_element_sap_reference_format" REFERENCES "sap_reference_format"("id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "element" ADD "sap_reference_segments" nvarchar(max) NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "element" ADD "sap_reference_manual" bit NOT NULL
         CONSTRAINT "DF_element_sap_reference_manual" DEFAULT 0`,
    );

    const elements: { id: number; ref: string | null }[] =
      await queryRunner.query(
        `SELECT "id", "sap_refence" ref FROM "element" WHERE "sap_refence" IS NOT NULL AND LTRIM(RTRIM("sap_refence")) <> ''`,
      );
    for (const element of elements) {
      const parts = element.ref.split('-');
      if (parts.length !== V1.length) {
        throw new Error(
          `El elemento ${element.id} tiene ${parts.length} segmentos (${element.ref}); se esperaban ${V1.length}.`,
        );
      }
      const snapshot = V1.map((segment, position) => ({
        position,
        source: segment.source,
        fieldKey: segment.fieldKey,
        role: segment.role,
        value: parts[position],
      }));
      await queryRunner.query(
        `UPDATE "element" SET "sap_reference_format_id" = @0, "sap_reference_segments" = @1 WHERE "id" = @2`,
        [format.id, JSON.stringify(snapshot), element.id],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // `sap_refence` nunca se modificó: no hay nada que restaurar.
    await queryRunner.query(
      `ALTER TABLE "element" DROP CONSTRAINT "FK_element_sap_reference_format"`,
    );
    await queryRunner.query(
      `ALTER TABLE "element" DROP CONSTRAINT "DF_element_sap_reference_manual"`,
    );
    await queryRunner.query(
      `ALTER TABLE "element" DROP COLUMN "sap_reference_format_id", "sap_reference_segments", "sap_reference_manual"`,
    );
    await queryRunner.query(`DROP TABLE "sap_reference_format_segment"`);
    await queryRunner.query(`DROP TABLE "sap_reference_format"`);
  }
}
