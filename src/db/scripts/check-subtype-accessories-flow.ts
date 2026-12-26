/**
 * Recorre los accesorios sugeridos por subtipo (change
 * subtype-suggested-accessories) contra la base real y el ERP: buscar en el
 * ERP, guardar en un subtipo, leer con la forma de la norma, contar, rechazar
 * un semielaborado borrado y reemplazar.
 *
 * Deja la base como estaba: al final vuelve a escribir las sugerencias que
 * tenía el subtipo de prueba.
 *
 *   npm run build && node dist/db/scripts/check-subtype-accessories-flow.js
 */

import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../../app.module';
import { AccesoryService } from '../../modules/accesory/accesory.service';
import { OutputAccesoryDto } from '../../modules/accesory/dtos/output-contry.dto';
import { SubTypeAccessoryService } from '../../modules/subtype/subtype-accessory.service';

let fallos = 0;
const check = (nombre: string, condicion: boolean, detalle = ''): void => {
  console.log(
    `${condicion ? '  ok  ' : ' FALLA'} ${nombre}${detalle ? ` — ${detalle}` : ''}`,
  );
  if (!condicion) fallos++;
};

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error'],
  });
  const erp = app.get(AccesoryService);
  const service = app.get(SubTypeAccessoryService);
  const dataSource = app.get(DataSource);

  const [subType] = await dataSource.query(
    `SELECT "id", "code" FROM "sub_type" WHERE "code" = 'CV' AND "deleted_at" IS NULL`,
  );
  const semi: { id: number; code: string }[] = await dataSource.query(
    `SELECT "id", "code" FROM "semi_finished" WHERE "deleted_at" IS NULL ORDER BY "id"`,
  );
  const before = await service.findBySubType(subType.id);

  try {
    const response = await erp.getAccesories({
      name: 'ACEITE DIELECTRICO',
      inventaryType: 'INV1405',
    });
    const items = response.result.map((item) =>
      OutputAccesoryDto.fromEntity(item),
    );
    check(
      'el ERP devuelve ítems para «ACEITE DIELECTRICO»',
      items.length > 0,
      `${items.length} ítem(s)`,
    );
    const [first, second] = items;

    const rows = [first, second ?? first].map((item, index) => ({
      itemId: item.id,
      reference: item.reference,
      description: item.description,
      unitOfMeasurement: item.unitOfMeasurement ?? null,
      averageCost: item.averageCost ?? null,
      lastCost: item.lastCost ?? null,
      quantity: index === 0 ? 2.5 : 1,
      semiFinishedId: semi[index === 0 ? 3 : 4]?.id ?? semi[0].id,
    }));
    const saved = await service.replace(subType.id, rows);
    check(
      'guarda en CV y devuelve la forma de la norma, en orden',
      saved.length === 2 &&
        saved[0].id === first.id &&
        saved[0].value === 2.5 &&
        typeof saved[0].semiFinished.code === 'string' &&
        saved[0].semiFinished.code.length > 0,
      JSON.stringify(saved[0]),
    );
    check(
      'los costos vuelven como números',
      saved[0].averageCost === null || typeof saved[0].averageCost === 'number',
    );
    check(
      'el conteo por subtipo lo refleja',
      (await service.countBySubType()).get(subType.id) === 2,
    );

    const [deleted] = await dataSource.query(
      `SELECT TOP 1 "id" FROM "semi_finished" WHERE "deleted_at" IS NOT NULL`,
    );
    if (deleted) {
      const error = await service
        .replace(subType.id, [{ ...rows[0], semiFinishedId: deleted.id }])
        .catch((e) => e);
      check('un semielaborado borrado da 400', error?.getStatus?.() === 400);
    } else {
      const error = await service
        .replace(subType.id, [{ ...rows[0], semiFinishedId: 999999 }])
        .catch((e) => e);
      check(
        'un semielaborado inexistente da 400',
        error?.getStatus?.() === 400,
      );
    }
    check(
      'tras el rechazo sigue la lista guardada',
      (await service.findBySubType(subType.id)).length === 2,
    );

    await service.replace(subType.id, [rows[1]]);
    check(
      'reemplazar deja solo la nueva lista',
      (await service.findBySubType(subType.id)).length === 1,
    );
  } finally {
    await service.replace(
      subType.id,
      before.map((a) => ({
        itemId: a.id,
        reference: a.reference,
        description: a.description,
        unitOfMeasurement: a.unitOfMeasurement,
        averageCost: a.averageCost,
        lastCost: a.lastCost,
        quantity: a.value,
        semiFinishedId: a.semiFinished.id,
      })),
    );
    const after = await service.findBySubType(subType.id);
    check(
      'la base queda como estaba',
      JSON.stringify(after) === JSON.stringify(before),
      `${after.length} sugerido(s)`,
    );
    await app.close();
  }

  if (fallos) {
    console.error(`\n${fallos} comprobación(es) fallaron.`);
    process.exit(1);
  }
  console.log('\nOK: todo el flujo funciona contra la base real y el ERP.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
