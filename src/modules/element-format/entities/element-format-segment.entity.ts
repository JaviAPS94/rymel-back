import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ElementFormat } from './element-format.entity';
import { ElementFormatSource } from '../enums/element-format-source.enum';
import { DesignCodeSapSegmentName } from '../../design-code-rules/enums/design-code-sap-segment-name.enum';

@Entity('element_format_segment')
export class ElementFormatSegment {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'format_id' })
  formatId: number;

  @ManyToOne(() => ElementFormat, (format) => format.segments, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'format_id' })
  format: ElementFormat;

  @Column()
  position: number;

  @Column({ type: 'varchar', length: 20 })
  source: ElementFormatSource;

  @Column({ name: 'field_key', type: 'nvarchar', length: 100, nullable: true })
  fieldKey: string | null;

  @Column({ type: 'nvarchar', length: 20, nullable: true })
  literal: string | null;

  /** Qué representa el segmento para el código de diseño. */
  @Column({ type: 'varchar', length: 30, nullable: true })
  role: DesignCodeSapSegmentName | null;

  /** Texto antes del valor. Solo en la descripción. */
  @Column({ type: 'nvarchar', length: 10, nullable: true })
  prefix: string | null;

  /** Texto después del valor (`F`, `KVA`). Solo en la descripción. */
  @Column({ type: 'nvarchar', length: 10, nullable: true })
  suffix: string | null;

  /**
   * Unión con el segmento anterior: `null` usa el separador del formato y
   * `''` los pega. Solo en la descripción.
   */
  @Column({
    name: 'separator_before',
    type: 'nvarchar',
    length: 3,
    nullable: true,
  })
  separatorBefore: string | null;

  /** `SPECIFICATION_KIND`: texto si el elemento es estándar. */
  @Column({
    name: 'standard_text',
    type: 'nvarchar',
    length: 10,
    nullable: true,
  })
  standardText: string | null;

  /** `SPECIFICATION_KIND`: texto si el elemento es especial. */
  @Column({
    name: 'special_text',
    type: 'nvarchar',
    length: 10,
    nullable: true,
  })
  specialText: string | null;
}
