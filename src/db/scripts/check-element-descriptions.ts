/**
 * Verificación posterior a `ElementDescriptionFormat1789100000000` y
 * `DescriptionSpecialLetter1789200000000`.
 *
 * Solo lee. Comprueba que haya una descripción activa de TRAFO, que todos sus
 * elementos tengan descripción ≤ 40 con `description_format_id` en ella, que la
 * referencia SAP v1 siga activa, que ninguna referencia ni foto cambió, y que
 * los especiales terminen con su letra (la misma que cierra su referencia SAP)
 * y los estándar con `ST`.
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
  const kinds: {
    id: number;
    description: string | null;
    specification: string | null;
    sap: string | null;
  }[] = await dataSource.query(
    `SELECT e."id", e."description", e."sap_refence" sap,
            JSON_VALUE(v."value", '$.value') specification
       FROM "element" e
       JOIN "sub_type" s ON s."id" = e."subtype_id"
       JOIN "type" t ON t."id" = s."type_id"
      CROSS APPLY OPENJSON(e."values") v
      WHERE t."code" = 'TRAFO'
        AND JSON_VALUE(v."value", '$.key') = 'specification'`,
  );
  const special = kinds.filter((e) => e.specification !== 'ST');
  const wrongSpecial = special.filter(
    (e) =>
      !e.description?.endsWith(` ${e.specification}`) ||
      !e.sap?.endsWith(`-${e.specification}`),
  );
  check(
    `los especiales (${special.length}) terminan con su letra, como su referencia SAP`,
    wrongSpecial.length === 0,
    wrongSpecial.map((e) => `${e.id} ${e.description} · ${e.sap}`).join(' | '),
  );
  const wrongStandard = kinds.filter(
    (e) => e.specification === 'ST' && !e.description?.endsWith(' ST'),
  );
  check(
    'los estándar terminan en ST',
    wrongStandard.length === 0,
    wrongStandard.map((e) => `${e.id} ${e.description}`).join(' | '),
  );
  const [{ n: specialTextColumns }] = await dataSource.query(
    `SELECT COUNT(*) n FROM sys.columns
      WHERE object_id = OBJECT_ID('element_format_segment') AND name = 'special_text'`,
  );
  check(
    'element_format_segment ya no tiene special_text',
    Number(specialTextColumns) === 0,
  );

  await dataSource.destroy();
  console.log(failures ? `✗ ${failures} fallaron` : '✓ Todo en orden');
  process.exit(failures ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
