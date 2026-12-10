import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Descripción del elemento con estructura administrable (change
 * `element-description-format`).
 *
 * - Las tablas de `sap-reference-format` pasan a ser genéricas:
 *   `element_format` (con `kind`: `SAP_REFERENCE` | `DESCRIPTION`) y
 *   `element_format_segment` (con prefijo, sufijo, unión y los textos de
 *   estándar/especial). La unicidad de activa y borrador pasa a ser por tipo y
 *   clase.
 * - `element` gana `description` y `description_format_id`.
 * - `TRAFO DESCRIPTION v1 ACTIVE`: `TRAFO 1F 25KVA 220/120 CG ST`.
 * - Calcula la descripción de los elementos existentes; aborta si a alguno le
 *   falta un dato o pasa de 40 caracteres.
 *
 * Precondición: `src/db/scripts/check-element-description-format.ts` en verde.
 */

const MAX_LENGTH = 40;

type V1Segment = {
  source: string;
  fieldKey?: string;
  suffix?: string;
  separatorBefore?: string;
  standardText?: string;
  specialText?: string;
};

// Congelado aquí a propósito: una migración no cambia si cambia la aplicación.
const V1: V1Segment[] = [
  { source: 'TYPE_CODE' },
  { source: 'ELEMENT_FIELD', fieldKey: 'phases', suffix: 'F' },
  { source: 'ELEMENT_FIELD', fieldKey: 'power', suffix: 'KVA' },
  { source: 'ELEMENT_FIELD', fieldKey: 'primaryVoltage' },
  {
    source: 'ELEMENT_FIELD',
    fieldKey: 'secondaryVoltage',
    separatorBefore: '/',
  },
  { source: 'ELEMENT_FIELD', fieldKey: 'connection' },
  { source: 'SPECIFICATION_KIND', standardText: 'ST', specialText: 'SP' },
];

const RENAMES: [string, string, string][] = [
  // [nombre actual (ya con la tabla renombrada si es índice), nombre nuevo, tipo]
  [
    'element_format.UQ_sap_reference_format_version',
    'UQ_element_format_version',
    'INDEX',
  ],
  [
    'element_format.UQ_sap_reference_format_active',
    'UQ_element_format_active',
    'INDEX',
  ],
  [
    'element_format.UQ_sap_reference_format_draft',
    'UQ_element_format_draft',
    'INDEX',
  ],
  [
    'element_format_segment.UQ_sap_reference_format_segment_position',
    'UQ_element_format_segment_position',
    'INDEX',
  ],
  [
    'element_format_segment.UQ_sap_reference_format_segment_role',
    'UQ_element_format_segment_role',
    'INDEX',
  ],
  ['PK_sap_reference_format', 'PK_element_format', 'OBJECT'],
  ['FK_sap_reference_format_type', 'FK_element_format_type', 'OBJECT'],
  ['CK_sap_reference_format_status', 'CK_element_format_status', 'OBJECT'],
  [
    'DF_sap_reference_format_separator',
    'DF_element_format_separator',
    'OBJECT',
  ],
  [
    'DF_sap_reference_format_created_at',
    'DF_element_format_created_at',
    'OBJECT',
  ],
  [
    'DF_sap_reference_format_updated_at',
    'DF_element_format_updated_at',
    'OBJECT',
  ],
  ['PK_sap_reference_format_segment', 'PK_element_format_segment', 'OBJECT'],
  [
    'FK_sap_reference_format_segment_format',
    'FK_element_format_segment_format',
    'OBJECT',
  ],
  [
    'CK_sap_reference_format_segment_source',
    'CK_element_format_segment_source',
    'OBJECT',
  ],
];

const SOURCES_BEFORE = `'ELEMENT_FIELD','SUBTYPE_CODE','TYPE_CODE','NORM_NAME','COUNTRY_ISO','LITERAL'`;
const SOURCES_AFTER = `${SOURCES_BEFORE},'SPECIFICATION_KIND'`;

const text = (value: unknown) =>
  value === null || value === undefined || typeof value === 'object'
    ? ''
    : String(value).trim();

const describe = (
  typeCode: string,
  values: Record<string, string>,
  special: boolean,
): { description: string; missing: string[] } => {
  const missing: string[] = [];
  let description = '';
  V1.forEach((segment, index) => {
    let value: string;
    if (segment.source === 'TYPE_CODE') value = typeCode;
    else if (segment.source === 'SPECIFICATION_KIND')
      value = special ? segment.specialText! : segment.standardText!;
    else value = values[segment.fieldKey!] ?? '';
    if (!value) missing.push(segment.fieldKey ?? segment.source);
    const piece = value ? `${value}${segment.suffix ?? ''}` : '';
    description +=
      index === 0 ? piece : `${segment.separatorBefore ?? ' '}${piece}`;
  });
  return { description, missing };
};

export class ElementDescriptionFormat1789100000000
  implements MigrationInterface
{
  name = 'ElementDescriptionFormat1789100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Renombres.
    await queryRunner.query(
      `EXEC sp_rename N'sap_reference_format', N'element_format'`,
    );
    await queryRunner.query(
      `EXEC sp_rename N'sap_reference_format_segment', N'element_format_segment'`,
    );
    for (const [from, to, kind] of RENAMES) {
      await queryRunner.query(
        `EXEC sp_rename N'${from}', N'${to}', N'${kind}'`,
      );
    }

    // 2. Clase y unicidad por tipo y clase.
    await queryRunner.query(
      `ALTER TABLE "element_format" ADD "kind" varchar(20) NOT NULL
         CONSTRAINT "DF_element_format_kind" DEFAULT 'SAP_REFERENCE'
         CONSTRAINT "CK_element_format_kind" CHECK ("kind" IN ('SAP_REFERENCE','DESCRIPTION'))`,
    );
    await queryRunner.query(
      `DROP INDEX "UQ_element_format_version" ON "element_format"`,
    );
    await queryRunner.query(
      `DROP INDEX "UQ_element_format_active" ON "element_format"`,
    );
    await queryRunner.query(
      `DROP INDEX "UQ_element_format_draft" ON "element_format"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_element_format_version" ON "element_format" ("type_id", "kind", "version")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_element_format_active" ON "element_format" ("type_id", "kind") WHERE "status" = 'ACTIVE'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_element_format_draft" ON "element_format" ("type_id", "kind") WHERE "status" = 'DRAFT' AND "deleted_at" IS NULL`,
    );

    // 3. Piezas de la descripción en los segmentos.
    await queryRunner.query(
      `ALTER TABLE "element_format_segment" DROP CONSTRAINT "CK_element_format_segment_source"`,
    );
    await queryRunner.query(
      `ALTER TABLE "element_format_segment" ADD CONSTRAINT "CK_element_format_segment_source" CHECK ("source" IN (${SOURCES_AFTER}))`,
    );
    await queryRunner.query(
      `ALTER TABLE "element_format_segment" ADD
         "prefix" nvarchar(10) NULL,
         "suffix" nvarchar(10) NULL,
         "separator_before" nvarchar(3) NULL,
         "standard_text" nvarchar(10) NULL,
         "special_text" nvarchar(10) NULL`,
    );

    // 4. Columnas del elemento.
    await queryRunner.query(
      `ALTER TABLE "element" ADD "description" nvarchar(255) NULL,
         "description_format_id" int NULL
         CONSTRAINT "FK_element_description_format" REFERENCES "element_format"("id")`,
    );

    // 5. Descripción v1 de TRAFO.
    const [trafo] = await queryRunner.query(
      `SELECT "id", "code" FROM "type" WHERE "code" = 'TRAFO'`,
    );
    if (!trafo) return;
    const [{ id: formatId }] = await queryRunner.query(
      `INSERT INTO "element_format" ("type_id", "kind", "version", "status", "separator", "activated_at", "activated_by")
       OUTPUT INSERTED."id"
       VALUES (@0, 'DESCRIPTION', 1, 'ACTIVE', ' ', getdate(), 'migración')`,
      [trafo.id],
    );
    for (const [position, segment] of V1.entries()) {
      await queryRunner.query(
        `INSERT INTO "element_format_segment"
           ("format_id", "position", "source", "field_key", "suffix", "separator_before", "standard_text", "special_text")
         VALUES (@0, @1, @2, @3, @4, @5, @6, @7)`,
        [
          formatId,
          position,
          segment.source,
          segment.fieldKey ?? null,
          segment.suffix ?? null,
          segment.separatorBefore ?? null,
          segment.standardText ?? null,
          segment.specialText ?? null,
        ],
      );
    }

    // 6. Descripción de los elementos existentes.
    const elements: { id: number; values: string; special: number | null }[] =
      await queryRunner.query(
        `SELECT e."id", e."values", e."special_item_id" special
           FROM "element" e JOIN "sub_type" s ON s."id" = e."subtype_id"
          WHERE s."type_id" = @0`,
        [trafo.id],
      );
    const problems: string[] = [];
    for (const element of elements) {
      const values: Record<string, string> = {};
      for (const item of JSON.parse(element.values || '[]')) {
        if (item?.key) values[item.key] = text(item.value);
      }
      const { description, missing } = describe(
        trafo.code,
        values,
        !!element.special,
      );
      if (missing.length) {
        problems.push(`${element.id}: falta ${missing.join(', ')}`);
      } else if (description.length > MAX_LENGTH) {
        problems.push(
          `${element.id}: «${description}» tiene ${description.length} caracteres`,
        );
      } else {
        await queryRunner.query(
          `UPDATE "element" SET "description" = @0, "description_format_id" = @1 WHERE "id" = @2`,
          [description, formatId, element.id],
        );
      }
    }
    if (problems.length) {
      throw new Error(
        `No se puede calcular la descripción de ${problems.length} elemento(s):\n${problems.join('\n')}`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const [{ n }] = await queryRunner.query(
      `SELECT COUNT(*) n FROM "element_format" WHERE "kind" = 'DESCRIPTION' AND "version" > 1`,
    );
    if (Number(n) > 0) {
      throw new Error(
        'Hay versiones de descripción posteriores a la v1; revertir las perdería',
      );
    }
    await queryRunner.query(
      `ALTER TABLE "element" DROP CONSTRAINT "FK_element_description_format"`,
    );
    await queryRunner.query(
      `ALTER TABLE "element" DROP COLUMN "description", "description_format_id"`,
    );
    await queryRunner.query(
      `DELETE FROM "element_format" WHERE "kind" = 'DESCRIPTION'`,
    );

    await queryRunner.query(
      `ALTER TABLE "element_format_segment" DROP COLUMN "prefix", "suffix", "separator_before", "standard_text", "special_text"`,
    );
    await queryRunner.query(
      `ALTER TABLE "element_format_segment" DROP CONSTRAINT "CK_element_format_segment_source"`,
    );
    await queryRunner.query(
      `ALTER TABLE "element_format_segment" ADD CONSTRAINT "CK_element_format_segment_source" CHECK ("source" IN (${SOURCES_BEFORE}))`,
    );

    await queryRunner.query(
      `DROP INDEX "UQ_element_format_version" ON "element_format"`,
    );
    await queryRunner.query(
      `DROP INDEX "UQ_element_format_active" ON "element_format"`,
    );
    await queryRunner.query(
      `DROP INDEX "UQ_element_format_draft" ON "element_format"`,
    );
    await queryRunner.query(
      `ALTER TABLE "element_format" DROP CONSTRAINT "CK_element_format_kind"`,
    );
    await queryRunner.query(
      `ALTER TABLE "element_format" DROP CONSTRAINT "DF_element_format_kind"`,
    );
    await queryRunner.query(`ALTER TABLE "element_format" DROP COLUMN "kind"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_element_format_version" ON "element_format" ("type_id", "version")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_element_format_active" ON "element_format" ("type_id") WHERE "status" = 'ACTIVE'`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_element_format_draft" ON "element_format" ("type_id") WHERE "status" = 'DRAFT' AND "deleted_at" IS NULL`,
    );

    for (const [from, to, kind] of [...RENAMES].reverse()) {
      const table = from.includes('.') ? from.split('.')[0] + '.' : '';
      await queryRunner.query(
        `EXEC sp_rename N'${table}${to}', N'${from.split('.').pop()}', N'${kind}'`,
      );
    }
    await queryRunner.query(
      `EXEC sp_rename N'element_format_segment', N'sap_reference_format_segment'`,
    );
    await queryRunner.query(
      `EXEC sp_rename N'element_format', N'sap_reference_format'`,
    );
  }
}
