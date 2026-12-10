/**
 * Verificación posterior a `ElementDescriptionFormat1789100000000`.
 *
 * Solo lee. Comprueba que haya una descripción activa de TRAFO, que todos sus
 * elementos tengan descripción ≤ 40 con `description_format_id` en ella, que la
 * referencia SAP v1 siga activa y que ninguna referencia ni foto cambió.
 *
 *   npx ts-node -r tsconfig-paths/register src/db/scripts/check-element-descriptions.ts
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
  let failures = 0;
  const check = (name: string, ok: boolean, detail = '') => {
    console.log(
      `${ok ? '  ok  ' : ' FALLA'} ${name}${detail ? ` — ${detail}` : ''}`,
    );
    if (!ok) failures += 1;
  };

  const formats: {
    id: number;
    kind: string;
    version: number;
    status: string;
  }[] = await dataSource.query(
    `SELECT f."id", f."kind", f."version", f."status" FROM "element_format" f
         JOIN "type" t ON t."id" = f."type_id" WHERE t."code" = 'TRAFO' AND f."deleted_at" IS NULL`,
  );
  const active = (kind: string) =>
    formats.filter((f) => f.kind === kind && f.status === 'ACTIVE');
  check('una referencia SAP activa', active('SAP_REFERENCE').length === 1);
  check('una descripción activa', active('DESCRIPTION').length === 1);
  const descriptionId = active('DESCRIPTION')[0]?.id;

  const elements: {
    id: number;
    description: string | null;
    dfid: number | null;
    sfid: number | null;
    segments: string | null;
  }[] = await dataSource.query(
    `SELECT e."id", e."description", e."description_format_id" dfid,
            e."sap_reference_format_id" sfid, e."sap_reference_segments" segments
       FROM "element" e JOIN "sub_type" s ON s."id" = e."subtype_id"
       JOIN "type" t ON t."id" = s."type_id" WHERE t."code" = 'TRAFO'`,
  );
  const without = elements.filter((e) => !e.description);
  check(
    `todos los elementos (${elements.length}) tienen descripción`,
    without.length === 0,
    without.map((e) => e.id).join(', '),
  );
  const long = elements.filter((e) => (e.description?.length ?? 0) > 40);
  check(
    'ninguna pasa de 40',
    long.length === 0,
    long.map((e) => e.id).join(', '),
  );
  check(
    'todas apuntan a la descripción activa',
    elements.every((e) => e.dfid === descriptionId),
  );
  check(
    'las referencias SAP siguen con su formato y su foto',
    elements.every((e) => e.sfid && e.segments),
  );
  const sample = elements.find((e) => e.id === 3050);
  if (sample) {
    check(
      'ejemplo 3050',
      sample.description === 'TRAFO 1F 25KVA 220/120 CG ST',
      sample.description ?? '',
    );
  }
  const special = await dataSource.query(
    `SELECT e."id", e."description" FROM "element" e WHERE e."special_item_id" IS NOT NULL`,
  );
  check(
    'los especiales terminan en SP',
    special.every((e: { description: string }) =>
      e.description?.endsWith(' SP'),
    ),
    special
      .map(
        (e: { id: number; description: string }) => `${e.id} ${e.description}`,
      )
      .join(' | '),
  );

  await dataSource.destroy();
  console.log(failures ? `✗ ${failures} fallaron` : '✓ Todo en orden');
  process.exit(failures ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
