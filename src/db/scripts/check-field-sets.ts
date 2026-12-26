/**
 * Precondición de la migración `FieldName1789800000000` (change
 * element-fields-admin): los conjuntos de campos activos deben cumplir las
 * reglas de `element-field.rules.ts`, para que el primer guardado desde el
 * admin no cambie ni pierda nada.
 *
 * Solo lee. Lista cada conjunto con sus claves, los subtipos activos que lo
 * usan y sus problemas. Termina con código 1 si alguno no cumple.
 *
 *   npx ts-node -r tsconfig-paths/register src/db/scripts/check-field-sets.ts
 */

import { config as dotenvConfig } from 'dotenv';
import { DataSource } from 'typeorm';
import {
  fromFieldBase,
  toFieldBase,
  validateElementFields,
} from '../../modules/field/element-field.rules';

dotenvConfig({ path: '.env' });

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

  const fields: { id: number; base: string }[] = await dataSource.query(
    `SELECT "id", "base" FROM "field" WHERE "deleted_at" IS NULL ORDER BY "id"`,
  );
  const usage: { field_id: number; n: number }[] = await dataSource.query(
    `SELECT "field_id", COUNT(*) n FROM "sub_type"
      WHERE "deleted_at" IS NULL AND "field_id" IS NOT NULL GROUP BY "field_id"`,
  );
  const nameColumn = await dataSource.query(
    `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'field' AND COLUMN_NAME = 'name'`,
  );

  let failing = 0;
  for (const row of fields) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(row.base);
    } catch {
      parsed = null;
    }
    const subTypes = Number(usage.find((u) => u.field_id === row.id)?.n ?? 0);
    const { fields: valid, problems } = validateElementFields(
      fromFieldBase(row.base),
    );
    // Lo que se guardaría al abrir y guardar sin cambios debe ser lo mismo.
    const roundTrip =
      problems.length === 0 &&
      JSON.stringify(toFieldBase(valid)) === JSON.stringify(parsed);
    const ok = parsed !== null && problems.length === 0 && roundTrip;
    if (!ok) failing++;
    console.log(
      `Conjunto ${row.id}: ${Object.keys(parsed ?? {}).join(', ') || '(JSON roto)'} · ${subTypes} subtipo(s) · ${ok ? 'OK' : 'NO CUMPLE'}`,
    );
    for (const problem of problems) {
      console.log(`  ${problem.path}: ${problem.message}`);
    }
    if (problems.length === 0 && !roundTrip) {
      console.log('  guardarlo sin cambios no deja el mismo JSON');
    }
  }
  console.log(
    `field.name ya existe: ${nameColumn.length ? 'sí (migración ya corrida)' : 'no'}`,
  );

  await dataSource.destroy();
  if (failing) {
    console.error(`\n${failing} conjunto(s) no cumplen: corrígelos antes.`);
    process.exit(1);
  }
  console.log('\nOK: la migración puede correr.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
