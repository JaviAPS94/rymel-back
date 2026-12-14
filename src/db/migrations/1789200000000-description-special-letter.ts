import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * La descripción de un elemento especial termina con la letra de su ítem
 * especial, la misma con la que termina su referencia SAP, en lugar de un
 * texto fijo (change `element-description-format`, decisión D11).
 *
 * - Cada elemento especial con descripción cambia el texto de especial de su
 *   formato (`SP` en la v1) por su letra: `TRAFO 3F 100KVA 100/100 CVY SP` →
 *   `… CVY B`. Los estándar no se tocan.
 * - `element_format_segment` pierde `special_text`.
 *
 * Aborta sin cambiar nada si un especial tiene `specification` distinta de la
 * letra de su ítem especial, si no se sabe su letra, si su descripción no
 * termina con el texto de especial o si alguna pasa de 40 caracteres.
 */

const MAX_LENGTH = 40;
const STANDARD = 'ST';

// Congelado aquí a propósito: una migración no cambia si cambia la aplicación.
type Row = {
  id: number;
  values: string;
  description: string;
  letter: string | null;
  specialText: string | null;
};

const specificationOf = (values: string): string => {
  try {
    const parsed = JSON.parse(values || '[]');
    const item = Array.isArray(parsed)
      ? parsed.find((v) => v?.key === 'specification')
      : null;
    return item && typeof item.value !== 'object'
      ? String(item.value ?? '').trim()
      : '';
  } catch {
    return '';
  }
};

/** Especial: `specification` distinta de `ST`; si falta, el ítem especial. */
const letterOf = (row: Row): { special: boolean; letter: string } => {
  const specification = specificationOf(row.values);
  if (specification) {
    return {
      special: specification !== STANDARD,
      letter: specification,
    };
  }
  return { special: Boolean(row.letter), letter: row.letter?.trim() ?? '' };
};

export class DescriptionSpecialLetter1789200000000
  implements MigrationInterface
{
  name = 'DescriptionSpecialLetter1789200000000';

  /** Elementos con descripción armada por un formato con «Estándar / especial». */
  private rows(queryRunner: QueryRunner): Promise<Row[]> {
    return queryRunner.query(
      `SELECT e."id", e."values", e."description", si."letter",
              s."special_text" "specialText"
         FROM "element" e
         JOIN "element_format_segment" s
           ON s."format_id" = e."description_format_id"
          AND s."source" = 'SPECIFICATION_KIND'
         LEFT JOIN "special_item" si ON si."id" = e."special_item_id"
        WHERE e."description" IS NOT NULL
        ORDER BY e."id"`,
    );
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const problems: string[] = [];
    const updates: [number, string][] = [];

    for (const row of await this.rows(queryRunner)) {
      const { special, letter } = letterOf(row);
      if (!special) continue;
      const specificationLetter = specificationOf(row.values);
      if (
        specificationLetter &&
        row.letter &&
        specificationLetter !== row.letter
      ) {
        problems.push(
          `${row.id}: specification=${specificationLetter} y el ítem especial es ${row.letter}`,
        );
        continue;
      }
      if (!letter) {
        problems.push(`${row.id}: es especial y no tiene letra`);
        continue;
      }
      const from = row.specialText ?? '';
      if (!from || !row.description.endsWith(from)) {
        problems.push(
          `${row.id}: «${row.description}» no termina con el texto de especial «${from}»`,
        );
        continue;
      }
      const description = row.description.slice(0, -from.length) + letter;
      if (description.length > MAX_LENGTH) {
        problems.push(
          `${row.id}: «${description}» tiene ${description.length} caracteres`,
        );
        continue;
      }
      updates.push([row.id, description]);
    }

    if (problems.length) {
      throw new Error(
        `No se puede pasar la descripción de los especiales a su letra (${problems.length}):\n${problems.join('\n')}`,
      );
    }
    for (const [id, description] of updates) {
      await queryRunner.query(
        `UPDATE "element" SET "description" = @0 WHERE "id" = @1`,
        [description, id],
      );
    }
    await queryRunner.query(
      `ALTER TABLE "element_format_segment" DROP COLUMN "special_text"`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "element_format_segment" ADD "special_text" nvarchar(10) NULL`,
    );
    await queryRunner.query(
      `UPDATE "element_format_segment" SET "special_text" = 'SP' WHERE "source" = 'SPECIFICATION_KIND'`,
    );
    for (const row of await this.rows(queryRunner)) {
      const { special, letter } = letterOf(row);
      if (!special || !letter || !row.description.endsWith(letter)) continue;
      await queryRunner.query(
        `UPDATE "element" SET "description" = @0 WHERE "id" = @1`,
        [row.description.slice(0, -letter.length) + 'SP', row.id],
      );
    }
  }
}
