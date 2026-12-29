/**
 * Interpretación de las respuestas de la API de planos Siesa (guía v1.2,
 * secciones 6.5, 6.6, 6.7, 8, 8.1 y 8.2). Funciones puras: reciben la respuesta
 * cruda del cliente y devuelven lo que significa para Rymel.
 *
 * Siesa es la fuente de verdad (change `siesa-item-registration`, D4): el
 * estado de una referencia sale del consecutivo, que mira Siesa y los planos
 * registrados en la API, incluidos los creados por fuera de Rymel.
 *
 * El estado del plano General en el 404 del consecutivo, y los dos tipos de
 * 409, solo vienen como texto en `detail`. Se interpretan aquí y en ningún otro
 * lado, con pruebas que usan los textos reales: si Harry cambia la redacción,
 * esas pruebas fallan. Ante un texto que no se reconoce, la respuesta es la
 * prudente (no matricular).
 */

/** Respuesta cruda del cliente HTTP: o llegó una respuesta, o no llegó nada. */
export type SiesaRawResponse =
  | {
      kind: 'response';
      status: number;
      body: unknown;
      location?: string;
    }
  | {
      kind: 'network';
      reason: 'TIMEOUT' | 'NETWORK' | 'NOT_CONFIGURED';
      message: string;
    };

interface ProblemDetails {
  title?: string;
  status?: number;
  detail?: string | null;
  errors?: Record<string, string[]> | null;
}

/**
 * Datos del plano General de producto terminado (guía v1.2, 6.1 y 10.1).
 * `unidadInventario` es opcional desde la v1.1: si no se envía, la API pone UND.
 */
export interface GeneralFinishedGoodPayload {
  referencia: string;
  descripcion: string;
  descripcionCorta: string;
  tipoInventario: string;
  unidadInventario?: string;
  unidadOrden?: string;
  configSerial: string;
  grupoImpositivo?: string;
}

/** Cómo llama Rymel a cada campo del General, para mostrar los errores de la API. */
export const GENERAL_FIELD_LABELS: Record<
  keyof GeneralFinishedGoodPayload,
  string
> = {
  referencia: 'Referencia SAP',
  descripcion: 'Descripción',
  descripcionCorta: 'Descripción corta (código de diseño)',
  tipoInventario: 'Tipo de inventario',
  unidadInventario: 'Unidad de inventario',
  unidadOrden: 'Unidad de orden',
  configSerial: 'Configuración de serial',
  grupoImpositivo: 'Grupo impositivo',
};

// ---------------------------------------------------------------- consecutivo

export type SiesaItemState =
  | { state: 'EXISTS'; item: string; description: string | null }
  | { state: 'AVAILABLE' }
  | { state: 'PENDING'; apiRecordId: number | null }
  | { state: 'GENERATED'; apiRecordId: number | null; flatFile: string | null }
  | { state: 'INVALID'; message: string }
  | {
      state: 'UNREACHABLE';
      reason:
        | 'SIESA_UNAVAILABLE'
        | 'TIMEOUT'
        | 'NETWORK'
        | 'NOT_CONFIGURED'
        | 'UNRECOGNIZED';
      message: string;
    };

/** Respuesta de `GET /api/items/consecutivo?referencia=`. */
export const interpretConsecutive = (raw: SiesaRawResponse): SiesaItemState => {
  if (raw.kind === 'network') {
    return { state: 'UNREACHABLE', reason: raw.reason, message: raw.message };
  }
  const body = asObject(raw.body);
  if (raw.status === 200 && typeof body.item === 'string' && body.item !== '') {
    return {
      state: 'EXISTS',
      item: body.item,
      description:
        typeof body.descripcion === 'string' ? body.descripcion : null,
    };
  }
  if (raw.status === 404) {
    const detail = withoutQuoted((body as ProblemDetails).detail);
    if (/no tiene un plano General registrado/i.test(detail))
      return { state: 'AVAILABLE' };
    if (/pendiente de generarse/i.test(detail)) {
      return { state: 'PENDING', apiRecordId: recordIdIn(detail) };
    }
    if (/se gener[oó]/i.test(detail)) {
      return {
        state: 'GENERATED',
        apiRecordId: recordIdIn(detail),
        flatFile: flatFileIn(detail),
      };
    }
    return unrecognized(raw);
  }
  if (raw.status === 400) {
    return { state: 'INVALID', message: errorText(body as ProblemDetails) };
  }
  if (raw.status === 503) {
    return {
      state: 'UNREACHABLE',
      reason: 'SIESA_UNAVAILABLE',
      message: 'No se pudo consultar Siesa en este momento',
    };
  }
  return unrecognized(raw);
};

// ------------------------------------------------------- registro del General

export type RegisterOutcome =
  | {
      outcome: 'REGISTERED';
      apiRecordId: number;
      status: string;
      warnings: string[];
      /** Alguna advertencia dice que ya se había generado un plano igual (8.1). */
      duplicateFileWarning: boolean;
      /** Alguna advertencia dice que no hay un General registrado para la referencia (8.1). */
      noGeneralWarning: boolean;
      location: string | null;
    }
  /** Ya había un General pendiente para la referencia: se enlaza a ese registro. */
  | { outcome: 'LINKED'; apiRecordId: number }
  | {
      outcome: 'REJECTED';
      reason: 'VALIDATION';
      /** Errores por campo, con la etiqueta de Rymel. */
      fieldErrors: { field: string; label: string; messages: string[] }[];
      /** Errores que no son de un campo nuestro (`$`, `request`): un bug de Rymel. */
      internalErrors: string[];
    }
  | {
      outcome: 'REJECTED';
      reason: 'OTHER_CATEGORY';
      category: string;
      message: string;
    }
  | { outcome: 'REJECTED'; reason: 'CONFLICT' | 'NOT_FOUND'; message: string }
  /** No se sabe si llegó: se resuelve consultando el consecutivo. */
  | {
      outcome: 'UNKNOWN';
      reason:
        | 'TIMEOUT'
        | 'NETWORK'
        | 'NOT_CONFIGURED'
        | 'SERVER_ERROR'
        | 'UNRECOGNIZED';
      message: string;
    };

/**
 * Respuesta del `POST` de cualquier plano. `fieldLabels` traduce las claves de
 * error de la API a los nombres de Rymel; por omisión, las del General.
 */
export const interpretRegister = (
  raw: SiesaRawResponse,
  fieldLabels: Record<string, string> = GENERAL_FIELD_LABELS,
): RegisterOutcome => {
  if (raw.kind === 'network') {
    return { outcome: 'UNKNOWN', reason: raw.reason, message: raw.message };
  }
  const body = asObject(raw.body);
  if (raw.status === 201 && typeof body.id === 'number') {
    const warnings = Array.isArray(body.advertencias)
      ? body.advertencias.filter(
          (warning): warning is string => typeof warning === 'string',
        )
      : [];
    return {
      outcome: 'REGISTERED',
      apiRecordId: body.id,
      status: typeof body.estado === 'string' ? body.estado : 'Pendiente',
      warnings,
      duplicateFileWarning: warnings.some((warning) =>
        /ya se hab[ií]a generado|otro archivo|ambos archivos/i.test(warning),
      ),
      noGeneralWarning: warnings.some((warning) =>
        /no hay un General registrado/i.test(warning),
      ),
      location: raw.location ?? null,
    };
  }
  if (raw.status === 400) {
    const errors = (body as ProblemDetails).errors ?? {};
    const fieldErrors: { field: string; label: string; messages: string[] }[] =
      [];
    const internalErrors: string[] = [];
    for (const [key, messages] of Object.entries(errors)) {
      // `criterios[1].mayor` es un error del campo `criterios`.
      const field = key.replace(/\[.*$|\..*$/, '');
      if (field in fieldLabels) {
        fieldErrors.push({ field, label: fieldLabels[field], messages });
      } else {
        internalErrors.push(`${key}: ${messages.join(' ')}`);
      }
    }
    return {
      outcome: 'REJECTED',
      reason: 'VALIDATION',
      fieldErrors,
      internalErrors,
    };
  }
  if (raw.status === 409) {
    const original = (body as ProblemDetails).detail ?? '';
    const detail = withoutQuoted(original);
    const category = /ya est[aá] registrada como (\w+)/i.exec(detail)?.[1];
    if (category) {
      return {
        outcome: 'REJECTED',
        reason: 'OTHER_CATEGORY',
        category,
        message: original,
      };
    }
    const pendingId = recordIdIn(detail);
    // «Ya existe un plano <General|Parámetros|…> pendiente (id N)» (D6).
    if (/\bplano\b.*\bpendiente\b/i.test(detail) && pendingId !== null) {
      return { outcome: 'LINKED', apiRecordId: pendingId };
    }
    return {
      outcome: 'REJECTED',
      reason: 'CONFLICT',
      message: original || 'Conflicto',
    };
  }
  if (raw.status === 404) {
    return {
      outcome: 'REJECTED',
      reason: 'NOT_FOUND',
      message: 'La API no tiene esa ruta',
    };
  }
  if (raw.status >= 500) {
    return {
      outcome: 'UNKNOWN',
      reason: 'SERVER_ERROR',
      message: `La API respondió ${raw.status}`,
    };
  }
  return {
    outcome: 'UNKNOWN',
    reason: 'UNRECOGNIZED',
    message: `Respuesta no reconocida de la API (${raw.status})`,
  };
};

// ------------------------------------------- cancelar un registro (6.7, v1.2)

export type CancelOutcome =
  /** 204: cancelado; desde ahí, consultar ese id responde 404. */
  | { outcome: 'CANCELLED' }
  /** 404: la API ya no tiene ese registro (p. ej. se canceló por fuera de Rymel). */
  | { outcome: 'NOT_FOUND'; message: string }
  /** 409: ya se generó en un archivo plano; no se puede cancelar. */
  | { outcome: 'GENERATED'; flatFile: string | null; message: string }
  /** 409: es un General y la referencia tiene otros planos pendientes. */
  | { outcome: 'PENDING_PLANS'; message: string }
  | { outcome: 'CONFLICT'; message: string }
  /** No se sabe si se canceló (red, tiempo agotado, 5xx). */
  | { outcome: 'UNKNOWN'; reason: string; message: string };

/** Respuesta de `DELETE {ruta del POST}/{id}` (guía v1.2, 6.7 y 10.8). */
export const interpretCancel = (raw: SiesaRawResponse): CancelOutcome => {
  if (raw.kind === 'network') {
    return { outcome: 'UNKNOWN', reason: raw.reason, message: raw.message };
  }
  if (raw.status === 204 || raw.status === 200) return { outcome: 'CANCELLED' };
  if (raw.status === 404) {
    return {
      outcome: 'NOT_FOUND',
      message: 'La API ya no tiene ese registro',
    };
  }
  if (raw.status === 409) {
    const original = (asObject(raw.body) as ProblemDetails).detail ?? '';
    const detail = withoutQuoted(original);
    // «El plano General (id 12) se cancela de último: la referencia … todavía
    // tiene pendientes Parámetros (id 9). Cancélelos primero.» (10.8)
    if (/cancela de [uú]ltimo|tiene pendientes/i.test(detail)) {
      return { outcome: 'PENDING_PLANS', message: original };
    }
    if (/gener[oó]|generado/i.test(detail)) {
      return {
        outcome: 'GENERATED',
        flatFile: flatFileIn(detail),
        message: original,
      };
    }
    return { outcome: 'CONFLICT', message: original || 'Conflicto' };
  }
  if (raw.status >= 500) {
    return {
      outcome: 'UNKNOWN',
      reason: 'SERVER_ERROR',
      message: `La API respondió ${raw.status}`,
    };
  }
  return {
    outcome: 'UNKNOWN',
    reason: 'UNRECOGNIZED',
    message: `Respuesta no reconocida de la API (${raw.status})`,
  };
};

// ---------------------------------------------- consulta de un registro (6.5)

export type ApiRecordState =
  | {
      found: true;
      status: string;
      flatFile: string | null;
      processedAt: string | null;
      reference: string | null;
    }
  | { found: false; unreachable: false }
  | { found: false; unreachable: true; message: string };

/** Respuesta de `GET /api/producto-terminado/general/{id}`. */
export const interpretRecord = (raw: SiesaRawResponse): ApiRecordState => {
  if (raw.kind === 'network')
    return { found: false, unreachable: true, message: raw.message };
  const body = asObject(raw.body);
  if (raw.status === 200 && typeof body.estado === 'string') {
    return {
      found: true,
      status: body.estado,
      flatFile:
        typeof body.archivoPlano === 'string' ? body.archivoPlano : null,
      processedAt:
        typeof body.fechaProcesado === 'string' ? body.fechaProcesado : null,
      reference: typeof body.referencia === 'string' ? body.referencia : null,
    };
  }
  if (raw.status === 404) return { found: false, unreachable: false };
  return {
    found: false,
    unreachable: true,
    message: `Respuesta no reconocida de la API (${raw.status})`,
  };
};

// ------------------------------------------------------------------- ayudas

const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

/**
 * Quita lo que va entre comillas simples (la referencia): una referencia que
 * contenga «pendiente» o «(id 5)» no debe cambiar la interpretación.
 */
const withoutQuoted = (detail: string | null | undefined): string =>
  (detail ?? '').replace(/'[^']*'/g, "''");

const recordIdIn = (detail: string): number | null => {
  const match = /\(id (\d+)\)/i.exec(detail);
  return match ? Number(match[1]) : null;
};

const flatFileIn = (detail: string): string | null =>
  /(\S+\.txt)\b/i.exec(detail)?.[1] ?? null;

const errorText = (body: ProblemDetails): string =>
  Object.values(body.errors ?? {})
    .flat()
    .join(' ') ||
  body.detail ||
  body.title ||
  'Datos inválidos';

const unrecognized = (
  raw: Extract<SiesaRawResponse, { kind: 'response' }>,
): SiesaItemState => ({
  state: 'UNREACHABLE',
  reason: 'UNRECOGNIZED',
  message: `Respuesta de Siesa no reconocida (${raw.status})`,
});
