import { Transaction } from './transaction';

export const TRANSACTION_REPOSITORY = Symbol('TRANSACTION_REPOSITORY');

export interface ITransactionRepository {
  save(transaction: Transaction): Promise<void>;
  /**
   * Persists status and gateway id only if the stored row is still PENDING.
   * Returns false when another request already resolved it.
   */
  updateIfPending(transaction: Transaction): Promise<boolean>;
  findById(id: string): Promise<Transaction | null>;
  findByReference(reference: string): Promise<Transaction | null>;
  existsByReference(reference: string): Promise<boolean>;
}
