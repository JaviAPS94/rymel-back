/**
 * Recorre la administración de conjuntos de campos (change
 * element-fields-admin) contra la base real, con los servicios de Nest:
 * leer, guardar sin cambios, corregir una ayuda, quitar una clave que usa la
 * referencia SAP, quitar una clave en un conjunto sin uso, duplicar y borrar.
 *
 * Deja la base como estaba: vuelve a escribir el `base` original de los
 * conjuntos 2 y 3 y borra de verdad la copia que crea. No toca subtipos ni
 * elementos.
 *
 *   npm run build && node dist/db/scripts/check-field-admin-flow.js
 */

import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../../app.module';
import { FieldService } from '../../modules/field/field.service';
import { SubTypeService } from '../../modules/subtype/subtype.service';

let fallos = 0;
const check = (nombre: string, condicion: boolean, detalle = ''): void => {
  console.log(
    `${condicion ? '  ok  ' : ' FALLA'} ${nombre}${detalle ? ` — ${detalle}` : ''}`,
  );
  if (!condicion) fallos++;
};

const errorOf = async (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error) => error,
  );

const statusOf = (error: unknown) =>
  (error as { getStatus?: () => number })?.getStatus?.();

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error'],
  });
  const fields = app.get(FieldService);
  const subTypes = app.get(SubTypeService);
  const dataSource = app.get(DataSource);

  const originals: { id: number; base: string }[] = await dataSource.query(
    `SELECT "id", "base" FROM "field" WHERE "id" IN (2, 3)`,
  );
  const original = (id: number) => originals.find((row) => row.id === id)!.base;
  const baseOf = async (id: number) =>
    (
      await dataSource.query(`SELECT "base" FROM "field" WHERE "id" = @0`, [id])
    )[0].base as string;
  // Lo que el cliente recibe del selector de subtipos.
  const clientBase = async () => {
    const [first] = await subTypes.findAllWithFieldsByType(1002);
    return JSON.parse(first.field.base);
  };
  const clientBefore = await clientBase();
  let copyId: number | null = null;

  try {
    const detail = await fields.findOne(2);
    check(
      'lee el conjunto 2 con sus 5 campos y 28 subtipos',
      detail.name === 'Transformador' &&
        detail.fields.length === 5 &&
        detail.subTypes.length === 28,
      `${detail.fields.length} campos, ${detail.subTypes.length} subtipos`,
    );

    await fields.update(2, { fields: detail.fields });
    check(
      'guardar sin cambios deja lo mismo que recibe el cliente',
      JSON.stringify(await clientBase()) === JSON.stringify(clientBefore),
    );

    const fixed = detail.fields.map((field) =>
      field.key === 'primaryVoltage'
        ? { ...field, descriptionInfo: 'Voltaje de entrada medido en voltios' }
        : field,
    );
    await fields.update(2, { fields: fixed });
    check(
      'corrige la ayuda de primaryVoltage y el cliente la recibe',
      (await clientBase()).primaryVoltage.descriptionInfo ===
        'Voltaje de entrada medido en voltios',
    );

    const withoutConnection = detail.fields.filter(
      (f) => f.key !== 'connection',
    );
    const conflict = await errorOf(
      fields.update(2, { fields: withoutConnection }),
    );
    check(
      'no deja quitar connection del conjunto 2 (referencia SAP de TRAFO)',
      statusOf(conflict) === 409,
      conflict?.message,
    );

    const result = await fields.update(3, { fields: withoutConnection });
    check(
      'en el conjunto 3 (sin subtipos) sí se puede quitar connection',
      !Object.keys(JSON.parse(await baseOf(3))).includes('connection'),
      `${result.warnings.length} advertencia(s)`,
    );

    const invalid = await errorOf(
      fields.update(3, {
        fields: [{ ...detail.fields[0], value: 2 }],
      }),
    );
    check(
      'un valor por defecto fuera del grupo da 400',
      statusOf(invalid) === 400,
    );

    const copy = await fields.duplicate(2);
    copyId = copy.id;
    check(
      'duplica con nombre numerado y sin subtipos',
      copy.name === 'Transformador (copia 2)' && copy.subTypes.length === 0,
      copy.name,
    );

    check(
      'no borra el conjunto 2 en uso',
      statusOf(await errorOf(fields.remove(2))) === 409,
    );
    await fields.remove(copy.id);
    check(
      'borra la copia y deja de listarla',
      !(await fields.findAdminList()).some((f) => f.id === copy.id),
    );
  } finally {
    for (const id of [2, 3]) {
      await dataSource.query(`UPDATE "field" SET "base" = @0 WHERE "id" = @1`, [
        original(id),
        id,
      ]);
    }
    if (copyId) {
      await dataSource.query(`DELETE FROM "field" WHERE "id" = @0`, [copyId]);
    }
    const restored =
      (await baseOf(2)) === original(2) && (await baseOf(3)) === original(3);
    check('la base queda como estaba', restored);
    await app.close();
  }

  if (fallos) {
    console.error(`\n${fallos} comprobación(es) fallaron.`);
    process.exit(1);
  }
  console.log('\nOK: todo el flujo funciona contra la base real.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
