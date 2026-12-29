import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Fases pasa a ser un campo de selección (change `element-field-select`).
 *
 * Hoy es un número con la validación «uno de 1 o 3». Pasa a `select` con el
 * valor numérico y dos opciones. Solo cambia la definición en `field.base`:
 * los elementos guardan «1» o «3» con tipo `number`, que es lo mismo que
 * guardará el cliente con la selección, así que no se tocan.
 *
 * Solo se convierte el campo `phases` que sigue igual que antes (número con
 * `group` [1, 3]); uno que alguien ya cambió se deja como está.
 */
const OPTIONS = [
  { label: '1 · Monofásico', value: '1' },
  { label: '3 · Trifásico', value: '3' },
];

type Definition = Record<string, unknown>;

const isOldPhases = (definition: Definition | undefined) => {
  const group = (definition?.validations as { group?: unknown } | undefined)
    ?.group;
  return (
    definition?.type === 'number' &&
    Array.isArray(group) &&
    group.length === 2 &&
    group[0] === 1 &&
    group[1] === 3
  );
};

const isNewPhases = (definition: Definition | undefined) =>
  definition?.type === 'select' &&
  definition.valueType === 'number' &&
  JSON.stringify(definition.options) === JSON.stringify(OPTIONS);

export class PhasesSelect1790200000000 implements MigrationInterface {
  name = 'PhasesSelect1790200000000';

  private async rewrite(
    queryRunner: QueryRunner,
    change: (definition: Definition | undefined) => Definition | null,
  ): Promise<void> {
    const rows: { id: number; base: string | null }[] = await queryRunner.query(
      `SELECT "id", "base" FROM "field"`,
    );
    for (const row of rows) {
      if (!row.base) continue;
      let base: Record<string, Definition>;
      try {
        base = JSON.parse(row.base);
      } catch {
        continue;
      }
      const next = change(base.phases);
      if (!next) continue;
      // Mismo orden de claves: `phases` queda donde estaba.
      base.phases = next;
      await queryRunner.query(
        `UPDATE "field" SET "base" = @0 WHERE "id" = @1`,
        [JSON.stringify(base), row.id],
      );
    }
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.rewrite(queryRunner, (definition) => {
      if (!isOldPhases(definition)) return null;
      const rest = { ...definition! };
      delete rest.validations;
      return {
        ...rest,
        ...(rest.value === undefined ? {} : { value: String(rest.value) }),
        type: 'select',
        valueType: 'number',
        options: OPTIONS,
      };
    });
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.rewrite(queryRunner, (definition) => {
      if (!isNewPhases(definition)) return null;
      const rest = { ...definition! };
      delete rest.valueType;
      delete rest.options;
      return {
        ...rest,
        ...(rest.value === undefined ? {} : { value: Number(rest.value) }),
        type: 'number',
        validations: { group: [1, 3] },
      };
    });
  }
}
