import { Inject, Injectable } from '@nestjs/common';
import { Transaction } from '../domain/transaction';
import { TransactionStatus } from '../domain/transaction-status';
import { TRANSACTION_REPOSITORY } from '../domain/transaction.repository';
import type { ITransactionRepository } from '../domain/transaction.repository';
import { PRODUCT_REPOSITORY } from '../../products/domain/product.repository';
import type { IProductRepository } from '../../products/domain/product.repository';

/**
 * Applies a resolved gateway status (APPROVED/DECLINED/ERROR/VOIDED) to a
 * transaction and, on approval, decrements product stock. Shared by the
 * webhook handler and the reconciliation use case so the status-transition
 * and stock-decrement rules live in exactly one place.
 *
 * The webhook and the frontend polling can resolve the same transaction at the
 * same time, so the PENDING check that counts is the one the database makes in
 * updateIfPending: only the request that wins it decrements stock.
 */
@Injectable()
export class ApplyTransactionResolutionService {
  constructor(
    @Inject(TRANSACTION_REPOSITORY)
    private readonly transactionRepository: ITransactionRepository,
    @Inject(PRODUCT_REPOSITORY)
    private readonly productRepository: IProductRepository,
  ) {}

  async apply(
    transaction: Transaction,
    newStatus: TransactionStatus,
    gatewayTransactionId: string,
  ): Promise<Transaction> {
    if (!transaction.isPending()) {
      return transaction;
    }

    transaction.applyGatewayStatus(newStatus, gatewayTransactionId);
    const applied =
      await this.transactionRepository.updateIfPending(transaction);
    if (!applied) {
      const current = await this.transactionRepository.findById(transaction.id);
      return current ?? transaction;
    }

    if (newStatus === TransactionStatus.APPROVED) {
      await this.productRepository.decrementStock(transaction.productId);
    }

    return transaction;
  }
}
