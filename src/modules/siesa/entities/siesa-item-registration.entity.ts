import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Element } from '../../element/entities/element.entity';
import { Design } from '../../design/entities/design.entity';

/** Resultado de un intento de matrícula desde Rymel (D3, D5). */
export enum SiesaRegistrationOutcome {
  /** La API lo registró (201). */
  REGISTERED = 'REGISTERED',
  /** Ya había un plano pendiente para la referencia (409): se enlazó a ese registro. */
  LINKED = 'LINKED',
  /** La API lo rechazó (400, 409 por otro tipo de ítem). */
  REJECTED = 'REJECTED',
  /** No se sabe si llegó (red, tiempo agotado): se resuelve con el consecutivo. */
  UNKNOWN = 'UNKNOWN',
  /**
   * Se canceló en la API un envío pendiente (guía v1.2, 6.7). Es una fila
   * nueva con el id del registro cancelado; el envío original queda con
   * estado `Cancelado`. Después se puede volver a matricular.
   */
  CANCELLED = 'CANCELLED',
}

/**
 * Bitácora de las matrículas en Siesa hechas desde Rymel (change
 * `siesa-item-registration`, D3). No es la fuente de verdad: si un ítem existe
 * lo dice Siesa. Por eso no hay índice único por elemento.
 */
@Entity('siesa_item_registration')
@Index('IX_siesa_item_registration_element', ['elementId', 'plan'])
@Index('IX_siesa_item_registration_reference', ['reference'])
export class SiesaItemRegistration {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'element_id' })
  elementId: number;

  @ManyToOne(() => Element)
  @JoinColumn({ name: 'element_id' })
  element?: Element;

  @Column({ name: 'design_id' })
  designId: number;

  @ManyToOne(() => Design)
  @JoinColumn({ name: 'design_id' })
  design?: Design;

  /** Plano de Siesa: por ahora solo `GENERAL`. */
  @Column('nvarchar', { length: 20 })
  plan: string;

  /** Tipo de ítem: por ahora solo `PRODUCTO_TERMINADO`. */
  @Column('nvarchar', { length: 30 })
  category: string;

  /** Referencia enviada (la de Siesa puede cambiar después en Rymel). */
  @Column('nvarchar', { length: 40 })
  reference: string;

  /** Id del registro en la API; `NULL` si no se registró. */
  @Column({ name: 'api_record_id', type: 'int', nullable: true })
  apiRecordId: number | null;

  @Column('nvarchar', { length: 20 })
  outcome: SiesaRegistrationOutcome;

  /** Último estado visto en la API: `Pendiente`, `Generado` o `Cancelado` (Rymel). */
  @Column('nvarchar', { length: 20, nullable: true })
  status: string | null;

  @Column('nvarchar', { name: 'flat_file', length: 255, nullable: true })
  flatFile: string | null;

  /** Fecha en que la API generó el archivo plano, tal como la devuelve (ISO 8601 con desfase). */
  @Column('nvarchar', { name: 'processed_at', length: 40, nullable: true })
  processedAt: string | null;

  /** Número de ítem que asignó Siesa, cuando ya existe. */
  @Column('nvarchar', { length: 7, nullable: true })
  item: string | null;

  /** Advertencias de la API (JSON, lista de textos). */
  @Column('nvarchar', { length: 'max', nullable: true })
  warnings: string | null;

  /** Datos enviados (JSON). */
  @Column('nvarchar', { length: 'max' })
  request: string;

  /** Respuesta de la API (JSON), o el motivo si no hubo respuesta. */
  @Column('nvarchar', { length: 'max', nullable: true })
  response: string | null;

  @Column('nvarchar', { name: 'created_by', length: 255, nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
