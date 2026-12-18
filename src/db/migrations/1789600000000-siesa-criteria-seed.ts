import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Criterios iniciales del Transformador (1002) según la guía de la API de
 * planos Siesa: los planes y mayores del ejemplo 10.5, con las descripciones
 * del catálogo 9.4.
 *
 *   01 Clase de ítem                        fijo PM
 *   02 Líneas de productos manufacturados   fijo TD
 *   08 Tipo de transformador de distribución código del subtipo, AU → AU
 *   09 Número de fases del TD                fases, 1 → 1F
 *   12 Voltajes secundarios del TD           voltaje secundario, 240 → 240
 *
 * Son un punto de partida: el resto de equivalencias (otros subtipos,
 * fases y voltajes) y los planes 10, 11, 40 y 41, de los que la guía no da
 * valores, se completan desde el admin con lo que confirme Rymel.
 *
 * Solo inserta si el Transformador todavía no tiene planes, para no pisar
 * lo que ya se haya cargado desde el admin.
 */
const PLANS: {
  plan: string;
  description: string;
  source: 'FIXED' | 'ELEMENT_FIELD' | 'SUBTYPE_CODE';
  fixedMajor?: string;
  fieldKey?: string;
  equivalences?: [string, string][];
}[] = [
  {
    plan: '01',
    description: 'Clase de ítem',
    source: 'FIXED',
    fixedMajor: 'PM',
  },
  {
    plan: '02',
    description: 'Líneas de productos manufacturados',
    source: 'FIXED',
    fixedMajor: 'TD',
  },
  {
    plan: '08',
    description: 'Tipo de transformador de distribución',
    source: 'SUBTYPE_CODE',
    equivalences: [['AU', 'AU']],
  },
  {
    plan: '09',
    description: 'Número de fases del TD',
    source: 'ELEMENT_FIELD',
    fieldKey: 'phases',
    equivalences: [['1', '1F']],
  },
  {
    plan: '12',
    description: 'Voltajes secundarios del TD',
    source: 'ELEMENT_FIELD',
    fieldKey: 'secondaryVoltage',
    equivalences: [['240', '240']],
  },
];
const TRANSFORMER = 1002;

export class SiesaCriteriaSeed1789600000000 implements MigrationInterface {
  name = 'SiesaCriteriaSeed1789600000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const [type] = await queryRunner.query(
      `SELECT COUNT(*) n FROM "type" WHERE "id" = @0`,
      [TRANSFORMER],
    );
    if (Number(type.n) === 0) return;
    const [existing] = await queryRunner.query(
      `SELECT COUNT(*) n FROM "siesa_criterion_plan" WHERE "type_id" = @0`,
      [TRANSFORMER],
    );
    if (Number(existing.n) > 0) return;

    for (const [index, plan] of PLANS.entries()) {
      const [inserted] = await queryRunner.query(
        `INSERT INTO "siesa_criterion_plan" ("type_id", "plan", "description", "position", "source", "fixed_major", "field_key")
         OUTPUT INSERTED."id" VALUES (@0, @1, @2, @3, @4, @5, @6)`,
        [
          TRANSFORMER,
          plan.plan,
          plan.description,
          index + 1,
          plan.source,
          plan.fixedMajor ?? null,
          plan.fieldKey ?? null,
        ],
      );
      for (const [sourceValue, major] of plan.equivalences ?? []) {
        await queryRunner.query(
          `INSERT INTO "siesa_criterion_equivalence" ("plan_id", "source_value", "major") VALUES (@0, @1, @2)`,
          [inserted.id, sourceValue, major],
        );
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Borra solo los planes de la guía (y sus equivalencias, en cascada).
    await queryRunner.query(
      `DELETE FROM "siesa_criterion_plan" WHERE "type_id" = @0 AND "plan" IN (${PLANS.map((_, i) => `@${i + 1}`).join(', ')})`,
      [TRANSFORMER, ...PLANS.map((plan) => plan.plan)],
    );
  }
}
