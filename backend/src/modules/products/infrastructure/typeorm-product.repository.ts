import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { Product } from '../domain/product';
import { IProductRepository } from '../domain/product.repository';
import { ProductOrmEntity } from './product.orm-entity';
import { ProductMapper } from './product.mapper';

@Injectable()
export class TypeOrmProductRepository implements IProductRepository {
  /* NOTE: emitDecoratorMetadata reflects the injected
   * Repository class as a typeof check that is always true for a real class,
   * so one branch side is structurally unreachable regardless of test input. */
  constructor(
    @InjectRepository(ProductOrmEntity)
    private readonly repository: Repository<ProductOrmEntity>,
  ) {}

  async findAll(): Promise<Product[]> {
    const entities = await this.repository.find({
      /* Seeded rows share created_at; name keeps the order stable. */
      order: { createdAt: 'ASC', name: 'ASC' },
    });
    return entities.map((entity) => ProductMapper.toDomain(entity));
  }

  async findById(id: string): Promise<Product | null> {
    const entity = await this.repository.findOne({ where: { id } });
    return entity ? ProductMapper.toDomain(entity) : null;
  }

  async save(product: Product): Promise<void> {
    await this.repository.save(ProductMapper.toOrm(product));
  }

  async decrementStock(id: string): Promise<boolean> {
    const result = await this.repository.decrement(
      { id, stock: MoreThan(0) },
      'stock',
      1,
    );
    return result.affected === 1;
  }
}
