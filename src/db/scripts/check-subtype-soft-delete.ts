/**
 * Borrado lógico de subtipos contra la base real, sin dejar rastro: todo
 * ocurre dentro de una transacción que se revierte al final.
 *
 * Marca `Convencional Frente Muerto` (CVFM, con elementos) como borrado y
 * comprueba que:
 * - las lecturas del cliente (`/sub-type/:typeId/type`, `/sub-type/all`) lo omiten;
 * - `GET /sub-type/:id` lo sigue devolviendo;
 * - los elementos lo siguen cargando con el mismo `leftJoinAndSelect` que usan
 *   `ElementService` y `NormService`, así que sus mappers leen `subType.code`;
 * - la lista de administración lo marca bloqueado por sus elementos.
 *
 *   npx ts-node -r tsconfig-paths/register src/db/scripts/check-subtype-soft-delete.ts
 */

import { config as dotenvConfig } from 'dotenv';
import { DataSource } from 'typeorm';
import { SubTypeService } from '../../modules/subtype/subtype.service';
import { SubType } from '../../modules/subtype/entities/subtype.entity';
import { Type } from '../../modules/type/entities/type.entity';
import { Field } from '../../modules/field/entities/field.entity';
import { DesignType } from '../../modules/design/entities/design-type.entity';
import { Element } from '../../modules/element/entities/element.entity';
import { ElementFormatService } from '../../modules/element-format/services/element-format.service';

dotenvConfig({ path: '.env' });

const CODE = 'CVFM';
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
    entities: ['src/**/*.entity.ts'],
  });
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const manager = runner.manager;
    const service = new SubTypeService(
      manager.getRepository(SubType),
      manager.getRepository(Type),
      manager.getRepository(Field),
      manager.getRepository(DesignType),
      manager.getRepository(Element),
      // Este script no cambia campos: la regla de la referencia SAP no aplica.
      {
        assertFieldCompatible: async () => undefined,
      } as unknown as ElementFormatService,
    );

    const target = await manager.getRepository(SubType).findOneOrFail({
      where: { code: CODE },
    });
    const before = await service.findAllWithFieldsByType(target.typeId);
    check(
      `${CODE} está activo al empezar`,
      before.some((s) => s.id === target.id),
    );

    await service.remove(target.id);

    const byType = await service.findAllWithFieldsByType(target.typeId);
    const all = await service.findAllWithFields();
    check(
      'GET /sub-type/:typeId/type lo omite',
      !byType.some((s) => s.id === target.id),
      `${before.length} → ${byType.length}`,
    );
    check('GET /sub-type/all lo omite', !all.some((s) => s.id === target.id));
    check(
      'GET /sub-type/:id lo sigue devolviendo',
      (await service.findById(target.id))?.code === CODE,
    );

    const elements = await manager
      .getRepository(Element)
      .createQueryBuilder('element')
      .leftJoinAndSelect('element.subType', 'subType')
      .where('element.subtype_id = :id', { id: target.id })
      .getMany();
    check(
      'sus elementos siguen cargando el subtipo con su código',
      elements.length > 0 && elements.every((e) => e.subType?.code === CODE),
      `${elements.length} elementos`,
    );
    check(
      `sus referencias SAP siguen llevando -${CODE}-`,
      elements.every((e) => e.sapReference?.includes(`-${CODE}-`)),
    );

    const admin = await service.findAdminList(true);
    const row = admin.find((s) => s.id === target.id);
    check(
      'la lista admin con borrados lo muestra bloqueado',
      !!row?.deletedAt &&
        row.codeLocked &&
        row.elementCount === elements.length,
      `elementCount ${row?.elementCount}`,
    );
    check(
      'la lista admin sin borrados lo omite',
      !(await service.findAdminList(false)).some((s) => s.id === target.id),
    );

    await service.restore(target.id);
    check(
      'restaurado vuelve al selector con el mismo código',
      (await service.findAllWithFieldsByType(target.typeId)).some(
        (s) => s.id === target.id && s.code === CODE,
      ),
    );
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await dataSource.destroy();
  }
  console.log(
    fallos
      ? `\n${fallos} comprobación(es) fallaron`
      : '\nTodo en orden (transacción revertida)',
  );
  if (fallos) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
