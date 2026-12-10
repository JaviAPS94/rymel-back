/**
 * Verificación posterior a `SapReferenceFormat1789000000000`. Solo lee.
 *
 * Para cada elemento compara lo que leía el código de diseño antes (partir
 * `sap_refence` por `-` con las posiciones de `design_code_sap_segment_mapping`)
 * con lo que lee ahora (la foto `sap_reference_segments`, por rol). Si coinciden
 * en todos, los códigos de diseño de los elementos existentes no cambian.
 *
 * También comprueba que haya un formato activo por tipo y que todos los
 * elementos tengan foto y versión.
 *
 *   npx ts-node -r tsconfig-paths/register src/db/scripts/check-sap-reference-snapshots.ts
 */

import { config as dotenvConfig } from 'dotenv';
import { DataSource } from 'typeorm';

dotenvConfig({ path: '.env' });

let fallos = 0;
const check = (nombre: string, condicion: boolean, detalle = ''): void => {
  console.log(
    `${condicion ? '  ok  ' : ' FALLA'} ${nombre}${detalle ? ` — ${detalle}` : ''}`,
  );
  if (!condicion) fallos++;
};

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

  const formats = await dataSource.query(
    `SELECT t."code", f."version", f."status" FROM "element_format" f
       JOIN "type" t ON t."id" = f."type_id"
      WHERE f."deleted_at" IS NULL AND f."kind" = 'SAP_REFERENCE'`,
  );
  console.log('Formatos:', formats);
  check(
    'TRAFO tiene exactamente una referencia SAP activa',
    formats.filter((f) => f.code === 'TRAFO' && f.status === 'ACTIVE')
      .length === 1,
  );

  const mapping: { name: string; idx: number }[] = await dataSource.query(
    `SELECT "segment_name" name, "segment_index" idx
       FROM "design_code_sap_segment_mapping" WHERE "deleted_at" IS NULL`,
  );
  const elements: {
    id: number;
    ref: string;
    formatId: number | null;
    segments: string | null;
  }[] = await dataSource.query(
    `SELECT "id", "sap_refence" ref, "sap_reference_format_id" formatId,
            "sap_reference_segments" segments FROM "element" ORDER BY "id"`,
  );

  const sinFoto = elements.filter((e) => !e.segments || !e.formatId);
  check(
    'todos los elementos tienen foto y versión',
    sinFoto.length === 0,
    sinFoto.map((e) => e.id).join(', '),
  );

  const distintos: string[] = [];
  for (const element of elements) {
    if (!element.segments) continue;
    const parts = element.ref.split('-');
    const snapshot: { role: string | null; value: string }[] = JSON.parse(
      element.segments,
    );
    for (const { name, idx } of mapping) {
      const antes = parts[idx];
      const ahora = snapshot.find((s) => s.role === name)?.value;
      if (antes !== ahora) {
        distintos.push(`${element.id} ${name}: ${antes} → ${ahora}`);
      }
    }
    const recompuesto = snapshot.map((s) => s.value).join('-');
    if (recompuesto !== element.ref) {
      distintos.push(`${element.id}: la foto da ${recompuesto}`);
    }
  }
  check(
    `el código de diseño lee lo mismo que antes en los ${elements.length} elementos`,
    distintos.length === 0,
    distintos.join('; '),
  );

  const enDisenos = await dataSource.query(
    `SELECT COUNT(DISTINCT de."element_id") n FROM "design_element" de
       JOIN "design" d ON d."id" = de."design_id" WHERE d."deleted_at" IS NULL`,
  );
  console.log(`Elementos usados por diseños vivos: ${enDisenos[0].n}`);

  const pais = await dataSource.query(
    `SELECT "id", "sap_reference_segments" s FROM "element" WHERE "id" IN (1014, 1015)`,
  );
  for (const row of pais) {
    const iso = JSON.parse(row.s).find((s) => s.role === 'PAIS_CODE')?.value;
    check(
      `el elemento ${row.id} conserva el país de su texto`,
      iso === 'CO',
      iso,
    );
  }

  await dataSource.destroy();
  if (fallos) {
    console.error(`✗ ${fallos} comprobación(es) fallaron`);
    process.exit(1);
  }
  console.log('✓ Todo en orden');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
