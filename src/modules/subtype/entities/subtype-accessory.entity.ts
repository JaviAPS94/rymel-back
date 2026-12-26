import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { SubType } from './subtype.entity';
import { SemiFinished } from '../../semi-finished/entities/semiFinished.entity';

/** `decimal` de SQL Server puede llegar como texto según el driver. */
const decimal = {
  to: (value: number | null | undefined) => value,
  from: (value: string | number | null) =>
    value === null || value === undefined ? null : Number(value),
};

/**
 * Accesorio que se sugiere al agregar un elemento de este subtipo a una norma
 * (change subtype-suggested-accessories). Guarda el ítem del ERP como vino al
 * agregarlo: el ERP solo busca por descripción.
 */
@Entity('sub_type_accessory')
export class SubTypeAccessory {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'sub_type_id' })
  subTypeId: number;

  @ManyToOne(() => SubType)
  @JoinColumn({ name: 'sub_type_id' })
  subType: SubType;

  @Column({ name: 'item_id' })
  itemId: number;

  @Column({ type: 'nvarchar', length: 50 })
  reference: string;

  @Column({ type: 'nvarchar', length: 255 })
  description: string;

  @Column({
    name: 'unit_of_measurement',
    type: 'nvarchar',
    length: 20,
    nullable: true,
  })
  unitOfMeasurement: string | null;

  @Column({
    name: 'average_cost',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
    transformer: decimal,
  })
  averageCost: number | null;

  @Column({
    name: 'last_cost',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
    transformer: decimal,
  })
  lastCost: number | null;

  @Column({ type: 'decimal', precision: 18, scale: 4, transformer: decimal })
  quantity: number;

  @Column({ name: 'semi_finished_id' })
  semiFinishedId: number;

  @ManyToOne(() => SemiFinished)
  @JoinColumn({ name: 'semi_finished_id' })
  semiFinished: SemiFinished;

  @Column({ name: 'sort_order' })
  sortOrder: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
