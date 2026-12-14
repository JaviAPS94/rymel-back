/**
 * Precondición de la migración `ElementDescriptionFormat1789100000000`: la
 * descripción v1 de TRAFO (`TRAFO 1F 25KVA 220/120 CG ST`) se puede calcular
 * para todos los elementos existentes.
 *
 * Solo lee. Comprueba que cada elemento tenga los 5 valores, que la marca de
 * especial (`special_item_id`) coincida con `specification` y que ninguna
 * descripción pase de 40 caracteres. Termina con código 1 si algo falla.
 *
 *   npx ts-node -r tsconfig-paths/register src/db/scripts/check-element-description-format.ts
 */

import { config as dotenvConfig } from 'dotenv';
import { DataSource } from 'typeorm';

dotenvConfig({ path: '.env' });

const KEYS = [
  'phases',
  'power',
  'primaryVoltage',
  'secondaryVoltage',
  'connection',
];
const MAX_LENGTH = 40;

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

  const elements: {
    id: number;
    values: string;
    special: number | null;
    code: string;
  }[] = await dataSource.query(
    `SELECT e."id", e."values", e."special_item_id" special, t."code"
         FROM "element" e
         JOIN "sub_type" s ON s."id" = e."subtype_id"
         JOIN "type" t ON t."id" = s."type_id"
        WHERE t."code" = 'TRAFO'
        ORDER BY e."id"`,
  );

  const problems: string[] = [];
  let longest = { id: 0, length: 0, text: '' };
  for (const element of elements) {
    const values: Record<string, string> = {};
    for (const item of JSON.parse(element.values || '[]')) {
      if (item?.key && typeof item.value !== 'object') {
        values[item.key] = String(item.value ?? '').trim();
      }
    }
    const missing = KEYS.filter((key) => !values[key]);
    if (missing.length)
      problems.push(`${element.id}: falta ${missing.join(', ')}`);
    if ((values.specification === 'ST') === Boolean(element.special)) {
      problems.push(
        `${element.id}: specification=${values.specification} y special_item_id=${element.special} no coinciden`,
      );
    }
    // El especial termina con su letra (`DescriptionSpecialLetter1789200000000`).
    const text = `${element.code} ${values.phases}F ${values.power}KVA ${values.primaryVoltage}/${values.secondaryVoltage} ${values.connection} ${values.specification}`;
    if (text.length > longest.length)
      longest = { id: element.id, length: text.length, text };
    if (text.length > MAX_LENGTH)
      problems.push(`${element.id}: «${text}» pasa de ${MAX_LENGTH}`);
  }

  console.log(`Elementos de TRAFO: ${elements.length}`);
  console.log(`Más larga: ${longest.id} «${longest.text}» (${longest.length})`);
  await dataSource.destroy();
  if (problems.length) {
    console.error(`✗ ${problems.length} problema(s):\n${problems.join('\n')}`);
    process.exit(1);
  }
  console.log('✓ Se puede migrar');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
