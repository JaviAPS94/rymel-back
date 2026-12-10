/**
 * Precondición de la migración `SapReferenceFormat1789000000000`: las
 * referencias SAP existentes se deben poder partir con la estructura v1 de
 * TRAFO sin recalcular nada.
 *
 * Solo lee. Comprueba que exista el tipo TRAFO, que cada referencia tenga 9
 * segmentos y que ningún nombre de norma ni código de tipo o subtipo contenga
 * el separador `-`. Termina con código 1 si algo impide la migración.
 *
 *   npx ts-node -r tsconfig-paths/register src/db/scripts/check-sap-reference-format.ts
 */

import { config as dotenvConfig } from 'dotenv';
import { DataSource } from 'typeorm';

dotenvConfig({ path: '.env' });

const V1_SEGMENTS = 9;

async function main(): Promise<void> {
  const dataSource = new DataSource({
    type: 'mssql',
    host: process.env.DATABASE_HOST,
    port: Number(process.env.DATABASE_PORT),
    username: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
    database: process.env.DATABASE_NAME,
    options: { encrypt: false, trustServerCertificate: true },
  });
  await dataSource.initialize();

  const trafo = await dataSource.query(
    `SELECT "id" FROM "type" WHERE "code" = 'TRAFO'`,
  );
  const elements: { id: number; ref: string | null }[] = await dataSource.query(
    `SELECT "id", "sap_refence" ref FROM "element" ORDER BY "id"`,
  );
  const empty = elements.filter((e) => !e.ref?.trim());
  const wrongShape = elements.filter(
    (e) => e.ref?.trim() && e.ref.split('-').length !== V1_SEGMENTS,
  );
  const dashedNorms = await dataSource.query(
    `SELECT "id", "name" FROM "norm" WHERE "name" LIKE '%-%'`,
  );
  const dashedCodes = await dataSource.query(
    `SELECT 'type' t, "id", "code" FROM "type" WHERE "code" LIKE '%-%'
     UNION ALL
     SELECT 'sub_type', "id", "code" FROM "sub_type" WHERE "code" LIKE '%-%'`,
  );
  const mapping = await dataSource.query(
    `SELECT "segment_name" name, "segment_index" idx
       FROM "design_code_sap_segment_mapping" WHERE "deleted_at" IS NULL`,
  );

  console.log(
    `Tipo TRAFO: ${trafo.length ? `id ${trafo[0].id}` : 'NO EXISTE'}`,
  );
  console.log(`Elementos: ${elements.length}`);
  console.log(
    `Sin referencia: ${empty.length}`,
    empty.map((e) => e.id),
  );
  console.log(
    `Con un número de segmentos distinto de ${V1_SEGMENTS}: ${wrongShape.length}`,
    wrongShape,
  );
  console.log(
    `Normas con '-' en el nombre: ${dashedNorms.length}`,
    dashedNorms,
  );
  console.log(`Códigos con '-': ${dashedCodes.length}`, dashedCodes);
  console.log('Mapeo de segmentos actual:', mapping);

  await dataSource.destroy();

  const blocking =
    trafo.length === 0 ||
    wrongShape.length > 0 ||
    dashedNorms.length > 0 ||
    dashedCodes.length > 0;
  if (blocking) {
    console.error('✗ La migración no puede correr con estos datos.');
    process.exit(1);
  }
  console.log('✓ Precondición cumplida.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
