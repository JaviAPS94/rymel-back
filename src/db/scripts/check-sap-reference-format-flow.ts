/**
 * Recorre el ciclo de vida de la estructura de la referencia SAP contra la base
 * real, con los servicios de Nest: borrador, edición, vista previa, impacto,
 * activación rechazada, activación correcta, vista previa del cliente y
 * cálculo al guardar.
 *
 * Deja la base como estaba: al final borra las versiones que creó y vuelve a
 * activar la que estaba activa. No crea elementos.
 *
 * Levanta `AppModule`, que carga las entidades de `dist/`, así que se corre
 * compilado:
 *
 *   npm run build && node dist/db/scripts/check-sap-reference-format-flow.js
 */

import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../../app.module';
import { ElementFormatService } from '../../modules/element-format/services/element-format.service';
import { SapReferenceService } from '../../modules/element-format/services/sap-reference.service';
import { ElementFormatSource } from '../../modules/element-format/enums/element-format-source.enum';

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

async function main(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error'],
  });
  const formats = app.get(ElementFormatService);
  const references = app.get(SapReferenceService);
  const dataSource = app.get(DataSource);

  const [trafo] = await dataSource.query(
    `SELECT "id" FROM "type" WHERE "code" = 'TRAFO'`,
  );
  const typeId = trafo.id;
  const before = await formats.list(typeId);
  const activeBefore = before.find((f) => f.status === 'ACTIVE');
  const createdIds: number[] = [];

  try {
    // Borrador
    const draft = await formats.createDraft(typeId);
    createdIds.push(draft.id);
    check(
      'el borrador clona la versión activa',
      draft.status === 'DRAFT' &&
        // Los borradores descartados también consumen número de versión.
        draft.version > Math.max(...before.map((f) => f.version)) &&
        JSON.stringify(draft.segments.map((s) => s.fieldKey)) ===
          JSON.stringify(activeBefore.segments.map((s) => s.fieldKey)),
    );
    const second = await errorOf(formats.createDraft(typeId));
    check('un segundo borrador da 409', second?.status === 409);
    const editActive = await errorOf(
      formats.updateDraft(activeBefore.id, {
        separator: '-',
        segments: [],
        updatedAt: activeBefore.updatedAt.toISOString(),
      }),
    );
    check('editar la versión activa da 409', editActive?.status === 409);

    // Editar: subtipo primero y un texto fijo al final
    const segments = [...draft.segments];
    const [subtype] = segments.splice(4, 1);
    const edited = await formats.updateDraft(draft.id, {
      separator: '-',
      segments: [
        subtype,
        ...segments,
        { source: ElementFormatSource.LITERAL, literal: 'TR' },
      ],
      updatedAt: draft.updatedAt.toISOString(),
    });
    check(
      'el borrador guarda el nuevo orden',
      edited.segments[0].source === 'SUBTYPE_CODE' &&
        edited.segments.length === 10,
    );
    const stale = await errorOf(
      formats.updateDraft(draft.id, {
        separator: '-',
        segments: edited.segments,
        updatedAt: draft.updatedAt.toISOString(),
      }),
    );
    check('guardar con updatedAt viejo da 409', stale?.status === 409);

    // Vista previa sobre el elemento 3050
    const preview = await formats.preview(draft.id, 3050);
    check(
      'vista previa del borrador sobre el 3050',
      preview.format.reference === 'CVFM-1-25-220-120-CG-NTCA-CO-ST-TR' &&
        preview.active.reference === '1-25-220-120-CVFM-CG-NTCA-CO-ST',
      preview.format.reference,
    );

    // Impacto
    const impact = await formats.impact(draft.id);
    check(
      'el impacto avisa de los BOM que se pierden',
      impact.boms.lost.some((b) => b.code === '1-25-220-120'),
      impact.boms.lost.map((b) => b.code).join(', '),
    );
    check(
      'el impacto marca que el subtipo cambia de posición',
      impact.roleChanges.some(
        (r) => r.role === 'SUFIJO_FINAL' && r.to.position === 1,
      ),
    );

    // Activación rechazada: sin rol de potencia
    const noPower = await formats.updateDraft(draft.id, {
      separator: '-',
      segments: edited.segments.map((s) =>
        s.role === 'POTENCIA' ? { ...s, role: null } : s,
      ),
      updatedAt: edited.updatedAt.toISOString(),
    });
    const rejected = await errorOf(formats.activate(draft.id, 'script'));
    const problems = rejected?.getResponse?.()?.problems ?? [];
    check(
      'activar sin Potencia da 409 con el problema',
      rejected?.status === 409 &&
        problems.includes(
          'Falta el rol Potencia, necesario para el código de diseño',
        ),
      problems.join(' | '),
    );

    // Activación correcta
    const fixed = await formats.updateDraft(draft.id, {
      separator: '-',
      segments: edited.segments,
      updatedAt: noPower.updatedAt.toISOString(),
    });
    await formats.activate(fixed.id, 'script');
    const after = await formats.list(typeId);
    check(
      'al activar, la nueva queda activa y la anterior retirada',
      after.find((f) => f.id === draft.id)?.status === 'ACTIVE' &&
        after.find((f) => f.id === activeBefore.id)?.status === 'RETIRED',
    );

    // El cliente ya calcula con la nueva
    const values = [
      { key: 'phases', value: '1' },
      { key: 'power', value: '25' },
      { key: 'primaryVoltage', value: '220' },
      { key: 'secondaryVoltage', value: '120' },
      { key: 'connection', value: 'CG' },
      { key: 'specification', value: 'ST' },
    ];
    const [cvfm] = await dataSource.query(
      `SELECT "id" FROM "sub_type" WHERE "code" = 'CVFM'`,
    );
    const [co] = await dataSource.query(
      `SELECT "id" FROM "country" WHERE "isoCode" = 'CO'`,
    );
    const clientPreview = await references.preview({
      subTypeId: cvfm.id,
      normName: 'NTCA',
      countryId: co.id,
      values,
    });
    check(
      'la vista previa del cliente usa la versión recién activada',
      clientPreview.reference === 'CVFM-1-25-220-120-CG-NTCA-CO-ST-TR',
      clientPreview.reference,
    );

    // Guardar: manual, faltante y transitoria
    const saved = await references.resolveForSave({
      subTypeId: cvfm.id,
      normName: 'NTCA',
      countryId: co.id,
      values,
      sapReferenceManual: false,
      label: 'Elemento 1',
    });
    check(
      'al guardar se calcula y la foto lleva los roles',
      saved.sapReference === 'CVFM-1-25-220-120-CG-NTCA-CO-ST-TR' &&
        JSON.parse(saved.sapReferenceSegments).find(
          (s) => s.role === 'POTENCIA',
        )?.value === '25',
    );
    const missing = await errorOf(
      references.resolveForSave({
        subTypeId: cvfm.id,
        normName: 'NTCA',
        countryId: co.id,
        values: values.filter((v) => v.key !== 'connection'),
        sapReferenceManual: false,
        label: 'Elemento 2',
      }),
    );
    check(
      'un segmento vacío da 400 con el elemento y el segmento',
      missing?.status === 400 &&
        /Elemento 2: Falta el valor de «Conexión»/.test(missing.message),
      missing?.message,
    );
    const legacy = await references.resolveForSave({
      subTypeId: cvfm.id,
      normName: 'NTCA',
      countryId: co.id,
      values,
      sapReference: '1-25-220-120-CVFM-CG-NTCA-CO-ST',
      label: 'Elemento 3',
    });
    check(
      'el front viejo que manda otro texto queda como manual (transitoria)',
      legacy.sapReferenceManual === true &&
        legacy.sapReference === '1-25-220-120-CVFM-CG-NTCA-CO-ST',
    );
    const duplicate = await formats.elements(typeId, '3050');
    check(
      'el buscador de elementos encuentra el 3050',
      duplicate.some((e) => e.id === 3050),
    );
  } finally {
    // Volver al estado inicial
    await dataSource.query(
      `UPDATE "element_format" SET "status" = 'RETIRED' WHERE "type_id" = @0 AND "kind" = 'SAP_REFERENCE' AND "status" = 'ACTIVE'`,
      [typeId],
    );
    if (createdIds.length) {
      await dataSource.query(
        `DELETE FROM "element_format" WHERE "id" IN (${createdIds.map(Number).join(',')})`,
      );
    }
    await dataSource.query(
      `UPDATE "element_format" SET "status" = 'ACTIVE' WHERE "id" = @0`,
      [activeBefore.id],
    );
    const restored = await formats.list(typeId);
    check(
      'la base queda como estaba',
      restored.length === before.length &&
        restored.find((f) => f.id === activeBefore.id)?.status === 'ACTIVE',
    );
    await app.close();
  }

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
