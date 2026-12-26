import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { HandlePaymentWebhookUseCase } from './handle-payment-webhook.use-case';
import { Transaction } from '../domain/transaction';
import { TransactionStatus } from '../domain/transaction-status';
import { ITransactionRepository } from '../domain/transaction.repository';
import { Product } from '../../products/domain/product';
import { IProductRepository } from '../../products/domain/product.repository';
import { IntegritySignatureService } from '../../payments/domain/integrity-signature.service';
import { ApplyTransactionResolutionService } from './apply-transaction-resolution.service';

const SECRET = 'events-secret';

const buildTransaction = (
  status: TransactionStatus = TransactionStatus.PENDING,
): Transaction => {
  const transaction = Transaction.create({
    id: 'tx-1',
    productId: 'product-1',
    customerId: 'customer-1',
    deliveryId: 'delivery-1',
    reference: 'TX-1',
    productAmountCents: 9999,
    baseFeeCents: 500,
    deliveryFeeCents: 800,
  });
  if (status !== TransactionStatus.PENDING) {
    transaction.applyGatewayStatus(status, 'gw-existing');
  }
  return transaction;
};

const buildProduct = (stock = 5): Product =>
  Product.reconstitute({
    id: 'product-1',
    name: 'Keyboard',
    description: 'A keyboard',
    priceCents: 9999,
    stock,
    imageUrl: 'https://example.com/image.png',
    createdAt: new Date(),
    updatedAt: new Date(),
  });

const buildSignedWebhook = (status: string, secret = SECRET) => {
  const data = { transaction: { id: 'gw-1', reference: 'TX-1', status } };
  const timestamp = 1700000000;
  const concatenated = `${data.transaction.id}${data.transaction.status}`;
  const checksum = createHash('sha256')
    .update(`${concatenated}${timestamp}${secret}`)
    .digest('hex');
  return {
    payload: {
      data,
      timestamp,
      signature: {
        properties: ['transaction.id', 'transaction.status'],
        checksum,
      },
    },
    transactionData: data.transaction,
  };
};

const buildUseCase = (
  transaction: Transaction | null,
  product: Product | null,
) => {
  const transactionRepository: ITransactionRepository = {
    updateIfPending: jest.fn().mockResolvedValue(true),
    save: jest.fn().mockResolvedValue(undefined),
    findById: jest.fn(),
    findByReference: jest.fn().mockResolvedValue(transaction),
    existsByReference: jest.fn(),
  };
  const productRepository: IProductRepository = {
    decrementStock: jest.fn().mockResolvedValue(true),
    findAll: jest.fn(),
    findById: jest.fn().mockResolvedValue(product),
    save: jest.fn().mockResolvedValue(undefined),
  };
  const configService = {
    get: jest.fn().mockReturnValue(SECRET),
  } as unknown as ConfigService;

  const useCase = new HandlePaymentWebhookUseCase(
    transactionRepository,
    new ApplyTransactionResolutionService(
      transactionRepository,
      productRepository,
    ),
    new IntegritySignatureService(),
    configService,
  );

  return { useCase, transactionRepository, productRepository, configService };
};

describe('HandlePaymentWebhookUseCase', () => {
  it('rejects an event with an invalid signature', async () => {
    const { useCase } = buildUseCase(buildTransaction(), buildProduct());
    const webhook = buildSignedWebhook('APPROVED');
    webhook.payload.signature.checksum = 'tampered';

    const result = await useCase.execute(webhook);

    expect(result.isErr).toBe(true);
    if (result.isErr) {
      expect(result.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
    }
  });

  it('approves a pending transaction and decrements stock', async () => {
    const { useCase, transactionRepository, productRepository } = buildUseCase(
      buildTransaction(),
      buildProduct(5),
    );
    const webhook = buildSignedWebhook('APPROVED');

    const result = await useCase.execute(webhook);

    expect(result.isOk).toBe(true);
    if (result.isOk) {
      expect(result.value.status).toBe('APPROVED');
    }
    expect(transactionRepository.updateIfPending).toHaveBeenCalledTimes(1);
    expect(productRepository.decrementStock).toHaveBeenCalledTimes(1);
    expect(productRepository.decrementStock).toHaveBeenCalledWith('product-1');
  });

  it('leaves stock alone when another request resolved the transaction first', async () => {
    const { useCase, transactionRepository, productRepository } = buildUseCase(
      buildTransaction(),
      buildProduct(5),
    );
    const resolved = buildTransaction(TransactionStatus.APPROVED);
    (transactionRepository.updateIfPending as jest.Mock).mockResolvedValue(
      false,
    );
    (transactionRepository.findById as jest.Mock).mockResolvedValue(resolved);

    const result = await useCase.execute(buildSignedWebhook('APPROVED'));

    expect(result.isOk && result.value).toBe(resolved);
    expect(productRepository.decrementStock).not.toHaveBeenCalled();
  });

  it('rejects every event when no events secret is configured', async () => {
    const { useCase, configService, transactionRepository } = buildUseCase(
      buildTransaction(),
      buildProduct(5),
    );
    (configService.get as jest.Mock).mockReturnValue(undefined);
    const webhook = buildSignedWebhook('APPROVED', '');

    const result = await useCase.execute(webhook);

    expect(result.isErr && result.error.code).toBe('INVALID_WEBHOOK_SIGNATURE');
    expect(transactionRepository.updateIfPending).not.toHaveBeenCalled();
  });

  it('does not decrement stock for a declined transaction', async () => {
    const { useCase, productRepository } = buildUseCase(
      buildTransaction(),
      buildProduct(5),
    );
    const webhook = buildSignedWebhook('DECLINED');

    const result = await useCase.execute(webhook);

    expect(result.isOk).toBe(true);
    expect(productRepository.decrementStock).not.toHaveBeenCalled();
  });

  it('is idempotent for a duplicate event on an already-processed transaction', async () => {
    const { useCase, transactionRepository, productRepository } = buildUseCase(
      buildTransaction(TransactionStatus.APPROVED),
      buildProduct(5),
    );
    const webhook = buildSignedWebhook('APPROVED');

    const result = await useCase.execute(webhook);

    expect(result.isOk).toBe(true);
    expect(transactionRepository.updateIfPending).not.toHaveBeenCalled();
    expect(productRepository.decrementStock).not.toHaveBeenCalled();
  });

  it('returns TRANSACTION_NOT_FOUND when the reference is unknown', async () => {
    const { useCase } = buildUseCase(null, buildProduct());
    const webhook = buildSignedWebhook('APPROVED');

    const result = await useCase.execute(webhook);

    expect(result.isErr).toBe(true);
    if (result.isErr) {
      expect(result.error.code).toBe('TRANSACTION_NOT_FOUND');
    }
  });

  it('rejects an unknown gateway status', async () => {
    const { useCase } = buildUseCase(buildTransaction(), buildProduct());
    const webhook = buildSignedWebhook('WEIRD_STATUS');

    const result = await useCase.execute(webhook);

    expect(result.isErr).toBe(true);
    if (result.isErr) {
      expect(result.error.code).toBe('VALIDATION_ERROR');
    }
  });
});
