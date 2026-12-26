import { SubType } from '../../subtype/entities/subtype.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity()
export class Field {
  @PrimaryGeneratedColumn()
  id: number;

  /** Único entre los activos (`UQ_field_name_active`). */
  @Column('nvarchar', { length: 100 })
  name: string;

  @Column('nvarchar', { length: 'max' })
  base: string;

  @OneToMany(() => SubType, (subType) => subType.field)
  subTypes: SubType[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @Column({ name: 'deleted_at', nullable: true })
  deletedAt: Date;
}
