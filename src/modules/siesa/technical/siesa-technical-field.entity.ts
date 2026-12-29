import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Type } from '../../type/entities/type.entity';

/**
 * De dónde sale el dato de un campo de la descripción técnica (change
 * `siesa-technical-fields`, D2).
 */
export enum TechnicalFieldSource {
  /** El segmento de la referencia SAP de un campo del elemento; si no está, el campo. */
  SAP_SEGMENT = 'SAP_SEGMENT',
  /** El valor del campo del elemento, tal cual. */
  ELEMENT_FIELD = 'ELEMENT_FIELD',
  /** El código del subtipo (segmento de la referencia SAP si lo hay). */
  SUBTYPE_CODE = 'SUBTYPE_CODE',
  /** El nombre de la norma (segmento de la referencia SAP si lo hay). */
  NORM = 'NORM',
  /** El nombre del país de la norma, en mayúsculas. */
  COUNTRY = 'COUNTRY',
  /** Un valor fijo del tipo. */
  FIXED = 'FIXED',
}

/** Campo de la descripción técnica de Siesa de un tipo (guía v1.2, 6.4 y 9.5). */
@Entity('siesa_technical_field')
export class SiesaTechnicalField {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'type_id' })
  typeId: number;

  @ManyToOne(() => Type)
  @JoinColumn({ name: 'type_id' })
  type?: Type;

  @Column('int')
  position: number;

  /** Cómo lo llama Rymel («Líquido aislante»). */
  @Column('nvarchar', { length: 100 })
  name: string;

  /** Alias: el código del campo tal como existe en Siesa («Liquido aislante»). */
  @Column('nvarchar', { name: 'siesa_field', length: 50 })
  siesaField: string;

  @Column({ type: 'bit', default: false })
  required: boolean;

  @Column('nvarchar', { length: 20 })
  source: TechnicalFieldSource;

  /** Clave del campo del elemento, para `SAP_SEGMENT` y `ELEMENT_FIELD`. */
  @Column('nvarchar', { name: 'field_key', length: 50, nullable: true })
  fieldKey: string | null;

  /** Valor, para `FIXED`. */
  @Column('nvarchar', { name: 'fixed_value', length: 60, nullable: true })
  fixedValue: string | null;

  /**
   * Valor fijo provisional: se tomó de la guía mientras se define de dónde
   * sale el dato (change `siesa-guia-v1-2`). Solo aplica a `FIXED`. La
   * vista previa lo marca y lo advierte antes de matricular.
   */
  @Column({ type: 'bit', default: false })
  provisional: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
