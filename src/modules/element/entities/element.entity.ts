import { Norm } from '../../norm/entities/norm.entity';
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
import { SubType } from '../../subtype/entities/subtype.entity';
import { SpecialItem } from './special-item.entity';
import { DesignElement } from 'src/modules/design/entities/design-element.entity';

@Entity()
export class Element {
  @PrimaryGeneratedColumn()
  id: number;

  @Column('nvarchar', { length: 'max' })
  values: string;

  @Column({ name: 'sap_refence', nullable: true })
  sapReference: string;

  /** Versión de `element_format` con la que se calculó la referencia. */
  @Column({ name: 'sap_reference_format_id', type: 'int', nullable: true })
  sapReferenceFormatId: number | null;

  /**
   * Foto JSON de los segmentos calculados (`SnapshotSegment[]`), con su rol.
   * El código de diseño lee de aquí, nunca parte el texto.
   */
  @Column('nvarchar', {
    name: 'sap_reference_segments',
    length: 'max',
    nullable: true,
  })
  sapReferenceSegments: string | null;

  /** El texto lo escribió el usuario; no se recalcula. */
  @Column({ name: 'sap_reference_manual', type: 'bit', default: false })
  sapReferenceManual: boolean;

  /** Descripción para el ERP (`TRAFO 1F 25KVA 220/120 CG ST`). La calcula el back. */
  @Column({ type: 'nvarchar', length: 255, nullable: true })
  description: string | null;

  /** Versión de `element_format` (descripción) con la que se calculó. */
  @Column({ name: 'description_format_id', type: 'int', nullable: true })
  descriptionFormatId: number | null;

  @ManyToOne(() => Norm, (norm) => norm.elements)
  @JoinColumn({ name: 'norm_id' })
  norm: Norm;

  @ManyToOne(() => SubType, (subType) => subType.elements)
  @JoinColumn({ name: 'subtype_id' })
  subType: SubType;

  @ManyToOne(() => SpecialItem, (specialItem) => specialItem.elements)
  @JoinColumn({ name: 'special_item_id' })
  specialItem: SpecialItem;

  @OneToMany(() => DesignElement, (designElement) => designElement.element)
  designElements: DesignElement[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @Column({ name: 'deleted_at', nullable: true })
  deletedAt: Date;
}
