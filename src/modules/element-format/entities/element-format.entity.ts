import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Type } from '../../type/entities/type.entity';
import { ElementFormatStatus } from '../enums/element-format-status.enum';
import { ElementFormatSegment } from './element-format-segment.entity';
import { ElementFormatKind } from '../enums/element-format-kind.enum';

/**
 * Una versión de la estructura de un texto del elemento (referencia SAP o
 * descripción) para un tipo. Solo el
 * borrador (`DRAFT`) se edita; `ACTIVE` y `RETIRED` son inmutables porque los
 * elementos apuntan a la versión con la que se generaron.
 */
@Entity('element_format')
export class ElementFormat {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'type_id' })
  typeId: number;

  @ManyToOne(() => Type)
  @JoinColumn({ name: 'type_id' })
  type: Type;

  @Column({
    type: 'varchar',
    length: 20,
    default: ElementFormatKind.SAP_REFERENCE,
  })
  kind: ElementFormatKind;

  @Column()
  version: number;

  @Column({ type: 'varchar', length: 10 })
  status: ElementFormatStatus;

  @Column({ type: 'nvarchar', length: 1, default: '-' })
  separator: string;

  @Column({ type: 'nvarchar', length: 500, nullable: true })
  notes: string | null;

  @Column({ name: 'activated_at', type: 'datetime2', nullable: true })
  activatedAt: Date | null;

  @Column({
    name: 'activated_by',
    type: 'nvarchar',
    length: 255,
    nullable: true,
  })
  activatedBy: string | null;

  @OneToMany(() => ElementFormatSegment, (segment) => segment.format)
  segments: ElementFormatSegment[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @Column({ name: 'deleted_at', nullable: true })
  deletedAt: Date | null;
}
