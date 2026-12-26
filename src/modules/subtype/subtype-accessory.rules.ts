/**
 * Reglas de la lista de accesorios sugeridos de un subtipo (change
 * subtype-suggested-accessories, D2). Función pura: el servicio solo añade
 * lo que necesita la base (semielaborados activos).
 */

export const MAX_ACCESSORIES = 100;
export const MAX_QUANTITY = 1_000_000;
export const QUANTITY_DECIMALS = 4;

/** Una fila, ya validada, lista para guardar. */
export interface SuggestedAccessoryInput {
  itemId: number;
  reference: string;
  description: string;
  unitOfMeasurement: string | null;
  averageCost: number | null;
  lastCost: number | null;
  quantity: number;
  semiFinishedId: number;
}

export interface AccessoryProblem {
  path: string;
  message: string;
}

type Loose = Record<string, unknown>;

const isObject = (value: unknown): value is Loose =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const decimalsOf = (value: number): number => {
  if (Number.isInteger(value)) return 0;
  const text = String(value);
  const exponent = /e-(\d+)$/.exec(text);
  if (exponent) {
    return (
      Number(exponent[1]) + (text.split('e')[0].split('.')[1]?.length ?? 0)
    );
  }
  return text.split('.')[1]?.length ?? 0;
};

const text = (
  raw: Loose,
  attribute: string,
  max: number,
  path: string,
  problems: AccessoryProblem[],
  required: boolean,
): string | null => {
  const value = raw[attribute];
  if (value === undefined || value === null || value === '') {
    if (required) {
      problems.push({
        path: `${path}.${attribute}`,
        message: 'Es obligatorio',
      });
    }
    return null;
  }
  if (typeof value !== 'string' || value.trim().length > max) {
    problems.push({
      path: `${path}.${attribute}`,
      message: `Debe ser un texto de hasta ${max} caracteres`,
    });
    return null;
  }
  return value.trim() || null;
};

const cost = (
  raw: Loose,
  attribute: string,
  path: string,
  problems: AccessoryProblem[],
): number | null => {
  const value = raw[attribute];
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    problems.push({
      path: `${path}.${attribute}`,
      message: 'El costo debe ser un número mayor o igual a 0',
    });
    return null;
  }
  return value;
};

/** Valida y normaliza la lista. Si hay problemas, `accessories` no sirve. */
export const validateSuggestedAccessories = (
  input: unknown,
): { accessories: SuggestedAccessoryInput[]; problems: AccessoryProblem[] } => {
  if (!Array.isArray(input)) {
    return {
      accessories: [],
      problems: [
        { path: 'accessories', message: 'Los accesorios deben ser una lista' },
      ],
    };
  }
  const problems: AccessoryProblem[] = [];
  if (input.length > MAX_ACCESSORIES) {
    problems.push({
      path: 'accessories',
      message: `Se pueden sugerir hasta ${MAX_ACCESSORIES} accesorios`,
    });
  }
  const accessories: SuggestedAccessoryInput[] = [];
  const seen = new Map<string, number>();

  input.forEach((raw, index) => {
    const path = `accessories[${index}]`;
    if (!isObject(raw)) {
      problems.push({ path, message: 'Cada accesorio debe ser un objeto' });
      return;
    }
    const before = problems.length;

    const itemId = raw.itemId;
    if (!Number.isInteger(itemId) || (itemId as number) <= 0) {
      problems.push({
        path: `${path}.itemId`,
        message: 'El ítem del ERP debe ser un entero positivo',
      });
    }
    const reference = text(raw, 'reference', 50, path, problems, true);
    const description = text(raw, 'description', 255, path, problems, true);
    const unitOfMeasurement = text(
      raw,
      'unitOfMeasurement',
      20,
      path,
      problems,
      false,
    );
    const averageCost = cost(raw, 'averageCost', path, problems);
    const lastCost = cost(raw, 'lastCost', path, problems);

    const quantity = raw.quantity;
    if (
      typeof quantity !== 'number' ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      quantity > MAX_QUANTITY
    ) {
      problems.push({
        path: `${path}.quantity`,
        message: `La cantidad debe ser mayor que 0 y hasta ${MAX_QUANTITY}`,
      });
    } else if (decimalsOf(quantity) > QUANTITY_DECIMALS) {
      problems.push({
        path: `${path}.quantity`,
        message: `La cantidad puede tener hasta ${QUANTITY_DECIMALS} decimales`,
      });
    }

    const semiFinishedId = raw.semiFinishedId;
    if (!Number.isInteger(semiFinishedId) || (semiFinishedId as number) <= 0) {
      problems.push({
        path: `${path}.semiFinishedId`,
        message: 'Elige el semielaborado',
      });
    }

    if (problems.length > before) return;
    const key = `${itemId}:${semiFinishedId}`;
    if (seen.has(key)) {
      problems.push({
        path,
        message: `Repite el accesorio ${reference} en el mismo semielaborado (fila ${seen.get(key)! + 1})`,
      });
      return;
    }
    seen.set(key, index);
    accessories.push({
      itemId: itemId as number,
      reference: reference!,
      description: description!,
      unitOfMeasurement,
      averageCost,
      lastCost,
      quantity: quantity as number,
      semiFinishedId: semiFinishedId as number,
    });
  });
  return { accessories, problems };
};
