/**
 * Precondición de la migración `TypeSubtypeCodes1788900000000`: los códigos de
 * subtipo existentes deben poder volverse NOT NULL y únicos sin tocar datos.
 *
 * Solo lee. Cuenta códigos nulos o vacíos, duplicados (sin distinguir
 * mayúsculas, contando las filas borradas) y códigos con formato inválido.
 * Termina con código 1 si algo impide la migración.
 *
 *   npx ts-node -r tsconfig-paths/register src/db/scripts/check-type-subtype-codes.ts
 */

import { config as dotenvConfig } from 'dotenv';
import { DataSource } from 'typeorm';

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

  const one = async (sql: string): Promise<number> => {
    const [row] = await dataSource.query(sql);
    return Number(row.n);
  };

  const types = await one(`SELECT COUNT(*) n FROM "type"`);
  const subTypes = await one(`SELECT COUNT(*) n FROM "sub_type"`);
  const empty = await one(
    `SELECT COUNT(*) n FROM "sub_type" WHERE "code" IS NULL OR LTRIM(RTRIM("code")) = ''`,
  );
  const duplicated = await dataSource.query(
    `SELECT UPPER(LTRIM(RTRIM("code"))) code, COUNT(*) n FROM "sub_type"
      WHERE "code" IS NOT NULL GROUP BY UPPER(LTRIM(RTRIM("code"))) HAVING COUNT(*) > 1`,
  );
  // Fuera de ^[A-Z0-9]{1,10}$: algo distinto de letra o dígito, o más de 10
  const badFormat = await dataSource.query(
    `SELECT "id", "code" FROM "sub_type"
      WHERE "code" IS NOT NULL
        AND (LEN("code") > 10 OR "code" LIKE '%[^A-Za-z0-9]%')`,
  );
  const typeCodeColumn = await one(
    `SELECT COUNT(*) n FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'type' AND COLUMN_NAME = 'code'`,
  );

  console.log(`Tipos: ${types} · Subtipos: ${subTypes}`);
  console.log(`Subtipos sin código: ${empty}`);
  console.log(
    `Códigos de subtipo duplicados: ${duplicated.length}`,
    duplicated,
  );
  console.log(
    `Códigos de subtipo con formato inválido: ${badFormat.length}`,
    badFormat,
  );
  console.log(
    `type.code ya existe: ${typeCodeColumn ? 'sí (migración ya corrida)' : 'no'}`,
  );

  await dataSource.destroy();
  if (empty || duplicated.length || badFormat.length) {
    console.error(
      '\nLa migración no puede correr: corrige los subtipos listados.',
    );
    process.exit(1);
  }
  console.log('\nOK: la migración puede correr.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
