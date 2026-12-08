import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { SubType } from 'src/modules/subtype/entities/subtype.entity';

@Entity()
export class Type {
  @PrimaryGeneratedColumn()
  id: number;

  @Column()
  name: string;

  /** Único entre todos los tipos, borrados incluidos (`UQ_type_code`). */
  @Column({ length: 20 })
  code: string;

  @OneToMany(() => SubType, (subType) => subType.type)
  subTypes: SubType[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  /**
   * Borrado lógico. Es una columna simple a propósito (no `@DeleteDateColumn`):
   * las lecturas que deben omitir lo borrado filtran con `IsNull()` explícito.
   */
  @Column({ name: 'deleted_at', nullable: true })
  deletedAt: Date;
}
