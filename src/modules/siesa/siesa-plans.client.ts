import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { AxiosError } from 'axios';
import {
  ApiRecordState,
  CancelOutcome,
  GeneralFinishedGoodPayload,
  RegisterOutcome,
  SiesaItemState,
  SiesaRawResponse,
  interpretCancel,
  interpretConsecutive,
  interpretRecord,
  interpretRegister,
} from './siesa-responses';

/** Tiempos límite (D5): el registro puede tardar más que una consulta. */
export const REGISTER_TIMEOUT_MS = 15_000;
export const QUERY_TIMEOUT_MS = 8_000;

export const GENERAL_FINISHED_GOOD = '/api/producto-terminado/general';

/**
 * Cliente de la API de planos Siesa (guía de integración v1.2, 29/12/2026).
 *
 * Solo transporta y delega el significado en `siesa-responses.ts`. Nunca lanza
 * por una respuesta HTTP: un 400 o un 409 son respuestas válidas que hay que
 * interpretar. Si no llega respuesta (tiempo agotado, red), lo dice para que
 * quien llama no confunda «no respondió» con «no existe».
 *
 * `SIESA_API_URL` no tiene valor por defecto a propósito: un entorno sin
 * configurar no debe crear registros reales en la API de producción.
 */
@Injectable()
export class SiesaPlansClient {
  private readonly logger = new Logger(SiesaPlansClient.name);

  constructor(private readonly http: HttpService) {}

  /** Estado de una referencia en Siesa y en la API (`GET /api/items/consecutivo`). */
  async consecutive(reference: string): Promise<SiesaItemState> {
    return interpretConsecutive(
      await this.request(
        'GET',
        `/api/items/consecutivo?referencia=${encodeURIComponent(reference)}`,
        QUERY_TIMEOUT_MS,
      ),
    );
  }

  /** Registra el plano General de producto terminado (guía 10.1). */
  async registerGeneralFinishedGood(
    payload: GeneralFinishedGoodPayload,
  ): Promise<{ outcome: RegisterOutcome; raw: SiesaRawResponse }> {
    const raw = await this.request(
      'POST',
      GENERAL_FINISHED_GOOD,
      REGISTER_TIMEOUT_MS,
      payload,
    );
    return { outcome: interpretRegister(raw), raw };
  }

  /** Estado de un registro del General en la API (guía 6.5). */
  async generalFinishedGood(id: number): Promise<ApiRecordState> {
    return this.planRecord(GENERAL_FINISHED_GOOD, id);
  }

  /** Registra un plano cualquiera en su ruta (`/api/producto-terminado/parametros`, …). */
  async registerPlan(
    apiPath: string,
    body: object,
    fieldLabels: Record<string, string>,
  ): Promise<{ outcome: RegisterOutcome; raw: SiesaRawResponse }> {
    const raw = await this.request('POST', apiPath, REGISTER_TIMEOUT_MS, body);
    return { outcome: interpretRegister(raw, fieldLabels), raw };
  }

  /** Estado de un registro de cualquier plano (`GET {ruta}/{id}`, guía 6.5). */
  async planRecord(apiPath: string, id: number): Promise<ApiRecordState> {
    return interpretRecord(
      await this.request('GET', `${apiPath}/${id}`, QUERY_TIMEOUT_MS),
    );
  }

  /**
   * Cancela un registro que sigue Pendiente (`DELETE {ruta}/{id}`, guía v1.2,
   * 6.7). El General se cancela de último; un registro Generado ya no se puede.
   */
  async cancelRecord(
    apiPath: string,
    id: number,
  ): Promise<{ outcome: CancelOutcome; raw: SiesaRawResponse }> {
    const raw = await this.request(
      'DELETE',
      `${apiPath}/${id}`,
      REGISTER_TIMEOUT_MS,
    );
    return { outcome: interpretCancel(raw), raw };
  }

  private async request(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    timeout: number,
    data?: unknown,
  ): Promise<SiesaRawResponse> {
    const baseUrl = process.env.SIESA_API_URL?.replace(/\/+$/, '');
    if (!baseUrl) {
      return {
        kind: 'network',
        reason: 'NOT_CONFIGURED',
        message: 'La integración con Siesa no está configurada (SIESA_API_URL)',
      };
    }
    try {
      const response = await firstValueFrom(
        this.http.request({
          method,
          url: `${baseUrl}${path}`,
          data,
          timeout,
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          // Toda respuesta HTTP se interpreta; solo la falta de respuesta es error.
          validateStatus: () => true,
        }),
      );
      const location = response.headers?.location;
      return {
        kind: 'response',
        status: response.status,
        body: response.data,
        location: typeof location === 'string' ? location : undefined,
      };
    } catch (error) {
      const axiosError = error as AxiosError;
      const timedOut =
        axiosError.code === 'ECONNABORTED' || axiosError.code === 'ETIMEDOUT';
      this.logger.warn(
        `Sin respuesta de la API de Siesa en ${method} ${path}: ${axiosError.message}`,
      );
      return {
        kind: 'network',
        reason: timedOut ? 'TIMEOUT' : 'NETWORK',
        message: timedOut
          ? 'La API de Siesa no respondió a tiempo'
          : 'No se pudo conectar con la API de Siesa',
      };
    }
  }
}
