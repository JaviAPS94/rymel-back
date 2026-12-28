import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Campos de la descripción técnica de Siesa por tipo (change
 * `siesa-technical-fields`). Reemplaza la lista fija del código
 * (`TECHNICAL_FIELDS` y los provisionales de `siesa-constants.ts`).
 *
 * Siembra el Transformador (1002) con los trece campos que se enviaban, en
 * el mismo orden y con el mismo origen, para que nada cambie: los cinco
 * provisionales de la guía quedan como valor fijo del tipo. Solo siembra si
 * el tipo existe y todavía no tiene campos.
 */
/** Exportada para la prueba del plano: es la configuración que se envía hoy. */
export const TRANSFORMER_TECHNICAL_FIELDS: {
  name: string;
  siesaField: string;
  required: boolean;
  source: string;
  fieldKey?: string;
  fixedValue?: string;
}[] = [
  {
    name: 'Potencia',
    siesaField: 'Potencia',
    required: true,
    source: 'SAP_SEGMENT',
    fieldKey: 'power',
  },
  {
    name: 'Tensión primaria nominal',
    siesaField: 'TensionPrimariaNominal',
    required: true,
    source: 'SAP_SEGMENT',
    fieldKey: 'primaryVoltage',
  },
  {
    name: 'Tensión secundaria nominal',
    siesaField: 'TensionSecundariaNominal',
    required: true,
    source: 'SAP_SEGMENT',
    fieldKey: 'secondaryVoltage',
  },
  {
    name: 'Fases',
    siesaField: 'Fases',
    required: true,
    source: 'SAP_SEGMENT',
    fieldKey: 'phases',
  },
  {
    name: 'Tipo de transformador',
    siesaField: 'Transforamdor tipo',
    required: true,
    source: 'SUBTYPE_CODE',
  },
  {
    name: 'Grupo de conexión',
    siesaField: 'GrupoConexion',
    required: false,
    source: 'SAP_SEGMENT',
    fieldKey: 'connection',
  },
  {
    name: 'Norma de referencia',
    siesaField: 'NormaReferencia',
    required: true,
    source: 'NORM',
  },
  { name: 'País', siesaField: 'Pais', required: false, source: 'COUNTRY' },
  {
    name: 'Líquido aislante',
    siesaField: 'Liquido aislante',
    required: true,
    source: 'FIXED',
    fixedValue: 'VEGETAL',
  },
  {
    name: 'Familia',
    siesaField: 'Familia',
    required: true,
    source: 'FIXED',
    fixedValue: '9.24',
  },
  {
    name: 'Descripción de la familia',
    siesaField: 'Descripción Familia',
    required: true,
    source: 'FIXED',
    fixedValue: '3-(150-400]-15-PS',
  },
  {
    name: 'Unidad equivalente',
    siesaField: 'Unid/Equivalente',
    required: true,
    source: 'FIXED',
    fixedValue: '3',
  },
  {
    name: 'Derivaciones',
    siesaField: 'Derivaciones',
    required: false,
    source: 'FIXED',
    fixedValue: '0, ± 2,5%, ± 5%',
  },
];
const TRANSFORMER = 1002;

export class SiesaTechnicalField1790000000000 implements MigrationInterface {
  name = 'SiesaTechnicalField1790000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "siesa_technical_field" (
        "id" int NOT NULL IDENTITY(1,1),
        "type_id" int NOT NULL,
        "position" int NOT NULL,
        "name" nvarchar(100) NOT NULL,
        "siesa_field" nvarchar(50) NOT NULL,
        "required" bit NOT NULL CONSTRAINT "DF_siesa_technical_field_required" DEFAULT 0,
        "source" nvarchar(20) NOT NULL,
        "field_key" nvarchar(50) NULL,
        "fixed_value" nvarchar(60) NULL,
        "created_at" datetime2 NOT NULL CONSTRAINT "DF_siesa_technical_field_created_at" DEFAULT getdate(),
        "updated_at" datetime2 NOT NULL CONSTRAINT "DF_siesa_technical_field_updated_at" DEFAULT getdate(),
        CONSTRAINT "PK_siesa_technical_field" PRIMARY KEY ("id"),
        CONSTRAINT "FK_siesa_technical_field_type" FOREIGN KEY ("type_id") REFERENCES "type"("id"),
        CONSTRAINT "UQ_siesa_technical_field_siesa_field" UNIQUE ("type_id", "siesa_field"),
        CONSTRAINT "CK_siesa_technical_field_source" CHECK ("source" IN ('SAP_SEGMENT','ELEMENT_FIELD','SUBTYPE_CODE','NORM','COUNTRY','FIXED')),
        CONSTRAINT "CK_siesa_technical_field_shape" CHECK (
          ("source" IN ('SAP_SEGMENT','ELEMENT_FIELD') AND "field_key" IS NOT NULL) OR
          ("source" = 'FIXED' AND "fixed_value" IS NOT NULL) OR
          ("source" IN ('SUBTYPE_CODE','NORM','COUNTRY'))
        )
      )
    `);

    const [type] = await queryRunner.query(
      `SELECT COUNT(*) n FROM "type" WHERE "id" = @0`,
      [TRANSFORMER],
    );
    if (Number(type.n) === 0) return;
    for (const [position, field] of TRANSFORMER_TECHNICAL_FIELDS.entries()) {
      await queryRunner.query(
        `INSERT INTO "siesa_technical_field" ("type_id","position","name","siesa_field","required","source","field_key","fixed_value") VALUES (@0,@1,@2,@3,@4,@5,@6,@7)`,
        [
          TRANSFORMER,
          position,
          field.name,
          field.siesaField,
          field.required ? 1 : 0,
          field.source,
          field.fieldKey ?? null,
          field.fixedValue ?? null,
        ],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "siesa_technical_field"`);
  }
}
