import { Product } from './product';

export const PRODUCT_REPOSITORY = Symbol('PRODUCT_REPOSITORY');

export interface IProductRepository {
  findAll(): Promise<Product[]>;
  findById(id: string): Promise<Product | null>;
  save(product: Product): Promise<void>;
  /** Atomically takes one unit; returns false when there is no stock left. */
  decrementStock(id: string): Promise<boolean>;
}
